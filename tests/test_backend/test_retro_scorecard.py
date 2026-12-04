from datetime import UTC, date, datetime
from unittest.mock import AsyncMock

import pytest

from backend import retro_scorecard as scorecard
from backend.retro_observation_contract import RetroHorizon, RetroObservation
from src.retro.models import RetroRecord


def rec(record_id, code, created, consensus):
    return RetroRecord(
        record_id=record_id, stock_code=code, created_at=created, consensus=consensus
    )


def obs(record_id, code, recorded, excess5, status="observed", excess20=None):
    def horizon(days, excess):
        if excess is None:
            return RetroHorizon(trading_days=days, status="waiting")
        return RetroHorizon(
            trading_days=days,
            status="observed",
            change_pct=excess,
            benchmark_change_pct=0.0,
            excess_pct=excess,
        )

    return RetroObservation(
        record_id=record_id,
        stock_code=code,
        status=status,
        message="",
        recorded_date=recorded,
        horizons=[horizon(5, excess5), horizon(20, excess20), horizon(60, None)],
    )


def test_scorecard_counts_one_call_per_stock_per_day_and_scores_by_excess():
    d = date(2026, 10, 7)
    records = [
        # 同一天同一只股票跑了两次：只算最后一次
        rec("a1", "600126", datetime(2026, 10, 7, 9), "Bullish"),
        rec("a2", "600126", datetime(2026, 10, 7, 11), "看跌"),
        rec("b", "300750", datetime(2026, 10, 7, 9), "Bearish"),
        rec("c", "002885", datetime(2026, 10, 7, 9), "Bullish"),
        rec("n", "600519", datetime(2026, 10, 7, 9), "观望"),
        rec("u", "920344", datetime(2026, 10, 7, 9), "看跌"),
    ]
    observations = [
        obs("a1", "600126", d, 9.0),
        obs("a2", "600126", d, -3.0, excess20=-6.0),  # 看跌 + 跑输 → 同向
        obs("b", "300750", d, 2.0),  # 看跌 + 跑赢 → 反向
        obs("c", "002885", d, 4.0),  # 看多 + 跑赢 → 同向
        obs("n", "600519", d, 1.0),  # 观望：不计命中率
        obs("u", "920344", d, None, status="unavailable"),
    ]
    card = scorecard.build_scorecard(records, observations)
    assert card.records_total == 6 and card.independent_calls == 5
    assert card.unavailable == 1
    five = next(h for h in card.horizons if h.trading_days == 5)
    assert five.directional_observed == 3 and five.excess_same == 2
    assert five.hit_rate == pytest.approx(2 / 3, abs=1e-4)
    assert five.bearish.count == 2 and five.bearish.avg_excess_pct == pytest.approx(-0.5)
    assert five.bullish.count == 1 and five.bullish.avg_excess_pct == pytest.approx(4.0)
    assert five.neutral.count == 1 and five.neutral.avg_excess_pct == pytest.approx(1.0)
    twenty = next(h for h in card.horizons if h.trading_days == 20)
    assert twenty.directional_observed == 1 and twenty.waiting == 3
    sixty = next(h for h in card.horizons if h.trading_days == 60)
    assert sixty.hit_rate is None
    assert card.sample_sufficient is False and "样本" in card.sample_note


def test_scorecard_ignores_calls_without_excess():
    d = date(2026, 10, 7)
    o = obs("x", "600126", d, None)
    o.horizons[0] = RetroHorizon(trading_days=5, status="observed", change_pct=3.0)
    card = scorecard.build_scorecard([rec("x", "600126", datetime(2026, 10, 7), "看跌")], [o])
    five = card.horizons[0]
    assert five.directional_observed == 0 and five.missing_benchmark == 1


def test_scorecard_route(client, monkeypatch):
    from backend.routers import retro

    records = [rec("a", "600126", datetime(2026, 10, 7, tzinfo=UTC), "看跌")]
    store = AsyncMock()
    store.list_records.return_value = records
    monkeypatch.setattr(retro, "_get_store", lambda: store)

    async def observe(record):
        return obs(record.record_id, record.stock_code, date(2026, 10, 7), -2.0)

    monkeypatch.setattr(scorecard, "observe", observe)
    result = client.get("/api/retro/scorecard")
    assert result.status_code == 200
    body = result.json()["data"]
    assert body["benchmark"] == "csi300" and body["independent_calls"] == 1
    assert body["horizons"][0]["hit_rate"] == 1.0
    store.update_outcome.assert_not_called()


def test_scorecard_route_failure_is_reported(client, monkeypatch):
    from backend.routers import retro

    store = AsyncMock()
    store.list_records.side_effect = OSError("disk")
    monkeypatch.setattr(retro, "_get_store", lambda: store)
    result = client.get("/api/retro/scorecard")
    assert result.status_code == 500 and "成绩" in result.json()["detail"]
