from __future__ import annotations

from pathlib import Path

from dotenv import load_dotenv

load_dotenv(dotenv_path=Path(__file__).resolve().parent.parent / ".env")

import logging

logging.basicConfig(level=logging.INFO, format="%(levelname)s:     %(name)s: %(message)s")

import asyncio
from datetime import date, datetime, timezone
from typing import Any, Literal
from uuid import uuid4

from fastapi import BackgroundTasks, FastAPI, Header, HTTPException, Query
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse
from pydantic import BaseModel, Field, field_validator, model_validator

from app.agents.action.destination_guide import (
    DestinationGuideResponse,
    get_or_generate_destination_guide,
    parse_month_or_season,
    sanitize_destination,
    sanitize_passport_country,
)
from app.agents.action.flight_action import _estimated_flights
from app.agents.action.hotel_action import _estimated_hotels
from app.agents.action.itinerary_options import generate_itinerary_options
from app.agents.orchestrator import run_orchestration
from app.agents.memory import MemoryStore
from app.agents.memory.store import NON_TRAVEL_DNA_PREFERENCE_KEYS
from app.agents.shared.contracts import normalize_run_mode
from app.auth import get_user_id_from_auth_header as _get_user_id_from_auth_header
from app.routers.chat import router as chat_router
from app.routers.search import InMemoryRateLimiter, router as search_router
from app.settings import settings
from app.supabase_client import get_supabase_admin_client
from app.utils.prompt_parser import parse_prompt_fields, sanitize_origin

app = FastAPI(title="VoyageMind API")
app.include_router(chat_router)
app.include_router(search_router)

app.add_middleware(
    CORSMiddleware,
    allow_origins=settings.cors_origin_list(),
    allow_origin_regex=settings.cors_origin_regex(),
    allow_credentials=True,
    allow_methods=["*"] ,
    allow_headers=["*"],
)


BookingMode = Literal["flights", "stays", "full"]

preview_rate_limiter = InMemoryRateLimiter(max_requests=30, window_seconds=60.0)
itinerary_refresh_rate_limiter = InMemoryRateLimiter(max_requests=10, window_seconds=60.0)
destination_guide_rate_limiter = InMemoryRateLimiter(max_requests=10, window_seconds=60.0)
MAX_ITINERARY_REFRESHES = 5
_itinerary_refresh_locks: dict[str, asyncio.Lock] = {}


def _get_refresh_lock(run_id: str) -> asyncio.Lock:
    lock = _itinerary_refresh_locks.get(run_id)
    if lock is None:
        lock = asyncio.Lock()
        _itinerary_refresh_locks[run_id] = lock
    return lock


def _validate_run_dates(depart_date: date | None, return_date: date | None) -> None:
    today_utc = datetime.now(timezone.utc).date()
    if depart_date is not None and depart_date < today_utc:
        raise ValueError("depart_date cannot be in the past")
    if return_date is not None:
        if depart_date is not None and return_date < depart_date:
            raise ValueError("return_date must be on or after depart_date")
        if depart_date is None and return_date < today_utc:
            raise ValueError("return_date cannot be in the past")


class RunPreviewRequest(BaseModel):
    prompt: str = Field(..., min_length=1, max_length=2000)
    mode: BookingMode = "full"
    depart_date: date | None = None
    return_date: date | None = None

    @model_validator(mode="after")
    def validate_dates(self) -> RunPreviewRequest:
        _validate_run_dates(self.depart_date, self.return_date)
        return self


class RunPreviewResponse(BaseModel):
    origin: str | None = None
    destination: str | None = None
    dates: dict[str, str] = Field(default_factory=dict)
    days: int | None = None
    travelers: int | None = None
    missing_fields: list[str] = Field(default_factory=list)


class CreateRunRequest(BaseModel):
    prompt: str = Field(..., min_length=1)
    user_id: str | None = None
    orchestrator_persona: str | None = None
    mode: BookingMode | None = None
    parent_run_id: str | None = None
    origin: str | None = None
    depart_date: date | None = None
    return_date: date | None = None
    metadata: dict[str, Any] = Field(default_factory=dict)

    @field_validator("origin")
    @classmethod
    def validate_origin(cls, value: str | None) -> str | None:
        return sanitize_origin(value)

    @model_validator(mode="after")
    def validate_dates(self) -> CreateRunRequest:
        _validate_run_dates(self.depart_date, self.return_date)
        return self


class UpdatePreferencesRequest(BaseModel):
    home_city: str | None = None
    passport_country: str | None = None

    @field_validator("home_city", "passport_country")
    @classmethod
    def validate_preference_location(cls, value: str | None) -> str | None:
        return sanitize_origin(value)


class CreateRunResponse(BaseModel):
    run_id: str


class CrossSellPromptedResponse(BaseModel):
    run_id: str
    cross_sell_prompted: bool


class ItinerarySelectionRequest(BaseModel):
    option_id: str = Field(..., min_length=1, max_length=120)


class ItinerarySelectionResponse(BaseModel):
    run_id: str
    selected_itinerary_id: str


class RefreshItineraryOptionsResponse(BaseModel):
    run_id: str
    itinerary_options: list[dict[str, Any]]
    selected_itinerary_id: str
    refresh_count: int
    max_refreshes: int
    remaining_refreshes: int


class RegisterRequest(BaseModel):
    email: str = Field(..., min_length=3)
    password: str = Field(..., min_length=6)


class RegisterResponse(BaseModel):
    user_id: str


class FlightSegment(BaseModel):
    origin: str
    destination: str
    departure_local: str
    arrival_local: str
    airline: str
    flight_number: str
    aircraft: str | None = None
    duration_minutes: int


class FlightOption(BaseModel):
    id: str
    airlines: list[str]
    marketing_airline: str
    flight_number: str
    cabin: str
    stops: int
    segments: list[FlightSegment]
    total_duration_minutes: int
    price: dict[str, Any]
    baggage: dict[str, Any] | None = None
    layovers: list[dict[str, Any]] | None = None
    fare_rules: dict[str, Any] | None = None


class FlightAgentPayload(BaseModel):
    route: dict[str, str]
    depart_date_local: str
    currency: str
    options: list[FlightOption]
    generated_at_utc: str
    data_source: Literal["MOCK"]


