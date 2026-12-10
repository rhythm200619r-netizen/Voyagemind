from __future__ import annotations

from copy import deepcopy
from types import SimpleNamespace
from typing import Any
from uuid import uuid4

import pytest
from fastapi.testclient import TestClient

import app.main as main_module
from app.agents.action import flight_action as flight_action_module
from app.agents.action import hotel_action as hotel_action_module
from app.agents.action import itinerary_action as itinerary_action_module
from app.agents.orchestrator import run_orchestration
from app.agents.planning.trip_planner import TripPlanner
from app.agents.profiling.prompt_profiler import PromptProfiler
from app.agents.shared.contracts import RunContext, RunMode, TripConstraints
from app.main import app


class _FakeTableQuery:
    def __init__(self, db: _FakeSupabase, table_name: str) -> None:
        self._db = db
        self._table_name = table_name
        self._op: str = "select"
        self._payload: Any = None
        self._filters: list[tuple[str, Any]] = []
        self._order_col: str | None = None
        self._order_desc: bool = False
        self._limit: int | None = None
        self._maybe_single: bool = False

    def select(self, _cols: str = "*") -> _FakeTableQuery:
        self._op = "select"
        return self

    def insert(self, rows: dict[str, Any] | list[dict[str, Any]]) -> _FakeTableQuery:
        self._op = "insert"
        self._payload = rows
        return self

    def update(self, patch: dict[str, Any]) -> _FakeTableQuery:
        self._op = "update"
        self._payload = patch
        return self

    def upsert(self, row: dict[str, Any], on_conflict: str | None = None) -> _FakeTableQuery:
        self._op = "upsert"
        self._payload = row
        return self

    def eq(self, col: str, val: Any) -> _FakeTableQuery:
        self._filters.append((col, val))
        return self

    def order(self, col: str, desc: bool = False) -> _FakeTableQuery:
        self._order_col = col
        self._order_desc = desc
        return self

    def limit(self, count: int) -> _FakeTableQuery:
        self._limit = count
        return self

    def maybe_single(self) -> _FakeTableQuery:
        self._maybe_single = True
        return self

    def execute(self) -> SimpleNamespace:
        table = self._db.tables.setdefault(self._table_name, [])

        if self._op == "insert":
            items = self._payload if isinstance(self._payload, list) else [self._payload]
            inserted: list[dict[str, Any]] = []
            for item in items:
                row = deepcopy(item)
                if self._table_name == "agent_events":
                    row.setdefault("id", self._db.next_event_id())
                else:
                    row.setdefault("id", str(uuid4()))
                row.setdefault("created_at", "2026-12-10T12:00:00+00:00")
                table.append(row)
                inserted.append(deepcopy(row))
            return SimpleNamespace(data=inserted)

        if self._op == "upsert":
            row = deepcopy(self._payload)
            row.setdefault("id", str(uuid4()))
            table.append(row)
            return SimpleNamespace(data=[deepcopy(row)])

        matched = [
            row
            for row in table
            if all(row.get(col) == val for col, val in self._filters)
        ]

        if self._op == "update":
            updated: list[dict[str, Any]] = []
            for row in matched:
                row.update(deepcopy(self._payload))
                updated.append(deepcopy(row))
            return SimpleNamespace(data=updated)

        if self._order_col:
            matched = sorted(
                matched,
                key=lambda r: (r.get(self._order_col) is None, r.get(self._order_col)),
                reverse=self._order_desc,
            )

        if self._limit is not None:
            matched = matched[: self._limit]

        if self._maybe_single:
            return SimpleNamespace(data=deepcopy(matched[0]) if matched else None)

        return SimpleNamespace(data=[deepcopy(r) for r in matched])


class _FakeSupabase:
    def __init__(self) -> None:
        self.tables: dict[str, list[dict[str, Any]]] = {
            "agent_runs": [],
            "agent_events": [],
            "flight_offers": [],
            "hotel_offers": [],
            "user_preferences": [],
            "user_memories": [],
        }
        self._event_seq = 0

    def next_event_id(self) -> int:
        self._event_seq += 1
        return self._event_seq

    def table(self, name: str) -> _FakeTableQuery:
        return _FakeTableQuery(self, name)


