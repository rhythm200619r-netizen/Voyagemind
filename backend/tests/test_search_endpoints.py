from __future__ import annotations

import logging
from datetime import date, datetime, timedelta, timezone
from typing import Any

import httpx
import pytest
from fastapi import HTTPException
from fastapi.testclient import TestClient

import app.auth as auth_module
import app.main as main_module
import app.routers.search as search_router_module
import app.supabase_client as supabase_client_module
from app.auth import get_user_id_from_auth_header
from app.main import _get_user_id_from_auth_header, app

client = TestClient(app)


def _today_utc() -> date:
    return datetime.now(timezone.utc).date()


def _flight_payload(**overrides: Any) -> dict[str, Any]:
    today = _today_utc()
    payload: dict[str, Any] = {
        "origin": "New York",
        "destination": "Tokyo",
        "depart_date": (today + timedelta(days=10)).isoformat(),
        "return_date": (today + timedelta(days=17)).isoformat(),
        "adults": 2,
    }
    payload.update(overrides)
    return payload


def _hotel_payload(**overrides: Any) -> dict[str, Any]:
    today = _today_utc()
    payload: dict[str, Any] = {
        "destination": "Tokyo",
        "check_in": (today + timedelta(days=10)).isoformat(),
        "check_out": (today + timedelta(days=13)).isoformat(),
        "adults": 2,
    }
    payload.update(overrides)
    return payload


def _sample_provider_flights() -> list[dict[str, Any]]:
    return [
        {
            "airline": "ANA",
            "departure": "2027-01-10T09:15:00",
            "arrival": "2027-01-11T13:45:00",
            "duration_minutes": 870,
            "stops": 0,
            "price_usd": 945.5,
        },
        {
            "airline": "United Airlines",
            "departure": "2027-01-10T11:30:00",
            "arrival": "2027-01-11T17:10:00",
            "duration_minutes": 940,
            "stops": 1,
            "price_usd": 810.0,
        },
    ]


def _sample_provider_hotels() -> tuple[list[dict[str, Any]], int]:
    return (
        [
            {
                "name": "Park Hyatt Tokyo",
                "stars": 5,
                "review_score": 9.3,
                "price_per_night_usd": 420.0,
                "address": "Shinjuku, Tokyo",
                "url": "https://www.booking.com/hotel/jp/park-hyatt-tokyo.html",
            },
            {
                "name": "Shibuya Stream Hotel",
                "stars": 4,
                "review_score": 8.7,
                "price_per_night_usd": 215.5,
                "address": "Shibuya, Tokyo",
                "url": "https://www.booking.com/hotel/jp/shibuya-stream.html",
            },
        ],
        3,
    )


def _assert_utc_iso_timestamp(value: str) -> None:
    parsed = datetime.fromisoformat(value.replace("Z", "+00:00"))
    assert parsed.tzinfo is not None
    assert parsed.utcoffset() == timedelta(0)


@pytest.fixture(autouse=True)
def _reset_search_test_state(monkeypatch: pytest.MonkeyPatch):
    app.dependency_overrides.clear()
    search_router_module.rate_limiter.reset()
    monkeypatch.setattr(search_router_module.settings, "rapidapi_key", "test-rapidapi-key")
    yield
    app.dependency_overrides.clear()
    search_router_module.rate_limiter.reset()


def _override_auth(user_id: str = "user-test-1") -> None:
    app.dependency_overrides[get_user_id_from_auth_header] = lambda: user_id


# ── 1. Auth Enforcement & Compatibility ────────────────────────────────────


@pytest.mark.parametrize("path,payload_fn", [("/search/flights", _flight_payload), ("/search/hotels", _hotel_payload)])
@pytest.mark.parametrize(
    "headers",
    [
        {},
        {"Authorization": "Basic dXNlcjpwYXNz"},
        {"Authorization": "Bearer    "},
    ],
)
def test_search_endpoints_require_valid_auth_header(
    path: str,
    payload_fn: Any,
    headers: dict[str, str],
) -> None:
    app.dependency_overrides.clear()
    resp = client.post(path, json=payload_fn(), headers=headers)
    assert resp.status_code == 401


