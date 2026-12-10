from __future__ import annotations

from dataclasses import dataclass
import re

DEFAULT_INR_PER_USD = 85.0
DEFAULT_EUR_PER_USD = 0.92
DEFAULT_GBP_PER_USD = 0.79

_INDIAN_COMMA_RE = re.compile(r"^\d{1,2}(?:,\d{2})+,\d{3}(?:\.\d+)?$")

_REJECTED_FOLLOWING_UNITS_RE = re.compile(
    r"^\s*(?:days?|nights?|weeks?|people|persons?|travelers?|travellers?|adults?|kids?|hrs?|hours?|mins?|minutes?|km|kg|stars?)\b",
    re.IGNORECASE,
)

_CURRENCY_SYMBOL_MAP = {
    "₹": "INR",
    "rs": "INR",
    "rs.": "INR",
    "inr": "INR",
    "$": "USD",
    "usd": "USD",
    "€": "EUR",
    "eur": "EUR",
    "£": "GBP",
    "gbp": "GBP",
}

_INR_MULTIPLIERS: dict[str, int] = {
    "l": 100_000,
    "lac": 100_000,
    "lacs": 100_000,
    "lakh": 100_000,
    "lakhs": 100_000,
    "cr": 10_000_000,
    "crore": 10_000_000,
    "crores": 10_000_000,
}

_MULTIPLIERS: dict[str, int] = {
    "k": 1_000,
    **_INR_MULTIPLIERS,
}

# Match an optional budget cue followed by an optional prefix currency, a number,
# an optional shorthand suffix (\b-bounded), and an optional suffix currency.
_BUDGET_CANDIDATE_RE = re.compile(
    r"""
    (?P<cue>\b(?:under|within|below|max(?:imum)?|budget(?:\s+of|\s+is|:)?|around|approx(?:imately)?|up\s*to|upto)\b|[<≤]=?)?
    \s*
    (?P<pre_cur>₹|\$|€|£|\b(?:rs\.?(?=\s*\d)|inr\b|usd\b|eur\b|gbp\b))?
    \s*
    (?P<num>\d+(?:,\d{2,3})*(?:\.\d+)?)
    (?P<mult>\s*(?:crores?|cr|lakhs?|lacs?|l|k)\b)?
    (?P<post_cur>\s*(?:₹|\$|€|£|\b(?:inr|usd|eur|gbp|rs\.?)\b))?
    """,
    re.IGNORECASE | re.VERBOSE,
)


@dataclass(frozen=True, slots=True)
class ParsedBudget:
    """Structured budget parsed from a user travel prompt."""

    amount: int
    currency: str
    amount_usd: int
    raw_text: str


def _normalize_currency_token(token: str | None) -> str | None:
    if not token:
        return None
    cleaned = token.strip().lower()
    return _CURRENCY_SYMBOL_MAP.get(cleaned)


def extract_currency_from_text(text: str) -> str | None:
    """Detect an explicit currency code or symbol anywhere in text."""
    if not text:
        return None
    if "₹" in text or re.search(r"\b(?:rs\.?|inr)\b", text, re.IGNORECASE):
        return "INR"
    if "$" in text or re.search(r"\busd\b", text, re.IGNORECASE):
        return "USD"
    if "€" in text or re.search(r"\beur\b", text, re.IGNORECASE):
        return "EUR"
    if "£" in text or re.search(r"\bgbp\b", text, re.IGNORECASE):
        return "GBP"
    return None


