"""Aggregate retro scorecard: how past calls did against the CSI 300.

Each stock counts once per Shanghai calendar day (the latest run of that day),
so repeated runs of the same question do not inflate the sample. Only
Bullish/Bearish calls with an excess return enter the hit rate; neutral calls
are reported by their average excess alone.
"""

from __future__ import annotations

import asyncio
import logging
from datetime import date
from typing import Literal

from pydantic import BaseModel, ConfigDict, Field

from backend.retro_observation_contract import (
    HORIZON_TRADING_DAYS,
    RetroObservation,
)
from backend.retro_observations import _direction, observe
from src.retro.models import RetroRecord

logger = logging.getLogger(__name__)

MIN_SAMPLE = 30


class GroupScore(BaseModel):
    model_config = ConfigDict(allow_inf_nan=False)
    count: int = 0
    avg_excess_pct: float | None = None


class HorizonScore(BaseModel):
    model_config = ConfigDict(allow_inf_nan=False)
    trading_days: Literal[5, 20, 60]
    directional_observed: int = 0
    excess_same: int = 0
    hit_rate: float | None = None
    waiting: int = 0
    missing_benchmark: int = 0
    bullish: GroupScore = Field(default_factory=GroupScore)
    bearish: GroupScore = Field(default_factory=GroupScore)
    neutral: GroupScore = Field(default_factory=GroupScore)


class RetroScorecard(BaseModel):
    model_config = ConfigDict(allow_inf_nan=False)
    benchmark: Literal["csi300"] = "csi300"
    records_total: int
    independent_calls: int
    unavailable: int
    horizons: list[HorizonScore]
    min_sample: int = MIN_SAMPLE
    sample_sufficient: bool
    sample_note: str


def _independent(
    records: list[RetroRecord], observations: dict[str, RetroObservation]
) -> list[tuple[RetroRecord, RetroObservation]]:
    """Keep the latest record per (stock, recorded date)."""
    latest: dict[tuple[str, date | None], tuple[RetroRecord, RetroObservation]] = {}
    for record in sorted(records, key=lambda r: r.created_at.timestamp()):
        observation = observations.get(record.record_id)
        if observation is None:
            continue
        latest[(record.stock_code, observation.recorded_date)] = (record, observation)
    return list(latest.values())


def _group(values: list[float]) -> GroupScore:
    if not values:
        return GroupScore()
    return GroupScore(count=len(values), avg_excess_pct=round(sum(values) / len(values), 4))


def build_scorecard(
    records: list[RetroRecord], observations: list[RetroObservation]
) -> RetroScorecard:
    calls = _independent(records, {o.record_id: o for o in observations})
    horizons: list[HorizonScore] = []
    for days in HORIZON_TRADING_DAYS:
        score = HorizonScore(trading_days=days)
        groups: dict[int, list[float]] = {1: [], -1: [], 0: []}
        for record, observation in calls:
            horizon = next((h for h in observation.horizons if h.trading_days == days), None)
            if observation.status != "observed" or horizon is None:
                if observation.status in ("observed", "waiting"):
                    score.waiting += 1
                continue
            if horizon.status == "waiting":
                score.waiting += 1
                continue
            if horizon.excess_pct is None:
                score.missing_benchmark += 1
                continue
            direction = _direction(record.consensus)
            groups[direction].append(horizon.excess_pct)
            if direction:
                score.directional_observed += 1
                score.excess_same += int(horizon.excess_pct * direction > 0)
        if score.directional_observed:
            score.hit_rate = round(score.excess_same / score.directional_observed, 4)
        score.bullish, score.bearish, score.neutral = (
            _group(groups[1]), _group(groups[-1]), _group(groups[0])
        )
        horizons.append(score)
    largest = max(h.directional_observed for h in horizons)
    sufficient = largest >= MIN_SAMPLE
    note = (
        f"已有 {largest} 次有方向的判断可以比较，样本达到 {MIN_SAMPLE} 次的参考线。"
        if sufficient
        else f"样本只有 {largest} 次有方向的判断可以比较，少于 {MIN_SAMPLE} 次，"
        "命中率波动很大，只能看趋势，不能当作准确率。"
    )
    return RetroScorecard(
        records_total=len(records),
        independent_calls=len(calls),
        unavailable=sum(1 for _, o in calls if o.status in ("unavailable", "not_found")),
        horizons=horizons,
        sample_sufficient=sufficient,
        sample_note=note,
    )


async def compute_scorecard(records: list[RetroRecord]) -> RetroScorecard:
    observations = await asyncio.gather(*(observe(record) for record in records))
    return build_scorecard(records, list(observations))