def test_main_reexports_get_user_id_from_auth_header() -> None:
    assert _get_user_id_from_auth_header is get_user_id_from_auth_header
    with pytest.raises(HTTPException) as exc_info:
        _get_user_id_from_auth_header(None)
    assert exc_info.value.status_code == 401

    with pytest.raises(HTTPException) as scheme_exc:
        _get_user_id_from_auth_header("Token abc")
    assert scheme_exc.value.status_code == 401


# ── 2. Live Flights Search ─────────────────────────────────────────────────


def test_search_flights_live_success_and_whitespace_normalization(monkeypatch: pytest.MonkeyPatch) -> None:
    _override_auth("user-flights-1")
    captured_calls: list[dict[str, Any]] = []

    async def fake_fetch_flights(
        *,
        origin: str,
        destination: str,
        depart_date: str,
        return_date: str | None = None,
        adults: int = 1,
    ) -> list[dict[str, Any]]:
        captured_calls.append(
            {
                "origin": origin,
                "destination": destination,
                "depart_date": depart_date,
                "return_date": return_date,
                "adults": adults,
            }
        )
        return _sample_provider_flights()

    monkeypatch.setattr(search_router_module, "_fetch_flights", fake_fetch_flights)

    today = _today_utc()
    depart = (today + timedelta(days=5)).isoformat()
    ret = (today + timedelta(days=9)).isoformat()
    resp = client.post(
        "/search/flights",
        json={
            "origin": "  New   York  ",
            "destination": "  San\tFrancisco  ",
            "depart_date": depart,
            "return_date": ret,
            "adults": 3,
        },
    )

    assert resp.status_code == 200
    body = resp.json()
    assert body["source"] == "live"
    _assert_utc_iso_timestamp(body["generated_at"])

    assert body["query"] == {
        "origin": "New York",
        "destination": "San Francisco",
        "depart_date": depart,
        "return_date": ret,
        "adults": 3,
    }
    assert captured_calls == [
        {
            "origin": "New York",
            "destination": "San Francisco",
            "depart_date": depart,
            "return_date": ret,
            "adults": 3,
        }
    ]

    offers = body["offers"]
    assert len(offers) == 2
    first = offers[0]
    assert first["id"] == "sky-flight-1"
    assert first["carrier"] == "ANA"
    assert first["route"] == "New York -> San Francisco"
    assert first["depart_date"] == depart
    assert first["return_date"] == ret
    assert first["depart_time"] == "09:15"
    assert first["arrive_time"] == "13:45"
    assert first["stops"] == 0
    assert first["price_usd"] == 945.5
    assert first["duration_minutes"] == 870
    assert "note" in first


# ── 3. Live Hotels Search ──────────────────────────────────────────────────


def test_search_hotels_live_success_and_whitespace_normalization(monkeypatch: pytest.MonkeyPatch) -> None:
    _override_auth("user-hotels-1")
    captured_calls: list[dict[str, Any]] = []

    async def fake_fetch_hotels(
        *,
        destination: str,
        checkin_date: str,
        checkout_date: str,
        adults: int = 1,
    ) -> tuple[list[dict[str, Any]], int]:
        captured_calls.append(
            {
                "destination": destination,
                "checkin_date": checkin_date,
                "checkout_date": checkout_date,
                "adults": adults,
            }
        )
        return _sample_provider_hotels()

    monkeypatch.setattr(search_router_module, "_fetch_hotels", fake_fetch_hotels)

    today = _today_utc()
    checkin = (today + timedelta(days=4)).isoformat()
    checkout = (today + timedelta(days=7)).isoformat()
    resp = client.post(
        "/search/hotels",
        json={
            "destination": "  New   York  ",
            "check_in": checkin,
            "check_out": checkout,
            "adults": 2,
        },
    )

    assert resp.status_code == 200
    body = resp.json()
    assert body["source"] == "live"
    _assert_utc_iso_timestamp(body["generated_at"])

    assert body["query"] == {
        "destination": "New York",
        "check_in": checkin,
        "check_out": checkout,
        "adults": 2,
    }
    assert captured_calls == [
        {
            "destination": "New York",
            "checkin_date": checkin,
            "checkout_date": checkout,
            "adults": 2,
        }
    ]

    offers = body["offers"]
    assert len(offers) == 2
    first = offers[0]
    assert first["id"] == "booking-hotel-1"
    assert first["name"] == "Park Hyatt Tokyo"
    assert first["area"] == "Shinjuku, Tokyo"
    assert first["check_in"] == checkin
    assert first["check_out"] == checkout
    assert first["nights"] == 3
    assert first["nightly_usd"] == 420.0
    assert first["total_usd"] == 1260.0
    assert first["rating"] == 9.3
    assert isinstance(first["perks"], list)
    assert first["deep_link"] == "https://www.booking.com/hotel/jp/park-hyatt-tokyo.html"