class _FakeMemoryStore:
    def __init__(self) -> None:
        self.events: list[dict[str, Any]] = []

    def emit(
        self,
        *,
        run_id: str,
        agent_name: str,
        event_type: str,
        content: str | None = None,
        payload: dict[str, Any] | None = None,
        module: Any = None,
    ) -> int:
        self.events.append(
            {
                "run_id": run_id,
                "agent_name": agent_name,
                "event_type": event_type,
                "content": content,
                "payload": payload or {},
            }
        )
        return len(self.events)


client = TestClient(app)


@pytest.fixture(autouse=True)
def _clear_overrides():
    app.dependency_overrides.clear()
    yield
    app.dependency_overrides.clear()


def _override_auth(monkeypatch: pytest.MonkeyPatch, user_id: str = "user-1") -> None:
    monkeypatch.setattr(main_module, "_get_user_id_from_auth_header", lambda _auth=None: user_id)


# ── 1. POST /runs Mode Handling ────────────────────────────────────────────


@pytest.mark.parametrize(
    "body_mode,expected_mode",
    [
        (None, "full"),
        ("flights", "flights"),
        ("stays", "stays"),
        ("full", "full"),
    ],
)
def test_create_run_stores_mode_in_metadata_and_passes_to_orchestrator(
    monkeypatch: pytest.MonkeyPatch,
    body_mode: str | None,
    expected_mode: str,
) -> None:
    _override_auth(monkeypatch, "user-create-1")
    fake_db = _FakeSupabase()
    captured_orchestration: list[dict[str, Any]] = []

    async def fake_run_orchestration(*, supabase: Any, run_id: str, prompt: str, user_id: str | None = None, mode: Any = None) -> None:
        captured_orchestration.append(
            {"run_id": run_id, "prompt": prompt, "user_id": user_id, "mode": mode}
        )

    monkeypatch.setattr(main_module, "get_supabase_admin_client", lambda: fake_db)
    monkeypatch.setattr(main_module, "run_orchestration", fake_run_orchestration)

    payload: dict[str, Any] = {"prompt": "DEL to LON 2026-12-11 to 2026-12-14 under $900"}
    if body_mode is not None:
        payload["mode"] = body_mode

    resp = client.post("/runs", json=payload)
    assert resp.status_code == 200
    run_id = resp.json()["run_id"]

    assert len(fake_db.tables["agent_runs"]) == 1
    stored = fake_db.tables["agent_runs"][0]
    assert stored["id"] == run_id
    assert stored["metadata"]["mode"] == expected_mode
    assert captured_orchestration == [
        {
            "run_id": run_id,
            "prompt": payload["prompt"],
            "user_id": "user-create-1",
            "mode": expected_mode,
        }
    ]


def test_create_run_rejects_invalid_mode_with_422(monkeypatch: pytest.MonkeyPatch) -> None:
    _override_auth(monkeypatch, "user-create-bad")
    resp = client.post("/runs", json={"prompt": "London trip", "mode": "trains"})
    assert resp.status_code == 422


# ── 2. Mode-Based Profiling, Planning & Orchestration ──────────────────────


@pytest.mark.asyncio
async def test_prompt_profiler_sets_mode_and_stays_request_flags(monkeypatch: pytest.MonkeyPatch) -> None:
    async def empty_llm(*args: Any, **kwargs: Any) -> tuple[dict[str, Any], int, int]:
        return {}, 0, 0

    monkeypatch.setattr("app.agents.profiling.prompt_profiler.async_call_claude", empty_llm)

    profiler = PromptProfiler()
    for mode, expected_stays in [
        (RunMode.FLIGHTS, False),
        (RunMode.STAYS, True),
        (RunMode.FULL, False),
    ]:
        constraints = await profiler.run(
            run=RunContext(run_id=f"run-{mode.value}", prompt="Find stays in London under $1000", mode=mode),
            memory_store=_FakeMemoryStore(),  # type: ignore[arg-type]
        )
        assert constraints.intent_flags["mode"] == mode.value
        assert constraints.intent_flags["stays_request"] is expected_stays
        assert constraints.intent_flags["flights_only"] is (mode == RunMode.FLIGHTS)