class HotelOption(BaseModel):
    id: str
    name: str
    neighborhood: str
    stars: float
    review_score: float | None = None
    price: dict[str, Any]
    amenities: list[str]
    geo: dict[str, float] | None = None
    cancellation: dict[str, Any] | None = None


class HotelAgentPayload(BaseModel):
    city: str
    area_hint: str | None = None
    check_in_local: str
    nights: int
    guests: int
    currency: str
    options: list[HotelOption]
    generated_at_utc: str
    data_source: Literal["MOCK"]


class Attraction(BaseModel):
    name: str
    category: str | None = None
    area: str | None = None
    approx_geo: dict[str, float] | None = None


class ContextPayload(BaseModel):
    destination: dict[str, Any]
    trip_window: dict[str, Any]
    weather_expectations: dict[str, Any]
    top_attractions: list[Attraction]
    generated_at_utc: str
    data_source: Literal["MOCK"]


class MockIngestRequest(BaseModel):
    prompt: str = Field(..., min_length=1)
    user_id: str | None = None
    flight: FlightAgentPayload
    hotel: HotelAgentPayload
    context: ContextPayload
    metadata: dict[str, Any] = Field(default_factory=dict)


class MockIngestResponse(BaseModel):
    run_id: str


class FlightOfferRow(BaseModel):
    id: str
    created_at: str
    provider: str
    provider_offer_id: str
    rank: int
    destination: str | None = None
    route: str | None = None
    depart_date: str | None = None
    return_date: str | None = None
    depart_time: str | None = None
    arrive_time: str | None = None
    carrier: str | None = None
    stops: int | None = None
    price_usd: float | None = None
    currency: str | None = None
    raw_payload: dict[str, Any]


class HotelOfferRow(BaseModel):
    id: str
    created_at: str
    provider: str
    provider_offer_id: str
    rank: int
    hotel_name: str | None = None
    city: str | None = None
    area: str | None = None
    check_in: str | None = None
    check_out: str | None = None
    nights: int | None = None
    nightly_usd: float | None = None
    total_usd: float | None = None
    rating: float | None = None
    currency: str | None = None
    raw_payload: dict[str, Any]


class RunOffersResponse(BaseModel):
    flight_offers: list[FlightOfferRow]
    hotel_offers: list[HotelOfferRow]
    booked: bool = False
    booked_at: str | None = None
    selected_flight_offer_id: str | None = None
    selected_hotel_offer_id: str | None = None


class BookRunRequest(BaseModel):
    flight_offer_id: str | None = Field(default=None, min_length=1)
    hotel_offer_id: str | None = Field(default=None, min_length=1)


class BookRunResponse(BaseModel):
    run_id: str
    booked: bool
    booked_at: str | None = None
    flight_offer_id: str | None = None
    hotel_offer_id: str | None = None


def _backfill_estimated_offers_for_empty_run(
    *,
    supabase: Any,
    run_id: str,
    user_id: str,
    mode: BookingMode = "full",
) -> None:
    result = (
        supabase.table("agent_events")
        .select("payload")
        .eq("run_id", run_id)
        .eq("event_type", "result")
        .order("id", desc=True)
        .limit(1)
        .execute()
    )
    payload = result.data[0].get("payload") if result.data else {}
    payload = payload if isinstance(payload, dict) else {}

    destination = payload.get("destination") if isinstance(payload.get("destination"), str) else "Destination"
    budget = payload.get("budget") if isinstance(payload.get("budget"), int) else None
    days = payload.get("days") if isinstance(payload.get("days"), int) else 4
    nights = max(days - 1, 1)

    memory = MemoryStore(supabase=supabase)
    if mode != "stays":
        flight_budget = (
            budget
            if mode == "flights" and isinstance(budget, int)
            else (int(budget * 0.4) if isinstance(budget, int) else None)
        )
        memory.persist_flight_offers(
            run_id=run_id,
            user_id=user_id,
            destination=destination,
            flight_options=_estimated_flights(
                origin="Your city",
                destination=destination,
                depart_date="",
                return_date=None,
                flight_budget=flight_budget,
            ),
        )
    if mode != "flights":
        hotel_budget = (
            budget
            if mode == "stays" and isinstance(budget, int)
            else (int(budget * 0.35) if isinstance(budget, int) else None)
        )
        memory.persist_hotel_offers(
            run_id=run_id,
            user_id=user_id,
            destination=destination,
            hotel_options=_estimated_hotels(
                destination=destination,
                checkin_date="",
                checkout_date="",
                nights=nights,
                hotel_budget=hotel_budget,
            ),
        )


@app.get("/health")
def health() -> dict[str, str]:
    return {"status": "ok"}


@app.post("/auth/register", response_model=RegisterResponse)
def register_user(req: RegisterRequest) -> RegisterResponse:
    """Create a confirmed email/password user without sending auth emails.

    This is intended for local/dev flows where email quotas are constrained.
    """

    try:
        supabase = get_supabase_admin_client()
    except RuntimeError as exc:
        raise HTTPException(status_code=500, detail=str(exc)) from exc

    email = req.email.strip().lower()
    if not email:
        raise HTTPException(status_code=400, detail="Email is required")

    try:
        created = supabase.auth.admin.create_user(
            {
                "email": email,
                "password": req.password,
                "email_confirm": True,
            }
        )
    except Exception as exc:  # noqa: BLE001
        msg = str(exc)
        if "already" in msg.lower() and "register" in msg.lower():
            raise HTTPException(status_code=409, detail="An account with this email already exists") from exc
        raise HTTPException(status_code=400, detail=msg) from exc

    user = getattr(created, "user", None)
    user_id = getattr(user, "id", None)
    if not user_id:
        raise HTTPException(status_code=500, detail="User created but no user id was returned")

    return RegisterResponse(user_id=str(user_id))


def _merge_run_metadata(existing: Any, patch: dict[str, Any]) -> dict[str, Any]:
    base = dict(existing) if isinstance(existing, dict) else {}
    return {**base, **patch}