# ── 4. Fallback Behavior & Secret-Safe Logging ─────────────────────────────


@pytest.mark.parametrize(
    "exc_factory",
    [
        lambda: RuntimeError("upstream failed key=super-secret-api-key-999"),
        lambda: httpx.ConnectError("connect failed key=super-secret-api-key-999"),
    ],
)
def test_flights_provider_exception_falls_back_to_estimated_without_leaking_secrets(
    monkeypatch: pytest.MonkeyPatch,
    caplog: pytest.LogCaptureFixture,
    exc_factory: Any,
) -> None:
    _override_auth("user-fallback-flight")

    async def failing_fetch_flights(**kwargs: Any) -> list[dict[str, Any]]:
        raise exc_factory()

    monkeypatch.setattr(search_router_module, "_fetch_flights", failing_fetch_flights)

    with caplog.at_level(logging.WARNING):
        resp = client.post(
            "/search/flights",
            json=_flight_payload(),
            headers={"Authorization": "Bearer secret-bearer-header-token-777"},
        )

    assert resp.status_code == 200
    body = resp.json()
    assert body["source"] == "estimated"
    assert len(body["offers"]) > 0
    assert all(offer["id"].startswith("estimated-flight-") for offer in body["offers"])

    expected_type = type(exc_factory()).__name__
    assert expected_type in caplog.text
    assert "super-secret-api-key-999" not in caplog.text
    assert "secret-bearer-header-token-777" not in caplog.text


def test_hotels_provider_exception_falls_back_to_estimated_without_leaking_secrets(
    monkeypatch: pytest.MonkeyPatch,
    caplog: pytest.LogCaptureFixture,
) -> None:
    _override_auth("user-fallback-hotel")

    async def failing_fetch_hotels(**kwargs: Any) -> tuple[list[dict[str, Any]], int]:
        raise httpx.ConnectError("timeout token=hotel-secret-token-888")

    monkeypatch.setattr(search_router_module, "_fetch_hotels", failing_fetch_hotels)

    with caplog.at_level(logging.WARNING):
        resp = client.post(
            "/search/hotels",
            json=_hotel_payload(),
            headers={"Authorization": "Bearer secret-hotel-bearer-555"},
        )

    assert resp.status_code == 200
    body = resp.json()
    assert body["source"] == "estimated"
    assert len(body["offers"]) > 0
    assert all(offer["id"].startswith("estimated-hotel-") for offer in body["offers"])
    assert "ConnectError" in caplog.text
    assert "hotel-secret-token-888" not in caplog.text
    assert "secret-hotel-bearer-555" not in caplog.text


