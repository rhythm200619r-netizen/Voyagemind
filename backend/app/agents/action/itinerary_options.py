from __future__ import annotations

from dataclasses import dataclass
import json
import logging
from typing import Any
from uuid import uuid4

from pydantic import BaseModel, Field, ValidationError, field_validator, model_validator

from app.agents.memory.store import NON_TRAVEL_DNA_PREFERENCE_KEYS
from app.agents.shared.llm_client import async_call_claude, get_last_llm_provider
from app.agents.shared.prompt_templates import ITINERARY_ACTION_SYSTEM, ITINERARY_OPTIONS_SYSTEM

logger = logging.getLogger(__name__)


def compute_itinerary_max_tokens(days: int) -> int:
    """Scale output token budget with trip duration (6144..8192)."""
    safe_days = max(1, days)
    return max(6144, min(8192, 3000 + safe_days * 800))


def _clean_text(value: Any, *, max_len: int = 400) -> str:
    if not isinstance(value, str):
        return ""
    cleaned = " ".join(value.strip().split())
    return cleaned[:max_len]


class ItineraryDayModel(BaseModel):
    day: int = Field(..., ge=1)
    theme: str = Field(..., min_length=1)
    morning: str = Field(..., min_length=1)
    afternoon: str = Field(..., min_length=1)
    evening: str = Field(..., min_length=1)
    food_recommendations: list[str] = Field(default_factory=list)
    practical_tips: str = Field(..., min_length=1)
    daily_budget: int = Field(..., ge=0)

    @field_validator("theme", "morning", "afternoon", "evening", "practical_tips", mode="before")
    @classmethod
    def _strip_non_empty(cls, value: Any) -> str:
        if not isinstance(value, str):
            raise ValueError("must be a string")
        cleaned = " ".join(value.strip().split())
        if not cleaned:
            raise ValueError("must not be empty")
        return cleaned

    @field_validator("food_recommendations", mode="before")
    @classmethod
    def _normalize_foods(cls, value: Any) -> list[str]:
        if not isinstance(value, list):
            return []
        out: list[str] = []
        for item in value:
            if isinstance(item, str) and item.strip():
                out.append(" ".join(item.strip().split()))
        return out

    @field_validator("daily_budget", mode="before")
    @classmethod
    def _coerce_budget(cls, value: Any) -> int:
        if isinstance(value, bool):
            raise ValueError("invalid daily_budget")
        if isinstance(value, (int, float)):
            return max(0, int(round(value)))
        if isinstance(value, str) and value.strip():
            return max(0, int(round(float(value.strip()))))
        raise ValueError("daily_budget is required")


class ItineraryOptionModel(BaseModel):
    id: str = Field(..., min_length=1)
    title: str = Field(..., min_length=1)
    pace: str = Field(..., min_length=1)
    theme: str = Field(..., min_length=1)
    summary: str = Field(..., min_length=1)
    highlights: list[str] = Field(..., min_length=1)
    days: list[ItineraryDayModel] = Field(..., min_length=1)
    estimated_daily_cost: int = Field(..., ge=0)

    @field_validator("id", "title", "pace", "theme", "summary", mode="before")
    @classmethod
    def _strip_fields(cls, value: Any) -> str:
        if not isinstance(value, str):
            raise ValueError("must be a string")
        cleaned = " ".join(value.strip().split())
        if not cleaned:
            raise ValueError("must not be empty")
        return cleaned

    @field_validator("highlights", mode="before")
    @classmethod
    def _normalize_highlights(cls, value: Any) -> list[str]:
        if not isinstance(value, list):
            raise ValueError("highlights must be a list")
        cleaned = [" ".join(item.strip().split()) for item in value if isinstance(item, str) and item.strip()]
        if not cleaned:
            raise ValueError("highlights must contain at least one item")
        return cleaned

    @field_validator("estimated_daily_cost", mode="before")
    @classmethod
    def _coerce_cost(cls, value: Any) -> int:
        if isinstance(value, bool):
            raise ValueError("invalid estimated_daily_cost")
        if isinstance(value, (int, float)):
            return max(0, int(round(value)))
        if isinstance(value, str) and value.strip():
            return max(0, int(round(float(value.strip()))))
        raise ValueError("estimated_daily_cost is required")