@app.post("/runs/preview", response_model=RunPreviewResponse)
def preview_run(
    req: RunPreviewRequest,
    authorization: str | None = Header(default=None),
) -> RunPreviewResponse:
    user_id = _get_user_id_from_auth_header(authorization)
    preview_rate_limiter.check_and_record(user_id)

    parsed = parse_prompt_fields(req.prompt)
    dates = dict(parsed.dates)
    if req.depart_date is not None:
        dates["depart"] = req.depart_date.isoformat()
    if req.return_date is not None:
        dates["return"] = req.return_date.isoformat()

    missing_fields: list[str] = []
    if req.mode != "stays":
        if not parsed.origin:
            missing_fields.append("origin")
        if not dates.get("depart"):
            missing_fields.append("depart_date")

    return RunPreviewResponse(
        origin=parsed.origin,
        destination=parsed.destination,
        dates=dates,
        days=parsed.days,
        travelers=parsed.travelers,
        missing_fields=missing_fields,
    )


@app.post("/runs", response_model=CreateRunResponse)
def create_run(
    req: CreateRunRequest,
    background: BackgroundTasks,
    authorization: str | None = Header(default=None),
) -> CreateRunResponse | JSONResponse:
    user_id = _get_user_id_from_auth_header(authorization)

    if req.user_id and req.user_id != user_id:
        raise HTTPException(status_code=403, detail="You can only create runs for your own account")

    try:
        supabase = get_supabase_admin_client()
    except RuntimeError as exc:
        raise HTTPException(status_code=500, detail=str(exc)) from exc

    raw_mode = req.mode if req.mode is not None else req.metadata.get("mode")
    run_mode = normalize_run_mode(raw_mode).value

    raw_parent_id = req.parent_run_id if req.parent_run_id is not None else req.metadata.get("parent_run_id")
    parent_run_id = raw_parent_id.strip() if isinstance(raw_parent_id, str) and raw_parent_id.strip() else None

    parent_metadata: dict[str, Any] | None = None
    if parent_run_id:
        parent_res = (
            supabase.table("agent_runs")
            .select("id,user_id,metadata")
            .eq("id", parent_run_id)
            .maybe_single()
            .execute()
        )
        if not parent_res.data:
            raise HTTPException(status_code=404, detail="Parent run not found")
        parent_row = parent_res.data
        if parent_row.get("user_id") != user_id:
            raise HTTPException(status_code=403, detail="Parent run does not belong to your account")

        parent_metadata = dict(parent_row.get("metadata")) if isinstance(parent_row.get("metadata"), dict) else {}
        parent_mode = normalize_run_mode(parent_metadata.get("mode")).value

        if (parent_mode, run_mode) not in {("flights", "stays"), ("stays", "flights")}:
            raise HTTPException(
                status_code=400,
                detail=f"Cannot link {run_mode} run to {parent_mode} parent run; modes must complement each other",
            )

        existing_linked_id = parent_metadata.get("linked_run_id")
        if isinstance(existing_linked_id, str) and existing_linked_id.strip():
            return JSONResponse(
                status_code=409,
                content={
                    "detail": "Parent run already has a linked run",
                    "linked_run_id": existing_linked_id.strip(),
                },
            )

    metadata_patch: dict[str, Any] = {"mode": run_mode}
    if parent_run_id:
        metadata_patch["parent_run_id"] = parent_run_id
    if req.origin:
        metadata_patch["origin"] = req.origin
    depart_date_str = req.depart_date.isoformat() if req.depart_date is not None else None
    return_date_str = req.return_date.isoformat() if req.return_date is not None else None
    if depart_date_str:
        metadata_patch["depart_date"] = depart_date_str
    if return_date_str:
        metadata_patch["return_date"] = return_date_str
    metadata = _merge_run_metadata(req.metadata, metadata_patch)

    insert_payload: dict[str, Any] = {
        "prompt": req.prompt,
        "status": "queued",
        "metadata": metadata,
        "user_id": user_id,
    }
    if req.orchestrator_persona:
        insert_payload["orchestrator_persona"] = req.orchestrator_persona

    created = supabase.table("agent_runs").insert(insert_payload).execute()
    if not created.data:
        raise HTTPException(status_code=500, detail="Failed to create run")

    run_id = created.data[0]["id"]

    if parent_run_id and parent_metadata is not None:
        updated_parent_metadata = _merge_run_metadata(
            parent_metadata,
            {"linked_run_id": run_id, "cross_sell_prompted": True},
        )
        (
            supabase.table("agent_runs")
            .update({"metadata": updated_parent_metadata})
            .eq("id", parent_run_id)
            .eq("user_id", user_id)
            .execute()
        )

    async def safe_runner(
        supabase_client: Any,
        run_id_str: str,
        prompt_str: str,
        u_id: str | None,
        mode_str: str,
        origin_str: str | None,
        depart_str: str | None,
        return_str: str | None,
    ) -> None:
        try:
            run_kwargs: dict[str, Any] = {
                "supabase": supabase_client,
                "run_id": run_id_str,
                "prompt": prompt_str,
                "user_id": u_id,
                "mode": mode_str,
            }
            if origin_str is not None:
                run_kwargs["origin"] = origin_str
            if depart_str is not None:
                run_kwargs["depart_date"] = depart_str
            if return_str is not None:
                run_kwargs["return_date"] = return_str
            await run_orchestration(**run_kwargs)
        except Exception as exc:  # noqa: BLE001
            supabase_client.table("agent_events").insert(
                {
                    "run_id": run_id_str,
                    "agent_name": "Orchestrator",
                    "event_type": "error",
                    "content": str(exc),
                    "payload": {},
                }
            ).execute()
            supabase_client.table("agent_runs").update({"status": "failed"}).eq("id", run_id_str).execute()

    background.add_task(
        safe_runner,
        supabase,
        run_id,
        req.prompt,
        user_id,
        run_mode,
        req.origin,
        depart_date_str,
        return_date_str,
    )

    return CreateRunResponse(run_id=run_id)


