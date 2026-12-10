import logging

from app.agents.memory.store import MemoryStore
from app.agents.profiling.base import ProfilingModule
from app.agents.shared.contracts import RunContext, TripConstraints
from app.agents.shared.llm_client import async_call_claude
from app.agents.shared.prompt_templates import PROMPT_PROFILER_SYSTEM
from app.settings import settings
from app.utils.budget_parser import (
    extract_currency_from_text,
    normalize_budget_to_usd,
    parse_budget_from_prompt,
)

logger = logging.getLogger(__name__)


class PromptProfiler(ProfilingModule):
    """Profiles user prompts into normalized trip constraints using Claude + deterministic budget parsing."""

    async def run(
        self,
        *,
        run: RunContext,
        memory_store: MemoryStore,
        past_preferences: dict[str, str] | None = None,
        relevant_memories: list[dict] | None = None,
    ) -> TripConstraints:
        normalized = run.prompt.strip().lower()
        is_stays_request = normalized.startswith("find stays") or normalized.startswith("search stays")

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

        if not parsed_json:
            memory_store.emit(
                run_id=run.run_id,
                agent_name="Prompt Parser",
                event_type="llm_error",
                content="Failed to parse prompt constraints with LLM. Falling back to safe defaults.",
            )
            constraints = TripConstraints(
                origin=None,
                destination=None,
                days=3,
                budget_usd=parsed_budget.amount_usd if parsed_budget else None,
                budget_amount=parsed_budget.amount if parsed_budget else None,
                budget_currency=parsed_budget.currency if parsed_budget else None,
                intent_flags={
                    "stays_request": is_stays_request,
                    "has_budget": parsed_budget is not None,
                    "has_dates": False,
                },
            )
        else:
            origin = parsed_json.get("origin")
            destination = parsed_json.get("destination")
            days = parsed_json.get("days") or 3

            budget_amount: int | None = None
            budget_currency: str | None = None
            budget_usd: int | None = None

            if parsed_budget is not None:
                budget_amount = parsed_budget.amount
                budget_currency = parsed_budget.currency
                budget_usd = parsed_budget.amount_usd
            else:
                raw_budget = parsed_json.get("budget")
                if isinstance(raw_budget, str) and raw_budget.strip():
                    re_parsed = parse_budget_from_prompt(
                        f"budget {raw_budget}",
                        inr_per_usd=settings.fx_inr_per_usd,
                        eur_per_usd=settings.fx_eur_per_usd,
                        gbp_per_usd=settings.fx_gbp_per_usd,
                    )
                    if re_parsed is not None:
                        budget_amount = re_parsed.amount
                        budget_currency = re_parsed.currency
                        budget_usd = re_parsed.amount_usd
                elif isinstance(raw_budget, (int, float)) and not isinstance(raw_budget, bool) and raw_budget > 0:
                    raw_cur = parsed_json.get("currency")
                    resolved_cur = (
                        str(raw_cur).strip().upper()
                        if isinstance(raw_cur, str) and raw_cur.strip()
                        else extract_currency_from_text(run.prompt) or "INR"
                    )
                    budget_amount = int(round(raw_budget))
                    budget_currency = resolved_cur
                    budget_usd = normalize_budget_to_usd(
                        budget_amount,
                        budget_currency,
                        inr_per_usd=settings.fx_inr_per_usd,
                        eur_per_usd=settings.fx_eur_per_usd,
                        gbp_per_usd=settings.fx_gbp_per_usd,
                    )

            interests = parsed_json.get("interests") or []
            raw_dates = parsed_json.get("dates")
            dates: dict[str, str] = {}
            if isinstance(raw_dates, dict):
                depart = raw_dates.get("depart") or raw_dates.get("departure")
                return_date = raw_dates.get("return") or raw_dates.get("return_date")
                if isinstance(depart, str) and depart:
                    dates["depart"] = depart
                if isinstance(return_date, str) and return_date:
                    dates["return"] = return_date

            intent_flags = {
                "stays_request": is_stays_request,
                "has_budget": budget_usd is not None,
                "has_dates": len(dates) > 0,
            }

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
            )

            if "travel_style" in parsed_json:
                constraints.intent_flags["travel_style"] = parsed_json["travel_style"]

        payload = {
            "destination": constraints.destination,
            "days": constraints.days,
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
            content="Extracted trip constraints using Claude",
            payload=payload,
        )

        return constraints
