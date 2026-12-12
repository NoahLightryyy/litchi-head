"""ETF 股票持仓（东方财富基金定期报告持仓明细，经 akshare 读取）。

只展示披露过的历史持仓：季度末数据，不代表当前持仓；季报通常只披露前十大，
未披露部分不能当作 0。用户 2026-12-13 批准新增此数据源（见工作日志）。
"""

from __future__ import annotations

import logging
import math
import re
import time
from datetime import date, datetime, timedelta, timezone
from threading import Lock
from typing import Any, Literal

from pydantic import BaseModel, Field

logger = logging.getLogger(__name__)
SOURCE_URL = "https://fundf10.eastmoney.com/ccmx_{code}.html"
_QUARTER = re.compile(r"^(\d{4})年([1-4])季度股票投资明细$")
_TTL_OK = 6 * 3600
_TTL_FAIL = 120


class Holding(BaseModel):
    rank: int
    symbol: str
    name: str
    nav_weight_pct: float = Field(allow_inf_nan=False)
    shares_10k: float | None = Field(default=None, allow_inf_nan=False)
    market_value_10k_cny: float | None = Field(default=None, allow_inf_nan=False)


class EtfHoldings(BaseModel):
    schema_version: Literal[1] = 1
    code: str
    status: Literal["available", "empty", "unavailable"]
    source: Literal["eastmoney_fund_portfolio"] = "eastmoney_fund_portfolio"
    verification: Literal["single_source"] = "single_source"
    source_url: str
    quarter: str | None = None
    as_of: date | None = None
    disclosed_count: int = 0
    holdings: list[Holding] = Field(default_factory=list)
    fetched_at: datetime
    limitations: list[str] = Field(default_factory=list)
    retryable: bool = False


def _number(value: Any) -> float | None:
    try:
        number = float(value)
    except (TypeError, ValueError):
        return None
    return number if math.isfinite(number) else None


def parse_holdings(rows: list[dict[str, Any]], code: str, fetched_at: datetime) -> EtfHoldings:
    """取最新一个季度的明细，按占净值比例从高到低，最多返回前十。行不完整就整体拒收。"""
    by_quarter: dict[tuple[int, int], list[dict[str, Any]]] = {}
    for row in rows:
        match = _QUARTER.match(str(row.get("季度", "")).strip())
        if not match:
            raise ValueError("Unexpected holdings quarter label")
        by_quarter.setdefault((int(match[1]), int(match[2])), []).append(row)
    base = EtfHoldings(
        code=code,
        status="empty",
        source_url=SOURCE_URL.format(code=code),
        fetched_at=fetched_at,
        limitations=["东方财富基金持仓明细，单一来源，未与基金公司定期报告逐项核对。"],
    )
    if not by_quarter:
        return base
    year, q = max(by_quarter)
    holdings: list[Holding] = []
    for row in by_quarter[(year, q)]:
        symbol = str(row.get("股票代码", "")).strip()
        name = str(row.get("股票名称", "")).strip()
        weight = _number(row.get("占净值比例"))
        if (
            not re.fullmatch(r"\d{6}", symbol)
            or not name
            or weight is None
            or not 0 <= weight <= 100
        ):
            raise ValueError("Invalid holdings row")
        holdings.append(
            Holding(
                rank=0,
                symbol=symbol,
                name=name,
                nav_weight_pct=weight,
                shares_10k=_number(row.get("持股数")),
                market_value_10k_cny=_number(row.get("持仓市值")),
            )
        )
    holdings.sort(key=lambda h: h.nav_weight_pct, reverse=True)
    for index, item in enumerate(holdings, 1):
        item.rank = index
    quarter_end = date(year, q * 3, 31 if q in (1, 4) else 30)
    return base.model_copy(
        update={
            "status": "available",
            "quarter": f"{year}年{q}季度",
            "as_of": quarter_end,
            "disclosed_count": len(holdings),
            "holdings": holdings[:10],
            "limitations": [
                *base.limitations,
                f"截至 {quarter_end.isoformat()} 的季度末持仓，"
                "通常在季度结束后约 15 个工作日内披露；不代表当前持仓。",
                "一、三季报一般只披露前十大股票；未披露的部分不能当作 0。",
            ],
        }
    )


def _fetch_rows(code: str, year: int) -> list[dict[str, Any]]:
    import akshare as ak  # 延迟导入：akshare 启动慢

    frame = ak.fund_portfolio_hold_em(symbol=code, date=str(year))
    return [] if frame is None else frame.to_dict("records")


class _Entry:
    def __init__(self) -> None:
        self.lock = Lock()
        self.value: EtfHoldings | None = None
        self.expires = 0.0


_entries: dict[str, _Entry] = {}
_entries_lock = Lock()


def get_etf_holdings(code: str) -> EtfHoldings:
    if not re.fullmatch(r"\d{6}", code):
        raise ValueError("Invalid ETF code")
    with _entries_lock:
        entry = _entries.setdefault(code, _Entry())
    with entry.lock:
        if entry.value is not None and time.monotonic() < entry.expires:
            return entry.value.model_copy(deep=True)
        now = datetime.now(timezone.utc)
        this_year = (now + timedelta(hours=8)).year
        try:
            rows = _fetch_rows(code, this_year)
            if not rows:  # 年初还没有当年的季报
                rows = _fetch_rows(code, this_year - 1)
            result = parse_holdings(rows, code, now)
        except Exception:
            logger.exception("ETF holdings retrieval failed: code=%s", code)
            result = EtfHoldings(
                code=code,
                status="unavailable",
                source_url=SOURCE_URL.format(code=code),
                fetched_at=now,
                retryable=True,
                limitations=["持仓明细暂未取得，可稍后重试。"],
            )
            if entry.value is not None:
                return entry.value.model_copy(
                    update={
                        "retryable": True,
                        "limitations": [
                            *entry.value.limitations,
                            "本次刷新失败，显示上次成功结果，采集时间未更新。",
                        ],
                    },
                    deep=True,
                )
        entry.value = result if result.status != "unavailable" else entry.value
        entry.expires = time.monotonic() + (
            _TTL_OK if result.status != "unavailable" else _TTL_FAIL
        )
        return result
