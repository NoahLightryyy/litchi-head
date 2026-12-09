"""Whole-market funnel: filters, metrics, scoring, runtime and API contract (offline)."""

from __future__ import annotations

import threading
from datetime import datetime
from pathlib import Path
from types import SimpleNamespace
from typing import Any
from unittest.mock import patch

import numpy as np
import pandas as pd
import pytest

from backend import market_funnel as mf
from backend.market_funnel_contract import (
    FunnelRun,
    FunnelSettings,
    FunnelThresholds,
    FunnelWeights,
)


# ───────────────────────── fixtures ─────────────────────────
def _company(
    code: str,
    name: str,
    industry: str = "白酒Ⅱ",
    *,
    roe: float = 20,
    rev: float = 20,
    np_: float = 20,
    eps: float = 1.0,
    ocfps: float = 1.2,
    gm: float = 50,
) -> dict[str, Any]:
    return {
        "股票代码": code,
        "股票简称": name,
        "所处行业": industry,
        "净资产收益率": roe,
        "营业总收入-同比增长": rev,
        "净利润-同比增长": np_,
        "每股收益": eps,
        "每股经营现金流量": ocfps,
        "销售毛利率": gm,
    }


COMPANIES = [
    _company("600001", "好公司A", roe=30, rev=30, np_=30, ocfps=1.6),
    _company("000002", "好公司B", roe=15, rev=15, np_=15),
    _company("300003", "*ST坏账"),
    _company("830004", "新三板公司"),
    _company("600005", "某银行", industry="银行Ⅱ"),
    _company("600006", "低ROE", roe=5),
    _company("600007", "现金差", ocfps=0.3),
    _company("600008", "高负债"),
    _company("600009", "成交冷清"),
]


def _report(rows: list[dict[str, Any]], **override: Any) -> pd.DataFrame:
    df = pd.DataFrame(rows).set_index("股票代码")
    for col, val in override.items():
        df[col] = val
    return df


def _balance() -> pd.DataFrame:
    df = pd.DataFrame(
        {"股票代码": [c["股票代码"] for c in COMPANIES], "资产负债率": 30.0}
    ).set_index("股票代码")
    df.loc["600008", "资产负债率"] = 90.0
    return df


