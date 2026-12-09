"""Read-only market follow-up using an explicit close-to-close reference interval."""

from __future__ import annotations

import asyncio
import logging
import time
from collections import OrderedDict
from datetime import date, datetime
from decimal import Decimal
from typing import Literal
from zoneinfo import ZoneInfo

from backend.async_utils import run_sync
from backend.etf_contract import EtfIdentity
from backend.etf_display import get_catalog
from backend.etf_kline import get_etf_kline
from backend.kline_display import RawDailyDisplay, get_raw_daily_display
from backend.retro_observation_contract import (
    HORIZON_TRADING_DAYS,
    Alignment,
    RetroHorizon,
    RetroObservation,
)
from src.data.evidence import SourceStatus
from src.data.kline import MarketCode, RawDailyBar
from src.data.providers.tencent_benchmark_daily import BenchmarkDaily, fetch_benchmark_daily
from src.retro.models import RetroRecord

logger = logging.getLogger(__name__)
_cache: OrderedDict[str, tuple[float, RawDailyDisplay]] = OrderedDict()
_locks: dict[str, asyncio.Lock] = {}
_slots = asyncio.Semaphore(3)
_benchmark_cache: list[tuple[float, BenchmarkDaily]] = []
_benchmark_lock = asyncio.Lock()
BENCHMARK_UNAVAILABLE_NOTE = "沪深300暂未取得，未计算相对大盘的涨跌。"


async def load_benchmark() -> BenchmarkDaily:
    """CSI 300 closes, cached 5 minutes; a failed refresh keeps the last good series."""
    async with _benchmark_lock:
        cached = _benchmark_cache[0] if _benchmark_cache else None
        if cached and time.monotonic() - cached[0] < 300:
            return cached[1]
        async with _slots, asyncio.timeout(15):
            result = await run_sync(fetch_benchmark_daily)
        if result.status != "ok" and cached and cached[1].status == "ok":
            logger.warning("CSI 300 refresh failed; retaining dated benchmark closes")
            result = cached[1]
        _benchmark_cache[:] = [(time.monotonic(), result)]
        return result


class EtfRetroDisplay(RawDailyDisplay):
    """ETF RAW closes for retro; the ETF chart may fall back from Tencent to Sina."""

    source: Literal["tencent", "sina"] = "tencent"  # type: ignore[assignment]


HISTORY_TIMEOUT_SECONDS = 15


async def _stock_history(code: str) -> RawDailyDisplay:
    async with _slots, asyncio.timeout(HISTORY_TIMEOUT_SECONDS):
        return await run_sync(get_raw_daily_display, code, days=950)


async def _etf_identity(code: str) -> EtfIdentity | None:
    catalog = await get_catalog()
    return next((item for item in catalog.items if item.code == code), None)


async def _etf_history(code: str) -> RawDailyDisplay:
    """ETF closes from the ETF chart source, bound to the catalog's exchange.

    The catalog lookup has its own (longer) timeout and is cached after the first
    load; only the daily-price request shares the retro slots and timeout.
    """
    identity = await _etf_identity(code)
    if identity is None:
        return EtfRetroDisplay(
            symbol=code, status=SourceStatus.UNSUPPORTED,
            fetched_at=datetime.now(ZoneInfo("Asia/Shanghai")), error_code="etf_not_in_catalog",
        )
    async with _slots, asyncio.timeout(HISTORY_TIMEOUT_SECONDS):
        display = await get_etf_kline(identity, days=730, include_today=False)
    market = MarketCode.SSE if identity.exchange == "SH" else MarketCode.SZSE
    bars = [
        RawDailyBar(
            code=code, market=market, trade_date=bar.date,
            open=Decimal(str(bar.open)), high=Decimal(str(bar.high)),
            low=Decimal(str(bar.low)), close=Decimal(str(bar.close)),
            price_tick=Decimal("0.001"), volume=bar.volume,
        )
        for bar in display.bars
    ] if display.status == "ready" else []
    status = (
        SourceStatus.SUCCESS_DATA if bars
        else SourceStatus.SUCCESS_EMPTY if display.status == "empty"
        else SourceStatus.FAILED
    )
    return EtfRetroDisplay(
        symbol=code, status=status, source=display.source or "tencent",
        fetched_at=display.fetched_at, bars=bars,
        data_start=bars[0].trade_date if bars else None,
        data_end=bars[-1].trade_date if bars else None,
        error_code=None if bars else f"etf_daily_{display.status}",
    )


async def load_history(
    code: str, instrument_type: Literal["stock", "etf"] = "stock"
) -> RawDailyDisplay:
    # Stocks keep the bare code as cache key; ETFs are namespaced so a fund and a
    # stock never share history.
    key = code if instrument_type == "stock" else f"etf:{code}"
    reader = _stock_history if instrument_type == "stock" else _etf_history
    async with _locks.setdefault(key, asyncio.Lock()):
        cached = _cache.get(key)
        if cached and time.monotonic() - cached[0] < 300:
            return cached[1]
        try:
            result = await reader(code)
        except Exception:
            if not cached or cached[1].status is not SourceStatus.SUCCESS_DATA:
                raise
            logger.exception("Retro refresh failed; retaining dated history: %s", key)
            result = cached[1].model_copy(update={"error_code": "retro_refresh_failed"})
        if (
            result.status is not SourceStatus.SUCCESS_DATA
            and cached
            and cached[1].status is SourceStatus.SUCCESS_DATA
        ):
            result = cached[1].model_copy(update={"error_code": "retro_refresh_failed"})
        # Cache empty/unsupported results too, so records of the same stock do not repeat requests.
        _cache[key] = (time.monotonic(), result)
        _cache.move_to_end(key)
        while len(_cache) > 100:
            _cache.popitem(last=False)
        return result


