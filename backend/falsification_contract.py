"""Frozen API contract for falsification notes.

A note records, while the user is calm, why they like a stock and which
observable signals would prove them wrong. Daily checks only *remind*; they
never place or suggest orders.
"""

from __future__ import annotations

from datetime import date, datetime
from typing import Literal

from pydantic import BaseModel, ConfigDict, Field

ConditionKey = Literal["rev_neg2", "gm_drop2", "ocf_low", "np_neg", "price_drop20", "st"]

CONDITION_LABELS: dict[str, str] = {
    "rev_neg2": "营收同比连续2期为负",
    "gm_drop2": "毛利率同比下降超过2个百分点",
    "ocf_low": "经营现金流/净利润低于0.5",
    "np_neg": "净利润同比转为下滑",
    "price_drop20": "股价较记录时下跌20%",
    "st": "公司被ST或退市风险警示",
}
CONDITION_HOW: dict[str, str] = {
    "rev_neg2": "最近两个报告期的营业总收入同比都小于0",
    "gm_drop2": "最新报告期毛利率比去年同期低2个百分点以上",
    "ocf_low": "最新报告期 每股经营现金流 ÷ 每股收益 < 0.5（每股收益为正时）",
    "np_neg": "最新报告期净利润同比小于0",
    "price_drop20": "最新收盘价比记录价低20%以上；期间有送转或分红时，记录价按前复权折算后再比",
    "st": "股票简称出现 ST 或“退”",
}


class ConditionInfo(BaseModel):
    model_config = ConfigDict(extra="forbid")
    key: ConditionKey
    label: str
    how_checked: str


class NoteCreate(BaseModel):
    model_config = ConfigDict(extra="forbid", allow_inf_nan=False, str_strip_whitespace=True)
    stock_code: str = Field(pattern=r"^\d{6}$")
    reason: str = Field(min_length=1, max_length=2000, description="我为什么看好它")
    conditions: list[ConditionKey] = Field(
        min_length=1, max_length=6, description="出现什么情况说明我看错了"
    )
    custom: str = Field(
        default="", max_length=1000, description="自定义条件，系统无法自动检查，提醒时展示"
    )
    ref_price: float | None = Field(default=None, gt=0, description="记录价；不填用最新收盘价")


class Note(BaseModel):
    model_config = ConfigDict(extra="forbid", allow_inf_nan=False)
    id: int
    stock_code: str
    stock_name: str
    reason: str
    conditions: list[ConditionKey]
    custom: str
    ref_price: float | None
    ref_close: float | None = Field(
        default=None, description="记录时最近一个完整交易日的收盘价，用作送转/分红复权基准"
    )
    ref_close_date: date | None = Field(default=None, description="ref_close 对应的交易日")
    created_at: datetime
    active: bool
    triggered: list[ConditionKey] = Field(description="上次检查时已触发的条件")


class AlertHit(BaseModel):
    model_config = ConfigDict(extra="forbid")
    key: ConditionKey
    label: str
    detail: str


class NoteAlert(BaseModel):
    model_config = ConfigDict(extra="forbid")
    note: Note
    hits: list[AlertHit]
    is_new: bool = Field(description="与上次检查相比是新触发的")


class CheckResult(BaseModel):
    model_config = ConfigDict(extra="forbid")
    checked: int = Field(ge=0)
    checked_at: datetime
    latest_report_date: date | None = None
    alerts: list[NoteAlert]
    new_count: int = Field(ge=0)
    warnings: list[str] = Field(default_factory=list)
    reminder: Literal["这只是提醒，不是卖出指令：请重读当时的看好理由，判断逻辑是否还成立"] = (
        "这只是提醒，不是卖出指令：请重读当时的看好理由，判断逻辑是否还成立"
    )


class NoteListResponse(BaseModel):
    model_config = ConfigDict(extra="forbid")
    data: list[Note]