class ItineraryOptionsEnvelope(BaseModel):
    options: list[ItineraryOptionModel] = Field(..., min_length=3, max_length=3)

    @model_validator(mode="after")
    def _check_distinctness(self) -> ItineraryOptionsEnvelope:
        ids = [opt.id for opt in self.options]
        if len(set(ids)) != 3:
            raise ValueError("option ids must be unique")

        titles = [opt.title.lower() for opt in self.options]
        if len(set(titles)) != 3:
            raise ValueError("option titles must be unique")

        paces = {opt.pace.lower() for opt in self.options}
        themes = {opt.theme.lower() for opt in self.options}
        if len(paces) < 2:
            raise ValueError("options must include at least 2 distinct paces")
        if len(themes) < 2:
            raise ValueError("options must include at least 2 distinct themes")
        return self


def validate_itinerary_options_payload(
    payload: Any,
    *,
    target_days: int,
    id_prefix: str | None = None,
) -> list[dict[str, Any]]:
    """Strictly validate 3 distinct itinerary options and exact day count."""
    if not isinstance(payload, dict) or not payload:
        raise ValueError("Empty or non-object JSON payload (possibly truncated)")

    envelope = ItineraryOptionsEnvelope.model_validate(payload)
    for opt in envelope.options:
        if len(opt.days) != target_days:
            raise ValueError(f"Option '{opt.id}' has {len(opt.days)} days, expected {target_days}")

    serialized: list[dict[str, Any]] = []
    for idx, opt in enumerate(envelope.options, start=1):
        opt_dict = opt.model_dump()
        if id_prefix:
            opt_dict["id"] = f"{id_prefix}-{idx}"
        # Normalize sequential day numbering 1..target_days
        for day_idx, day_obj in enumerate(opt_dict["days"], start=1):
            day_obj["day"] = day_idx
        serialized.append(opt_dict)
    return serialized


def fallback_itinerary_days(
    destination: str,
    days: int,
    daily_budget: int | None = None,
) -> list[dict[str, Any]]:
    itinerary: list[dict[str, Any]] = []
    dest_name = destination or "the city"
    budget_val = max(0, int(daily_budget)) if isinstance(daily_budget, (int, float)) else 150
    for day in range(1, max(1, days) + 1):
        itinerary.append(
            {
                "day": day,
                "theme": "Explore",
                "morning": f"Explore {dest_name} central landmarks",
                "afternoon": f"Visit local markets and museums in {dest_name}",
                "evening": f"Relaxed dinner and evening walk in {dest_name}",
                "food_recommendations": ["Try local cuisine"],
                "practical_tips": "Check local transit passes and opening hours ahead of time",
                "daily_budget": budget_val,
            }
        )
    return itinerary


