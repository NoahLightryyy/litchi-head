"""Automatic dated market observations, separate from historical verdicts and account P&L."""
from datetime import date, datetime
from typing import Literal

from pydantic import BaseModel, ConfigDict, Field

Alignment = Literal["same", "opposite", "flat", "no_direction"]
HORIZON_TRADING_DAYS: tuple[Literal[5, 20, 60], ...] = (5, 20, 60)


class RetroHorizon(BaseModel):
    """A fixed window: N of the stock's own trading days after the baseline close.

    ``excess_pct`` is the stock's change minus the CSI 300 change over the same
    two closing dates; ``excess_alignment`` judges the call by that excess.
    """

    model_config = ConfigDict(allow_inf_nan=False)
    trading_days: Literal[5, 20, 60]
    status: Literal["observed", "waiting"]
    end_date: date | None = None
    end_price: float | None = Field(default=None, gt=0)
    change_pct: float | None = None
    benchmark_change_pct: float | None = None
    excess_pct: float | None = None
    excess_alignment: Alignment | None = None


class RetroObservation(BaseModel):
    model_config = ConfigDict(allow_inf_nan=False)
    record_id: str
    stock_code: str
    status: Literal["observed", "waiting", "unavailable", "not_found"]
    message: str
    recorded_date: date | None = None
    baseline_date: date | None = None
    latest_date: date | None = None
    baseline_price: float | None = Field(default=None, gt=0)
    latest_price: float | None = Field(default=None, gt=0)
    change_pct: float | None = None
    alignment: Alignment | None = None
    source: Literal["tencent", "sina"] = "tencent"
    price_basis: Literal["raw"] = "raw"
    baseline_method: Literal["first_available_close_on_or_after_record_date"] = (
        "first_available_close_on_or_after_record_date"
    )
    fetched_at: datetime | None = None
    benchmark: Literal["csi300"] = "csi300"
    benchmark_status: Literal["ok", "unavailable"] | None = None
    benchmark_change_pct: float | None = None
    excess_pct: float | None = None
    excess_alignment: Alignment | None = None
    horizons: list[RetroHorizon] = Field(default_factory=list, max_length=3)


class RetroObservationsResponse(BaseModel):
    data: list[RetroObservation] = Field(max_length=10)
