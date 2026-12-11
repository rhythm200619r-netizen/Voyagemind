from __future__ import annotations

from typing import Any

import pytest
from fastapi.testclient import TestClient

import app.main as main_module
from app.agents.profiling.prompt_profiler import PromptProfiler
from app.agents.shared.contracts import RunContext, RunMode
from app.main import app
from app.utils.prompt_parser import parse_prompt_fields
from tests.test_booking_modes import _FakeMemoryStore, _FakeSupabase

client = TestClient(app)


def _override_auth(monkeypatch: pytest.MonkeyPatch, user_id: str = "user-cs-1") -> None:
    monkeypatch.setattr(main_module, "_get_user_id_from_auth_header", lambda _auth=None: user_id)


def _seed_run(
    fake_db: _FakeSupabase,
    *,
    run_id: str,
    user_id: str,
    metadata: dict[str, Any],
    booked: bool = True,
) -> None:
    fake_db.tables["agent_runs"].append(
        {
            "id": run_id,
            "user_id": user_id,
            "prompt": "Seeded trip",
            "status": "completed",
            "booked": booked,
            "metadata": metadata,
        }
    )


# ── 1. Prefill Prompt Parsing & profiling_complete Payload ─────────────────


def test_parse_cross_sell_stays_prefill_prompt() -> None:
    prompt = "Find stays in London check-in 2026-12-20 check-out 2026-12-24 for 2 guests"
    parsed = parse_prompt_fields(prompt)
    assert parsed.origin is None
    assert parsed.destination == "London"
    assert parsed.dates == {"depart": "2026-12-20", "return": "2026-12-24"}
    assert parsed.days == 4
    assert parsed.travelers == 2


def test_parse_cross_sell_stays_prefill_singular_guest_and_multiword_city() -> None:
    prompt = "Find stays in New York check-in 2026-12-20 check-out 2026-12-22 for 1 guests"
    parsed = parse_prompt_fields(prompt)
    assert parsed.destination == "New York"
    assert parsed.dates == {"depart": "2026-12-20", "return": "2026-12-22"}
    assert parsed.days == 2
    assert parsed.travelers == 1


