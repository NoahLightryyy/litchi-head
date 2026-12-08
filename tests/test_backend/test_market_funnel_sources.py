"""Eastmoney datacenter pager used by the market funnel (no network)."""

from __future__ import annotations

import httpx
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
