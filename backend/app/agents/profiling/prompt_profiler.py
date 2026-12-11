from __future__ import annotations

import logging
from typing import Any

from app.agents.memory.store import MemoryStore
from app.agents.profiling.base import ProfilingModule
from app.agents.shared.contracts import RunContext, RunMode, TripConstraints, normalize_run_mode
from app.agents.shared.llm_client import async_call_claude
from app.agents.shared.prompt_templates import PROMPT_PROFILER_SYSTEM
from app.settings import settings
from app.utils.budget_parser import (
    extract_currency_from_text,
    normalize_budget_to_usd,
    parse_budget_from_prompt,
)
from app.utils.prompt_parser import compute_days_from_dates, parse_prompt_fields, safe_origin_or_none

logger = logging.getLogger(__name__)


def _resolve_budget_from_llm(
    parsed_json: dict[str, Any],
    prompt: str,
) -> tuple[int | None, str | None, int | None]:
    raw_budget = parsed_json.get("budget")
    if isinstance(raw_budget, str) and raw_budget.strip():
        re_parsed = parse_budget_from_prompt(
            f"budget {raw_budget}",
            inr_per_usd=settings.fx_inr_per_usd,
            eur_per_usd=settings.fx_eur_per_usd,
            gbp_per_usd=settings.fx_gbp_per_usd,
        )
        if re_parsed is not None:
            return re_parsed.amount, re_parsed.currency, re_parsed.amount_usd
    elif isinstance(raw_budget, (int, float)) and not isinstance(raw_budget, bool) and raw_budget > 0:
        raw_cur = parsed_json.get("currency")
        resolved_cur = (
            str(raw_cur).strip().upper()
            if isinstance(raw_cur, str) and raw_cur.strip()
            else extract_currency_from_text(prompt) or "INR"
        )
        budget_amount = int(round(raw_budget))
        budget_usd = normalize_budget_to_usd(
            budget_amount,
            resolved_cur,
            inr_per_usd=settings.fx_inr_per_usd,
            eur_per_usd=settings.fx_eur_per_usd,
            gbp_per_usd=settings.fx_gbp_per_usd,
        )
        return budget_amount, resolved_cur, budget_usd
    return None, None, None


