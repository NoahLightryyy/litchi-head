"""Whole-market screening funnel: cheap bulk filters first, then per-stock checks.

Order matters for speed and rate limits: whole-market filings (a few bulk calls)
remove most companies; only the top ``pre_pool_size`` by fundamentals get the
per-stock daily bars and valuation history.
"""

from __future__ import annotations

import logging
import math
import os
import threading
from collections.abc import Callable
from concurrent.futures import ThreadPoolExecutor
from datetime import date, datetime
from pathlib import Path
from types import ModuleType
from typing import Any, cast
from zoneinfo import ZoneInfo

import pandas as pd
import yaml

from backend.market_funnel_contract import (
    FunnelCandidate,
    FunnelRun,
    FunnelScore,
    FunnelSettings,
    FunnelStep,
    FunnelThresholds,
    FunnelWeights,
)

logger = logging.getLogger(__name__)
SHANGHAI = ZoneInfo("Asia/Shanghai")
GROWTH_CAP = 100.0  # one year above +100% counts as +100%, so a one-off jump cannot dominate
SETTINGS_PATH = Path(os.getenv("LITCHI_FUNNEL_SETTINGS", "config/market_funnel.yaml"))
LATEST_PATH = Path(os.getenv("LITCHI_FUNNEL_LATEST", "data/cache/market_funnel/latest.json"))


# ───────────────────────── helpers ─────────────────────────
def num(x: Any) -> float | None:
    try:
        v = float(x)
    except (TypeError, ValueError):
        return None
    return None if math.isnan(v) or math.isinf(v) else v


def lerp(v: float | None, v0: float, v1: float) -> float:
    """0 at v0, 1 at v1, linear in between; v1 < v0 means smaller is better."""
    if v is None:
        return 0.0
    return min(1.0, max(0.0, (v - v0) / (v1 - v0)))


def load_settings(path: Path = SETTINGS_PATH) -> FunnelSettings:
    if not path.exists():
        return FunnelSettings()
    try:
        raw = yaml.safe_load(path.read_text(encoding="utf-8")) or {}
    except yaml.YAMLError as exc:
        raise ValueError(f"YAML 格式错误：{exc}") from exc
    return FunnelSettings.model_validate(raw)


def _date(s: str) -> date:
    return datetime.strptime(s, "%Y%m%d").date()


# ───────────────────────── fundamentals table ─────────────────────────
def numeric(values: Any) -> pd.Series:
    """pd.to_numeric(errors="coerce") typed as a Series for pyright."""
    return cast(pd.Series, pd.to_numeric(values, errors="coerce"))


def build_fundamentals(
    annual: list[pd.DataFrame],
    latest: pd.DataFrame,
    latest_last_year: pd.DataFrame,
    balance: pd.DataFrame,
) -> pd.DataFrame:
    """One row per company from bulk filings. ``annual`` is newest first, length 3."""
    y0 = annual[0]
    t = pd.DataFrame(index=y0.index)
    t["name"] = y0["股票简称"]
    t["industry"] = y0["所处行业"]
    for i, y in enumerate(annual):
        t[f"roe{i}"] = pd.to_numeric(y["净资产收益率"], errors="coerce")
        t[f"rev{i}"] = pd.to_numeric(y["营业总收入-同比增长"], errors="coerce")
        t[f"np{i}"] = pd.to_numeric(y["净利润-同比增长"], errors="coerce")
    eps = numeric(y0["每股收益"])
    t["ocf_ratio"] = (numeric(y0["每股经营现金流量"]) / eps).where(eps > 0)
    t["gm"] = pd.to_numeric(y0["销售毛利率"], errors="coerce")
    t["debt"] = pd.to_numeric(balance["资产负债率"], errors="coerce")
    t["q_np_yoy"] = pd.to_numeric(latest["净利润-同比增长"], errors="coerce")
    t["q_rev_yoy"] = pd.to_numeric(latest["营业总收入-同比增长"], errors="coerce")
    t["q_gm"] = pd.to_numeric(latest["销售毛利率"], errors="coerce")
    t["q_gm_ly"] = pd.to_numeric(latest_last_year["销售毛利率"], errors="coerce")
    q_eps = numeric(latest["每股收益"])
    t["q_ocf_ratio"] = (numeric(latest["每股经营现金流量"]) / q_eps).where(q_eps > 0)
    t["roe_min"] = t[["roe0", "roe1", "roe2"]].min(axis=1)
    t["roe_avg"] = t[["roe0", "roe1", "roe2"]].mean(axis=1)
    t["rev_avg"] = t[["rev0", "rev1", "rev2"]].clip(upper=GROWTH_CAP).mean(axis=1)
    t["rev_min"] = t[["rev0", "rev1", "rev2"]].min(axis=1)
    t["np_avg"] = t[["np0", "np1", "np2"]].clip(upper=GROWTH_CAP).mean(axis=1)
    return t