@pytest.mark.asyncio
async def test_trip_planner_allocates_budget_and_tasks_per_mode(monkeypatch: pytest.MonkeyPatch) -> None:
    async def mock_planner_llm(*args: Any, **kwargs: Any) -> tuple[dict[str, Any], int, int]:
        return (
            {
                "plan_summary": "Balanced plan",
                "budget_allocations": {
                    "flight": 600,
                    "hotel": 500,
                    "daily_spending": 100,
                    "total": 1200,
                },
                "recommended_approach": [],
            },
            10,
            10,
        )

    monkeypatch.setattr("app.agents.planning.trip_planner.async_call_claude", mock_planner_llm)
    planner = TripPlanner()

    constraints_flights = TripConstraints(
        origin="DEL",
        destination="LON",
        days=4,
        budget_usd=1200,
        intent_flags={"mode": "flights", "stays_request": False},
    )
    flights_plan = await planner.run(
        run=RunContext(run_id="r-flights", prompt="DEL to LON", mode=RunMode.FLIGHTS),
        constraints=constraints_flights,
        memory_store=_FakeMemoryStore(),  # type: ignore[arg-type]
    )
    assert flights_plan.budget_split == {"total": 1200, "flight": 1200, "hotel": 0, "daily_spending": 0}
    assert flights_plan.ordering == ["budget_allocation", "flight_strategy"]
    assert flights_plan.expected_artifacts == ["flight_options"]

    constraints_stays = TripConstraints(
        origin=None,
        destination="LON",
        days=4,
        budget_usd=1200,
        intent_flags={"mode": "stays", "stays_request": True},
    )
    stays_plan = await planner.run(
        run=RunContext(run_id="r-stays", prompt="Stays in LON", mode=RunMode.STAYS),
        constraints=constraints_stays,
        memory_store=_FakeMemoryStore(),  # type: ignore[arg-type]
    )
    assert stays_plan.budget_split == {"total": 1200, "flight": 0, "hotel": 1200, "daily_spending": 0}
    assert stays_plan.ordering == ["budget_allocation", "itinerary_generation", "hotel_strategy"]
    assert stays_plan.expected_artifacts == ["itinerary", "hotel_options"]

    constraints_full = TripConstraints(
        origin="DEL",
        destination="LON",
        days=4,
        budget_usd=1200,
        intent_flags={"mode": "full", "stays_request": False},
    )
    full_plan = await planner.run(
        run=RunContext(run_id="r-full", prompt="DEL to LON", mode=RunMode.FULL),
        constraints=constraints_full,
        memory_store=_FakeMemoryStore(),  # type: ignore[arg-type]
    )
    assert full_plan.budget_split == {"flight": 600, "hotel": 500, "daily_spending": 100, "total": 1200}
    assert full_plan.ordering == ["budget_allocation", "itinerary_generation", "flight_strategy", "hotel_strategy"]


