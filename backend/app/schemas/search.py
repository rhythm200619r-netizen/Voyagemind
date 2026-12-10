from __future__ import annotations

from datetime import date, datetime, timezone
from typing import Annotated, Any, Generic, Literal, TypeVar

from pydantic import BaseModel, BeforeValidator, Field, field_validator, model_validator


def _collapse_whitespace(value: Any) -> Any:
    if isinstance(value, str):
        return " ".join(value.split())
    return value


def _reject_bool(value: Any) -> Any:
    if isinstance(value, bool):
        raise ValueError("adults must be an integer, not a boolean")
    return value


CleanSearchText = Annotated[
    str,
    BeforeValidator(_collapse_whitespace),
    Field(min_length=2, max_length=80),
]

AdultsCount = Annotated[int, BeforeValidator(_reject_bool)]


class FlightSearchRequest(BaseModel):
    origin: CleanSearchText
    destination: CleanSearchText
    depart_date: date
    return_date: date | None = None
    adults: AdultsCount = Field(default=1, ge=1, le=9)

    @field_validator("depart_date")
    @classmethod
    def validate_depart_date_not_past(cls, value: date) -> date:
        if value < datetime.now(timezone.utc).date():
            raise ValueError("depart_date cannot be in the past")
        return value

    @model_validator(mode="after")
    def validate_return_date(self) -> FlightSearchRequest:
        if self.return_date is not None and self.return_date < self.depart_date:
            raise ValueError("return_date must be on or after depart_date")
        return self


class HotelSearchRequest(BaseModel):
    destination: CleanSearchText
    check_in: date
    check_out: date
    adults: AdultsCount = Field(default=1, ge=1, le=9)

    @field_validator("check_in")
    @classmethod
    def validate_check_in_not_past(cls, value: date) -> date:
        if value < datetime.now(timezone.utc).date():
            raise ValueError("check_in cannot be in the past")
        return value

    @model_validator(mode="after")
    def validate_stay_window(self) -> HotelSearchRequest:
        nights = (self.check_out - self.check_in).days
        if nights < 1:
            raise ValueError("check_out must be after check_in")
        if nights > 30:
            raise ValueError("stay cannot exceed 30 nights")
        return self


class FlightOffer(BaseModel):
    id: str
    carrier: str
    route: str
    depart_date: str | None = None
    return_date: str | None = None
    depart_time: str | None = None
    arrive_time: str | None = None
    stops: int | None = None
    price_usd: float | None = None
    duration_minutes: int | None = None
    note: str | None = None


class HotelOffer(BaseModel):
    id: str
    name: str
    area: str
    check_in: str | None = None
    check_out: str | None = None
    nights: int
    nightly_usd: float
    total_usd: float
    rating: float | None = None
    perks: list[str] = Field(default_factory=list)
    deep_link: str | None = None


T = TypeVar("T")


class SearchResponse(BaseModel, Generic[T]):
    source: Literal["live", "estimated"]
    offers: list[T]
    generated_at: datetime = Field(default_factory=lambda: datetime.now(timezone.utc))
    query: FlightSearchRequest | HotelSearchRequest
