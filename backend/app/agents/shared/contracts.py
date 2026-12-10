from __future__ import annotations

from dataclasses import dataclass, field
from datetime import datetime, timezone
from enum import Enum
from typing import Any, Literal, Protocol, TypedDict
from uuid import uuid4


class ModuleName(str, Enum):
    PROFILING = "profiling"
    MEMORY = "memory"
    PLANNING = "planning"
    ACTION = "action"
    ORCHESTRATION = "orchestration"


class RunMode(str, Enum):
    FLIGHTS = "flights"
    STAYS = "stays"
    FULL = "full"


def normalize_run_mode(value: Any) -> RunMode:
    """Normalize a raw run mode value to flights, stays, or full."""
    if isinstance(value, RunMode):
        return value
    if isinstance(value, str):
        normalized = value.strip().lower()
        if normalized == "flights":
            return RunMode.FLIGHTS
        if normalized == "stays":
            return RunMode.STAYS
    return RunMode.FULL


class RunStatus(str, Enum):
    QUEUED = "queued"
    RUNNING = "running"
    COMPLETED = "completed"
    FAILED = "failed"


EventType = Literal[
    "run_started",
    "agent_task",
    "agent_report",
    "agent_decision",
    "result",
    "run_completed",
    "error",
    "profiling_complete",
    "planning_complete",
    "itinerary_drafted",
    "flight_strategy_ready",
    "hotel_strategy_ready",
    "llm_error",
    "memory_retrieved",
]


@dataclass(slots=True)
class RunContext:
    """Minimal per-run metadata shared across all modules."""

    run_id: str
    prompt: str
    user_id: str | None = None
    mode: RunMode = RunMode.FULL
    status: RunStatus = RunStatus.QUEUED
    metadata: dict[str, Any] = field(default_factory=dict)
    started_at_utc: datetime = field(default_factory=lambda: datetime.now(timezone.utc))
    updated_at_utc: datetime = field(default_factory=lambda: datetime.now(timezone.utc))


@dataclass(slots=True)
class TripConstraints:
    """Normalized prompt constraints extracted by the Profiling module."""

    origin: str | None
    destination: str | None
    days: int
    budget_usd: int | None
    budget_amount: int | None = None
    budget_currency: str | None = None
    interests: list[str] = field(default_factory=list)
    dates: dict[str, str] = field(default_factory=dict)
    intent_flags: dict[str, Any] = field(default_factory=dict)
    travelers: int = 1


@dataclass(slots=True)
class PlanTask:
    """A single planning task with explicit dependencies and IO contracts."""

    task_id: str
    module: ModuleName
    agent_name: str
    task_type: str
    depends_on: list[str] = field(default_factory=list)
    input_keys: list[str] = field(default_factory=list)
    output_keys: list[str] = field(default_factory=list)


@dataclass(slots=True)
class ExecutionPlan:
    """Planning output consumed by Action and Memory modules."""

    plan_id: str
    tasks: list[PlanTask] = field(default_factory=list)
    ordering: list[str] = field(default_factory=list)
    budget_split: dict[str, int] | None = None
    expected_artifacts: list[str] = field(default_factory=list)
    plan_summary: str | None = None

    @staticmethod
    def new() -> "ExecutionPlan":
        return ExecutionPlan(plan_id=str(uuid4()))


@dataclass(slots=True)
class ActionArtifact:
    """Typed output envelope from action handlers."""

    artifact_type: str
    producer_agent: str
    payload: dict[str, Any]
    confidence: float | None = None
    warnings: list[str] = field(default_factory=list)


@dataclass(slots=True)
class WorkingState:
    """Short-term run state; reconstructable from event history."""

    constraints: TripConstraints | None = None
    execution_plan: ExecutionPlan | None = None
    artifacts: dict[str, ActionArtifact] = field(default_factory=dict)
    final_result: dict[str, Any] | None = None
    errors: list[str] = field(default_factory=list)
    last_event_id: int | None = None

class FlightOption(TypedDict):
    airline: str
    departure: str
    arrival: str
    duration_minutes: int
    stops: int
    price_usd: float


class HotelOption(TypedDict):
    name: str
    stars: int
    review_score: float
    price_per_night_usd: float
    address: str
    url: str



@dataclass(slots=True)
class OrchestrationResult:
    """Terminal orchestration result contract."""

    run_id: str
    status: Literal["completed", "failed"]
    result_payload: dict[str, Any] | None = None
    failure_reason: str | None = None



