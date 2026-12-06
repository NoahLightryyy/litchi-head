from datetime import UTC, date, datetime
from unittest.mock import AsyncMock

import pytest

from backend import retro_observations as service
from backend.kline_display import RawDailyDisplay
from src.data.evidence import SourceStatus
from src.data.kline import RawDailyBar
from src.retro.models import RetroRecord


def record(**values):
    return RetroRecord(
        stock_code="300916", created_at=datetime(2026, 10, 7), consensus="Bullish", **values
    )


def history(*points):
    return RawDailyDisplay(
        symbol="300916",
        status=SourceStatus.SUCCESS_DATA,
        fetched_at=datetime.now(UTC),
        bars=[
            RawDailyBar(
                code="300916",
                market="SZSE",
                trade_date=d,
                open=p,
                high=p,
                low=p,
                close=p,
                volume=100,
            )
            for d, p in points
        ],
    )


def test_missing_original_price_has_explicit_baseline_without_mutation():
    original = record()
    before = original.model_dump()
    result = service.build_observation(
        original, history(("2026-10-06", 8), ("2026-10-08", 10), ("2026-10-26", 12))
    )
    assert result.status == "observed" and result.change_pct == 20
    assert result.baseline_date == date(2026, 10, 8) and result.alignment == "same"
    assert "晚于记录日期" in result.message
    assert original.model_dump() == before


@pytest.mark.parametrize(
    ("consensus", "latest", "alignment"),
    [
        ("Bearish", 9, "same"),
        ("看跌", 11, "opposite"),
        ("Bullish", 10, "flat"),
        ("Neutral", 11, "no_direction"),
    ],
)
def test_current_direction_not_final_outcome(consensus, latest, alignment):
    item = record()
    item.consensus = consensus
    result = service.build_observation(item, history(("2026-10-07", 10), ("2026-10-26", latest)))
    assert result.alignment == alignment
    assert item.outcome == "pending"


def test_waits_for_two_closes_and_converts_aware_creation_date():
    item = record()
    item.created_at = datetime(2026, 10, 6, 20, tzinfo=UTC)
    result = service.build_observation(item, history(("2026-10-07", 10)))
    assert result.status == "waiting" and result.change_pct is None
    assert result.recorded_date == date(2026, 10, 7)
    assert service.build_observation(item, history(("2026-10-06", 10))).status == "waiting"


def test_invalid_identity_order_and_zero_are_rejected():
    data = history(("2026-10-07", 10), ("2026-10-08", 11))
    data.symbol = "000001"
    with pytest.raises(ValueError):
        service.build_observation(record(), data)
    with pytest.raises(ValueError):
        service.build_observation(record(), history(("2026-10-08", 11), ("2026-10-07", 10)))
    with pytest.raises(ValueError):
        service.build_observation(record(), history(("2026-10-07", 0), ("2026-10-08", 10)))


@pytest.mark.asyncio
async def test_concurrent_same_stock_uses_one_source_request(monkeypatch):
    import asyncio

    service._cache.clear()
    service._locks.clear()
    reader = AsyncMock(return_value=history(("2026-10-07", 10)))
    monkeypatch.setattr(service, "run_sync", reader)
    await asyncio.gather(service.load_history("300916"), service.load_history("300916"))
    assert reader.await_count == 1
    service._cache.clear()
    service._locks.clear()


def test_route_partial_failure_does_not_hide_other_records(client, monkeypatch):
    from backend.routers import retro

    a, b = record(record_id="a"), record(record_id="b")
    store = AsyncMock()
    store.get.side_effect = [a, b, None]
    monkeypatch.setattr(retro, "_get_store", lambda: store)

    async def load(code):
        raise TimeoutError()

    monkeypatch.setattr(service, "load_history", load)
    result = client.get("/api/retro/observations?record_ids=a,b,missing")
    assert result.status_code == 200
    assert [r["status"] for r in result.json()["data"]] == [
        "unavailable",
        "unavailable",
        "not_found",
    ]
    store.update_outcome.assert_not_called()


@pytest.mark.parametrize("ids", ["a,a", "../x", ",", ",".join(str(i) for i in range(11))])
def test_route_bounds(client, ids):
    assert client.get("/api/retro/observations", params={"record_ids": ids}).status_code == 422


def test_unsupported_market_is_not_transient_retry():
    data = history()
    data.status = SourceStatus.UNSUPPORTED
    result = service.build_observation(record(), data)
    assert result.status == "unavailable" and "暂不支持" in result.message