@pytest.mark.asyncio
@pytest.mark.parametrize("mode", ["flights", "stays", "full"])
async def test_run_orchestration_executes_only_mode_actions(
    monkeypatch: pytest.MonkeyPatch,
    mode: str,
) -> None:
    fake_db = _FakeSupabase()
    run_id = f"run-{mode}"
    user_id = "user-orch"
    fake_db.tables["agent_runs"].append(
        {
            "id": run_id,
            "user_id": user_id,
            "prompt": "Plan from DEL to LON depart 2026-12-20 return 2026-12-24 under $1000",
            "status": "queued",
            "booked": False,
            "metadata": {"mode": mode},
        }
    )

    async def empty_llm(*args: Any, **kwargs: Any) -> tuple[dict[str, Any], int, int]:
        return {}, 0, 0

    monkeypatch.setattr("app.agents.profiling.prompt_profiler.async_call_claude", empty_llm)
    monkeypatch.setattr("app.agents.planning.trip_planner.async_call_claude", empty_llm)
    monkeypatch.setattr(flight_action_module, "async_call_claude", empty_llm)
    monkeypatch.setattr(hotel_action_module, "async_call_claude", empty_llm)
    monkeypatch.setattr(itinerary_action_module, "async_call_claude", empty_llm)
    monkeypatch.setattr(flight_action_module.settings, "rapidapi_key", "")
    monkeypatch.setattr(hotel_action_module.settings, "rapidapi_key", "")
    monkeypatch.setattr("app.agents.memory.store.time.sleep", lambda _s: None)

    called_actions: list[str] = []
    orig_itinerary = itinerary_action_module.ItineraryAction.run
    orig_flight = flight_action_module.FlightAction.run
    orig_hotel = hotel_action_module.HotelAction.run

    async def spy_itinerary(self: Any, **kwargs: Any) -> Any:
        called_actions.append("itinerary")
        return await orig_itinerary(self, **kwargs)

    async def spy_flight(self: Any, **kwargs: Any) -> Any:
        called_actions.append("flight")
        return await orig_flight(self, **kwargs)

    async def spy_hotel(self: Any, **kwargs: Any) -> Any:
        called_actions.append("hotel")
        return await orig_hotel(self, **kwargs)

    monkeypatch.setattr(itinerary_action_module.ItineraryAction, "run", spy_itinerary)
    monkeypatch.setattr(flight_action_module.FlightAction, "run", spy_flight)
    monkeypatch.setattr(hotel_action_module.HotelAction, "run", spy_hotel)

    await run_orchestration(
        supabase=fake_db,  # type: ignore[arg-type]
        run_id=run_id,
        prompt=fake_db.tables["agent_runs"][0]["prompt"],
        user_id=user_id,
        mode=mode,
    )

    run_row = fake_db.tables["agent_runs"][0]
    assert run_row["status"] == "completed"

    result_events = [e for e in fake_db.tables["agent_events"] if e["event_type"] == "result"]
    assert len(result_events) == 1
    result_payload = result_events[0]["payload"]

    if mode == "flights":
        assert called_actions == ["flight"]
        assert len(fake_db.tables["flight_offers"]) > 0
        assert len(fake_db.tables["hotel_offers"]) == 0
        assert len(result_payload["flight_options"]) > 0
        assert result_payload["hotel_options"] == []
        assert result_payload["itinerary"] == []
    elif mode == "stays":
        assert called_actions == ["itinerary", "hotel"]
        assert len(fake_db.tables["flight_offers"]) == 0
        assert len(fake_db.tables["hotel_offers"]) > 0
        assert result_payload["flight_options"] == []
        assert len(result_payload["hotel_options"]) > 0
        assert len(result_payload["itinerary"]) > 0
    else:
        assert called_actions == ["itinerary", "flight", "hotel"]
        assert len(fake_db.tables["flight_offers"]) > 0
        assert len(fake_db.tables["hotel_offers"]) > 0


# ── 3. Book Validation Per Mode ────────────────────────────────────────────


def _seed_run_with_offers(
    fake_db: _FakeSupabase,
    *,
    run_id: str,
    user_id: str,
    metadata: dict[str, Any] | None,
    with_flight: bool = True,
    with_hotel: bool = True,
) -> tuple[str, str]:
    fake_db.tables["agent_runs"].append(
        {
            "id": run_id,
            "user_id": user_id,
            "prompt": "London trip",
            "status": "completed",
            "booked": False,
            "booked_at": None,
            "selected_flight_offer_id": None,
            "selected_hotel_offer_id": None,
            "metadata": metadata if metadata is not None else {},
        }
    )
    flight_id = f"f-{run_id}"
    hotel_id = f"h-{run_id}"
    if with_flight:
        fake_db.tables["flight_offers"].append(
            {
                "id": flight_id,
                "run_id": run_id,
                "user_id": user_id,
                "provider": "estimated",
                "provider_offer_id": "estimated-flight-flex",
                "rank": 1,
                "raw_payload": {},
            }
        )
    if with_hotel:
        fake_db.tables["hotel_offers"].append(
            {
                "id": hotel_id,
                "run_id": run_id,
                "user_id": user_id,
                "provider": "estimated",
                "provider_offer_id": "estimated-hotel-central",
                "rank": 1,
                "hotel_name": "Central Stay",
                "raw_payload": {},
            }
        )
    return flight_id, hotel_id


def test_book_run_flights_mode_requires_only_flight(monkeypatch: pytest.MonkeyPatch) -> None:
    _override_auth(monkeypatch, "user-book")
    fake_db = _FakeSupabase()
    flight_id, _ = _seed_run_with_offers(
        fake_db,
        run_id="run-book-flights",
        user_id="user-book",
        metadata={"mode": "flights"},
        with_hotel=False,
    )
    monkeypatch.setattr(main_module, "get_supabase_admin_client", lambda: fake_db)

    missing_resp = client.post("/runs/run-book-flights/book", json={})
    assert missing_resp.status_code == 400

    ok_resp = client.post("/runs/run-book-flights/book", json={"flight_offer_id": flight_id})
    assert ok_resp.status_code == 200
    body = ok_resp.json()
    assert body["booked"] is True
    assert body["flight_offer_id"] == flight_id
    assert body["hotel_offer_id"] is None
    assert fake_db.tables["agent_runs"][0]["selected_flight_offer_id"] == flight_id
    assert fake_db.tables["agent_runs"][0]["selected_hotel_offer_id"] is None


