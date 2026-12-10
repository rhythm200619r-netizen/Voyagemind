from __future__ import annotations

import pytest

from app.agents.profiling.prompt_profiler import PromptProfiler
from app.agents.shared.contracts import RunContext
from app.utils.prompt_parser import parse_prompt_fields


class _FakeMemoryStore:
    def __init__(self) -> None:
        self.events: list[dict] = []

    def emit(
        self,
        *,
        run_id: str,
        agent_name: str,
        event_type: str,
        content: str | None = None,
        payload: dict | None = None,
        module=None,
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


def test_parse_templated_flight_prompt_exact() -> None:
    prompt = (
        "Plan a trip from DEL to LON depart 2026-12-11 return 2026-12-14 "
        "for 1 travelers under $500 focused on Business"
    )
    parsed = parse_prompt_fields(prompt)
    assert parsed.origin == "DEL"
    assert parsed.destination == "LON"
    assert parsed.dates == {"depart": "2026-12-11", "return": "2026-12-14"}
    assert parsed.days == 3
    assert parsed.travelers == 1
    assert parsed.interests == ["Business"]


def test_parse_templated_stays_prompt() -> None:
    prompt = (
        "Find stays in Tokyo check-in 2026-12-11 check-out 2026-12-15 "
        "for 2 guests under $800 with vibes: food, culture"
    )
    parsed = parse_prompt_fields(prompt)
    assert parsed.origin is None
    assert parsed.destination == "Tokyo"
    assert parsed.dates == {"depart": "2026-12-11", "return": "2026-12-15"}
    assert parsed.days == 4
    assert parsed.travelers == 2
    assert parsed.interests == ["food", "culture"]


def test_parse_multiword_cities_and_and_interests() -> None:
    prompt = (
        "Plan a trip from New York to Los Angeles depart 2026-12-01 return 2026-12-05 "
        "for 3 travelers under $2000 focused on food and museums"
    )
    parsed = parse_prompt_fields(prompt)
    assert parsed.origin == "New York"
    assert parsed.destination == "Los Angeles"
    assert parsed.dates == {"depart": "2026-12-01", "return": "2026-12-05"}
    assert parsed.days == 4
    assert parsed.travelers == 3
    assert parsed.interests == ["food", "museums"]


@pytest.mark.asyncio
async def test_prompt_profiler_preserves_deterministic_fields_when_llm_fails(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    async def failing_llm(*args, **kwargs):
        return {}, 0, 0

    monkeypatch.setattr("app.agents.profiling.prompt_profiler.async_call_claude", failing_llm)

    prompt = (
        "Plan a trip from DEL to LON depart 2026-12-11 return 2026-12-14 "
        "for 1 travelers under $500 focused on Business"
    )
    memory = _FakeMemoryStore()
    profiler = PromptProfiler()
    constraints = await profiler.run(
        run=RunContext(run_id="run-1", prompt=prompt),
        memory_store=memory,  # type: ignore[arg-type]
    )

    assert constraints.origin == "DEL"
    assert constraints.destination == "LON"
    assert constraints.dates == {"depart": "2026-12-11", "return": "2026-12-14"}
    assert constraints.days == 3
    assert constraints.travelers == 1
    assert constraints.interests == ["Business"]
    assert constraints.budget_usd == 500
    assert constraints.intent_flags["has_dates"] is True
    assert constraints.intent_flags["has_budget"] is True
    assert [e["event_type"] for e in memory.events] == ["llm_error", "profiling_complete"]


@pytest.mark.asyncio
async def test_prompt_profiler_deterministic_wins_llm_fills_gaps(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    async def partial_llm(*args, **kwargs):
        return (
            {
                "origin": "Mumbai",
                "destination": "Paris",
                "days": 9,
                "dates": {"depart": "2026-01-01", "return": "2026-01-10"},
                "interests": ["nightlife"],
                "travel_style": "efficient",
                "group_size": 4,
            },
            10,
            20,
        )

    monkeypatch.setattr("app.agents.profiling.prompt_profiler.async_call_claude", partial_llm)

    prompt = (
        "Plan a trip from DEL to LON depart 2026-12-11 return 2026-12-14 "
        "for 1 travelers under $500 focused on Business"
    )
    memory = _FakeMemoryStore()
    profiler = PromptProfiler()
    constraints = await profiler.run(
        run=RunContext(run_id="run-2", prompt=prompt),
        memory_store=memory,  # type: ignore[arg-type]
    )

    assert constraints.origin == "DEL"
    assert constraints.destination == "LON"
    assert constraints.dates == {"depart": "2026-12-11", "return": "2026-12-14"}
    assert constraints.days == 3
    assert constraints.travelers == 1
    assert constraints.interests == ["Business"]
    assert constraints.intent_flags["travel_style"] == "efficient"
    assert [e["event_type"] for e in memory.events] == ["profiling_complete"]
