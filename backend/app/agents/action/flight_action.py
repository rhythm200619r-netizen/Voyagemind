from __future__ import annotations

import asyncio
import json
import logging
import re
from typing import Any

import httpx

from app.agents.action.base import ActionModule
from app.agents.shared.contracts import ActionArtifact, ExecutionPlan, FlightOption, RunContext, WorkingState
from app.agents.shared.llm_client import async_call_claude
from app.agents.shared.prompt_templates import FLIGHT_ACTION_SYSTEM
from app.agents.shared.provider_cache import FLIGHT_SEARCH_TTL, LOOKUP_TTL, cached
from app.agents.shared.rapidapi_retry import rapidapi_get_with_backoff
from app.agents.memory.store import MemoryStore
from app.settings import settings
from app.utils.prompt_parser import safe_origin_or_none

logger = logging.getLogger(__name__)

# ── Sky Scrapper (RapidAPI) constants ─────────────────────────────────────
_SKY_HOST = "sky-scrapper.p.rapidapi.com"
_SKY_AIRPORT_URL = f"https://{_SKY_HOST}/api/v1/flights/searchAirport"
_SKY_FLIGHTS_URL = f"https://{_SKY_HOST}/api/v2/flights/searchFlights"
_SKY_INCOMPLETE_URL = f"https://{_SKY_HOST}/api/v2/flights/searchIncomplete"
_SKY_TIMEOUT = 20.0
_SKY_MAX_INCOMPLETE_POLLS = 4


def _estimated_flights(
    *,
    origin: str,
    destination: str,
    depart_date: str,
    return_date: str | None,
    flight_budget: int | None,
) -> list[dict[str, Any]]:
    base_price = max(int((flight_budget or 650) * 0.82), 240)
    route = f"{origin} -> {destination}"
    return [
        {
            "id": "estimated-flight-flex",
            "carrier": "Flexible fare search",
            "route": route,
            "depart_date": depart_date or None,
            "return_date": return_date or None,
            "depart_time": "08:35",
            "arrive_time": "14:10",
            "stops": 1,
            "price_usd": base_price,
            "note": "Best balance of price and arrival timing.",
            "is_estimated": True,
        },
        {
            "id": "estimated-flight-direct",
            "carrier": "Direct-first option",
            "route": route,
            "depart_date": depart_date or None,
            "return_date": return_date or None,
            "depart_time": "11:20",
            "arrive_time": "16:05",
            "stops": 0,
            "price_usd": int(base_price * 1.18),
            "note": "Less airport time if the fare stays within budget.",
            "is_estimated": True,
        },
        {
            "id": "estimated-flight-value",
            "carrier": "Value connection",
            "route": route,
            "depart_date": depart_date or None,
            "return_date": return_date or None,
            "depart_time": "21:45",
            "arrive_time": "09:30",
            "stops": 1,
            "price_usd": int(base_price * 0.9),
            "note": "Cheapest estimate, with a longer transfer window.",
            "is_estimated": True,
        },
    ]


def _normalize_provider_flight_options(
    *,
    flights: list[FlightOption],
    origin: str,
    destination: str,
    depart_date: str,
    return_date: str | None,
) -> list[dict[str, Any]]:
    normalized: list[dict[str, Any]] = []
    for index, flight in enumerate(flights, start=1):
        departure = str(flight.get("departure") or "")
        arrival = str(flight.get("arrival") or "")
        normalized.append(
            {
                "id": f"sky-flight-{index}",
                "carrier": str(flight.get("airline") or "Flight option"),
                "route": f"{origin} -> {destination}",
                "depart_date": depart_date or None,
                "return_date": return_date or None,
                "depart_time": departure[11:16] if len(departure) >= 16 else None,
                "arrive_time": arrival[11:16] if len(arrival) >= 16 else None,
                "stops": flight.get("stops"),
                "price_usd": flight.get("price_usd"),
                "duration_minutes": flight.get("duration_minutes"),
            }
        )
    return normalized


_CITY_CODE_LABEL_RE = re.compile(r"^(?P<city>.+?)\s*\((?P<code>[A-Za-z]{3})\)$")


async def _resolve_sky_id(client: httpx.AsyncClient, city: str, headers: dict[str, str]) -> tuple[str, str]:
    """Resolve a city name or airport/city code to Skyscanner skyId + entityId via searchAirport."""
    async def resolve() -> tuple[str, str]:
        candidates = [city]
        label_match = _CITY_CODE_LABEL_RE.match(city.strip())
        if label_match:
            candidates = [label_match.group("code").upper(), label_match.group("city").strip(), city]

        for query in candidates:
            resp = await rapidapi_get_with_backoff(
                client,
                _SKY_AIRPORT_URL,
                headers=headers,
                params={"query": query, "locale": "en-US"},
            )
            data = resp.json().get("data")
            if not isinstance(data, list) or not data:
                continue

            for airport in data:
                if not isinstance(airport, dict):
                    continue
                navigation = airport.get("navigation")
                relevant_params = navigation.get("relevantFlightParams") if isinstance(navigation, dict) else None
                identifiers = relevant_params if isinstance(relevant_params, dict) else airport
                sky_id = identifiers.get("skyId")
                entity_id = identifiers.get("entityId")
                if isinstance(sky_id, str) and sky_id and isinstance(entity_id, str) and entity_id:
                    return sky_id, entity_id

        raise ValueError(f"Airport results for '{city}' did not contain flight identifiers")

    return await cached(("sky_id", city.strip().lower()), LOOKUP_TTL, resolve)