def apply_filters(t: pd.DataFrame, th: FunnelThresholds) -> tuple[pd.DataFrame, list[FunnelStep]]:
    steps = [FunnelStep(label="有年报数据的公司（含新三板、北交所）", remaining=len(t))]

    def step(label: str, mask: Any) -> None:
        nonlocal t
        t = cast(pd.DataFrame, t[pd.Series(mask, index=t.index).fillna(False).astype(bool)])
        steps.append(FunnelStep(label=label, remaining=len(t)))

    step("只保留沪深A股（主板/创业板/科创板）", t.index.str[:2].isin(["60", "00", "30", "68"]))
    step("排雷：剔除ST/退市", ~t["name"].fillna("").str.contains("ST|退"))
    keywords = "|".join(th.exclude_industry_keywords) or "^$"
    step("剔除金融、地产等特殊行业", ~t["industry"].fillna("").str.contains(keywords))
    step(f"ROE 连续3年 ≥ {th.roe_min:g}%", t["roe_min"] >= th.roe_min)
    step(
        f"营收增速：3年平均 ≥ {th.revenue_growth_min:g}%，"
        f"且没有一年低于 {th.revenue_growth_floor:g}%",
        (t["rev_avg"] >= th.revenue_growth_min) & (t["rev_min"] >= th.revenue_growth_floor),
    )
    step(f"净利润增速：3年平均 ≥ {th.profit_growth_min:g}%", t["np_avg"] >= th.profit_growth_min)
    step(
        f"最新一期净利润同比 ≥ {th.latest_profit_yoy_min:g}%",
        t["q_np_yoy"] >= th.latest_profit_yoy_min,
    )
    step(f"利润质量：经营现金流/净利润 ≥ {th.ocf_ratio_min:g}", t["ocf_ratio"] >= th.ocf_ratio_min)
    step(f"财务安全：资产负债率 ≤ {th.debt_ratio_max:g}%", t["debt"] <= th.debt_ratio_max)
    return t, steps


# ───────────────────────── per-stock market metrics ─────────────────────────
def market_metrics(bars: pd.DataFrame, valuation: pd.DataFrame | None) -> dict[str, Any]:
    """Liquidity, activity, drawdown and valuation-percentile figures from daily data."""
    out: dict[str, Any] = {}
    if len(bars) < 30:
        return out
    close, vol = bars["close"].astype(float), bars["volume"].astype(float)
    out["listed_days"] = len(bars)
    out["last_trade_date"] = pd.Timestamp(bars["date"].iloc[-1]).date()
    out["close"] = num(close.iloc[-1])
    out["avg_amount_yi"] = num(bars["amount"].iloc[-20:].astype(float).mean() / 1e8)
    prev5 = vol.iloc[-6:-1].mean()
    out["volume_ratio"] = num(vol.iloc[-1] / prev5) if prev5 else None
    turnover = bars["turnover"].astype(float) * 100  # Tencent reports a ratio
    out["turnover_pct"] = num(turnover.iloc[-1])
    out["turnover_percentile"] = num((turnover.iloc[-250:] <= turnover.iloc[-1]).mean() * 100)
    out["change_20d_pct"] = (
        num((close.iloc[-1] / close.iloc[-21] - 1) * 100) if len(close) > 21 else None
    )
    out["max_drawdown_5y_pct"] = num(-(close / close.cummax() - 1).min() * 100)
    if valuation is not None and len(valuation):
        pe = num(valuation["PE(TTM)"].iloc[-1])
        out["pe_ttm"] = pe
        cutoff = valuation["数据日期"].iloc[-1] - pd.Timedelta(days=365 * 5)
        window = numeric(valuation.loc[valuation["数据日期"] >= cutoff, "PE(TTM)"])
        window = window[window > 0]
        if pe is not None and pe > 0 and len(window) > 100:
            out["pe_percentile_5y"] = num((window <= pe).mean() * 100)
    return out