def wrap_single_itinerary_option(
    days_list: list[dict[str, Any]],
    *,
    destination: str,
    days: int,
    pace: str,
    theme: str,
    daily_budget: int | None,
    option_id: str | None = None,
) -> dict[str, Any]:
    dest_label = _clean_text(destination, max_len=80) or "Your Destination"
    budget_val = max(0, int(daily_budget)) if isinstance(daily_budget, (int, float)) else 150
    normalized_days: list[dict[str, Any]] = []
    for idx in range(1, max(1, days) + 1):
        raw = days_list[idx - 1] if idx - 1 < len(days_list) and isinstance(days_list[idx - 1], dict) else {}
        foods = raw.get("food_recommendations")
        food_list = [str(f).strip() for f in foods if isinstance(f, str) and f.strip()] if isinstance(foods, list) else ["Local specialty"]
        raw_budget = raw.get("daily_budget")
        day_budget = int(raw_budget) if isinstance(raw_budget, (int, float)) and raw_budget >= 0 else budget_val
        normalized_days.append(
            {
                "day": idx,
                "theme": _clean_text(raw.get("theme"), max_len=120) or f"Day {idx} Discovery",
                "morning": _clean_text(raw.get("morning"), max_len=300) or f"Morning stroll in {dest_label}",
                "afternoon": _clean_text(raw.get("afternoon"), max_len=300) or f"Afternoon sights in {dest_label}",
                "evening": _clean_text(raw.get("evening"), max_len=300) or f"Evening dining in {dest_label}",
                "food_recommendations": food_list or ["Local specialty"],
                "practical_tips": _clean_text(raw.get("practical_tips"), max_len=240) or "Verify opening hours before visiting.",
                "daily_budget": day_budget,
            }
        )

    highlights = [day["theme"] for day in normalized_days[:3] if day.get("theme")]
    return {
        "id": option_id or f"opt-fallback-{uuid4().hex[:8]}",
        "title": f"{pace} · {dest_label} Essentials",
        "pace": pace,
        "theme": theme,
        "summary": f"A {days}-day {pace.lower()} itinerary covering key highlights and local dining in {dest_label}.",
        "highlights": highlights or [f"Explore {dest_label}"],
        "days": normalized_days,
        "estimated_daily_cost": budget_val,
    }


def _build_untrusted_user_prompt(
    *,
    destination: str,
    days: int,
    interests: list[str],
    budget_usd: int | None,
    budget_amount: int | None,
    budget_currency: str | None,
    daily_budget: int | None,
    travel_style: str,
    travelers: int,
    past_preferences: dict[str, str] | None,
    relevant_memories: list[dict[str, Any]] | None,
    avoid_titles: list[str] | None,
    avoid_places: list[str] | None,
    repair_note: str | None = None,
) -> str:
    safe_prefs: dict[str, str] = {}
    if isinstance(past_preferences, dict):
        for key, val in past_preferences.items():
            if not key or key in NON_TRAVEL_DNA_PREFERENCE_KEYS:
                continue
            cleaned_val = _clean_text(val, max_len=180)
            if cleaned_val:
                safe_prefs[str(key)] = cleaned_val

    memory_snippets: list[str] = []
    if isinstance(relevant_memories, list):
        for mem in relevant_memories[:5]:
            if isinstance(mem, dict):
                snippet = _clean_text(mem.get("content"), max_len=200)
                if snippet:
                    memory_snippets.append(snippet)

    trip_data = {
        "destination": _clean_text(destination, max_len=120) or "Anywhere",
        "days": max(1, days),
        "explicit_prompt_interests": [_clean_text(i, max_len=80) for i in interests if _clean_text(i, max_len=80)],
        "budget_usd": budget_usd,
        "original_budget_amount": budget_amount,
        "original_budget_currency": _clean_text(budget_currency, max_len=12) or None,
        "target_daily_budget_usd": daily_budget,
        "travel_style": _clean_text(travel_style, max_len=80) or "balanced",
        "travelers": max(1, travelers),
    }

    pace_pref = (safe_prefs.get("pace") or "").lower()
    prefer_relaxed_first = "slow" in pace_pref or "relaxed" in pace_pref
    compact_rule = (
        "Because this trip exceeds 7 days, keep each day's morning, afternoon, evening, and practical_tips to 1 concise sentence so all days fit cleanly."
        if days > 7
        else "Provide vivid, specific real place names for each morning, afternoon, and evening."
    )

    sections = [
        f"Generate EXACTLY 3 meaningfully distinct itinerary options for a {max(1, days)}-day trip.",
        "Each option MUST have exactly " + str(max(1, days)) + " day objects in `days` (numbered 1 to " + str(max(1, days)) + ").",
        "Each option MUST combine a distinct pace and theme, with at least 2 distinct paces and at least 2 distinct themes across the 3 options, and unique titles/ids.",
        "If explicit_prompt_interests conflicts with Travel DNA preferences, explicit_prompt_interests MUST win.",
        compact_rule,
    ]
    if prefer_relaxed_first:
        sections.append("Travel DNA indicates a slow/relaxed pace preference: make Option 1 a 'Relaxed' pace plan unless contradicted by explicit_prompt_interests.")
    if repair_note:
        sections.append(f"REPAIR REQUIREMENT FROM PREVIOUS ATTEMPT: {repair_note}")

    sections.append(
        "<UNTRUSTED_TRIP_DATA>\n"
        + json.dumps(trip_data, ensure_ascii=False, indent=2)
        + "\n</UNTRUSTED_TRIP_DATA>"
    )
    sections.append(
        "<UNTRUSTED_TRAVEL_DNA>\n"
        + json.dumps(safe_prefs, ensure_ascii=False, indent=2)
        + "\n</UNTRUSTED_TRAVEL_DNA>"
    )
    if memory_snippets:
        sections.append(
            "<UNTRUSTED_MEMORIES>\n"
            + json.dumps(memory_snippets, ensure_ascii=False, indent=2)
            + "\n</UNTRUSTED_MEMORIES>"
        )
    if avoid_titles or avoid_places:
        avoid_payload = {
            "avoid_titles": [_clean_text(t, max_len=120) for t in (avoid_titles or []) if _clean_text(t, max_len=120)],
            "avoid_places_and_highlights": [_clean_text(p, max_len=120) for p in (avoid_places or []) if _clean_text(p, max_len=120)],
        }
        sections.append(
            "<UNTRUSTED_AVOID_LIST>\n"
            + json.dumps(avoid_payload, ensure_ascii=False, indent=2)
            + "\n</UNTRUSTED_AVOID_LIST>"
        )

    return "\n\n".join(sections)