def test_book_run_stays_mode_requires_only_hotel(monkeypatch: pytest.MonkeyPatch) -> None:
    _override_auth(monkeypatch, "user-book")
    fake_db = _FakeSupabase()
    _, hotel_id = _seed_run_with_offers(
        fake_db,
        run_id="run-book-stays",
        user_id="user-book",
        metadata={"mode": "stays"},
        with_flight=False,
    )
    monkeypatch.setattr(main_module, "get_supabase_admin_client", lambda: fake_db)

    missing_resp = client.post("/runs/run-book-stays/book", json={})
    assert missing_resp.status_code == 400

    ok_resp = client.post("/runs/run-book-stays/book", json={"hotel_offer_id": hotel_id})
    assert ok_resp.status_code == 200
    body = ok_resp.json()
    assert body["booked"] is True
    assert body["flight_offer_id"] is None
    assert body["hotel_offer_id"] == hotel_id
    assert fake_db.tables["agent_runs"][0]["selected_flight_offer_id"] is None
    assert fake_db.tables["agent_runs"][0]["selected_hotel_offer_id"] == hotel_id


@pytest.mark.parametrize("metadata", [{"mode": "full"}, {}])
def test_book_run_full_and_legacy_require_both_offers(
    monkeypatch: pytest.MonkeyPatch,
    metadata: dict[str, Any],
) -> None:
    _override_auth(monkeypatch, "user-book")
    fake_db = _FakeSupabase()
    flight_id, hotel_id = _seed_run_with_offers(
        fake_db,
        run_id="run-book-full",
        user_id="user-book",
        metadata=metadata,
    )
    monkeypatch.setattr(main_module, "get_supabase_admin_client", lambda: fake_db)

    assert client.post("/runs/run-book-full/book", json={"flight_offer_id": flight_id}).status_code == 400
    assert client.post("/runs/run-book-full/book", json={"hotel_offer_id": hotel_id}).status_code == 400

    ok_resp = client.post(
        "/runs/run-book-full/book",
        json={"flight_offer_id": flight_id, "hotel_offer_id": hotel_id},
    )
    assert ok_resp.status_code == 200
    body = ok_resp.json()
    assert body["booked"] is True
    assert body["flight_offer_id"] == flight_id
    assert body["hotel_offer_id"] == hotel_id


# ── 4. Backfill Per Mode (GET /runs/{id}/offers) ───────────────────────────


@pytest.mark.parametrize(
    "metadata,expect_flights,expect_hotels",
    [
        ({"mode": "flights"}, True, False),
        ({"mode": "stays"}, False, True),
        ({"mode": "full"}, True, True),
        ({}, True, True),
    ],
)
def test_get_run_offers_backfill_respects_mode(
    monkeypatch: pytest.MonkeyPatch,
    metadata: dict[str, Any],
    expect_flights: bool,
    expect_hotels: bool,
) -> None:
    _override_auth(monkeypatch, "user-backfill")
    fake_db = _FakeSupabase()
    run_id = "run-backfill"
    fake_db.tables["agent_runs"].append(
        {
            "id": run_id,
            "user_id": "user-backfill",
            "prompt": "London",
            "status": "completed",
            "booked": False,
            "booked_at": None,
            "selected_flight_offer_id": None,
            "selected_hotel_offer_id": None,
            "metadata": metadata,
        }
    )
    fake_db.tables["agent_events"].append(
        {
            "id": 1,
            "run_id": run_id,
            "agent_name": "Orchestrator",
            "event_type": "result",
            "payload": {"destination": "London", "budget": 1000, "days": 4},
        }
    )
    monkeypatch.setattr(main_module, "get_supabase_admin_client", lambda: fake_db)

    resp = client.get(f"/runs/{run_id}/offers")
    assert resp.status_code == 200
    body = resp.json()

    assert (len(body["flight_offers"]) > 0) is expect_flights
    assert (len(body["hotel_offers"]) > 0) is expect_hotels
    assert (len(fake_db.tables["flight_offers"]) > 0) is expect_flights
    assert (len(fake_db.tables["hotel_offers"]) > 0) is expect_hotels