@app.get("/runs/{run_id}")
def get_run(run_id: str, authorization: str | None = Header(default=None)) -> dict[str, Any]:
    user_id = _get_user_id_from_auth_header(authorization)

    try:
        supabase = get_supabase_admin_client()
    except RuntimeError as exc:
        raise HTTPException(status_code=500, detail=str(exc)) from exc

    res = (
        supabase.table("agent_runs")
        .select("*")
        .eq("id", run_id)
        .eq("user_id", user_id)
        .maybe_single()
        .execute()
    )
    if not res.data:
        raise HTTPException(status_code=404, detail="Run not found")
    return res.data


@app.get("/runs/{run_id}/offers", response_model=RunOffersResponse)
def get_run_offers(run_id: str, authorization: str | None = Header(default=None)) -> RunOffersResponse:
    user_id = _get_user_id_from_auth_header(authorization)

    try:
        supabase = get_supabase_admin_client()
    except RuntimeError as exc:
        raise HTTPException(status_code=500, detail=str(exc)) from exc

    try:
        run_check = (
            supabase.table("agent_runs")
            .select("id,status,booked,booked_at,selected_flight_offer_id,selected_hotel_offer_id,metadata")
            .eq("id", run_id)
            .eq("user_id", user_id)
            .maybe_single()
            .execute()
        )
    except Exception as exc:  # noqa: BLE001
        raise HTTPException(status_code=500, detail=f"Failed to fetch run: {exc}") from exc

    if not run_check.data:
        raise HTTPException(status_code=404, detail="Run not found")

    run_row = run_check.data
    metadata = run_row.get("metadata") if isinstance(run_row.get("metadata"), dict) else {}
    run_mode: BookingMode = normalize_run_mode(metadata.get("mode")).value  # type: ignore[assignment]

    try:
        flight_rows = (
            supabase.table("flight_offers")
            .select(
                "id,created_at,provider,provider_offer_id,rank,destination,route,depart_date,return_date,depart_time,arrive_time,carrier,stops,price_usd,currency,raw_payload"
            )
            .eq("run_id", run_id)
            .eq("user_id", user_id)
            .order("rank", desc=False)
            .execute()
        )
        next_flight_rows = flight_rows.data or []
    except Exception as exc:  # noqa: BLE001
        print(f"Error fetching flight offers: {exc}")
        next_flight_rows = []

    try:
        hotel_rows = (
            supabase.table("hotel_offers")
            .select(
                "id,created_at,provider,provider_offer_id,rank,hotel_name,city,area,check_in,check_out,nights,nightly_usd,total_usd,rating,currency,raw_payload"
            )
            .eq("run_id", run_id)
            .eq("user_id", user_id)
            .order("rank", desc=False)
            .execute()
        )
        next_hotel_rows = hotel_rows.data or []
    except Exception as exc:  # noqa: BLE001
        print(f"Error fetching hotel offers: {exc}")
        next_hotel_rows = []

    needs_backfill = (
        run_row.get("status") == "completed"
        and not run_row.get("booked")
        and (
            (run_mode == "flights" and not next_flight_rows)
            or (run_mode == "stays" and not next_hotel_rows)
            or (run_mode == "full" and not next_flight_rows and not next_hotel_rows)
        )
    )
    if needs_backfill:
        try:
            _backfill_estimated_offers_for_empty_run(
                supabase=supabase,
                run_id=run_id,
                user_id=user_id,
                mode=run_mode,
            )
            flight_rows = (
                supabase.table("flight_offers")
                .select(
                    "id,created_at,provider,provider_offer_id,rank,destination,route,depart_date,return_date,depart_time,arrive_time,carrier,stops,price_usd,currency,raw_payload"
                )
                .eq("run_id", run_id)
                .eq("user_id", user_id)
                .order("rank", desc=False)
                .execute()
            )
            hotel_rows = (
                supabase.table("hotel_offers")
                .select(
                    "id,created_at,provider,provider_offer_id,rank,hotel_name,city,area,check_in,check_out,nights,nightly_usd,total_usd,rating,currency,raw_payload"
                )
                .eq("run_id", run_id)
                .eq("user_id", user_id)
                .order("rank", desc=False)
                .execute()
            )
            next_flight_rows = flight_rows.data or []
            next_hotel_rows = hotel_rows.data or []
        except Exception as exc:  # noqa: BLE001
            print(f"Error backfilling estimated offers: {exc}")

    try:
        flight_offers = []
        for row in next_flight_rows:
            try:
                # Convert numeric types to ensure Pydantic compatibility
                row = dict(row)
                if row.get("stops") is not None:
                    row["stops"] = int(row["stops"])
                if row.get("price_usd") is not None:
                    row["price_usd"] = float(row["price_usd"])
                flight_offers.append(FlightOfferRow(**row))
            except Exception as exc:  # noqa: BLE001
                print(f"Error parsing flight offer row: {row} - {exc}")
                raise

        hotel_offers = []
        for row in next_hotel_rows:
            try:
                # Convert numeric types to ensure Pydantic compatibility
                row = dict(row)
                if row.get("nights") is not None:
                    row["nights"] = int(row["nights"])
                if row.get("nightly_usd") is not None:
                    row["nightly_usd"] = float(row["nightly_usd"])
                if row.get("total_usd") is not None:
                    row["total_usd"] = float(row["total_usd"])
                if row.get("rating") is not None:
                    row["rating"] = float(row["rating"])
                hotel_offers.append(HotelOfferRow(**row))
            except Exception as exc:  # noqa: BLE001
                print(f"Error parsing hotel offer row: {row} - {exc}")
                raise
    except Exception as exc:  # noqa: BLE001
        raise HTTPException(status_code=500, detail=f"Failed to parse offers: {exc}") from exc

    return RunOffersResponse(
        flight_offers=flight_offers,
        hotel_offers=hotel_offers,
        booked=bool(run_row.get("booked", False)),
        booked_at=run_row.get("booked_at"),
        selected_flight_offer_id=run_row.get("selected_flight_offer_id"),
        selected_hotel_offer_id=run_row.get("selected_hotel_offer_id"),
    )