class PromptProfiler(ProfilingModule):
    """Profiles user prompts into normalized trip constraints using deterministic parsing + LLM gap filling."""

    async def run(
        self,
        *,
        run: RunContext,
        memory_store: MemoryStore,
        past_preferences: dict[str, str] | None = None,
        relevant_memories: list[dict] | None = None,
    ) -> TripConstraints:
        run_mode = normalize_run_mode(run.mode)
        is_stays_request = run_mode == RunMode.STAYS

        parsed_prompt = parse_prompt_fields(run.prompt)
        parsed_budget = parse_budget_from_prompt(
            run.prompt,
            inr_per_usd=settings.fx_inr_per_usd,
            eur_per_usd=settings.fx_eur_per_usd,
            gbp_per_usd=settings.fx_gbp_per_usd,
        )

        user_prompt = run.prompt
        context_blocks = []
        if past_preferences:
            prefs_str = "\n".join([f"- {k}: {v}" for k, v in past_preferences.items()])
            context_blocks.append(f"--- known preferences from past trips ---\n{prefs_str}")
        if relevant_memories:
            mems_str = "\n".join([f"- {m.get('content', '')}" for m in relevant_memories])
            context_blocks.append(f"--- relevant memories from past trips ---\n{mems_str}")

        if context_blocks:
            user_prompt += "\n\n" + "\n\n".join(context_blocks)

        parsed_json, input_tokens, output_tokens = await async_call_claude(
            system_prompt=PROMPT_PROFILER_SYSTEM,
            user_prompt=user_prompt,
        )

        llm_failed = not parsed_json
        if llm_failed:
            memory_store.emit(
                run_id=run.run_id,
                agent_name="Prompt Parser",
                event_type="llm_error",
                content="Failed to parse prompt constraints with LLM. Falling back to deterministic parser and safe defaults.",
            )
            parsed_json = {}

        structured_origin = safe_origin_or_none(run.metadata.get("origin"))
        structured_dates: dict[str, str] = {}
        raw_s_depart = run.metadata.get("depart_date")
        raw_s_return = run.metadata.get("return_date")
        if isinstance(raw_s_depart, str) and raw_s_depart.strip():
            structured_dates["depart"] = raw_s_depart.strip()
        if isinstance(raw_s_return, str) and raw_s_return.strip():
            structured_dates["return"] = raw_s_return.strip()

        llm_origin = parsed_json.get("origin") if isinstance(parsed_json.get("origin"), str) and parsed_json.get("origin").strip() else None
        llm_destination = parsed_json.get("destination") if isinstance(parsed_json.get("destination"), str) and parsed_json.get("destination").strip() else None

        origin = structured_origin or parsed_prompt.origin or safe_origin_or_none(llm_origin)
        destination = parsed_prompt.destination or llm_destination

        llm_dates: dict[str, str] = {}
        raw_dates = parsed_json.get("dates")
        if isinstance(raw_dates, dict):
            depart = raw_dates.get("depart") or raw_dates.get("departure")
            return_date = raw_dates.get("return") or raw_dates.get("return_date")
            if isinstance(depart, str) and depart:
                llm_dates["depart"] = depart
            if isinstance(return_date, str) and return_date:
                llm_dates["return"] = return_date

        # Structured inputs > deterministic parser > LLM guesses.
        dates = {**llm_dates, **parsed_prompt.dates, **structured_dates}

        computed_days = compute_days_from_dates(dates.get("depart"), dates.get("return"))
        llm_days = parsed_json.get("days")
        llm_days_int = llm_days if isinstance(llm_days, int) and not isinstance(llm_days, bool) and llm_days > 0 else None
        days = parsed_prompt.days or computed_days or llm_days_int or 3

        llm_group_size = parsed_json.get("group_size")
        llm_travelers = (
            llm_group_size
            if isinstance(llm_group_size, int) and not isinstance(llm_group_size, bool) and llm_group_size > 0
            else None
        )
        travelers = parsed_prompt.travelers or llm_travelers or 1

        if parsed_prompt.interests:
            interests = list(parsed_prompt.interests)
        elif isinstance(parsed_json.get("interests"), list):
            interests = [str(item).strip() for item in parsed_json["interests"] if str(item).strip()]
        else:
            interests = []

        if parsed_budget is not None:
            budget_amount = parsed_budget.amount
            budget_currency = parsed_budget.currency
            budget_usd = parsed_budget.amount_usd
        else:
            budget_amount, budget_currency, budget_usd = _resolve_budget_from_llm(parsed_json, run.prompt)

        intent_flags: dict[str, Any] = {
            "mode": run_mode.value,
            "stays_request": is_stays_request,
            "flights_only": run_mode == RunMode.FLIGHTS,
            "has_budget": budget_usd is not None,
            "has_dates": len(dates) > 0,
        }
        if isinstance(parsed_json.get("travel_style"), str) and parsed_json["travel_style"].strip():
            intent_flags["travel_style"] = parsed_json["travel_style"].strip()

        constraints = TripConstraints(
            origin=origin,
            destination=destination,
            days=days,
            budget_usd=budget_usd,
            budget_amount=budget_amount,
            budget_currency=budget_currency,
            interests=interests,
            dates=dates,
            intent_flags=intent_flags,
            travelers=travelers,
        )

        payload = {
            "mode": run_mode.value,
            "origin": constraints.origin,
            "destination": constraints.destination,
            "days": constraints.days,
            "dates": constraints.dates,
            "travelers": constraints.travelers,
            "interests": constraints.interests,
            "budget": constraints.budget_usd,
            "budget_usd": constraints.budget_usd,
            "budget_amount": constraints.budget_amount,
            "budget_currency": constraints.budget_currency,
            "llm_metrics": {
                "input_tokens": input_tokens,
                "output_tokens": output_tokens,
            },
        }

        memory_store.emit(
            run_id=run.run_id,
            agent_name="Prompt Parser",
            event_type="profiling_complete",
            content=(
                "Extracted trip constraints using deterministic parser"
                if llm_failed
                else "Extracted trip constraints"
            ),
            payload=payload,
        )

        return constraints