# ───────────────────────── scoring ─────────────────────────
def _volume_ratio_score(x: float | None) -> float:
    if x is None:
        return 0.0
    if 1 <= x <= 2.5:
        return 1.0
    if 0.8 <= x < 1:
        return 0.6
    if 2.5 < x <= 5:
        return 0.5
    return 0.3 if x < 0.8 else 0.0  # above 5: abnormal volume


def _turnover_score(x: float | None) -> float:
    if x is None:
        return 0.0
    if 1 <= x <= 7:
        return 1.0
    if 7 < x <= 15:
        return 0.5
    return 0.4 if x < 1 else 0.0  # above 15%: speculative


def _margin_score(chg: float | None) -> float:
    if chg is None:
        return 0.5  # not a margin-trading target: neutral
    if chg > 30:
        return 0.6  # leverage flooding in too fast
    return lerp(chg, -10, 10)


def score(
    f: pd.Series, m: dict[str, Any], margin_chg: float | None, w: FunnelWeights
) -> tuple[FunnelScore, float | None]:
    fundamental = (
        lerp(num(f["roe_avg"]), 10, 25) * 0.375
        + lerp(num(f["rev_avg"]), 10, 30) * 0.25
        + lerp(num(f["np_avg"]), 10, 30) * 0.25
        + lerp(num(f["ocf_ratio"]), 0.8, 1.5) * 0.125
    ) * w.fundamental
    pe, pe_pct, np_avg = m.get("pe_ttm"), m.get("pe_percentile_5y"), num(f["np_avg"])
    peg = pe / np_avg if pe is not None and pe > 0 and np_avg is not None and np_avg > 0 else None
    if pe is None or pe <= 0:
        valuation = 0.0
    else:
        pct_part = lerp(pe_pct, 90, 10) * 0.6 if pe_pct is not None else 0.3
        valuation = (pct_part + lerp(peg, 2.5, 0.8) * 0.4) * w.valuation
    activity = (
        _volume_ratio_score(m.get("volume_ratio")) * 0.5
        + _turnover_score(m.get("turnover_pct")) * 0.5
    ) * w.activity
    funds = _margin_score(margin_chg) * w.funds
    total = fundamental + valuation + activity + funds
    return (
        FunnelScore(
            fundamental=round(fundamental, 1),
            valuation=round(valuation, 1),
            activity=round(activity, 1),
            funds=round(funds, 1),
            total=round(total, 1),
        ),
        peg,
    )