def _bars(n: int = 300, amount: float = 5e8, last_vol: float = 1.5e6) -> pd.DataFrame:
    close = np.linspace(100, 150, n)
    close[n // 2] = 60  # one deep dip for drawdown
    vol = np.full(n, 1e6)
    vol[-1] = last_vol
    return pd.DataFrame(
        {
            "date": pd.bdate_range("2025-01-01", periods=n),
            "open": close,
            "close": close,
            "high": close,
            "low": close,
            "volume": vol,
            "turnover": np.full(n, 0.02),
            "amount": np.full(n, amount),
        }
    )


def _valuation(n: int = 600, last_pe: float = 15.0) -> pd.DataFrame:
    pe = np.linspace(40, 20, n)
    pe[-1] = last_pe
    return pd.DataFrame({"数据日期": pd.bdate_range("2024-01-01", periods=n), "PE(TTM)": pe})


def fake_sources(*, margin: pd.Series | None = None) -> SimpleNamespace:
    reports = {d: _report(COMPANIES) for d in ("20251231", "20241231", "20231231", "20250930")}
    reports["20260930"] = _report(COMPANIES, **{"净利润-同比增长": 5.0, "营业总收入-同比增长": 5.0})

    def daily_bars(code: str) -> pd.DataFrame:
        return _bars(amount=1e7) if code == "600009" else _bars()

    return SimpleNamespace(
        disclosed_report_dates=lambda k, annual_only: (
            ["20251231", "20241231", "20231231"][:k] if annual_only else ["20260930"][:k]
        ),
        earnings_report=lambda d: reports[d],
        same_period_last_year=lambda d: f"{int(d[:4]) - 1}{d[4:]}",
        balance_sheet=lambda d: _balance(),
        margin_change_20d=lambda: (margin, "11-06→12-04") if margin is not None else (None, None),
        daily_bars=daily_bars,
        valuation_history=lambda code: _valuation(),
    )


# ───────────────────────── filters ─────────────────────────
def test_filters_remove_each_kind_of_company_and_record_counts() -> None:
    src = fake_sources()
    t, annual, latest = mf.fundamentals_snapshot(src)  # type: ignore[arg-type]
    passed, steps = mf.apply_filters(t, FunnelThresholds())
    assert annual == ["20251231", "20241231", "20231231"] and latest == "20260930"
    assert sorted(passed.index) == ["000002", "600001", "600009"]
    counts = [s.remaining for s in steps]
    assert counts == sorted(counts, reverse=True)  # a funnel never grows
    labels = " ".join(s.label for s in steps)
    assert "ST" in labels and "资产负债率" in labels


def test_one_off_growth_spike_is_capped_in_the_average() -> None:
    rows = [_company("600001", "暴增", rev=500), _company("600002", "稳健", rev=20)]
    annual = [
        _report(rows),
        _report(rows, **{"营业总收入-同比增长": -50.0}),
        _report(rows, **{"营业总收入-同比增长": -50.0}),
    ]
    t = mf.build_fundamentals(
        annual,
        annual[0],
        annual[0],
        pd.DataFrame({"资产负债率": [10.0, 10.0]}, index=["600001", "600002"]),
    )
    assert t.loc["600001", "rev_avg"] == pytest.approx((100 - 50 - 50) / 3)


# ───────────────────────── metrics & scoring ─────────────────────────
def test_market_metrics_from_daily_and_valuation_data() -> None:
    m = mf.market_metrics(_bars(), _valuation())
    assert m["volume_ratio"] == pytest.approx(1.5)
    assert m["turnover_pct"] == pytest.approx(2.0)
    assert m["avg_amount_yi"] == pytest.approx(5.0)
    assert m["max_drawdown_5y_pct"] > 40
    assert m["pe_percentile_5y"] < 5  # 15 is below the whole 40→20 history


def test_too_little_history_gives_no_metrics() -> None:
    assert mf.market_metrics(_bars(n=10), None) == {}


def test_overheated_trading_scores_lower_than_healthy_trading() -> None:
    f = pd.Series({"roe_avg": 20, "rev_avg": 20, "np_avg": 20, "ocf_ratio": 1.0})
    healthy, _ = mf.score(f, {"volume_ratio": 1.5, "turnover_pct": 3}, 5.0, FunnelWeights())
    hot, _ = mf.score(f, {"volume_ratio": 8, "turnover_pct": 25}, 50.0, FunnelWeights())
    assert healthy.activity == 20 and hot.activity == 0
    assert hot.funds < healthy.funds


def test_loss_making_company_gets_no_valuation_points() -> None:
    f = pd.Series({"roe_avg": 20, "rev_avg": 20, "np_avg": 20, "ocf_ratio": 1.0})
    sc, peg = mf.score(f, {"pe_ttm": -5.0, "pe_percentile_5y": None}, None, FunnelWeights())
    assert sc.valuation == 0 and peg is None


# ───────────────────────── full run ─────────────────────────
def test_run_ranks_candidates_and_drops_illiquid_ones() -> None:
    margin = pd.Series({"600001": 5.0, "000002": -20.0})
    run = mf.run_funnel(FunnelSettings(), fake_sources(margin=margin))  # type: ignore[arg-type]
    assert run.status == "succeeded"
    assert [c.code for c in run.candidates] == ["600001", "000002"]  # 600009 too illiquid
    assert run.candidates[0].score.total > run.candidates[1].score.total
    assert run.candidates[0].margin_change_20d_pct == 5.0
    assert run.steps[-1].remaining == 2
    assert run.warnings == []
    FunnelRun.model_validate_json(run.model_dump_json())  # survives a round trip


def test_missing_margin_data_is_disclosed_not_hidden() -> None:
    run = mf.run_funnel(FunnelSettings(), fake_sources())  # type: ignore[arg-type]
    assert any("融资余额" in w for w in run.warnings)
    assert all(c.score.funds == 7.5 for c in run.candidates)  # neutral half of 15


def test_settings_file_overrides_defaults(tmp_path: Path) -> None:
    p = tmp_path / "f.yaml"
    p.write_text("thresholds:\n  roe_min: 25\n  top_n: 3\n", encoding="utf-8")
    s = mf.load_settings(p)
    assert (
        s.thresholds.roe_min == 25 and s.thresholds.top_n == 3 and s.thresholds.debt_ratio_max == 70
    )


def test_bad_settings_file_raises_value_error(tmp_path: Path) -> None:
    p = tmp_path / "f.yaml"
    p.write_text("thresholds: [unclosed", encoding="utf-8")
    with pytest.raises(ValueError):
        mf.load_settings(p)


# ───────────────────────── runtime ─────────────────────────
def _ok_run() -> FunnelRun:
    return FunnelRun(status="succeeded", message="ok", finished_at=datetime(2026, 12, 8, 18, 0))


def test_failed_refresh_keeps_last_good_result_marked_stale(tmp_path: Path) -> None:
    calls = iter([_ok_run, lambda: (_ for _ in ()).throw(RuntimeError("network down"))])
    rt = mf.FunnelRuntime(tmp_path / "latest.json", runner=lambda: next(calls)())
    assert rt.run_now().status == "succeeded"
    failed = rt.run_now()
    assert failed.status == "failed" and "network down" in failed.message
    assert rt.latest.status == "succeeded"
    assert rt.latest.warnings[0].startswith("最近一次刷新失败")
    reloaded = mf.FunnelRuntime(tmp_path / "latest.json", runner=_ok_run)
    assert reloaded.latest.warnings[0].startswith("最近一次刷新失败")


def test_run_interrupted_by_restart_is_reported_as_failed(tmp_path: Path) -> None:
    p = tmp_path / "latest.json"
    p.write_text(FunnelRun(status="running", message="x").model_dump_json(), encoding="utf-8")
    assert mf.FunnelRuntime(p, runner=_ok_run).latest.status == "failed"


def test_only_one_background_run_at_a_time(tmp_path: Path) -> None:
    gate = threading.Event()

    def slow() -> FunnelRun:
        gate.wait(5)
        return _ok_run()

    rt = mf.FunnelRuntime(tmp_path / "latest.json", runner=slow)
    assert rt.start() is True
    assert rt.start() is False
    assert rt.latest.status == "running"
    gate.set()


# ───────────────────────── API ─────────────────────────
def test_latest_and_refresh_endpoints(client, tmp_path: Path) -> None:
    rt = mf.FunnelRuntime(tmp_path / "latest.json", runner=_ok_run)
    with (
        patch("backend.market_funnel.get_runtime", return_value=rt),
        patch("backend.market_funnel.load_settings", return_value=FunnelSettings()),
    ):
        assert client.get("/api/funnel/latest").json()["status"] == "idle"
        resp = client.post("/api/funnel/refresh")
        assert resp.status_code == 202 and resp.json()["accepted"] in (True, False)
        assert client.get("/api/funnel/settings").json()["thresholds"]["roe_min"] == 10


def test_refresh_rejects_invalid_settings_file(client) -> None:
    with patch("backend.market_funnel.load_settings", side_effect=ValueError("bad yaml")):
        resp = client.post("/api/funnel/refresh")
    assert resp.status_code == 422
    assert resp.json()["error"]["code"] == "FUNNEL_SETTINGS_INVALID"