@pytest.mark.asyncio
async def test_profiling_complete_payload_contains_constraints_for_flights_and_stays(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    async def empty_llm(*args: Any, **kwargs: Any) -> tuple[dict[str, Any], int, int]:
        return {}, 0, 0

    monkeypatch.setattr("app.agents.profiling.prompt_profiler.async_call_claude", empty_llm)
    profiler = PromptProfiler()

    flights_mem = _FakeMemoryStore()
    await profiler.run(
        run=RunContext(
            run_id="run-prof-flights",
            prompt="Plan a trip from DEL to LON depart 2026-12-20 return 2026-12-24 for 2 travelers",
            mode=RunMode.FLIGHTS,
        ),
        memory_store=flights_mem,  # type: ignore[arg-type]
    )
    flights_evt = [e for e in flights_mem.events if e["event_type"] == "profiling_complete"][0]
    assert flights_evt["payload"]["origin"] == "DEL"
    assert flights_evt["payload"]["destination"] == "LON"
    assert flights_evt["payload"]["dates"] == {"depart": "2026-12-20", "return": "2026-12-24"}
    assert flights_evt["payload"]["travelers"] == 2

    stays_mem = _FakeMemoryStore()
    await profiler.run(
        run=RunContext(
            run_id="run-prof-stays",
            prompt="Find stays in London check-in 2026-12-20 check-out 2026-12-24 for 3 guests",
            mode=RunMode.STAYS,
        ),
        memory_store=stays_mem,  # type: ignore[arg-type]
    )
    stays_evt = [e for e in stays_mem.events if e["event_type"] == "profiling_complete"][0]
    assert stays_evt["payload"]["origin"] is None
    assert stays_evt["payload"]["destination"] == "London"
    assert stays_evt["payload"]["dates"] == {"depart": "2026-12-20", "return": "2026-12-24"}
    assert stays_evt["payload"]["travelers"] == 3


# ── 2. Parent / Linked Metadata & Merge Preservation ───────────────────────


@pytest.mark.parametrize(
    "parent_mode,child_mode",
    [
        ("flights", "stays"),
        ("stays", "flights"),
    ],
)
def test_create_run_links_parent_and_preserves_existing_metadata(
    monkeypatch: pytest.MonkeyPatch,
    parent_mode: str,
    child_mode: str,
) -> None:
    _override_auth(monkeypatch, "user-link")
    fake_db = _FakeSupabase()
    _seed_run(
        fake_db,
        run_id="parent-1",
        user_id="user-link",
        metadata={"mode": parent_mode, "custom_key": "preserve-me"},
    )

    async def noop_orch(**kwargs: Any) -> None:
        return None

    monkeypatch.setattr(main_module, "get_supabase_admin_client", lambda: fake_db)
    monkeypatch.setattr(main_module, "run_orchestration", noop_orch)

    resp = client.post(
        "/runs",
        json={
            "prompt": "Find stays in London check-in 2026-12-20 check-out 2026-12-24 for 2 guests",
            "mode": child_mode,
            "parent_run_id": "parent-1",
        },
    )
    assert resp.status_code == 200
    child_id = resp.json()["run_id"]

    parent_row = fake_db.tables["agent_runs"][0]
    child_row = fake_db.tables["agent_runs"][1]

    assert child_row["metadata"]["mode"] == child_mode
    assert child_row["metadata"]["parent_run_id"] == "parent-1"

    assert parent_row["metadata"]["mode"] == parent_mode
    assert parent_row["metadata"]["custom_key"] == "preserve-me"
    assert parent_row["metadata"]["linked_run_id"] == child_id
    assert parent_row["metadata"]["cross_sell_prompted"] is True


# ── 3. Ownership Validation & Complement Mode Check ────────────────────────


def test_create_run_rejects_parent_owned_by_another_user_with_403(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    _override_auth(monkeypatch, "user-attacker")
    fake_db = _FakeSupabase()
    _seed_run(
        fake_db,
        run_id="parent-other",
        user_id="user-owner",
        metadata={"mode": "flights"},
    )
    monkeypatch.setattr(main_module, "get_supabase_admin_client", lambda: fake_db)

    resp = client.post(
        "/runs",
        json={
            "prompt": "Find stays in London check-in 2026-12-20 check-out 2026-12-24 for 2 guests",
            "mode": "stays",
            "parent_run_id": "parent-other",
        },
    )
    assert resp.status_code == 403
    assert len(fake_db.tables["agent_runs"]) == 1


def test_create_run_rejects_missing_parent_with_404(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    _override_auth(monkeypatch, "user-link")
    fake_db = _FakeSupabase()
    monkeypatch.setattr(main_module, "get_supabase_admin_client", lambda: fake_db)

    resp = client.post(
        "/runs",
        json={
            "prompt": "Find stays in London",
            "mode": "stays",
            "parent_run_id": "nonexistent-parent",
        },
    )
    assert resp.status_code == 404


@pytest.mark.parametrize(
    "parent_mode,child_mode",
    [
        ("flights", "flights"),
        ("stays", "stays"),
        ("full", "stays"),
        ("full", "flights"),
        ("flights", "full"),
        ("stays", "full"),
    ],
)
def test_create_run_rejects_non_complementary_parent_child_modes_with_400(
    monkeypatch: pytest.MonkeyPatch,
    parent_mode: str,
    child_mode: str,
) -> None:
    _override_auth(monkeypatch, "user-link")
    fake_db = _FakeSupabase()
    _seed_run(
        fake_db,
        run_id="parent-mode-check",
        user_id="user-link",
        metadata={"mode": parent_mode},
    )
    monkeypatch.setattr(main_module, "get_supabase_admin_client", lambda: fake_db)

    resp = client.post(
        "/runs",
        json={
            "prompt": "Trip prompt",
            "mode": child_mode,
            "parent_run_id": "parent-mode-check",
        },
    )
    assert resp.status_code == 400
    assert len(fake_db.tables["agent_runs"]) == 1


# ── 4. Idempotency (409 When Parent Already Linked) ────────────────────────


def test_create_run_returns_409_with_existing_linked_run_id(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    _override_auth(monkeypatch, "user-link")
    fake_db = _FakeSupabase()
    _seed_run(
        fake_db,
        run_id="parent-already-linked",
        user_id="user-link",
        metadata={"mode": "flights", "linked_run_id": "existing-stays-99", "cross_sell_prompted": True},
    )
    monkeypatch.setattr(main_module, "get_supabase_admin_client", lambda: fake_db)

    resp = client.post(
        "/runs",
        json={
            "prompt": "Find stays in London check-in 2026-12-20 check-out 2026-12-24 for 2 guests",
            "mode": "stays",
            "parent_run_id": "parent-already-linked",
        },
    )
    assert resp.status_code == 409
    assert resp.json()["linked_run_id"] == "existing-stays-99"
    assert len(fake_db.tables["agent_runs"]) == 1


# ── 5. POST /runs/{id}/cross-sell-prompted Endpoint ────────────────────────


def test_mark_cross_sell_prompted_merges_metadata_and_checks_ownership(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    fake_db = _FakeSupabase()
    _seed_run(
        fake_db,
        run_id="run-cs-1",
        user_id="user-owner",
        metadata={"mode": "flights", "extra": "kept"},
    )
    monkeypatch.setattr(main_module, "get_supabase_admin_client", lambda: fake_db)

    # Unauthenticated -> 401
    unauth_resp = client.post("/runs/run-cs-1/cross-sell-prompted")
    assert unauth_resp.status_code == 401

    # Wrong user -> 403
    _override_auth(monkeypatch, "user-other")
    forbidden_resp = client.post("/runs/run-cs-1/cross-sell-prompted")
    assert forbidden_resp.status_code == 403

    # Missing run -> 404
    missing_resp = client.post("/runs/run-does-not-exist/cross-sell-prompted")
    assert missing_resp.status_code == 404

    # Owner -> 200 and preserves mode + extra keys
    _override_auth(monkeypatch, "user-owner")
    ok_resp = client.post("/runs/run-cs-1/cross-sell-prompted")
    assert ok_resp.status_code == 200
    assert ok_resp.json() == {"run_id": "run-cs-1", "cross_sell_prompted": True}

    stored_metadata = fake_db.tables["agent_runs"][0]["metadata"]
    assert stored_metadata == {
        "mode": "flights",
        "extra": "kept",
        "cross_sell_prompted": True,
    }