def build_candidate(
    code: str, f: pd.Series, m: dict[str, Any], margin_chg: float | None, w: FunnelWeights
) -> FunnelCandidate:
    sc, peg = score(f, m, margin_chg, w)
    industry = f.get("industry")
    return FunnelCandidate(
        code=code,
        name=str(f["name"]),
        industry=str(industry) if isinstance(industry, str) else None,
        score=sc,
        roe_pct=[num(f[f"roe{i}"]) for i in range(3)],
        revenue_yoy_pct=[num(f[f"rev{i}"]) for i in range(3)],
        profit_yoy_pct=[num(f[f"np{i}"]) for i in range(3)],
        ocf_to_profit=num(f["ocf_ratio"]),
        debt_ratio_pct=num(f["debt"]),
        gross_margin_pct=num(f["gm"]),
        latest_profit_yoy_pct=num(f["q_np_yoy"]),
        latest_revenue_yoy_pct=num(f["q_rev_yoy"]),
        close=m.get("close"),
        last_trade_date=m.get("last_trade_date"),
        avg_amount_yi=m.get("avg_amount_yi"),
        volume_ratio=m.get("volume_ratio"),
        turnover_pct=m.get("turnover_pct"),
        turnover_percentile=m.get("turnover_percentile"),
        change_20d_pct=m.get("change_20d_pct"),
        pe_ttm=m.get("pe_ttm"),
        pe_percentile_5y=m.get("pe_percentile_5y"),
        peg=num(peg),
        margin_change_20d_pct=num(margin_chg),
        max_drawdown_5y_pct=m.get("max_drawdown_5y_pct"),
    )


# ───────────────────────── full run ─────────────────────────
def _sources() -> ModuleType:
    from src.data.providers import market_funnel_sources  # noqa: PLC0415

    return market_funnel_sources


def fundamentals_snapshot(src: ModuleType | None = None) -> tuple[pd.DataFrame, list[str], str]:
    """(fundamentals table, annual report dates newest first, latest report date)."""
    src = src or _sources()
    annual = src.disclosed_report_dates(3, annual_only=True)
    if len(annual) < 3:
        raise RuntimeError("年报数据不足3年，无法筛选")
    latest = src.disclosed_report_dates(1, annual_only=False)[0]
    t = build_fundamentals(
        [src.earnings_report(d) for d in annual],
        src.earnings_report(latest),
        src.earnings_report(src.same_period_last_year(latest)),
        src.balance_sheet(annual[0]),
    )
    return t, annual, latest


def run_funnel(settings: FunnelSettings, src: ModuleType | None = None) -> FunnelRun:
    src = src or _sources()
    th, w = settings.thresholds, settings.weights
    started = datetime.now(SHANGHAI)
    warnings: list[str] = []
    t, annual, latest = fundamentals_snapshot(src)
    passed, steps = apply_filters(t, th)

    pre = passed.assign(_pre=[score(r, {}, None, w)[0].fundamental for _, r in passed.iterrows()])
    pool = pre.sort_values("_pre", ascending=False).head(th.pre_pool_size)

    try:
        margin_chg, margin_window = src.margin_change_20d()
    except Exception:
        logger.warning("margin data unavailable", exc_info=True)
        margin_chg, margin_window = None, None
    if margin_chg is None:
        warnings.append("融资余额数据暂未取到，资金分按中性计")

    def metrics(code: str) -> dict[str, Any]:
        try:
            bars = src.daily_bars(code)
        except Exception:
            logger.warning("daily bars %s unavailable", code, exc_info=True)
            return {}
        try:
            val = src.valuation_history(code)
        except Exception:
            logger.warning("valuation %s unavailable", code, exc_info=True)
            val = None
        return market_metrics(bars, val)

    with ThreadPoolExecutor(max_workers=4) as ex:
        mm = dict(zip(pool.index, ex.map(metrics, pool.index), strict=True))

    missing = [c for c, m in mm.items() if not m]
    if missing:
        warnings.append(f"{len(missing)} 只股票行情获取失败，未参与排名：{'、'.join(missing[:5])}")
    candidates: list[FunnelCandidate] = []
    for code, f in pool.iterrows():
        m = mm.get(str(code)) or {}
        if (
            not m
            or (m.get("avg_amount_yi") or 0) < th.min_avg_amount_yi
            or m.get("listed_days", 0) < th.min_listed_days
        ):
            continue
        mc = num(margin_chg.get(code)) if margin_chg is not None else None
        candidates.append(build_candidate(str(code), f, m, mc, w))
    steps.append(
        FunnelStep(
            label=(
                f"基本面前{len(pool)}名中：日均成交额 ≥ {th.min_avg_amount_yi:g}亿、"
                f"上市满{th.min_listed_days}个交易日"
            ),
            remaining=len(candidates),
        )
    )
    candidates.sort(key=lambda c: c.score.total, reverse=True)
    return FunnelRun(
        status="succeeded",
        message=f"筛出 {min(len(candidates), th.top_n)} 只研究候选",
        started_at=started,
        finished_at=datetime.now(SHANGHAI),
        annual_report_dates=[_date(d) for d in annual],
        latest_report_date=_date(latest),
        margin_window=margin_window,
        steps=steps,
        candidates=candidates[: th.top_n],
        warnings=warnings,
        settings=settings,
    )