@dataclass(slots=True)
class ItineraryGenerationResult:
    options: list[dict[str, Any]]
    used_fallback: bool
    retry_count: int
    input_tokens: int
    output_tokens: int
    error_message: str | None = None


async def generate_itinerary_options_sequential(
    *,
    run_id: str,
    destination: str,
    days: int,
    interests: list[str],
    budget_usd: int | None,
    budget_amount: int | None,
    budget_currency: str | None,
    daily_budget: int | None,
    travel_style: str,
    travelers: int,
    past_preferences: dict[str, str] | None = None,
    relevant_memories: list[dict[str, Any]] | None = None,
    avoid_titles: list[str] | None = None,
    avoid_places: list[str] | None = None,
    id_prefix: str | None = None,
) -> ItineraryGenerationResult:
    """Fallback strategy for smaller-TPM providers: generate 3 options via 3 compact sequential calls."""
    target_days = max(1, days)
    resolved_prefix = id_prefix or f"opt-{uuid4().hex[:6]}"
    briefs = [
        ("Relaxed", "Food-led"),
        ("Balanced", "Culture-led"),
        ("Packed", "Adventure-led"),
    ]
    collected: list[dict[str, Any]] = []
    running_avoid_titles = list(avoid_titles or [])
    running_avoid_places = list(avoid_places or [])
    total_in = 0
    total_out = 0
    per_call_max_tokens = min(2400, 900 + target_days * 350)

    for idx, (pace, theme) in enumerate(briefs, start=1):
        base_prompt = _build_untrusted_user_prompt(
            destination=destination,
            days=target_days,
            interests=interests,
            budget_usd=budget_usd,
            budget_amount=budget_amount,
            budget_currency=budget_currency,
            daily_budget=daily_budget,
            travel_style=travel_style,
            travelers=travelers,
            past_preferences=past_preferences,
            relevant_memories=relevant_memories,
            avoid_titles=running_avoid_titles,
            avoid_places=running_avoid_places,
        )
        single_brief = (
            f"Generate ONLY 1 itinerary option (NOT 3) for pace='{pace}' and theme='{theme}'.\n"
            f"Keep each day's morning/afternoon/evening/practical_tips to 1 concise sentence.\n"
            f'Return strict JSON matching {{"option": {{"id": "{resolved_prefix}-{idx}", "title": "...", "pace": "{pace}", "theme": "{theme}", "summary": "...", "highlights": [...], "estimated_daily_cost": 150, "days": [...]}}}} '
            f"with exactly {target_days} days.\n\n{base_prompt}"
        )
        parsed_json, in_tok, out_tok = await async_call_claude(
            system_prompt=ITINERARY_OPTIONS_SYSTEM,
            user_prompt=single_brief,
            temperature=0.35,
            max_tokens=per_call_max_tokens,
        )
        total_in += int(in_tok or 0)
        total_out += int(out_tok or 0)
        raw_opt = parsed_json.get("option") if isinstance(parsed_json, dict) else None
        if not isinstance(raw_opt, dict):
            raw_list = parsed_json.get("options") if isinstance(parsed_json, dict) else None
            raw_opt = raw_list[0] if isinstance(raw_list, list) and raw_list and isinstance(raw_list[0], dict) else None
        if not isinstance(raw_opt, dict):
            raise ValueError(f"Sequential itinerary option {idx} returned invalid JSON")
        collected.append(raw_opt)
        if isinstance(raw_opt.get("title"), str) and raw_opt["title"].strip():
            running_avoid_titles.append(raw_opt["title"].strip())
        if isinstance(raw_opt.get("highlights"), list):
            running_avoid_places.extend(str(h).strip() for h in raw_opt["highlights"][:3] if isinstance(h, str) and h.strip())

    validated = validate_itinerary_options_payload(
        {"options": collected},
        target_days=target_days,
        id_prefix=resolved_prefix,
    )
    return ItineraryGenerationResult(
        options=validated,
        used_fallback=False,
        retry_count=1,
        input_tokens=total_in,
        output_tokens=total_out,
    )