def _direction(consensus: str) -> int:
    text = consensus.lower()
    if text == "bullish" or "看涨" in text or "看多" in text:
        return 1
    if text == "bearish" or "看跌" in text or "看空" in text:
        return -1
    return 0


def _align(direction: int, move: float) -> Alignment:
    if not direction:
        return "no_direction"
    if move == 0:
        return "flat"
    return "same" if move * direction > 0 else "opposite"


def _pct(start: float, end: float) -> float:
    return round((end / start - 1) * 100, 4)


def _benchmark_change(
    closes: dict[date, float], start: date, end: date
) -> float | None:
    """CSI 300 change over exactly the stock's two closing dates, or None."""
    if start not in closes or end not in closes:
        return None
    return _pct(closes[start], closes[end])


def _horizons(
    subsequent: list[RawDailyBar], closes: dict[date, float], direction: int
) -> list[RetroHorizon]:
    first = subsequent[0]
    result: list[RetroHorizon] = []
    for days in HORIZON_TRADING_DAYS:
        if len(subsequent) <= days:
            result.append(RetroHorizon(trading_days=days, status="waiting"))
            continue
        end = subsequent[days]
        change = _pct(float(first.close), float(end.close))
        bench = _benchmark_change(closes, first.trade_date, end.trade_date)
        excess = None if bench is None else round(change - bench, 4)
        result.append(RetroHorizon(
            trading_days=days,
            status="observed",
            end_date=end.trade_date,
            end_price=float(end.close),
            change_pct=change,
            benchmark_change_pct=bench,
            excess_pct=excess,
            excess_alignment=None if excess is None else _align(direction, excess),
        ))
    return result


def build_observation(
    record: RetroRecord,
    history: RawDailyDisplay,
    benchmark: BenchmarkDaily | None = None,
) -> RetroObservation:
    recorded_date = (
        record.created_at.astimezone(ZoneInfo("Asia/Shanghai")).date()
        if record.created_at.tzinfo
        else record.created_at.date()
    )
    result = RetroObservation(
        record_id=record.record_id,
        stock_code=record.stock_code,
        recorded_date=recorded_date,
        status="unavailable",
        message="暂未取得历史日线，稍后会重新查看。",
        fetched_at=history.fetched_at,
        source=history.source,
    )
    if history.symbol != record.stock_code or any(
        b.code != record.stock_code for b in history.bars
    ):
        raise ValueError("Retro history belongs to another stock")
    if history.status is SourceStatus.UNSUPPORTED:
        result.message = (
            "当前ETF目录里找不到这只基金，暂时无法查看行情，其他记录照常更新。"
            if record.instrument_type == "etf"
            else "当前历史日线来源暂不支持这只股票，其他记录照常更新。"
        )
        return result
    if history.status is not SourceStatus.SUCCESS_DATA or not history.bars:
        return result
    dates = [bar.trade_date for bar in history.bars]
    if dates != sorted(set(dates)):
        raise ValueError("Retro history dates are duplicate or unordered")
    subsequent = [bar for bar in history.bars if bar.trade_date >= recorded_date]
    if not subsequent:
        result.status = "waiting"
        result.message = "还没有记录日期之后的完整收盘行情，拿到后自动更新。"
        return result
    first, latest = subsequent[0], subsequent[-1]
    if first.close <= 0 or latest.close <= 0:
        raise ValueError("Retro comparison requires positive closing prices")
    result.baseline_date, result.latest_date = first.trade_date, latest.trade_date
    result.baseline_price, result.latest_price = float(first.close), float(latest.close)
    if first.trade_date == latest.trade_date:
        result.status = "waiting"
        result.message = "已取得起点收盘价，拿到新的完整历史日线后自动比较。"
        return result
    result.change_pct = _pct(float(first.close), float(latest.close))
    result.status = "observed"
    result.message = (
        "按已取得的收盘日期比较。"
        if first.trade_date == recorded_date
        else "起点晚于记录日期，按下方实际取得的收盘区间比较。"
    )
    direction = _direction(record.consensus)
    result.alignment = _align(direction, float(latest.close) - float(first.close))
    closes = (
        {c.trade_date: c.close for c in benchmark.closes}
        if benchmark is not None and benchmark.status == "ok"
        else {}
    )
    result.benchmark_status = "ok" if closes else "unavailable"
    if not closes:
        result.message += BENCHMARK_UNAVAILABLE_NOTE
    bench = _benchmark_change(closes, first.trade_date, latest.trade_date)
    if bench is not None:
        result.benchmark_change_pct = bench
        result.excess_pct = round(result.change_pct - bench, 4)
        result.excess_alignment = _align(direction, result.excess_pct)
    result.horizons = _horizons(subsequent, closes, direction)
    return result


async def observe(record: RetroRecord) -> RetroObservation:
    try:
        history = await load_history(record.stock_code, record.instrument_type)
        benchmark: BenchmarkDaily | None = None
        try:
            benchmark = await load_benchmark()
        except Exception:
            logger.exception("CSI 300 benchmark unavailable for retro observation")
        result = build_observation(record, history, benchmark)
        if history.error_code == "retro_refresh_failed":
            result.message += "本次刷新未成功，保留上述日期的收盘价。"
        return result
    except Exception:
        logger.exception(
            "Retro observation unavailable: record=%s code=%s", record.record_id, record.stock_code
        )
        return RetroObservation(
            record_id=record.record_id,
            stock_code=record.stock_code,
            status="unavailable",
            message="这次行情没有更新成功，稍后可刷新。",
        )