async def _fetch_flights_uncached(
    *,
    origin: str,
    destination: str,
    depart_date: str,
    return_date: str | None = None,
    adults: int = 1,
) -> list[FlightOption]:
    """Call Sky Scrapper APIs to get real Skyscanner flight data.

    Returns a list of up to 5 FlightOption dicts.
    Raises on any network / parsing error so the caller can fall back.
    """
    headers = {
        "X-RapidAPI-Key": settings.rapidapi_key,
        "X-RapidAPI-Host": _SKY_HOST,
    }

    async with httpx.AsyncClient(timeout=_SKY_TIMEOUT) as client:
        # Step 1 — resolve both cities/codes to skyId / entityId with a short gap to avoid burst 429s
        origin_sky_id, origin_entity_id = await _resolve_sky_id(client, origin, headers)
        await asyncio.sleep(0.75)
        dest_sky_id, dest_entity_id = await _resolve_sky_id(client, destination, headers)

        # Step 2 — search flights
        params = {
            "originSkyId": origin_sky_id,
            "destinationSkyId": dest_sky_id,
            "originEntityId": origin_entity_id,
            "destinationEntityId": dest_entity_id,
            "date": depart_date,
            "adults": str(adults),
            "currency": "USD",
            "countryCode": "US",
            "market": "en-US",
        }
        if return_date:
            params["returnDate"] = return_date

        resp = await rapidapi_get_with_backoff(
            client,
            _SKY_FLIGHTS_URL,
            headers=headers,
            params=params,
        )
        body = resp.json()
        if not isinstance(body, dict):
            raise ValueError("Sky Scrapper returned an invalid flight-search response")

        data = body.get("data")
        if not isinstance(data, dict):
            raise ValueError("Sky Scrapper returned an invalid flight-search response")

        itineraries_by_id: dict[str, dict[str, Any]] = {}
        context = data.get("context")
        for poll_count in range(_SKY_MAX_INCOMPLETE_POLLS + 1):
            itineraries = data.get("itineraries")
            if isinstance(itineraries, list):
                for itinerary in itineraries:
                    if isinstance(itinerary, dict):
                        identifier = itinerary.get("id")
                        key = str(identifier) if identifier is not None else json.dumps(itinerary, sort_keys=True)
                        itineraries_by_id[key] = itinerary

            if not isinstance(context, dict) or context.get("status") != "incomplete":
                break

            session_id = context.get("sessionId")
            if not isinstance(session_id, str) or not session_id:
                logger.warning("Sky Scrapper marked flight results incomplete without a session ID")
                break
            if poll_count == _SKY_MAX_INCOMPLETE_POLLS:
                logger.warning("Sky Scrapper flight search remained incomplete after %d polls", poll_count)
                break

            await asyncio.sleep(1.0)
            try:
                incomplete_resp = await rapidapi_get_with_backoff(
                    client,
                    _SKY_INCOMPLETE_URL,
                    headers=headers,
                    params={
                        "sessionId": session_id,
                        "currency": "USD",
                        "countryCode": "US",
                        "market": "en-US",
                    },
                )
                next_body = incomplete_resp.json()
            except (httpx.HTTPError, ValueError) as exc:
                logger.warning("Sky Scrapper incomplete-search poll failed; keeping available results: %s", exc)
                break

            if not isinstance(next_body, dict):
                logger.warning("Sky Scrapper returned an invalid incomplete-search response; keeping available results")
                break

            next_data = next_body.get("data")
            if not isinstance(next_data, dict):
                logger.warning("Sky Scrapper returned an invalid incomplete-search response; keeping available results")
                break
            data = next_data
            context = data.get("context")

    # Step 3 — parse top 5 itineraries
    flights: list[FlightOption] = []
    for item in list(itineraries_by_id.values())[:5]:
        try:
            leg = item["legs"][0]
            flights.append(
                FlightOption(
                    airline=leg["carriers"]["marketing"][0]["name"],
                    departure=leg["departure"],
                    arrival=leg["arrival"],
                    duration_minutes=leg["durationInMinutes"],
                    stops=leg["stopCount"],
                    price_usd=item["price"]["raw"],
                )
            )
        except (KeyError, IndexError, TypeError) as parse_err:
            logger.warning("Skipping unparseable itinerary: %s", parse_err)

    return flights


async def _fetch_flights(
    *,
    origin: str,
    destination: str,
    depart_date: str,
    return_date: str | None = None,
    adults: int = 1,
) -> list[FlightOption]:
    return await cached(
        (
            "flights",
            origin.strip().lower(),
            destination.strip().lower(),
            depart_date,
            return_date or "",
            adults,
        ),
        FLIGHT_SEARCH_TTL,
        lambda: _fetch_flights_uncached(
            origin=origin,
            destination=destination,
            depart_date=depart_date,
            return_date=return_date,
            adults=adults,
        ),
    )


