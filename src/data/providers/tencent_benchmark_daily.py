"""Tencent RAW daily closes of the CSI 300 index, used only as the retro benchmark.

Retro observations compare a stock's move after a debate with the market's
move over the same closing dates. This module fetches completed CSI 300
daily closes; it never feeds research, quotes or trading gates.
"""

from __future__ import annotations

import json
import logging
from collections.abc import Callable
from datetime import date, datetime, timedelta
from typing import Literal
from zoneinfo import ZoneInfo

from pydantic import BaseModel, ConfigDict, Field

from src.data.providers.kline import KLINE_TIMEOUT_SECONDS, TENCENT_RAW_DAILY_URL

logger = logging.getLogger(__name__)

BENCHMARK_ID = "csi300"
BENCHMARK_NAME = "沪深300"
BENCHMARK_SYMBOL = "sh000300"
SHANGHAI = ZoneInfo("Asia/Shanghai")

BenchmarkFetcher = Callable[[date, date], bytes]


class BenchmarkClose(BaseModel):
    model_config = ConfigDict(frozen=True, allow_inf_nan=False)
    trade_date: date
    close: float = Field(gt=0)


class BenchmarkDaily(BaseModel):
    model_config = ConfigDict(allow_inf_nan=False)
    benchmark: Literal["csi300"] = BENCHMARK_ID
    source: Literal["tencent"] = "tencent"
    status: Literal["ok", "failed"]
    fetched_at: datetime
    closes: list[BenchmarkClose] = Field(default_factory=list)
    error_code: str | None = None


def parse_benchmark_daily(raw: bytes, today: date) -> list[BenchmarkClose]:
    """Parse a Tencent day-kline payload; raise ValueError on anything doubtful.

    The bar dated ``today`` (or later) is dropped because it may be an
    unfinished session.
    """
    try:
        payload = json.loads(raw)
    except (json.JSONDecodeError, UnicodeDecodeError) as exc:
        raise ValueError("Benchmark response is not JSON") from exc
    if not isinstance(payload, dict) or payload.get("code") != 0:
        raise ValueError("Benchmark response rejected")
    data = payload.get("data")
    entry = data.get(BENCHMARK_SYMBOL) if isinstance(data, dict) else None
    rows = entry.get("day") if isinstance(entry, dict) else None
    if not isinstance(rows, list) or not rows:
        raise ValueError("Benchmark response has no daily rows")
    closes: list[BenchmarkClose] = []
    for row in rows:
        if not isinstance(row, list) or len(row) < 3:
            raise ValueError("Malformed benchmark row")
        item = BenchmarkClose(trade_date=date.fromisoformat(str(row[0])), close=float(row[2]))
        if closes and item.trade_date <= closes[-1].trade_date:
            raise ValueError("Benchmark dates must be unique and increasing")
        closes.append(item)
    completed = [c for c in closes if c.trade_date < today]
    if not completed:
        raise ValueError("Benchmark response has no completed session")
    return completed


def _default_fetcher(start: date, end: date) -> bytes:
    import httpx

    count = min(max((end - start).days + 10, 20), 1023)
    response = httpx.get(
        TENCENT_RAW_DAILY_URL,
        # The trailing empty adjustment field requests the raw ``day`` key.
        params={"param": f"{BENCHMARK_SYMBOL},day,{start.isoformat()},{end.isoformat()},{count},"},
        headers={"User-Agent": "Mozilla/5.0", "Referer": "https://gu.qq.com/"},
        timeout=KLINE_TIMEOUT_SECONDS,
        follow_redirects=True,
    )
    response.raise_for_status()
    return response.content


def fetch_benchmark_daily(
    days: int = 400,
    *,
    fetcher: BenchmarkFetcher = _default_fetcher,
    now_provider: Callable[[], datetime] = lambda: datetime.now(SHANGHAI),
) -> BenchmarkDaily:
    """Fetch completed CSI 300 closes for the last ``days`` calendar days.

    Never raises: a failure is logged and returned as ``status="failed"`` so
    stock observations can still be shown without an excess return.
    """
    now = now_provider().astimezone(SHANGHAI)
    end = now.date() - timedelta(days=1)
    start = end - timedelta(days=days - 1)
    try:
        closes = parse_benchmark_daily(fetcher(start, end), today=now.date())
    except Exception:
        logger.exception("CSI 300 benchmark fetch failed: window=%s..%s", start, end)
        return BenchmarkDaily(status="failed", fetched_at=now, error_code="benchmark_fetch_failed")
    return BenchmarkDaily(status="ok", fetched_at=now, closes=closes)


__all__ = [
    "BENCHMARK_ID",
    "BENCHMARK_NAME",
    "BenchmarkClose",
    "BenchmarkDaily",
    "fetch_benchmark_daily",
    "parse_benchmark_daily",
]