@pytest.mark.asyncio
async def test_failed_refresh_retains_original_dates_and_single_flights_failures(monkeypatch):
    import asyncio

    service._cache.clear()
    service._locks.clear()
    original = history(("2026-10-07", 10), ("2026-10-26", 11))
    failed = original.model_copy(update={"status": SourceStatus.FAILED, "bars": []})
    reader = AsyncMock(return_value=failed)
    monkeypatch.setattr(service, "run_sync", reader)
    # 用“当前单调时钟 - 301 秒”表示已过期。不能写 0：单调时钟从开机算起，
    # 刚启动不到 5 分钟的机器（如 CI runner）会把时间戳 0 当成未过期。
    service._cache["300916"] = (service.time.monotonic() - 301, original)
    result = await service.observe(record())
    assert result.change_pct == 10 and result.latest_date == date(2026, 10, 26)
    assert result.fetched_at == original.fetched_at and "刷新未成功" in result.message
    service._cache.clear()
    reader.reset_mock()
    await asyncio.gather(service.load_history("300916"), service.load_history("300916"))
    assert reader.await_count == 1
    service._cache.clear()
    service._locks.clear()


# ── 固定观察期 + 沪深300 对比 ─────────────────────────────────────

from datetime import timedelta  # noqa: E402

from src.data.providers.tencent_benchmark_daily import BenchmarkClose, BenchmarkDaily  # noqa: E402


def trading_dates(n, start=date(2026, 10, 7)):
    days, current = [], start
    while len(days) < n:
        if current.weekday() < 5:
            days.append(current.isoformat())
        current += timedelta(days=1)
    return days


def benchmark(points, status="ok"):
    return BenchmarkDaily(
        status=status,
        fetched_at=datetime.now(UTC),
        closes=[BenchmarkClose(trade_date=d, close=p) for d, p in points],
    )


def test_fixed_horizons_report_excess_over_csi300():
    dates = trading_dates(30)
    # 股票每天 -1，指数每天 -2：股价跌了，但跑赢了大盘
    stock = history(*[(d, 100 - i) for i, d in enumerate(dates)])
    index = benchmark([(d, 4000 - 2 * i) for i, d in enumerate(dates)])
    item = record()
    item.consensus = "看跌"
    result = service.build_observation(item, stock, index)
    by_days = {h.trading_days: h for h in result.horizons}
    assert set(by_days) == {5, 20, 60}
    five = by_days[5]
    assert five.status == "observed" and five.end_date == date.fromisoformat(dates[5])
    assert five.change_pct == pytest.approx(-5.0)
    assert five.benchmark_change_pct == pytest.approx(-0.25)
    assert five.excess_pct == pytest.approx(-4.75)
    assert five.excess_alignment == "same"
    assert by_days[20].end_date == date.fromisoformat(dates[20])
    assert by_days[60].status == "waiting" and by_days[60].change_pct is None
    # 起点到最新也给出超额，原有的绝对方向标签保持不变
    assert result.alignment == "same" and result.excess_pct is not None
    assert result.benchmark_status == "ok"


def test_bullish_call_that_lagged_the_market_is_opposite_by_excess():
    dates = trading_dates(8)
    stock = history(*[(d, 10 + 0.1 * i) for i, d in enumerate(dates)])
    index = benchmark([(d, 4000 * (1 + 0.05 * i)) for i, d in enumerate(dates)])
    result = service.build_observation(record(), stock, index)
    five = result.horizons[0]
    assert five.change_pct > 0 and five.excess_pct < 0
    assert five.excess_alignment == "opposite"
    assert result.alignment == "same"


def test_missing_benchmark_keeps_stock_change_without_excess():
    dates = trading_dates(8)
    stock = history(*[(d, 10 + i) for i, d in enumerate(dates)])
    for bench in (None, benchmark([], status="failed")):
        result = service.build_observation(record(), stock, bench)
        five = result.horizons[0]
        assert five.status == "observed" and five.change_pct == pytest.approx(50.0)
        assert five.excess_pct is None and five.excess_alignment is None
        assert result.benchmark_status == "unavailable" and "沪深300" in result.message


def test_benchmark_without_the_exact_closing_date_gives_no_excess():
    dates = trading_dates(8)
    stock = history(*[(d, 10 + i) for i, d in enumerate(dates)])
    index = benchmark([(d, 4000) for d in dates if d != dates[5]])
    five = service.build_observation(record(), stock, index).horizons[0]
    assert five.change_pct is not None and five.excess_pct is None