@app.post("/runs/{run_id}/book", response_model=BookRunResponse)
def book_run(
    run_id: str,
    req: BookRunRequest,
    authorization: str | None = Header(default=None),
) -> BookRunResponse:
    user_id = _get_user_id_from_auth_header(authorization)

    try:
        supabase = get_supabase_admin_client()
    except RuntimeError as exc:
        raise HTTPException(status_code=500, detail=str(exc)) from exc

    run_res = (
        supabase.table("agent_runs")
        .select("id,booked,booked_at,metadata")
        .eq("id", run_id)
        .eq("user_id", user_id)
        .maybe_single()
        .execute()
    )
    if not run_res.data:
        raise HTTPException(status_code=404, detail="Run not found")

    run_row = run_res.data
    if run_row.get("booked"):
        raise HTTPException(status_code=409, detail="This trip is already booked")

    metadata = run_row.get("metadata") if isinstance(run_row.get("metadata"), dict) else {}
    run_mode = normalize_run_mode(metadata.get("mode")).value
    require_flight = run_mode in ("flights", "full")
    require_hotel = run_mode in ("stays", "full")

    flight_offer_id = req.flight_offer_id.strip() if isinstance(req.flight_offer_id, str) and req.flight_offer_id.strip() else None
    hotel_offer_id = req.hotel_offer_id.strip() if isinstance(req.hotel_offer_id, str) and req.hotel_offer_id.strip() else None

    if require_flight and not flight_offer_id:
        raise HTTPException(status_code=400, detail="flight_offer_id is required for this booking mode")
    if require_hotel and not hotel_offer_id:
        raise HTTPException(status_code=400, detail="hotel_offer_id is required for this booking mode")

    selected_flight_id: str | None = None
    if require_flight and flight_offer_id:
        flight_res = (
            supabase.table("flight_offers")
            .select("id,run_id,user_id")
            .eq("id", flight_offer_id)
            .eq("run_id", run_id)
            .eq("user_id", user_id)
            .maybe_single()
            .execute()
        )
        if not flight_res.data:
            raise HTTPException(status_code=400, detail="Selected flight offer does not belong to this trip")
        selected_flight_id = flight_offer_id

    selected_hotel_id: str | None = None
    if require_hotel and hotel_offer_id:
        hotel_res = (
            supabase.table("hotel_offers")
            .select("id,run_id,user_id")
            .eq("id", hotel_offer_id)
            .eq("run_id", run_id)
            .eq("user_id", user_id)
            .maybe_single()
            .execute()
        )
        if not hotel_res.data:
            raise HTTPException(status_code=400, detail="Selected hotel offer does not belong to this trip")
        selected_hotel_id = hotel_offer_id

    booked_at = datetime.now(timezone.utc).isoformat()
    update_fields: dict[str, Any] = {
        "booked": True,
        "booked_at": booked_at,
        "selected_flight_offer_id": selected_flight_id,
        "selected_hotel_offer_id": selected_hotel_id,
    }

    if run_mode == "full":
        raw_options = metadata.get("itinerary_options")
        if isinstance(raw_options, list) and raw_options:
            valid_options = [opt for opt in raw_options if isinstance(opt, dict) and opt.get("id")]
            if valid_options:
                chosen_id = metadata.get("selected_itinerary_id")
                chosen_option = next(
                    (opt for opt in valid_options if opt.get("id") == chosen_id),
                    valid_options[0],
                )
                update_fields["metadata"] = _merge_run_metadata(
                    metadata,
                    {
                        "selected_itinerary_id": chosen_option["id"],
                        "booked_itinerary": chosen_option,
                    },
                )

    update_res = (
        supabase.table("agent_runs")
        .update(update_fields)
        .eq("id", run_id)
        .eq("user_id", user_id)
        .eq("booked", False)
        .execute()
    )
    if not update_res.data:
        raise HTTPException(status_code=409, detail="This trip was booked by another request")

    return BookRunResponse(
        run_id=run_id,
        booked=True,
        booked_at=booked_at,
        flight_offer_id=selected_flight_id,
        hotel_offer_id=selected_hotel_id,
    )


@app.post("/runs/{run_id}/cross-sell-prompted", response_model=CrossSellPromptedResponse)
def mark_cross_sell_prompted(
    run_id: str,
    authorization: str | None = Header(default=None),
) -> CrossSellPromptedResponse:
    user_id = _get_user_id_from_auth_header(authorization)

    try:
        supabase = get_supabase_admin_client()
    except RuntimeError as exc:
        raise HTTPException(status_code=500, detail=str(exc)) from exc

    run_res = (
        supabase.table("agent_runs")
        .select("id,user_id,metadata")
        .eq("id", run_id)
        .maybe_single()
        .execute()
    )
    if not run_res.data:
        raise HTTPException(status_code=404, detail="Run not found")

    run_row = run_res.data
    if run_row.get("user_id") != user_id:
        raise HTTPException(status_code=403, detail="You can only update your own runs")

    updated_metadata = _merge_run_metadata(run_row.get("metadata"), {"cross_sell_prompted": True})
    (
        supabase.table("agent_runs")
        .update({"metadata": updated_metadata})
        .eq("id", run_id)
        .eq("user_id", user_id)
        .execute()
    )

    return CrossSellPromptedResponse(run_id=run_id, cross_sell_prompted=True)


@app.post("/runs/{run_id}/itinerary-selection", response_model=ItinerarySelectionResponse)
def select_itinerary_option(
    run_id: str,
    req: ItinerarySelectionRequest,
    authorization: str | None = Header(default=None),
) -> ItinerarySelectionResponse:
    user_id = _get_user_id_from_auth_header(authorization)

    try:
        supabase = get_supabase_admin_client()
    except RuntimeError as exc:
        raise HTTPException(status_code=500, detail=str(exc)) from exc

    run_res = (
        supabase.table("agent_runs")
        .select("id,user_id,booked,metadata")
        .eq("id", run_id)
        .maybe_single()
        .execute()
    )
    if not run_res.data:
        raise HTTPException(status_code=404, detail="Run not found")

    run_row = run_res.data
    if run_row.get("user_id") != user_id:
        raise HTTPException(status_code=403, detail="You do not own this trip")
    if run_row.get("booked"):
        raise HTTPException(status_code=409, detail="This trip is already booked")

    metadata = run_row.get("metadata") if isinstance(run_row.get("metadata"), dict) else {}
    run_mode = normalize_run_mode(metadata.get("mode")).value
    if run_mode != "full":
        raise HTTPException(status_code=400, detail="Itinerary selection is only supported for full-trip runs")

    raw_options = metadata.get("itinerary_options")
    if not isinstance(raw_options, list) or not raw_options:
        raise HTTPException(status_code=400, detail="No itinerary options available for this trip")

    target_id = req.option_id.strip()
    matched = next(
        (opt for opt in raw_options if isinstance(opt, dict) and opt.get("id") == target_id),
        None,
    )
    if matched is None:
        raise HTTPException(status_code=400, detail="Selected itinerary option_id was not found")

    updated_metadata = _merge_run_metadata(metadata, {"selected_itinerary_id": target_id})
    (
        supabase.table("agent_runs")
        .update({"metadata": updated_metadata})
        .eq("id", run_id)
        .eq("user_id", user_id)
        .execute()
    )

    return ItinerarySelectionResponse(
        run_id=run_id,
        selected_itinerary_id=target_id,
    )


