"""Eastmoney datacenter pager used by the market funnel (no network)."""

from __future__ import annotations

from pathlib import Path

import httpx
import pandas as pd
import pytest

from src.data.providers import market_funnel_sources as src

FIELDS = {
    "SECURITY_CODE": "股票代码",
    "SECURITY_NAME_ABBR": "股票简称",
    "YSTZ": "营业总收入-同比增长",
}


def page(n: int, pages: int, rows: list[dict[str, object]]) -> httpx.Response:
    return httpx.Response(200, json={"result": {"pages": pages, "data": rows}})


def test_datacenter_table_pages_maps_columns_and_retries(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setattr(src.time, "sleep", lambda _s: None)
    calls: list[str] = []
    failed_once = False

    def handler(request: httpx.Request) -> httpx.Response:
        nonlocal failed_once
        number = request.url.params["pageNumber"]
        calls.append(number)
        assert request.url.params["columns"] == "SECURITY_CODE,SECURITY_NAME_ABBR,YSTZ"
        if number == "1":
            return page(1, 2, [{"SECURITY_CODE": "1", "SECURITY_NAME_ABBR": "甲", "YSTZ": "12.5"}])
        if not failed_once:
            failed_once = True
            raise httpx.RemoteProtocolError("Response ended prematurely")
        return page(2, 2, [{"SECURITY_CODE": "600519", "SECURITY_NAME_ABBR": "乙", "YSTZ": None}])

    df = src.datacenter_table(
        "RPT_X", "UPDATE_DATE", "(F)", FIELDS, transport=httpx.MockTransport(handler)
    )

    assert calls == ["1", "2", "2"]
    assert list(df.index) == ["000001", "600519"]
    assert df.loc["000001", "营业总收入-同比增长"] == 12.5
    assert df.loc["600519", "股票简称"] == "乙"


def test_datacenter_table_gives_up_after_last_attempt(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setattr(src.time, "sleep", lambda _s: None)
    attempts = 0

    def handler(request: httpx.Request) -> httpx.Response:
        nonlocal attempts
        attempts += 1
        return httpx.Response(502)

    with pytest.raises(httpx.HTTPStatusError):
        src.datacenter_table(
            "RPT_X", "UPDATE_DATE", "(F)", FIELDS, transport=httpx.MockTransport(handler)
        )
    assert attempts == src.PAGE_ATTEMPTS


def test_datacenter_table_rejects_missing_result(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setattr(src.time, "sleep", lambda _s: None)

    def handler(request: httpx.Request) -> httpx.Response:
        return httpx.Response(200, json={"result": None, "message": "busy"})

    with pytest.raises(ValueError, match="no result"):
        src.datacenter_table(
            "RPT_X", "UPDATE_DATE", "(F)", FIELDS, transport=httpx.MockTransport(handler)
        )


# ───────── unfinished daily bar ─────────
SH = src.SHANGHAI


def _daily() -> pd.DataFrame:
    return pd.DataFrame(
        {"date": pd.to_datetime(["2026-12-08", "2026-12-09"]), "close": [10.0, 10.5]}
    )


def test_todays_bar_is_dropped_before_the_close() -> None:
    import datetime as dt

    midday = dt.datetime(2026, 12, 9, 11, 0, tzinfo=SH)
    evening = dt.datetime(2026, 12, 9, 18, 0, tzinfo=SH)
    assert list(src.drop_unfinished_bar(_daily(), midday)["close"]) == [10.0]
    assert list(src.drop_unfinished_bar(_daily(), evening)["close"]) == [10.0, 10.5]
    # on a later day nothing is "today", so nothing is dropped
    next_morning = dt.datetime(2026, 12, 10, 9, 0, tzinfo=SH)
    assert len(src.drop_unfinished_bar(_daily(), next_morning)) == 2


def test_dates_follow_shanghai_not_the_machine() -> None:
    assert src.now().utcoffset() == src.SHANGHAI.utcoffset(None)


def test_midday_cache_does_not_serve_the_evening(
    monkeypatch: pytest.MonkeyPatch, tmp_path: Path
) -> None:
    import datetime as dt

    monkeypatch.setattr(src, "_CACHE_DIR", tmp_path)
    calls: list[str] = []

    class FakeAk:
        @staticmethod
        def stock_zh_a_hist_tx(**_kw: str) -> pd.DataFrame:
            calls.append("x")
            return _daily().assign(date=lambda d: d["date"].dt.strftime("%Y-%m-%d"))

    monkeypatch.setattr(src, "_ak", lambda: FakeAk)
    clock = {"t": dt.datetime(2026, 12, 9, 11, 0, tzinfo=SH)}
    monkeypatch.setattr(src, "now", lambda: clock["t"])
    assert list(src.daily_bars("600519")["close"]) == [10.0]
    clock["t"] = dt.datetime(2026, 12, 9, 18, 0, tzinfo=SH)
    assert list(src.daily_bars("600519")["close"]) == [10.0, 10.5]
    assert len(calls) == 2


# ───────── margin detail completeness ─────────
def _margin_ak(sse_rows: int, szse_rows: int, *, sse_error: bool = False):
    class FakeAk:
        @staticmethod
        def stock_margin_detail_sse(date: str) -> pd.DataFrame:
            if sse_error:
                raise KeyError("columns changed")
            return pd.DataFrame(
                {"标的证券代码": [f"6{i:05d}" for i in range(sse_rows)], "融资余额": 1.0}
            )

        @staticmethod
        def stock_margin_detail_szse(date: str) -> pd.DataFrame:
            return pd.DataFrame(
                {"证券代码": [f"{i:06d}" for i in range(szse_rows)], "融资余额": 2.0}
            )

    return FakeAk


def test_half_market_margin_is_not_cached(monkeypatch: pytest.MonkeyPatch, tmp_path: Path) -> None:
    monkeypatch.setattr(src, "_CACHE_DIR", tmp_path)
    monkeypatch.setattr(src, "_ak", lambda: _margin_ak(0, 1500, sse_error=True))
    assert src.margin_balance("20261208") is None
    assert list(tmp_path.glob("*.pkl")) == []
    monkeypatch.setattr(src, "_ak", lambda: _margin_ak(1800, 1500))
    s = src.margin_balance("20261208")
    assert s is not None and len(s) == 3300 and len(list(tmp_path.glob("*.pkl"))) == 1


def test_half_market_cache_from_an_older_version_is_discarded(
    monkeypatch: pytest.MonkeyPatch, tmp_path: Path
) -> None:
    import hashlib
    import pickle

    monkeypatch.setattr(src, "_CACHE_DIR", tmp_path)
    old = pd.Series(1.0, index=[f"{i:06d}" for i in range(1500)])  # Shenzhen only
    path = tmp_path / (hashlib.md5(b"margin:20261208").hexdigest() + ".pkl")
    path.write_bytes(pickle.dumps(old))
    assert src.margin_balance("20261208") is None
    assert not path.exists()
