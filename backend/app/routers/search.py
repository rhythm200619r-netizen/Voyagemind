from __future__ import annotations

from collections import deque
from datetime import datetime, timezone
import logging
import math
import threading
import time

from fastapi import APIRouter, Depends, HTTPException

from app.agents.action.flight_action import (
    _estimated_flights,
    _fetch_flights,
    _normalize_provider_flight_options,
)
from app.agents.action.hotel_action import (
    _estimated_hotels,
    _fetch_hotels,
    _normalize_provider_hotels,
)
from app.auth import get_user_id_from_auth_header
from app.schemas.search import (
    FlightOffer,
    FlightSearchRequest,
    HotelOffer,
    HotelSearchRequest,
    SearchResponse,
)
from app.settings import settings

logger = logging.getLogger(__name__)

router = APIRouter(prefix="/search", tags=["search"])

RATE_LIMIT_MAX_REQUESTS = 10
RATE_LIMIT_WINDOW_SECONDS = 60.0


class InMemoryRateLimiter:
    def __init__(
        self,
        max_requests: int = RATE_LIMIT_MAX_REQUESTS,
        window_seconds: float = RATE_LIMIT_WINDOW_SECONDS,
    ) -> None:
        self.max_requests = max_requests
        self.window_seconds = window_seconds
        self._buckets: dict[str, deque[float]] = {}
        self._lock = threading.Lock()

    def check_and_record(self, user_id: str) -> None:
        with self._lock:
            now = time.monotonic()
            cutoff = now - self.window_seconds

            bucket = self._buckets.get(user_id)
            if bucket is not None:
                while bucket and bucket[0] <= cutoff:
                    bucket.popleft()
                if not bucket:
                    self._buckets.pop(user_id, None)
                    bucket = None

            if bucket is not None and len(bucket) >= self.max_requests:
                retry_after = max(1, math.ceil(self.window_seconds - (now - bucket[0])))
                raise HTTPException(
                    status_code=429,
                    detail="Rate limit exceeded. Try again later.",
                    headers={"Retry-After": str(retry_after)},
                )

            if bucket is None:
                bucket = deque()
                self._buckets[user_id] = bucket
            bucket.append(now)

            if len(self._buckets) > 256:
                stale_keys = [
                    key for key, b in self._buckets.items() if not b or b[-1] <= cutoff
                ]
                for key in stale_keys:
                    self._buckets.pop(key, None)

    def reset(self) -> None:
        with self._lock:
            self._buckets.clear()


rate_limiter = InMemoryRateLimiter()


@router.post("/flights", response_model=SearchResponse[FlightOffer])
async def search_flights(
    req: FlightSearchRequest,
    user_id: str = Depends(get_user_id_from_auth_header),
) -> SearchResponse[FlightOffer]:
    rate_limiter.check_and_record(user_id)

    depart_date_str = req.depart_date.isoformat()
    return_date_str = req.return_date.isoformat() if req.return_date is not None else None

    try:
        if not settings.rapidapi_key or not settings.rapidapi_key.strip():
            raise ValueError("RAPIDAPI_KEY not configured")
        provider_flights = await _fetch_flights(
            origin=req.origin,
            destination=req.destination,
            depart_date=depart_date_str,
            return_date=return_date_str,
            adults=req.adults,
        )
        if not provider_flights:
            raise ValueError("Empty flight results")
        raw_offers = _normalize_provider_flight_options(
            flights=provider_flights,
            origin=req.origin,
            destination=req.destination,
            depart_date=depart_date_str,
            return_date=return_date_str,
        )
        offers = [FlightOffer.model_validate(item) for item in raw_offers]
        source = "live"
    except Exception as exc:  # noqa: BLE001
        logger.warning("Flight search provider fallback: %s", type(exc).__name__)
        raw_offers = _estimated_flights(
            origin=req.origin,
            destination=req.destination,
            depart_date=depart_date_str,
            return_date=return_date_str,
            flight_budget=None,
        )
        offers = [FlightOffer.model_validate(item) for item in raw_offers]
        source = "estimated"

    return SearchResponse[FlightOffer](
        source=source,
        offers=offers,
        generated_at=datetime.now(timezone.utc),
        query=req,
    )


@router.post("/hotels", response_model=SearchResponse[HotelOffer])
async def search_hotels(
    req: HotelSearchRequest,
    user_id: str = Depends(get_user_id_from_auth_header),
) -> SearchResponse[HotelOffer]:
    rate_limiter.check_and_record(user_id)

    checkin_str = req.check_in.isoformat()
    checkout_str = req.check_out.isoformat()
    nights = (req.check_out - req.check_in).days

    try:
        if not settings.rapidapi_key or not settings.rapidapi_key.strip():
            raise ValueError("RAPIDAPI_KEY not configured")
        provider_hotels, fetched_nights = await _fetch_hotels(
            destination=req.destination,
            checkin_date=checkin_str,
            checkout_date=checkout_str,
            adults=req.adults,
        )
        if not provider_hotels:
            raise ValueError("Empty hotel results")
        raw_offers = _normalize_provider_hotels(
            hotels=provider_hotels,
            destination=req.destination,
            checkin_date=checkin_str,
            checkout_date=checkout_str,
            nights=fetched_nights,
        )
        offers = [HotelOffer.model_validate(item) for item in raw_offers]
        source = "live"
    except Exception as exc:  # noqa: BLE001
        logger.warning("Hotel search provider fallback: %s", type(exc).__name__)
        raw_offers = _estimated_hotels(
            destination=req.destination,
            checkin_date=checkin_str,
            checkout_date=checkout_str,
            nights=nights,
            hotel_budget=None,
        )
        offers = [HotelOffer.model_validate(item) for item in raw_offers]
        source = "estimated"

    return SearchResponse[HotelOffer](
        source=source,
        offers=offers,
        generated_at=datetime.now(timezone.utc),
        query=req,
    )