def test_neutral_call_has_excess_but_no_direction():
    dates = trading_dates(8)
    item = record()
    item.consensus = "观望"
    result = service.build_observation(
        item,
        history(*[(d, 10) for d in dates]),
        benchmark([(d, 4000 - i) for i, d in enumerate(dates)]),
    )
    assert result.horizons[0].excess_alignment == "no_direction"
    assert result.horizons[0].excess_pct > 0


@pytest.mark.asyncio
async def test_observe_survives_benchmark_failure(monkeypatch):
    dates = trading_dates(8)

    async def stock(code, instrument_type="stock"):
        return history(*[(d, 10 + i) for i, d in enumerate(dates)])

    async def broken():
        raise TimeoutError()

    monkeypatch.setattr(service, "load_history", stock)
    monkeypatch.setattr(service, "load_benchmark", broken)
    result = await service.observe(record())
    assert result.status == "observed" and result.horizons[0].change_pct == pytest.approx(50.0)
    assert result.benchmark_status == "unavailable"


# ── ETF 复盘 ────────────────────────────────────────────────────

from backend.etf_contract import EtfDailyBar, EtfKlineDisplay  # noqa: E402


def etf_record(**values):
    return RetroRecord(
        record_id="e", stock_code="560780", instrument_type="etf",
        created_at=datetime(2026, 10, 7), consensus="看跌", **values,
    )


def etf_display(identity, status="ready", source="sina", points=()):
    from backend.etf_contract import EtfKlineDiagnostic

    bars = [
        EtfDailyBar(date=d, open=p, high=p, low=p, close=p, volume=100) for d, p in points
    ]
    return EtfKlineDisplay(
        identity=identity, status=status, source=source if bars else None,
        fetched_at=datetime.now(UTC), requested_start=date(2025, 1, 1),
        requested_end=date(2026, 12, 3), bars=bars,
        data_start=bars[0].date if bars else None, data_end=bars[-1].date if bars else None,
        diagnostics=[EtfKlineDiagnostic(source=source, status="success" if bars else "empty")],
        limitations=[],
    )


def etf_identity():
    from backend.etf_contract import EtfIdentity

    return EtfIdentity(code="560780", symbol="sh560780", exchange="SH", name="半导体设备ETF广发")


@pytest.mark.asyncio
async def test_etf_record_reads_etf_daily_and_reports_its_source(monkeypatch):
    service._cache.clear()
    service._locks.clear()
    identity = etf_identity()
    dates = trading_dates(8)

    async def catalog_lookup(code):
        assert code == "560780"
        return identity

    async def etf_kline(found, days, include_today):
        assert found is identity and include_today is False
        points = [(d, round(1.0 + 0.01 * i, 3)) for i, d in enumerate(dates)]
        return etf_display(identity, points=points)

    async def stock_history(code):
        raise AssertionError("ETF must not use the stock daily source")

    monkeypatch.setattr(service, "_etf_identity", catalog_lookup)
    monkeypatch.setattr(service, "get_etf_kline", etf_kline)
    monkeypatch.setattr(service, "_stock_history", stock_history)
    monkeypatch.setattr(service, "load_benchmark", AsyncMock(return_value=benchmark(
        [(d, 4000) for d in dates])))
    result = await service.observe(etf_record())
    assert result.status == "observed" and result.source == "sina"
    assert result.horizons[0].change_pct == pytest.approx(5.0)
    assert result.horizons[0].excess_alignment == "opposite"
    service._cache.clear()
    service._locks.clear()


@pytest.mark.asyncio
async def test_etf_and_stock_with_same_code_do_not_share_cache(monkeypatch):
    service._cache.clear()
    service._locks.clear()
    identity = etf_identity()
    monkeypatch.setattr(service, "_etf_identity", AsyncMock(return_value=identity))
    monkeypatch.setattr(service, "get_etf_kline", AsyncMock(
        return_value=etf_display(identity, points=[("2026-10-07", 1.0)])))
    stock = AsyncMock(return_value=history(("2026-10-07", 10)))
    monkeypatch.setattr(service, "_stock_history", stock)
    await service.load_history("560780", "etf")
    await service.load_history("560780")
    stock.assert_awaited_once()
    service._cache.clear()
    service._locks.clear()


@pytest.mark.asyncio
async def test_etf_missing_from_catalog_is_unsupported(monkeypatch):
    service._cache.clear()
    service._locks.clear()
    monkeypatch.setattr(service, "_etf_identity", AsyncMock(return_value=None))
    data = await service.load_history("560780", "etf")
    assert data.status is SourceStatus.UNSUPPORTED
    result = service.build_observation(etf_record(), data)
    assert result.status == "unavailable" and "ETF" in result.message
    service._cache.clear()
    service._locks.clear()
