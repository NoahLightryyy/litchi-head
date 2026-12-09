"""Frozen API contract for the whole-market screening funnel.

The funnel is a deterministic filter over public filings and daily market data.
It ranks candidates for further research; it is not a buy list and never calls
a language model.
"""

from __future__ import annotations

from datetime import date, datetime
from typing import Literal

from pydantic import BaseModel, ConfigDict, Field


class FunnelThresholds(BaseModel):
    """Hard filters. Defaults are rules of thumb, editable in config/market_funnel.yaml."""

    model_config = ConfigDict(extra="forbid", allow_inf_nan=False)
    roe_min: float = Field(default=10.0, description="近3个年报 ROE 每年都不低于（%）")
    revenue_growth_min: float = Field(default=10.0, description="近3年营收同比平均值不低于（%）")
    revenue_growth_floor: float = Field(
        default=-10.0, description="近3年任何一年营收同比不低于（%）"
    )
    profit_growth_min: float = Field(default=10.0, description="近3年净利润同比平均值不低于（%）")
    latest_profit_yoy_min: float = Field(default=0.0, description="最新一期净利润同比不低于（%）")
    ocf_ratio_min: float = Field(default=0.8, description="最新年报经营现金流÷净利润不低于")
    debt_ratio_max: float = Field(default=70.0, description="最新年报资产负债率不高于（%）")
    min_avg_amount_yi: float = Field(
        default=1.0, ge=0, description="近20日日均成交额不低于（亿元）"
    )
    min_listed_days: int = Field(default=250, ge=0, description="至少有多少个交易日的行情")
    exclude_industry_keywords: list[str] = Field(
        default_factory=lambda: ["银行", "保险", "证券", "多元金融", "房地产"],
        description="财务结构特殊、上述指标不适用的行业",
    )
    pre_pool_size: int = Field(default=40, ge=1, le=200, description="基本面前多少名再逐只查行情")
    top_n: int = Field(default=10, ge=1, le=50, description="最终输出多少只")


class FunnelWeights(BaseModel):
    model_config = ConfigDict(extra="forbid", allow_inf_nan=False)
    fundamental: float = Field(default=40, ge=0)
    valuation: float = Field(default=25, ge=0)
    activity: float = Field(default=20, ge=0)
    funds: float = Field(default=15, ge=0)


class FunnelSettings(BaseModel):
    model_config = ConfigDict(extra="forbid")
    thresholds: FunnelThresholds = Field(default_factory=FunnelThresholds)
    weights: FunnelWeights = Field(default_factory=FunnelWeights)


class FunnelStep(BaseModel):
    """One funnel stage: how many companies remained after it."""

    model_config = ConfigDict(extra="forbid")
    label: str
    remaining: int = Field(ge=0)


class FunnelScore(BaseModel):
    model_config = ConfigDict(extra="forbid", allow_inf_nan=False)
    fundamental: float = Field(ge=0)
    valuation: float = Field(ge=0)
    activity: float = Field(ge=0)
    funds: float = Field(ge=0)
    total: float = Field(ge=0)


class FunnelCandidate(BaseModel):
    """A company that passed every filter, with the evidence behind its score."""

    model_config = ConfigDict(extra="forbid", allow_inf_nan=False)
    code: str = Field(pattern=r"^\d{6}$")
    name: str
    industry: str | None = None
    score: FunnelScore
    roe_pct: list[float | None] = Field(description="近3个年报 ROE，最新在前", max_length=3)
    revenue_yoy_pct: list[float | None] = Field(max_length=3)
    profit_yoy_pct: list[float | None] = Field(max_length=3)
    ocf_to_profit: float | None = None
    debt_ratio_pct: float | None = None
    gross_margin_pct: float | None = None
    latest_profit_yoy_pct: float | None = None
    latest_revenue_yoy_pct: float | None = None
    close: float | None = Field(default=None, gt=0)
    last_trade_date: date | None = None
    avg_amount_yi: float | None = Field(default=None, ge=0)
    volume_ratio: float | None = Field(default=None, ge=0, description="当日成交量÷前5日平均")
    turnover_pct: float | None = Field(default=None, ge=0)
    turnover_percentile: float | None = Field(
        default=None, ge=0, le=100, description="当日换手在近一年的分位"
    )
    change_20d_pct: float | None = None
    pe_ttm: float | None = None
    pe_percentile_5y: float | None = Field(default=None, ge=0, le=100)
    peg: float | None = None
    margin_change_20d_pct: float | None = Field(
        default=None, description="近20个交易日融资余额变化；非融资标的为空"
    )
    max_drawdown_5y_pct: float | None = Field(default=None, ge=0)


FunnelRunStatus = Literal["idle", "running", "succeeded", "failed"]


class FunnelRun(BaseModel):
    """Latest run state. ``candidates`` is only filled when ``status`` is succeeded."""

    model_config = ConfigDict(extra="forbid")
    status: FunnelRunStatus
    message: str
    started_at: datetime | None = None
    finished_at: datetime | None = None
    annual_report_dates: list[date] = Field(default_factory=list, max_length=3)
    latest_report_date: date | None = None
    margin_window: str | None = Field(default=None, description="融资余额对比的两个交易日")
    steps: list[FunnelStep] = Field(default_factory=list)
    candidates: list[FunnelCandidate] = Field(default_factory=list, max_length=50)
    warnings: list[str] = Field(default_factory=list)
    settings: FunnelSettings | None = None
    sources: list[str] = Field(
        default_factory=lambda: [
            "东方财富业绩报表/资产负债表（全市场批量）",
            "腾讯日线（前复权）",
            "东方财富估值历史",
            "上交所/深交所融资融券明细",
        ]
    )
    disclaimer: Literal["研究候选，不是买入清单；不构成投资建议"] = (
        "研究候选，不是买入清单；不构成投资建议"
    )


class FunnelRefreshResponse(BaseModel):
    model_config = ConfigDict(extra="forbid")
    accepted: bool
    run: FunnelRun