@app.post("/runs/{run_id}/itinerary-options/refresh", response_model=RefreshItineraryOptionsResponse)
async def refresh_itinerary_options(
    run_id: str,
    authorization: str | None = Header(default=None),
) -> RefreshItineraryOptionsResponse:
    user_id = _get_user_id_from_auth_header(authorization)
    itinerary_refresh_rate_limiter.check_and_record(user_id)

    try:
        supabase = get_supabase_admin_client()
    except RuntimeError as exc:
        raise HTTPException(status_code=500, detail=str(exc)) from exc

    run_res = (
        supabase.table("agent_runs")
        .select("id,user_id,prompt,booked,metadata")
        .eq("id", run_id)
        .maybe_single()
        .execute()
    )
    if not run_res.data:
        raise HTTPException(status_code=404, detail="Run not found")

    run_row = run_res.data
    if run_row.get("user_id") != user_id:
        raise HTTPException(status_code=403, detail="You do not own this trip")
    if run_row.get("booked"):
        raise HTTPException(status_code=409, detail="This trip is already booked")

    metadata = run_row.get("metadata") if isinstance(run_row.get("metadata"), dict) else {}
    run_mode = normalize_run_mode(metadata.get("mode")).value
    if run_mode != "full":
        raise HTTPException(status_code=400, detail="Itinerary refresh is only supported for full-trip runs")

    initial_count = int(metadata.get("itinerary_refresh_count") or 0)
    current_options = metadata.get("itinerary_options")
    was_degraded = bool(
        metadata.get("itinerary_is_degraded")
        or metadata.get("itinerary_generation_error")
        or (isinstance(current_options, list) and len(current_options) <= 1)
    )
    if not was_degraded and initial_count >= MAX_ITINERARY_REFRESHES:
        raise HTTPException(
            status_code=429,
            detail=f"Maximum {MAX_ITINERARY_REFRESHES} itinerary refreshes reached for this trip.",
        )

    prompt_text = run_row.get("prompt") if isinstance(run_row.get("prompt"), str) else ""
    parsed = parse_prompt_fields(prompt_text)

    destination = parsed.destination or "Anywhere"
    days = parsed.days or 3
    interests: list[str] = []
    budget_usd: int | None = None
    budget_amount: int | None = None
    budget_currency: str | None = None
    daily_budget: int | None = None
    travel_style = "balanced"
    travelers = parsed.travelers or 1

    try:
        events_res = (
            supabase.table("agent_events")
            .select("event_type,payload")
            .eq("run_id", run_id)
            .execute()
        )
        for ev in events_res.data or []:
            ev_type = ev.get("event_type")
            payload = ev.get("payload") if isinstance(ev.get("payload"), dict) else {}
            if ev_type == "profiling_complete":
                if isinstance(payload.get("destination"), str) and payload["destination"].strip():
                    destination = payload["destination"].strip()
                if isinstance(payload.get("days"), (int, float)) and payload["days"] >= 1:
                    days = int(payload["days"])
                if isinstance(payload.get("interests"), list):
                    interests = [str(x).strip() for x in payload["interests"] if isinstance(x, str) and x.strip()]
                if isinstance(payload.get("budget_usd"), (int, float)):
                    budget_usd = int(payload["budget_usd"])
                if isinstance(payload.get("budget_amount"), (int, float)):
                    budget_amount = int(payload["budget_amount"])
                if isinstance(payload.get("budget_currency"), str):
                    budget_currency = payload["budget_currency"]
                if isinstance(payload.get("travelers"), (int, float)) and payload["travelers"] >= 1:
                    travelers = int(payload["travelers"])
                flags = payload.get("intent_flags")
                if isinstance(flags, dict) and isinstance(flags.get("travel_style"), str):
                    travel_style = flags["travel_style"]
            elif ev_type == "planning_complete":
                split = payload.get("budget_split")
                if isinstance(split, dict) and isinstance(split.get("daily_spending"), (int, float)):
                    daily_budget = int(split["daily_spending"])
    except Exception:
        pass

    memory = MemoryStore(supabase=supabase)
    past_preferences = memory.get_user_preferences(user_id=user_id)
    relevant_memories = memory.get_relevant_memories(user_id=user_id, query_text=prompt_text) if prompt_text.strip() else []

    previous_titles_raw = metadata.get("itinerary_previous_titles")
    avoid_titles: list[str] = (
        [str(t).strip() for t in previous_titles_raw if isinstance(t, str) and t.strip()]
        if isinstance(previous_titles_raw, list)
        else []
    )
    avoid_places: list[str] = []
    current_options = metadata.get("itinerary_options")
    if isinstance(current_options, list):
        for opt in current_options:
            if not isinstance(opt, dict):
                continue
            title = opt.get("title")
            if isinstance(title, str) and title.strip() and title.strip() not in avoid_titles:
                avoid_titles.append(title.strip())
            highlights = opt.get("highlights")
            if isinstance(highlights, list):
                for h in highlights[:3]:
                    if isinstance(h, str) and h.strip():
                        avoid_places.append(h.strip())

    try:
        gen_result = await generate_itinerary_options(
            run_id=run_id,
            destination=destination,
            days=days,
            interests=interests,
            budget_usd=budget_usd,
            budget_amount=budget_amount,
            budget_currency=budget_currency,
            daily_budget=daily_budget,
            travel_style=travel_style,
            travelers=travelers,
            past_preferences=past_preferences,
            relevant_memories=relevant_memories,
            avoid_titles=avoid_titles,
            avoid_places=avoid_places,
            allow_fallback=False,
            id_prefix=f"opt-r{initial_count + 1}-{uuid4().hex[:4]}",
        )
    except Exception as exc:  # noqa: BLE001
        raise HTTPException(
            status_code=503,
            detail="Unable to generate fresh itinerary options right now. Please try again.",
        ) from exc

    new_options = gen_result.options
    new_selected_id = new_options[0]["id"]
    seen_titles: list[str] = list(avoid_titles)
    for opt in new_options:
        t = opt.get("title")
        if isinstance(t, str) and t.strip() and t.strip() not in seen_titles:
            seen_titles.append(t.strip())

    lock = _get_refresh_lock(run_id)
    async with lock:
        latest_res = (
            supabase.table("agent_runs")
            .select("id,booked,metadata")
            .eq("id", run_id)
            .eq("user_id", user_id)
            .maybe_single()
            .execute()
        )
        if not latest_res.data:
            raise HTTPException(status_code=404, detail="Run not found")
        if latest_res.data.get("booked"):
            raise HTTPException(status_code=409, detail="This trip is already booked")

        latest_meta = latest_res.data.get("metadata") if isinstance(latest_res.data.get("metadata"), dict) else {}
        latest_count = int(latest_meta.get("itinerary_refresh_count") or 0)
        if latest_count != initial_count:
            raise HTTPException(
                status_code=409,
                detail="Itinerary options were already refreshed by a concurrent request. Please review the latest options.",
            )

        next_count = latest_count if was_degraded else latest_count + 1
        updated_metadata = _merge_run_metadata(
            latest_meta,
            {
                "itinerary_options": new_options,
                "selected_itinerary_id": new_selected_id,
                "itinerary_refresh_count": next_count,
                "itinerary_is_degraded": False,
                "itinerary_previous_titles": seen_titles[-30:],
                "itinerary_generation_error": None,
            },
        )
        (
            supabase.table("agent_runs")
            .update({"metadata": updated_metadata})
            .eq("id", run_id)
            .eq("user_id", user_id)
            .execute()
        )

    return RefreshItineraryOptionsResponse(
        run_id=run_id,
        itinerary_options=new_options,
        selected_itinerary_id=new_selected_id,
        refresh_count=next_count,
        max_refreshes=MAX_ITINERARY_REFRESHES,
        remaining_refreshes=max(0, MAX_ITINERARY_REFRESHES - next_count),
    )