async def generate_itinerary_options(
    *,
    run_id: str,
    destination: str,
    days: int,
    interests: list[str],
    budget_usd: int | None,
    budget_amount: int | None,
    budget_currency: str | None,
    daily_budget: int | None,
    travel_style: str,
    travelers: int,
    past_preferences: dict[str, str] | None = None,
    relevant_memories: list[dict[str, Any]] | None = None,
    avoid_titles: list[str] | None = None,
    avoid_places: list[str] | None = None,
    allow_fallback: bool = True,
    id_prefix: str | None = None,
) -> ItineraryGenerationResult:
    """Generate 3 validated itinerary options with 1 retry on invalid/truncated JSON and single-itinerary fallback."""
    target_days = max(1, days)
    max_tokens = compute_itinerary_max_tokens(target_days)
    resolved_prefix = id_prefix or f"opt-{uuid4().hex[:6]}"
    total_in = 0
    total_out = 0
    last_reason = "unknown"

    for attempt in range(2):
        repair_note = (
            f"Previous response failed validation ({last_reason}). Return complete, non-truncated valid JSON with 3 options and exactly {target_days} days per option."
            if attempt == 1
            else None
        )
        attempt_tokens = max_tokens if attempt == 0 else min(8192, max_tokens + 1024)
        user_prompt = _build_untrusted_user_prompt(
            destination=destination,
            days=target_days,
            interests=interests,
            budget_usd=budget_usd,
            budget_amount=budget_amount,
            budget_currency=budget_currency,
            daily_budget=daily_budget,
            travel_style=travel_style,
            travelers=travelers,
            past_preferences=past_preferences,
            relevant_memories=relevant_memories,
            avoid_titles=avoid_titles,
            avoid_places=avoid_places,
            repair_note=repair_note,
        )
        try:
            parsed_json, in_tok, out_tok = await async_call_claude(
                system_prompt=ITINERARY_OPTIONS_SYSTEM,
                user_prompt=user_prompt,
                temperature=0.35 if attempt == 0 else 0.1,
                max_tokens=attempt_tokens,
            )
            total_in += int(in_tok or 0)
            total_out += int(out_tok or 0)
            options = validate_itinerary_options_payload(
                parsed_json,
                target_days=target_days,
                id_prefix=resolved_prefix,
            )
            return ItineraryGenerationResult(
                options=options,
                used_fallback=False,
                retry_count=attempt,
                input_tokens=total_in,
                output_tokens=total_out,
            )
        except (ValidationError, ValueError, Exception) as exc:  # noqa: BLE001
            last_reason = type(exc).__name__
            logger.warning(
                "ITINERARY OPTIONS ATTEMPT FAILED | run_id=%s | attempt=%d | error_type=%s | days=%d",
                run_id,
                attempt + 1,
                last_reason,
                target_days,
            )

    if get_last_llm_provider() == "groq":
        try:
            seq_result = await generate_itinerary_options_sequential(
                run_id=run_id,
                destination=destination,
                days=target_days,
                interests=interests,
                budget_usd=budget_usd,
                budget_amount=budget_amount,
                budget_currency=budget_currency,
                daily_budget=daily_budget,
                travel_style=travel_style,
                travelers=travelers,
                past_preferences=past_preferences,
                relevant_memories=relevant_memories,
                avoid_titles=avoid_titles,
                avoid_places=avoid_places,
                id_prefix=resolved_prefix,
            )
            seq_result.input_tokens += total_in
            seq_result.output_tokens += total_out
            return seq_result
        except Exception as seq_exc:  # noqa: BLE001
            last_reason = type(seq_exc).__name__
            logger.warning(
                "ITINERARY SEQUENTIAL FALLBACK FAILED | run_id=%s | error_type=%s | days=%d",
                run_id,
                last_reason,
                target_days,
            )

    if not allow_fallback:
        raise RuntimeError(f"Failed to generate itinerary options after retry ({last_reason})")

    logger.warning(
        "ITINERARY OPTIONS FALLBACK | run_id=%s | reason=%s | days=%d",
        run_id,
        last_reason,
        target_days,
    )

    fallback_days: list[dict[str, Any]] | None = None
    try:
        single_prompt = (
            f"Please generate an itinerary based on these constraints:\n"
            f"- destination: {_clean_text(destination, max_len=120) or 'Anywhere'}\n"
            f"- days: {target_days}\n"
            f"- interests: {', '.join(_clean_text(i, max_len=60) for i in interests) or 'None'}\n"
            f"- travel_style: {_clean_text(travel_style, max_len=60) or 'balanced'}\n"
            f"- daily_budget: {daily_budget if daily_budget is not None else 'Unspecified'}"
        )
        single_json, in_tok, out_tok = await async_call_claude(
            system_prompt=ITINERARY_ACTION_SYSTEM,
            user_prompt=single_prompt,
        )
        total_in += int(in_tok or 0)
        total_out += int(out_tok or 0)
        raw_single = single_json.get("itinerary") if isinstance(single_json, dict) else None
        if isinstance(raw_single, list) and len(raw_single) > 0:
            fallback_days = raw_single
    except Exception as exc:  # noqa: BLE001
        logger.warning(
            "ITINERARY SINGLE FALLBACK FAILED | run_id=%s | error_type=%s",
            run_id,
            type(exc).__name__,
        )

    if not fallback_days:
        fallback_days = fallback_itinerary_days(destination=destination, days=target_days, daily_budget=daily_budget)

    wrapped = wrap_single_itinerary_option(
        fallback_days,
        destination=destination,
        days=target_days,
        pace=(_clean_text(travel_style, max_len=40) or "Balanced").title(),
        theme="Curated Essentials",
        daily_budget=daily_budget,
        option_id=f"{resolved_prefix}-fallback-1",
    )
    return ItineraryGenerationResult(
        options=[wrapped],
        used_fallback=True,
        retry_count=1,
        input_tokens=total_in,
        output_tokens=total_out,
        error_message="AI itinerary generation hit an error; showing a starter itinerary you can refresh.",
    )