# ───────────────────────── runtime (one run at a time) ─────────────────────────
class FunnelRuntime:
    """Holds the latest run; refreshes run in a background thread, one at a time."""

    def __init__(
        self, latest_path: Path = LATEST_PATH, runner: Callable[[], FunnelRun] | None = None
    ) -> None:
        self._path = latest_path
        self._runner = runner or (lambda: run_funnel(load_settings()))
        self._lock = threading.Lock()
        self._latest = self._load()

    def _load(self) -> FunnelRun:
        try:
            run = FunnelRun.model_validate_json(self._path.read_text(encoding="utf-8"))
        except FileNotFoundError:
            return FunnelRun(status="idle", message="还没有运行过筛选")
        except Exception:
            logger.warning("latest funnel run unreadable", exc_info=True)
            return FunnelRun(status="idle", message="还没有运行过筛选")
        if run.status == "running":  # the process stopped mid-run
            return run.model_copy(
                update={"status": "failed", "message": "上次筛选在运行中被中断，请重新运行"}
            )
        return run

    def _save(self, run: FunnelRun) -> None:
        self._path.parent.mkdir(parents=True, exist_ok=True)
        self._path.write_text(run.model_dump_json(), encoding="utf-8")

    @property
    def latest(self) -> FunnelRun:
        return self._latest

    def run_now(self) -> FunnelRun:
        """Run synchronously (used by the daily digest). Waits if a run is in progress."""
        with self._lock:
            return self._execute()

    def start(self) -> bool:
        """Start a background run. False if one is already running."""
        if not self._lock.acquire(blocking=False):
            return False

        def work() -> None:
            try:
                self._execute()
            finally:
                self._lock.release()

        threading.Thread(target=work, name="market-funnel", daemon=True).start()
        return True

    def _execute(self) -> FunnelRun:
        previous = self._latest
        self._latest = FunnelRun(
            status="running",
            message="正在筛选：首次运行要下载全市场财报，约5~10分钟",
            started_at=datetime.now(SHANGHAI),
        )
        try:
            run = self._runner()
        except Exception as exc:
            logger.exception("market funnel run failed")
            failed = FunnelRun(
                status="failed",
                message=f"筛选失败：{type(exc).__name__}: {exc}"[:300],
                started_at=self._latest.started_at,
                finished_at=datetime.now(SHANGHAI),
            )
            # keep showing the last good result, clearly marked as stale
            if previous.status == "succeeded" and previous.finished_at is not None:
                kept = previous.model_copy(
                    update={
                        "warnings": [
                            f"最近一次刷新失败（{failed.message}），"
                            f"下面是 {previous.finished_at:%m-%d %H:%M} 的结果",
                            *[w for w in previous.warnings if not w.startswith("最近一次刷新失败")],
                        ]
                    }
                )
                self._latest = kept
                self._save(kept)
            else:
                self._latest = failed
                self._save(failed)
            return failed
        self._latest = run
        self._save(run)
        return run


_runtime: FunnelRuntime | None = None


def get_runtime() -> FunnelRuntime:
    global _runtime
    if _runtime is None:
        _runtime = FunnelRuntime()
    return _runtime