class FlightAction(ActionModule):
    """Executes flight strategy tasks using real Sky Scrapper data + Claude narration."""

    async def run(self, *, run: RunContext, plan: ExecutionPlan, state: WorkingState, memory_store: MemoryStore) -> list[ActionArtifact]:
        if state.constraints is None:
            return []

        constraints = state.constraints
        budget_split = plan.budget_split or {}
        flight_budget = budget_split.get("flight") if isinstance(budget_split, dict) else None

        artifacts: list[ActionArtifact] = []

        for task_id in plan.ordering:
            if task_id == "flight_strategy":
                destination = constraints.destination or "Anywhere"
                sanitized_origin = safe_origin_or_none(constraints.origin)
                origin = sanitized_origin or "Origin not specified"
                dates = constraints.dates if constraints.dates else {}
                depart_date = dates.get("depart", "")
                return_date = dates.get("return")
                travel_style = constraints.intent_flags.get("travel_style", "balanced")

                # ── Try real Sky Scrapper data ────────────────────────
                flights: list[dict[str, Any]] = []
                source = "sky_scrapper"
                fallback_reason: str | None = None

                try:
                    if not settings.rapidapi_key:
                        raise ValueError("RAPIDAPI_KEY not configured")

                    if not depart_date:
                        raise ValueError("No departure date available for flight search")
                    if not sanitized_origin:
                        raise ValueError("No departure city or airport available for flight search")
                    if not constraints.destination:
                        raise ValueError("No destination available for flight search")

                    provider_flights = await _fetch_flights(
                        origin=origin,
                        destination=destination,
                        depart_date=depart_date,
                        return_date=return_date,
                        adults=constraints.travelers,
                    )
                    if not provider_flights:
                        raise ValueError("Sky Scrapper returned no itineraries")

                    flights = _normalize_provider_flight_options(
                        flights=provider_flights,
                        origin=origin,
                        destination=destination,
                        depart_date=depart_date,
                        return_date=return_date,
                    )
                    logger.info("Sky Scrapper returned %d flights for %s -> %s", len(flights), origin, destination)

                except Exception as exc:
                    logger.warning("Sky Scrapper unavailable, using estimated flight options: %s", exc)
                    fallback_reason = str(exc)
                    flights = _estimated_flights(
                        origin=origin,
                        destination=destination,
                        depart_date=depart_date,
                        return_date=dates.get("return"),
                        flight_budget=flight_budget if isinstance(flight_budget, int) else None,
                    )
                    source = "estimated"

                # ── Build LLM narration prompt ────────────────────────
                if source == "sky_scrapper":
                    prompt_addition = f"""
Here are real flight options from Skyscanner for this trip:
{json.dumps(flights, indent=2)}

Based on these real options and the flight budget of ${flight_budget} USD,
recommend the best 1-2 flights and briefly explain why.
Keep the response under 80 words.
"""
                else:
                    prompt_addition = f"""
Live flight data is unavailable ({fallback_reason}). These are estimated placeholders,
not provider quotes. Explain that prices must be verified before booking.
Estimated options:
{json.dumps(flights, indent=2)}
"""

                user_prompt = f"""
Please generate a flight strategy based on these constraints:
- destination: {destination}
- origin: {origin}
- dates: {dates}
- budget_allocation: {flight_budget if flight_budget is not None else 'Unspecified'}
- travel_style: {travel_style}

{prompt_addition}
"""
                try:
                    parsed_json, input_tokens, output_tokens = await async_call_claude(
                        system_prompt=FLIGHT_ACTION_SYSTEM,
                        user_prompt=user_prompt.strip(),
                    )

                    if not parsed_json:
                        raise ValueError("LLM returned empty flight strategy")

                    narration = parsed_json

                except Exception as exc:
                    logger.error("Failed to generate flight narration: %s", exc)
                    narration = {
                        "booking_strategy": "Book as early as possible.",
                        "best_time_to_book": "6-8 weeks in advance.",
                        "layover_advice": "Direct flights preferred when in budget.",
                        "airline_suggestions": ["Check Google Flights for best rates"],
                    }
                    input_tokens, output_tokens = 0, 0

                # ── Emit event + return artifact ──────────────────────
                payload: dict[str, Any] = {
                    "flight_options": flights,
                    "flights": flights,
                    "narration": narration,
                    "source": source,
                    "fallback_reason": fallback_reason,
                    "llm_metrics": {
                        "input_tokens": input_tokens,
                        "output_tokens": output_tokens,
                    },
                }

                memory_store.emit(
                    run_id=run.run_id,
                    agent_name="Flight Negotiator",
                    event_type="flight_strategy_ready",
                    content=f"Flight strategy ready for {destination}",
                    payload=payload,
                )

                artifacts.append(
                    ActionArtifact(
                        artifact_type="flights",
                        producer_agent="Flight Negotiator",
                        payload=payload,
                    )
                )

        return artifacts
