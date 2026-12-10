from __future__ import annotations

from dataclasses import dataclass, field
from datetime import date, datetime
import re

_CLAUSE_END = (
    r"(?=\s+(?:depart(?:ure)?|return(?:ing)?|check-?in|check-?out|"
    r"for\s+\d+\s+(?:travelers?|travellers?|guests?|adults?|people|persons?)|"
    r"under|within|below|max(?:imum)?|budget|around|approx(?:imately)?|"
    r"up\s*to|upto|focused\s+on|with\s+vibes?)\b|[,.;]|$)"
)

_FROM_TO_RE = re.compile(
    rf"\bfrom\s+(?P<origin>.+?)\s+to\s+(?P<destination>.+?){_CLAUSE_END}",
    re.IGNORECASE,
)

_STAYS_IN_RE = re.compile(
    rf"\b(?:find|search)\s+stays\s+in\s+(?P<destination>.+?){_CLAUSE_END}",
    re.IGNORECASE,
)

_TRIP_TO_RE = re.compile(
    rf"\b(?:trip|travel|fly|flight|flights|get|go|going|head|heading)\s+to\s+(?P<destination>.+?){_CLAUSE_END}",
    re.IGNORECASE,
)

_DEPART_RE = re.compile(r"\bdepart(?:ure)?\s*:?\s*(\d{4}-\d{2}-\d{2})\b", re.IGNORECASE)
_RETURN_RE = re.compile(r"\breturn(?:ing)?\s*:?\s*(\d{4}-\d{2}-\d{2})\b", re.IGNORECASE)
_CHECKIN_RE = re.compile(r"\bcheck-?in\s*:?\s*(\d{4}-\d{2}-\d{2})\b", re.IGNORECASE)
_CHECKOUT_RE = re.compile(r"\bcheck-?out\s*:?\s*(\d{4}-\d{2}-\d{2})\b", re.IGNORECASE)

_DAYS_RE = re.compile(r"\b(\d+)\s*[-\s]?\s*days?\b", re.IGNORECASE)

_TRAVELERS_RE = re.compile(
    r"\b(?:for\s+)?(\d+)\s+(?:travelers?|travellers?|guests?|adults?|people|persons?)\b",
    re.IGNORECASE,
)

_FOCUS_END = (
    r"(?=\s+(?:depart(?:ure)?|return(?:ing)?|check-?in|check-?out|"
    r"for\s+\d+\s+(?:travelers?|travellers?|guests?|adults?|people|persons?)|"
    r"under|within|below|max(?:imum)?|budget|around|approx(?:imately)?|"
    r"up\s*to|upto)\b|[.;]|$)"
)

_FOCUSED_ON_RE = re.compile(
    rf"\b(?:focused\s+on|with\s+vibes?\s*:?)\s+(?P<focus>.+?){_FOCUS_END}",
    re.IGNORECASE,
)


@dataclass(frozen=True, slots=True)
class ParsedPromptFields:
    """Deterministic trip constraint fields extracted from templated or semi-structured prompts."""

    origin: str | None = None
    destination: str | None = None
    dates: dict[str, str] = field(default_factory=dict)
    days: int | None = None
    travelers: int | None = None
    interests: list[str] = field(default_factory=list)


def _clean_place(value: str | None) -> str | None:
    if not value:
        return None
    cleaned = " ".join(value.strip().strip(",.;:-").split())
    return cleaned or None


def _parse_iso_date(value: str | None) -> date | None:
    if not value:
        return None
    try:
        return datetime.strptime(value, "%Y-%m-%d").date()
    except ValueError:
        return None


def compute_days_from_dates(depart_str: str | None, return_str: str | None) -> int | None:
    """Compute trip duration in days from valid YYYY-MM-DD depart and return dates."""
    d_dep = _parse_iso_date(depart_str)
    d_ret = _parse_iso_date(return_str)
    if d_dep is None or d_ret is None or d_ret < d_dep:
        return None
    return max((d_ret - d_dep).days, 1)


def _split_interests(raw: str) -> list[str]:
    parts = re.split(r"\s*,\s*|\s+and\s+|\s*/\s*", raw.strip(), flags=re.IGNORECASE)
    out: list[str] = []
    seen: set[str] = set()
    for part in parts:
        cleaned = " ".join(part.strip().strip(",.;:").split())
        if cleaned and cleaned.lower() not in seen:
            seen.add(cleaned.lower())
            out.append(cleaned)
    return out


def parse_prompt_fields(prompt: str) -> ParsedPromptFields:
    """Deterministically extract structured trip fields from user prompts."""
    if not prompt or not prompt.strip():
        return ParsedPromptFields()

    origin: str | None = None
    destination: str | None = None

    from_to_match = _FROM_TO_RE.search(prompt)
    if from_to_match:
        origin = _clean_place(from_to_match.group("origin"))
        destination = _clean_place(from_to_match.group("destination"))
    else:
        stays_match = _STAYS_IN_RE.search(prompt)
        if stays_match:
            destination = _clean_place(stays_match.group("destination"))
        else:
            trip_to_match = _TRIP_TO_RE.search(prompt)
            if trip_to_match:
                destination = _clean_place(trip_to_match.group("destination"))

    dates: dict[str, str] = {}
    depart_match = _DEPART_RE.search(prompt)
    checkin_match = _CHECKIN_RE.search(prompt)
    raw_depart = depart_match.group(1) if depart_match else (checkin_match.group(1) if checkin_match else None)
    if raw_depart and _parse_iso_date(raw_depart) is not None:
        dates["depart"] = raw_depart

    return_match = _RETURN_RE.search(prompt)
    checkout_match = _CHECKOUT_RE.search(prompt)
    raw_return = return_match.group(1) if return_match else (checkout_match.group(1) if checkout_match else None)
    if raw_return and _parse_iso_date(raw_return) is not None:
        dates["return"] = raw_return

    days = compute_days_from_dates(dates.get("depart"), dates.get("return"))
    if days is None:
        days_match = _DAYS_RE.search(prompt)
        if days_match:
            parsed_days = int(days_match.group(1))
            if 1 <= parsed_days <= 90:
                days = parsed_days

    travelers: int | None = None
    travelers_match = _TRAVELERS_RE.search(prompt)
    if travelers_match:
        parsed_travelers = int(travelers_match.group(1))
        if 1 <= parsed_travelers <= 99:
            travelers = parsed_travelers

    interests: list[str] = []
    focus_match = _FOCUSED_ON_RE.search(prompt)
    if focus_match:
        interests = _split_interests(focus_match.group("focus"))

    return ParsedPromptFields(
        origin=origin,
        destination=destination,
        dates=dates,
        days=days,
        travelers=travelers,
        interests=interests,
    )