def test_malformed_provider_flight_item_validation_error_falls_back_to_estimated(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    _override_auth("user-malformed-flight")

    async def malformed_fetch_flights(**kwargs: Any) -> list[dict[str, Any]]:
        return [
            {
                "airline": "BrokenAir",
                "departure": "2027-01-10T09:15:00",
                "arrival": "2027-01-10T12:15:00",
                "duration_minutes": "not-an-int",
                "stops": "invalid-stops",
                "price_usd": "invalid-price",
            }
        ]

    monkeypatch.setattr(search_router_module, "_fetch_flights", malformed_fetch_flights)

    resp = client.post("/search/flights", json=_flight_payload())
    assert resp.status_code == 200
    body = resp.json()
    assert body["source"] == "estimated"
    assert len(body["offers"]) > 0


def test_malformed_provider_hotel_item_validation_error_falls_back_to_estimated(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    _override_auth("user-malformed-hotel")

    async def malformed_fetch_hotels(**kwargs: Any) -> tuple[list[dict[str, Any]], int]:
        return (
            [
                {
                    "name": "Broken Hotel",
                    "stars": 4,
                    "review_score": "not-a-float",
                    "price_per_night_usd": 150.0,
                    "address": "Downtown",
                    "url": "https://example.com/hotel",
                }
            ],
            3,
        )

    monkeypatch.setattr(search_router_module, "_fetch_hotels", malformed_fetch_hotels)

    resp = client.post("/search/hotels", json=_hotel_payload())
    assert resp.status_code == 200
    body = resp.json()
    assert body["source"] == "estimated"
    assert len(body["offers"]) > 0


@pytest.mark.parametrize("missing_key", ["", "   "])
def test_missing_rapidapi_key_returns_estimated_without_calling_provider(
    monkeypatch: pytest.MonkeyPatch,
    missing_key: str,
) -> None:
    _override_auth("user-no-key")
    monkeypatch.setattr(search_router_module.settings, "rapidapi_key", missing_key)

    async def fail_if_called(**kwargs: Any) -> Any:
        raise AssertionError("Provider fetcher must not be called when RAPIDAPI_KEY is missing")

    monkeypatch.setattr(search_router_module, "_fetch_flights", fail_if_called)
    monkeypatch.setattr(search_router_module, "_fetch_hotels", fail_if_called)

    flights_resp = client.post("/search/flights", json=_flight_payload())
    assert flights_resp.status_code == 200
    assert flights_resp.json()["source"] == "estimated"
    assert len(flights_resp.json()["offers"]) > 0

    hotels_resp = client.post("/search/hotels", json=_hotel_payload())
    assert hotels_resp.status_code == 200
    assert hotels_resp.json()["source"] == "estimated"
    assert len(hotels_resp.json()["offers"]) > 0


def test_empty_provider_results_fall_back_to_estimated(monkeypatch: pytest.MonkeyPatch) -> None:
    _override_auth("user-empty-provider")

    async def empty_flights(**kwargs: Any) -> list[dict[str, Any]]:
        return []

    async def empty_hotels(**kwargs: Any) -> tuple[list[dict[str, Any]], int]:
        return [], 3

    monkeypatch.setattr(search_router_module, "_fetch_flights", empty_flights)
    monkeypatch.setattr(search_router_module, "_fetch_hotels", empty_hotels)

    flights_resp = client.post("/search/flights", json=_flight_payload())
    assert flights_resp.status_code == 200
    assert flights_resp.json()["source"] == "estimated"

    hotels_resp = client.post("/search/hotels", json=_hotel_payload())
    assert hotels_resp.status_code == 200
    assert hotels_resp.json()["source"] == "estimated"


# ── 5. Input & Date Validation (422) and Boundary Valid Cases (200) ────────


@pytest.mark.parametrize(
    "bad_overrides",
    [
        {"depart_date": (_today_utc() - timedelta(days=1)).isoformat(), "return_date": (_today_utc() + timedelta(days=2)).isoformat()},
        {"depart_date": (_today_utc() + timedelta(days=5)).isoformat(), "return_date": (_today_utc() + timedelta(days=4)).isoformat()},
        {"origin": "   "},
        {"origin": "  a  "},
        {"destination": "  x  "},
        {"origin": "x" * 81},
        {"destination": "y" * 81},
        {"adults": 0},
        {"adults": 10},
    ],
)
def test_flight_search_validation_rejects_invalid_inputs_with_422(bad_overrides: dict[str, Any]) -> None:
    _override_auth("user-val-flight")
    resp = client.post("/search/flights", json=_flight_payload(**bad_overrides))
    assert resp.status_code == 422


def test_flight_search_boundary_valid_inputs_return_200(monkeypatch: pytest.MonkeyPatch) -> None:
    _override_auth("user-val-flight-ok")

    async def ok_flights(**kwargs: Any) -> list[dict[str, Any]]:
        return _sample_provider_flights()

    monkeypatch.setattr(search_router_module, "_fetch_flights", ok_flights)
    today_str = _today_utc().isoformat()

    # Same-day return_date == depart_date == today_utc
    same_day_resp = client.post(
        "/search/flights",
        json=_flight_payload(
            origin="  New   York  ",
            destination="x" * 80,
            depart_date=today_str,
            return_date=today_str,
            adults=1,
        ),
    )
    assert same_day_resp.status_code == 200
    assert same_day_resp.json()["query"]["origin"] == "New York"

    # One-way (return_date=None) and adults=9
    one_way_resp = client.post(
        "/search/flights",
        json=_flight_payload(
            depart_date=today_str,
            return_date=None,
            adults=9,
        ),
    )
    assert one_way_resp.status_code == 200
    assert one_way_resp.json()["query"]["return_date"] is None
    assert one_way_resp.json()["query"]["adults"] == 9


@pytest.mark.parametrize(
    "bad_overrides",
    [
        {"check_in": (_today_utc() - timedelta(days=1)).isoformat(), "check_out": (_today_utc() + timedelta(days=1)).isoformat()},
        {"check_in": (_today_utc() + timedelta(days=3)).isoformat(), "check_out": (_today_utc() + timedelta(days=3)).isoformat()},
        {"check_in": (_today_utc() + timedelta(days=5)).isoformat(), "check_out": (_today_utc() + timedelta(days=3)).isoformat()},
        {"check_in": _today_utc().isoformat(), "check_out": (_today_utc() + timedelta(days=31)).isoformat()},
        {"destination": "   "},
        {"destination": "  a  "},
        {"destination": "z" * 81},
        {"adults": 0},
        {"adults": 10},
    ],
)
def test_hotel_search_validation_rejects_invalid_inputs_with_422(bad_overrides: dict[str, Any]) -> None:
    _override_auth("user-val-hotel")
    resp = client.post("/search/hotels", json=_hotel_payload(**bad_overrides))
    assert resp.status_code == 422


@pytest.mark.parametrize("path,payload_fn", [("/search/flights", _flight_payload), ("/search/hotels", _hotel_payload)])
@pytest.mark.parametrize("adults_value", [True, False])
def test_search_endpoints_reject_boolean_adults_with_422(
    path: str,
    payload_fn: Any,
    adults_value: bool,
) -> None:
    _override_auth("user-val-bool-adults")
    resp = client.post(path, json=payload_fn(adults=adults_value))
    assert resp.status_code == 422


def test_hotel_search_30_night_boundary_is_valid_200(monkeypatch: pytest.MonkeyPatch) -> None:
    _override_auth("user-val-hotel-ok")

    async def ok_hotels(**kwargs: Any) -> tuple[list[dict[str, Any]], int]:
        return _sample_provider_hotels()[0], 30

    monkeypatch.setattr(search_router_module, "_fetch_hotels", ok_hotels)
    today = _today_utc()
    resp = client.post(
        "/search/hotels",
        json=_hotel_payload(
            destination="  Kyoto   Central  ",
            check_in=today.isoformat(),
            check_out=(today + timedelta(days=30)).isoformat(),
            adults=1,
        ),
    )
    assert resp.status_code == 200
    body = resp.json()
    assert body["source"] == "live"
    assert body["query"]["destination"] == "Kyoto Central"


# ── 6. Statelessness (No Supabase DB Calls) ────────────────────────────────


def test_search_endpoints_do_not_call_supabase_client_when_authenticated(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    _override_auth("user-stateless")
    supabase_calls = 0

    def fail_supabase() -> Any:
        nonlocal supabase_calls
        supabase_calls += 1
        raise AssertionError("get_supabase_admin_client must not be called during /search/*")

    monkeypatch.setattr(supabase_client_module, "get_supabase_admin_client", fail_supabase)
    monkeypatch.setattr(auth_module, "get_supabase_admin_client", fail_supabase)
    monkeypatch.setattr(main_module, "get_supabase_admin_client", fail_supabase)

    async def ok_flights(**kwargs: Any) -> list[dict[str, Any]]:
        return _sample_provider_flights()

    async def ok_hotels(**kwargs: Any) -> tuple[list[dict[str, Any]], int]:
        return _sample_provider_hotels()

    monkeypatch.setattr(search_router_module, "_fetch_flights", ok_flights)
    monkeypatch.setattr(search_router_module, "_fetch_hotels", ok_hotels)

    assert client.post("/search/flights", json=_flight_payload()).status_code == 200
    assert client.post("/search/hotels", json=_hotel_payload()).status_code == 200

    # Also verify fallback path remains stateless
    monkeypatch.setattr(search_router_module.settings, "rapidapi_key", "")
    assert client.post("/search/flights", json=_flight_payload()).status_code == 200
    assert client.post("/search/hotels", json=_hotel_payload()).status_code == 200
    assert supabase_calls == 0


# ── 7. Per-User In-Memory Rate Limiting (10 req/min -> 429 + Retry-After) ─


def test_rate_limit_shared_across_search_endpoints_and_isolated_per_user(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    provider_calls = 0

    async def ok_flights(**kwargs: Any) -> list[dict[str, Any]]:
        nonlocal provider_calls
        provider_calls += 1
        return _sample_provider_flights()

    async def ok_hotels(**kwargs: Any) -> tuple[list[dict[str, Any]], int]:
        nonlocal provider_calls
        provider_calls += 1
        return _sample_provider_hotels()

    monkeypatch.setattr(search_router_module, "_fetch_flights", ok_flights)
    monkeypatch.setattr(search_router_module, "_fetch_hotels", ok_hotels)

    # Unauthenticated / invalid-input calls must NOT consume quota for user-a
    app.dependency_overrides.clear()
    assert client.post("/search/flights", json=_flight_payload()).status_code == 401
    _override_auth("user-a")
    assert client.post("/search/flights", json=_flight_payload(adults=0)).status_code == 422

    # 10 mixed valid requests for user-a succeed
    for idx in range(10):
        if idx % 2 == 0:
            resp = client.post("/search/flights", json=_flight_payload())
        else:
            resp = client.post("/search/hotels", json=_hotel_payload())
        assert resp.status_code == 200

    calls_before_limit = provider_calls
    assert calls_before_limit == 10

    # 11th request for user-a is rejected with 429 + Retry-After in [1, 60] without calling provider
    blocked = client.post("/search/flights", json=_flight_payload())
    assert blocked.status_code == 429
    assert "Retry-After" in blocked.headers
    retry_after = int(blocked.headers["Retry-After"])
    assert 1 <= retry_after <= 60
    assert provider_calls == calls_before_limit

    # Subsequent /search/hotels request for user-a shares the same limit and also returns 429
    blocked_hotel = client.post("/search/hotels", json=_hotel_payload())
    assert blocked_hotel.status_code == 429
    assert "Retry-After" in blocked_hotel.headers
    hotel_retry_after = int(blocked_hotel.headers["Retry-After"])
    assert 1 <= hotel_retry_after <= 60
    assert provider_calls == calls_before_limit

    # Different user-b is NOT rate-limited
    _override_auth("user-b")
    assert client.post("/search/hotels", json=_hotel_payload()).status_code == 200
    assert client.post("/search/flights", json=_flight_payload()).status_code == 200


# ── 8. Existing App Routes Remain Registered ───────────────────────────────


def _registered_route_paths() -> set[str]:
    paths: set[str] = set()
    for route in app.routes:
        path = getattr(route, "path", None)
        if isinstance(path, str):
            paths.add(path)
    openapi_paths = app.openapi().get("paths", {})
    if isinstance(openapi_paths, dict):
        paths.update(openapi_paths.keys())
    return paths


def test_existing_routes_remain_registered_and_health_ok() -> None:
    registered_paths = _registered_route_paths()
    expected_paths = {
        "/health",
        "/auth/register",
        "/runs",
        "/runs/{run_id}",
        "/runs/{run_id}/offers",
        "/runs/{run_id}/book",
        "/users/me/preferences",
        "/mock/ingest",
        "/search/flights",
        "/search/hotels",
    }
    assert expected_paths.issubset(registered_paths)

    health_resp = client.get("/health")
    assert health_resp.status_code == 200
    assert health_resp.json() == {"status": "ok"}
