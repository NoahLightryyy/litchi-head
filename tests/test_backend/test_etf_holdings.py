"""ETF 持仓解析与失败语义；不联网。"""

from datetime import datetime, timezone

import pytest

from backend import etf_holdings as mod

NOW = datetime(2026, 12, 13, tzinfo=timezone.utc)


def row(quarter: str, code: str, weight: float, name: str = "某公司") -> dict:
    return {
        "序号": 1,
        "股票代码": code,
        "股票名称": name,
        "占净值比例": weight,
        "持股数": 10.0,
        "持仓市值": 100.0,
        "季度": quarter,
    }


def test_latest_quarter_sorted_top_ten():
    rows = [row("2026年1季度股票投资明细", "688012", 4.29)] + [
        row("2026年3季度股票投资明细", f"6880{i:02d}", float(i)) for i in range(12)
    ]
    data = mod.parse_holdings(rows, "512480", NOW)
    assert data.status == "available"
    assert data.quarter == "2026年3季度"
    assert data.as_of.isoformat() == "2026-09-30"
    assert data.disclosed_count == 12
    assert [h.rank for h in data.holdings] == list(range(1, 11))
    assert data.holdings[0].nav_weight_pct == 11.0
    assert any("不代表当前持仓" in t for t in data.limitations)


def test_empty_and_bad_rows():
    assert mod.parse_holdings([], "512480", NOW).status == "empty"
    with pytest.raises(ValueError):
        mod.parse_holdings([row("2026年3季度股票投资明细", "ABC", 1.0)], "512480", NOW)
    with pytest.raises(ValueError):
        mod.parse_holdings([row("2026年3季度股票投资明细", "688012", float("nan"))], "512480", NOW)
    with pytest.raises(ValueError):
        mod.parse_holdings([row("最新持仓", "688012", 1.0)], "512480", NOW)


def test_failure_keeps_last_good_and_never_raises(monkeypatch):
    mod._entries.clear()
    calls = {"n": 0}

    def fetch(code, year):
        calls["n"] += 1
        if calls["n"] == 1:
            return [row("2026年3季度股票投资明细", "688012", 5.37)]
        raise RuntimeError("upstream down")

    monkeypatch.setattr(mod, "_fetch_rows", fetch)
    first = mod.get_etf_holdings("512480")
    assert first.status == "available"
    mod._entries["512480"].expires = 0
    second = mod.get_etf_holdings("512480")
    assert second.status == "available" and second.retryable
    assert any("刷新失败" in t for t in second.limitations)
    mod._entries.clear()
    fresh = mod.get_etf_holdings("159995")
    assert fresh.status == "unavailable" and fresh.retryable