@app.get("/runs")
def list_runs(
    authorization: str | None = Header(default=None),
    limit: int = Query(default=20, ge=1, le=100),
) -> dict[str, Any]:
    user_id = _get_user_id_from_auth_header(authorization)

    try:
        supabase = get_supabase_admin_client()
    except RuntimeError as exc:
        raise HTTPException(status_code=500, detail=str(exc)) from exc

    res = (
        supabase.table("agent_runs")
        .select("id,created_at,prompt,status,orchestrator_persona,metadata")
        .eq("user_id", user_id)
        .order("created_at", desc=True)
        .limit(limit)
        .execute()
    )
    return {"runs": res.data or []}


@app.get("/users/me/preferences")
def get_user_preferences(authorization: str | None = Header(default=None)) -> dict[str, Any]:
    """Fetch user's accumulated travel preferences and preference count."""
    user_id = _get_user_id_from_auth_header(authorization)

    try:
        supabase = get_supabase_admin_client()
    except RuntimeError as exc:
        raise HTTPException(status_code=500, detail=str(exc)) from exc

    trips_count = 0
    try:
        trips_res = supabase.table("agent_runs").select("id").eq("user_id", user_id).eq("booked", True).execute()
        trips_count = len(trips_res.data or [])
    except Exception:
        trips_count = 0

    # Get all unique preferences for this user
    res = (
        supabase.table("user_preferences")
        .select("preference_key,preference_value,updated_at")
        .eq("user_id", user_id)
        .order("updated_at", desc=True)
        .execute()
    )

    preferences: dict[str, str] = {}
    home_city: str | None = None
    passport_country: str | None = None

    if res.data:
        # Group by preference_key, keeping most recent value
        seen_keys: set[str] = set()
        for row in res.data:
            key = row.get("preference_key")
            if not key or key in seen_keys:
                continue
            seen_keys.add(key)
            val = row.get("preference_value", "")
            if key == "home_city":
                home_city = val or None
            elif key == "passport_country":
                passport_country = val or None
            elif key not in NON_TRAVEL_DNA_PREFERENCE_KEYS:
                preferences[key] = val

    return {
        "preferences": preferences,
        "home_city": home_city,
        "passport_country": passport_country,
        "trips_count": trips_count,
    }


@app.put("/users/me/preferences")
def update_user_preferences(
    req: UpdatePreferencesRequest,
    authorization: str | None = Header(default=None),
) -> dict[str, Any]:
    """Save or clear the authenticated user's home_city and/or passport_country preference."""
    user_id = _get_user_id_from_auth_header(authorization)

    try:
        supabase = get_supabase_admin_client()
    except RuntimeError as exc:
        raise HTTPException(status_code=500, detail=str(exc)) from exc

    fields_set = req.model_fields_set
    update_home = "home_city" in fields_set or "passport_country" not in fields_set
    update_passport = "passport_country" in fields_set
    now_iso = datetime.now(timezone.utc).isoformat()
    result: dict[str, Any] = {}

    if update_home:
        if req.home_city:
            supabase.table("user_preferences").upsert(
                {
                    "user_id": user_id,
                    "preference_key": "home_city",
                    "preference_value": req.home_city,
                    "updated_at": now_iso,
                    "metadata": {"source": "profile"},
                },
                on_conflict="user_id,preference_key",
            ).execute()
        else:
            (
                supabase.table("user_preferences")
                .delete()
                .eq("user_id", user_id)
                .eq("preference_key", "home_city")
                .execute()
            )
        result["home_city"] = req.home_city

    if update_passport:
        if req.passport_country:
            supabase.table("user_preferences").upsert(
                {
                    "user_id": user_id,
                    "preference_key": "passport_country",
                    "preference_value": req.passport_country,
                    "updated_at": now_iso,
                    "metadata": {"source": "profile"},
                },
                on_conflict="user_id,preference_key",
            ).execute()
        else:
            (
                supabase.table("user_preferences")
                .delete()
                .eq("user_id", user_id)
                .eq("preference_key", "passport_country")
                .execute()
            )
        result["passport_country"] = req.passport_country

    return result


