from __future__ import annotations

from typing import Any

import httpx
import pytest

from app.agents.action.flight_action import _estimated_flights, _resolve_sky_id
from app.agents.shared import rapidapi_retry
from app.agents.shared.provider_cache import _cache


class _FakeResponse:
    def __init__(self, status_code: int, json_data: dict[str, Any] | None = None, headers: dict[str, str] | None = None, text: str = "") -> None:
        self.status_code = status_code
        self._json_data = json_data
        self.headers = headers or {}
        self.text = text
        self.request = httpx.Request("GET", "https://example.test")

    @property
    def is_success(self) -> bool:
        return 200 <= self.status_code < 300

    def json(self) -> dict[str, Any]:
        return self._json_data or {}

    def raise_for_status(self) -> None:
        if not self.is_success:
            raise httpx.HTTPStatusError(f"HTTP {self.status_code}", request=self.request, response=self)  # type: ignore[arg-type]


@pytest.mark.asyncio
async def test_rapidapi_backoff_retries_429_and_honors_retry_after(monkeypatch: pytest.MonkeyPatch) -> None:
    sleeps: list[float] = []
    attempts = 0

    async def fake_sleep(seconds: float) -> None:
        sleeps.append(seconds)

    class _FakeClient:
        async def get(self, url: str, headers: dict[str, str], params: dict[str, Any]):
            nonlocal attempts
            attempts += 1
            if attempts == 1:
                return _FakeResponse(429, headers={"Retry-After": "2"})
            if attempts == 2:
                return _FakeResponse(429)
            return _FakeResponse(200, json_data={"status": True, "data": []})

    monkeypatch.setattr(rapidapi_retry.asyncio, "sleep", fake_sleep)

    resp = await rapidapi_retry.rapidapi_get_with_backoff(
        _FakeClient(),  # type: ignore[arg-type]
        "https://sky-scrapper.p.rapidapi.com/api/v1/flights/searchAirport",
        headers={},
        params={"query": "LON"},
        max_attempts=3,
        base_delay=1.0,
    )
    assert resp.status_code == 200
    assert attempts == 3
    assert sleeps == [2.0, 2.0]


@pytest.mark.asyncio
async def test_resolve_sky_id_supports_city_code_lon() -> None:
    _cache.clear()

    class _FakeClient:
        async def get(self, url: str, headers: dict[str, str], params: dict[str, Any]):
            return _FakeResponse(
                200,
                json_data={
                    "status": True,
                    "data": [
                        {
                            "presentation": {"title": "London", "suggestionTitle": "London (Any)"},
                            "navigation": {
                                "entityId": "27544008",
                                "entityType": "CITY",
                                "relevantFlightParams": {
                                    "skyId": "LOND",
                                    "entityId": "27544008",
                                    "flightPlaceType": "CITY",
                                },
                            },
                        }
                    ],
                },
            )

    sky_id, entity_id = await _resolve_sky_id(_FakeClient(), "LON", {})  # type: ignore[arg-type]
    assert sky_id == "LOND"
    assert entity_id == "27544008"


def test_estimated_flights_preserves_route_and_marks_estimated() -> None:
    options = _estimated_flights(
        origin="DEL",
        destination="LON",
        depart_date="2026-12-11",
        return_date="2026-12-14",
        flight_budget=250,
    )
    assert len(options) == 3
    assert all(opt["route"] == "DEL -> LON" for opt in options)
    assert all(opt["is_estimated"] is True for opt in options)
