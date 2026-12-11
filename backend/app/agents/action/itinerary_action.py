from __future__ import annotations

import logging
from typing import Any

from app.agents.action.base import ActionModule
from app.agents.action.itinerary_options import fallback_itinerary_days, generate_itinerary_options
from app.agents.shared.contracts import ActionArtifact, ExecutionPlan, RunContext, RunMode, WorkingState
from app.agents.shared.llm_client import async_call_claude
from app.agents.shared.prompt_templates import ITINERARY_ACTION_SYSTEM
from app.agents.memory.store import MemoryStore

logger = logging.getLogger(__name__)


def _fallback_itinerary(destination: str, days: int) -> list[dict[str, Any]]:
    return fallback_itinerary_days(destination=destination, days=days)


class ItineraryAction(ActionModule):
    """Executes itinerary generation tasks from planning output using Claude."""

    async def run(self, *, run: RunContext, plan: ExecutionPlan, state: WorkingState, memory_store: MemoryStore) -> list[ActionArtifact]:
        if state.constraints is None:
            return []

        constraints = state.constraints
        artifacts: list[ActionArtifact] = []

        for task_id in plan.ordering:
            if task_id == "itinerary_generation":
                destination = constraints.destination or "Anywhere"
                days = constraints.days or 3
                interests = ", ".join(constraints.interests) if constraints.interests else "None"
                travel_style = constraints.intent_flags.get("travel_style", "balanced")

                budget_split = plan.budget_split or {}
                daily_budget = budget_split.get("daily_spending")

                if run.mode == RunMode.FULL:
                    past_preferences: dict[str, str] = {}
                    relevant_memories: list[dict[str, Any]] = []
                    if run.user_id:
                        past_preferences = memory_store.get_user_preferences(user_id=run.user_id)
                        if run.prompt.strip():
                            relevant_memories = memory_store.get_relevant_memories(
                                user_id=run.user_id,
                                query_text=run.prompt,
                            )

                    gen_result = await generate_itinerary_options(
                        run_id=run.run_id,
                        destination=destination,
                        days=days,
                        interests=list(constraints.interests or []),
                        budget_usd=constraints.budget_usd,
                        budget_amount=constraints.budget_amount,
                        budget_currency=constraints.budget_currency,
                        daily_budget=int(daily_budget) if isinstance(daily_budget, (int, float)) else None,
                        travel_style=str(travel_style),
                        travelers=constraints.travelers,
                        past_preferences=past_preferences,
                        relevant_memories=relevant_memories,
                        allow_fallback=True,
                    )
                    first_option = gen_result.options[0]
                    first_days = first_option["days"]

                    if gen_result.used_fallback:
                        memory_store.emit(
                            run_id=run.run_id,
                            agent_name="Local Itinerary Expert",
                            event_type="llm_error",
                            content=gen_result.error_message or "Fell back to starter itinerary option.",
                        )

                    memory_store.emit(
                        run_id=run.run_id,
                        agent_name="Local Itinerary Expert",
                        event_type="itinerary_drafted",
                        content=f"Generated {len(gen_result.options)} itinerary option(s) for {days} days in {destination}",
                        payload={
                            "itinerary": first_days,
                            "itinerary_options": gen_result.options,
                            "selected_itinerary_id": first_option["id"],
                            "used_fallback": gen_result.used_fallback,
                            "retry_count": gen_result.retry_count,
                            "llm_metrics": {
                                "input_tokens": gen_result.input_tokens,
                                "output_tokens": gen_result.output_tokens,
                            },
                        },
                    )
                    artifacts.append(
                        ActionArtifact(
                            artifact_type="itinerary",
                            producer_agent="Local Itinerary Expert",
                            payload={
                                "itinerary": first_days,
                                "itinerary_options": gen_result.options,
                                "selected_itinerary_id": first_option["id"],
                                "itinerary_previous_titles": [opt["title"] for opt in gen_result.options],
                                "itinerary_generation_error": gen_result.error_message,
                                "used_fallback": gen_result.used_fallback,
                            },
                        )
                    )
                    continue

                user_prompt = f"""
Please generate an itinerary based on these constraints:
- destination: {destination}
- days: {days}
- interests: {interests}
- travel_style: {travel_style}
- daily_budget: {daily_budget if daily_budget is not None else 'Unspecified'}
"""
                try:
                    parsed_json, input_tokens, output_tokens = await async_call_claude(
                        system_prompt=ITINERARY_ACTION_SYSTEM,
                        user_prompt=user_prompt.strip(),
                    )

                    itinerary = []
                    if parsed_json and "itinerary" in parsed_json:
                        raw_itinerary = parsed_json["itinerary"]
                        if isinstance(raw_itinerary, list):
                            for day_plan in raw_itinerary:
                                itinerary.append(day_plan)

                    if not itinerary:
                        raise ValueError("LLM returned empty or invalid itinerary")

                    memory_store.emit(
                        run_id=run.run_id,
                        agent_name="Local Itinerary Expert",
                        event_type="itinerary_drafted",
                        content=f"Itinerary generated for {days} days in {destination}",
                        payload={
                            "itinerary": itinerary,
                            "llm_metrics": {
                                "input_tokens": input_tokens,
                                "output_tokens": output_tokens,
                            }
                        }
                    )
                except Exception as exc:
                    logger.error(f"Failed to generate itinerary: {type(exc).__name__}")
                    memory_store.emit(
                        run_id=run.run_id,
                        agent_name="Local Itinerary Expert",
                        event_type="llm_error",
                        content="Failed to generate itinerary with LLM. Falling back to mock.",
                    )
                    itinerary = _fallback_itinerary(destination=destination, days=days)

                artifacts.append(
                    ActionArtifact(
                        artifact_type="itinerary",
                        producer_agent="Local Itinerary Expert",
                        payload={"itinerary": itinerary},
                    )
                )

        return artifacts
