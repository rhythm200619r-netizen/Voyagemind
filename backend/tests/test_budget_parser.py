from __future__ import annotations

import pytest

from app.utils.budget_parser import normalize_budget_to_usd, parse_budget_from_prompt


@pytest.mark.parametrize(
    ("prompt", "expected_amount", "expected_currency", "expected_usd"),
    [
        ("5 days in Kyoto under ₹1.2L", 120_000, "INR", 1412),
        ("4 days in Leh-Ladakh under ₹55K", 55_000, "INR", 647),
        ("Goa trip under Rs. 45,000", 45_000, "INR", 529),
        ("Europe under 2.5 lakhs", 250_000, "INR", 2941),
        ("under 1,20,000 INR", 120_000, "INR", 1412),
        ("Goa under 45000", 45_000, "INR", 529),
        ("Honeymoon under ₹1.2Cr", 12_000_000, "INR", 141_176),
        ("under $1500", 1_500, "USD", 1_500),
        ("under $2k", 2_000, "USD", 2_000),
        ("Paris under €920", 920, "EUR", 1_000),
        ("London under £790", 790, "GBP", 1_000),
    ],
)
def test_parse_budget_from_prompt_valid_cases(
    prompt: str,
    expected_amount: int,
    expected_currency: str,
    expected_usd: int,
) -> None:
    parsed = parse_budget_from_prompt(prompt)
    assert parsed is not None
    assert parsed.amount == expected_amount
    assert parsed.currency == expected_currency
    assert parsed.amount_usd == expected_usd


@pytest.mark.parametrize(
    "prompt",
    [
        "5 days in Tokyo",
        "2 travelers for 4 nights",
        "under 5 days",
        "within 3 nights",
        "below 2 people",
        "under 5 mins",
        "stay under 4 stars",
        "drive under 120 km",
    ],
)
def test_parse_budget_from_prompt_rejects_non_budgets(prompt: str) -> None:
    assert parse_budget_from_prompt(prompt) is None


def test_parse_budget_ignores_m_multiplier() -> None:
    # "m" multiplier is intentionally not supported so values like "5m" or "1.5m" are not multiplied.
    assert parse_budget_from_prompt("under 1.5m") is None


def test_inr_to_usd_normalization_respects_custom_rate() -> None:
    assert normalize_budget_to_usd(120_000, "INR", inr_per_usd=85.0) == 1412
    assert normalize_budget_to_usd(120_000, "INR", inr_per_usd=80.0) == 1500
    assert normalize_budget_to_usd(1_200, "USD", inr_per_usd=80.0) == 1200


def test_indian_comma_grouping_without_symbol_infers_inr() -> None:
    parsed = parse_budget_from_prompt("Trip budget 1,20,000 for 5 days")
    assert parsed is not None
    assert parsed.amount == 120_000
    assert parsed.currency == "INR"
    assert parsed.amount_usd == 1412