@app.get("/destinations/guide", response_model=DestinationGuideResponse)
async def get_destination_guide(
    destination: str = Query(..., min_length=1, max_length=120),
    month: str | None = Query(default=None, max_length=32),
    passport: str | None = Query(default=None, max_length=120),
    authorization: str | None = Header(default=None),
) -> DestinationGuideResponse:
    user_id = _get_user_id_from_auth_header(authorization)
    destination_guide_rate_limiter.check_and_record(user_id)

    try:
        clean_dest = sanitize_destination(destination)
        parse_month_or_season(month)
        clean_passport = sanitize_passport_country(passport) if passport else None
    except ValueError as exc:
        raise HTTPException(status_code=422, detail=str(exc)) from exc

    supabase: Any | None = None
    try:
        supabase = get_supabase_admin_client()
    except RuntimeError:
        supabase = None

    if clean_passport is None and supabase is not None:
        try:
            pref_res = (
                supabase.table("user_preferences")
                .select("preference_value")
                .eq("user_id", user_id)
                .eq("preference_key", "passport_country")
                .maybe_single()
                .execute()
            )
            if pref_res.data and isinstance(pref_res.data.get("preference_value"), str):
                raw_saved = pref_res.data["preference_value"].strip()
                if raw_saved:
                    clean_passport = sanitize_passport_country(raw_saved)
        except Exception:
            clean_passport = None

    try:
        return await get_or_generate_destination_guide(
            destination=clean_dest,
            month_or_season=month,
            passport_country=clean_passport,
            supabase=supabase,
        )
    except ValueError as exc:
        raise HTTPException(status_code=422, detail=str(exc)) from exc
    except Exception as exc:  # noqa: BLE001
        raise HTTPException(
            status_code=503,
            detail="Destination guide is temporarily unavailable. Please try again.",
        ) from exc


def _placeholder_embedding_1536(text: str) -> list[float]:
    """Deterministic placeholder embedding.

    This lets you exercise pgvector writes without requiring an embedding model.
    Replace with real embeddings later.
    """

    # Simple LCG-ish hash spread into 1536 floats in [-1, 1].
    seed = 2166136261
    for ch in text.encode("utf-8"):
        seed ^= ch
        seed = (seed * 16777619) & 0xFFFFFFFF

    out: list[float] = []
    x = seed or 1
    for _ in range(1536):
        x = (1103515245 * x + 12345) & 0x7FFFFFFF
        out.append((x / 1073741824.0) - 1.0)
    return out


@app.post("/mock/ingest", response_model=MockIngestResponse)
def mock_ingest(req: MockIngestRequest) -> MockIngestResponse:
    """Ingest MOCK agent payloads into Supabase.

    Creates a new run + appends events for Flight/Hotel/Context agents,
    then stores a pgvector-compatible memory row.
    """

    try:
        supabase = get_supabase_admin_client()
    except RuntimeError as exc:
        raise HTTPException(status_code=500, detail=str(exc)) from exc

    insert_payload: dict[str, Any] = {
        "prompt": req.prompt,
        "status": "running",
        "metadata": {"mock": True, **req.metadata},
    }
    if req.user_id:
        insert_payload["user_id"] = req.user_id

    created = supabase.table("agent_runs").insert(insert_payload).execute()
    if not created.data:
        raise HTTPException(status_code=500, detail="Failed to create run")

    run_id = created.data[0]["id"]

    memory_store = MemoryStore(supabase=supabase)

    def emit(agent_name: str, event_type: str, content: str | None, payload: dict[str, Any]) -> None:
        memory_store.emit(
            run_id=run_id,
            agent_name=agent_name,
            event_type=event_type,
            content=content,
            payload=payload,
        )

    emit("Orchestrator", "run_started", "MOCK ingest started", {"source": "mock_ingest"})
    emit("Flight Agent", "agent_report", "MOCK flight options parsed", req.flight.model_dump())
    emit("Hotel Agent", "agent_report", "MOCK hotel options parsed", req.hotel.model_dump())
    emit("Context Agent", "agent_report", "MOCK context parsed", req.context.model_dump())

    synthesis_payload = {
        "flight": {"picked_option_id": req.flight.options[0].id if req.flight.options else None},
        "hotel": {"picked_option_id": req.hotel.options[0].id if req.hotel.options else None},
        "context": {"attractions": [a.model_dump() for a in req.context.top_attractions[:2]]},
    }
    emit("Orchestrator", "result", "MOCK synthesis (first options selected)", synthesis_payload)

    # Store a memory row (pgvector column) so you can test memory ingestion.
    # If your schema requires user_id, pass it; otherwise omit.
    memory_text = (
        f"{req.prompt}\n\n"
        f"Flights: {len(req.flight.options)} options; Hotels: {len(req.hotel.options)} options; "
        f"Attractions: {len(req.context.top_attractions)}"
    )

    memory_row: dict[str, Any] = {
        "content": memory_text,
        "metadata": {
            "run_id": run_id,
            "source": "mock_ingest",
            "kind": "trip_context",
        },
        "embedding": _placeholder_embedding_1536(memory_text),
    }
    if req.user_id:
        memory_row["user_id"] = req.user_id

    # Best-effort: if your `user_memories` table exists + allows insert.
    try:
        supabase.table("user_memories").insert(memory_row).execute()
    except Exception:
        pass

    supabase.table("agent_runs").update({"status": "completed"}).eq("id", run_id).execute()
    emit("Orchestrator", "run_completed", "MOCK ingest completed", {"source": "mock_ingest"})

    return MockIngestResponse(run_id=run_id)