def normalize_budget_to_usd(
    amount: int | float,
    currency: str | None,
    *,
    inr_per_usd: float = DEFAULT_INR_PER_USD,
    eur_per_usd: float = DEFAULT_EUR_PER_USD,
    gbp_per_usd: float = DEFAULT_GBP_PER_USD,
) -> int:
    """Convert a parsed budget amount in its native currency to an integer USD amount."""
    code = (currency or "INR").strip().upper()
    if code == "USD":
        return max(0, int(round(amount)))
    if code == "INR":
        rate = inr_per_usd if inr_per_usd > 0 else DEFAULT_INR_PER_USD
        return max(0, int(round(amount / rate)))
    if code == "EUR":
        rate = eur_per_usd if eur_per_usd > 0 else DEFAULT_EUR_PER_USD
        return max(0, int(round(amount / rate)))
    if code == "GBP":
        rate = gbp_per_usd if gbp_per_usd > 0 else DEFAULT_GBP_PER_USD
        return max(0, int(round(amount / rate)))
    return max(0, int(round(amount)))


def parse_budget_from_prompt(
    prompt: str,
    *,
    inr_per_usd: float = DEFAULT_INR_PER_USD,
    eur_per_usd: float = DEFAULT_EUR_PER_USD,
    gbp_per_usd: float = DEFAULT_GBP_PER_USD,
) -> ParsedBudget | None:
    """Extract a trip budget and currency from free-text travel prompts.

    Bare-number currency rules:
    - Explicit currency tokens (`₹`, `Rs`, `Rs.`, `INR`, `$`, `USD`, `€`, `EUR`, `£`, `GBP`)
      select that currency directly.
    - Indian comma grouping (e.g. `1,20,000`) or Indian shorthand suffixes
      (`L`, `lac`, `lacs`, `lakh`, `lakhs`, `Cr`, `crore`, `crores`) infer `INR`.
    - A bare plain number accompanied by a budget cue (e.g. `"Goa under 45000"`)
      defaults to `INR`.

    Numbers followed by non-budget units (`days`, `nights`, `weeks`, `people`,
    `persons`, `travelers`, `adults`, `kids`, `hrs`, `hours`, `mins`, `km`,
    `kg`, `stars`) or lacking both a currency token and a budget cue are ignored.
    """
    if not prompt or not prompt.strip():
        return None

    for match in _BUDGET_CANDIDATE_RE.finditer(prompt):
        cue = match.group("cue")
        pre_cur = _normalize_currency_token(match.group("pre_cur"))
        post_cur = _normalize_currency_token(match.group("post_cur"))
        num_str = match.group("num")
        mult_raw = (match.group("mult") or "").strip().lower()

        # Require either an explicit currency or a budget cue.
        if not pre_cur and not post_cur and not cue:
            continue

        # Reject numbers attached to non-budget units (e.g. "under 5 days", "within 3 nights").
        trailing = prompt[match.end() :]
        if _REJECTED_FOLLOWING_UNITS_RE.match(trailing):
            continue

        # Avoid partial numeric matches like "24h" or "3rd" when no multiplier/post-currency matched.
        if not mult_raw and not post_cur and re.match(r"^[a-zA-Z]", trailing):
            continue

        try:
            base_value = float(num_str.replace(",", ""))
        except ValueError:
            continue

        multiplier = _MULTIPLIERS.get(mult_raw, 1)
        amount = int(round(base_value * multiplier))
        if amount <= 0:
            continue

        currency = pre_cur or post_cur
        if currency is None:
            if mult_raw in _INR_MULTIPLIERS or _INDIAN_COMMA_RE.match(num_str):
                currency = "INR"
            else:
                currency = "INR"

        amount_usd = normalize_budget_to_usd(
            amount,
            currency,
            inr_per_usd=inr_per_usd,
            eur_per_usd=eur_per_usd,
            gbp_per_usd=gbp_per_usd,
        )

        # Build clean raw_text excluding leading cue words where possible.
        raw_parts = []
        if match.group("pre_cur"):
            raw_parts.append(match.group("pre_cur").strip())
        raw_parts.append(f"{num_str}{(match.group('mult') or '').rstrip()}")
        if match.group("post_cur"):
            raw_parts.append(match.group("post_cur").strip())
        raw_text = " ".join(part for part in raw_parts if part).strip()

        return ParsedBudget(
            amount=amount,
            currency=currency,
            amount_usd=amount_usd,
            raw_text=raw_text,
        )

    return None
