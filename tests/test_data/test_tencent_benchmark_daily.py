import json
from datetime import date, datetime
from zoneinfo import ZoneInfo

import pytest

from src.data.providers import tencent_benchmark_daily as bench

NOW = datetime(2026, 12, 4, 10, 0, tzinfo=ZoneInfo("Asia/Shanghai"))


def payload(rows, code=0, symbol="sh000300"):
    return json.dumps({"code": code, "data": {symbol: {"day": rows}}}).encode()


def test_parses_completed_closes_and_drops_the_unfinished_session():
    rows = [
        ["2026-12-02", "4040.0", "4076.09", "4080", "4030", "1"],
        ["2026-12-03", "4058.4", "4059.93", "4075", "4045", "1"],
        ["2026-12-04", "4060.0", "4070.00", "4071", "4050", "1"],
    ]
    closes = bench.parse_benchmark_daily(payload(rows), today=NOW.date())
    assert [(c.trade_date, c.close) for c in closes] == [
        (date(2026, 12, 2), 4076.09),
        (date(2026, 12, 3), 4059.93),
    ]


@pytest.mark.parametrize(
    "raw",
    [
        payload([["2026-12-02", "1", "4076", "1", "1", "1"]], code=1),
        payload([["2026-12-02", "1", "4076", "1", "1", "1"]], symbol="sz000300"),
        payload(
            [["2026-12-03", "1", "4076", "1", "1", "1"], ["2026-12-02", "1", "4070", "1", "1", "1"]]
        ),
        payload([["2026-12-02", "1", "0", "1", "1", "1"]]),
        payload([["2026-12-02", "1"]]),
        payload([]),
        b"not json",
    ],
)
def test_rejects_untrustworthy_payloads(raw):
    with pytest.raises(ValueError):
        bench.parse_benchmark_daily(raw, today=NOW.date())


def test_fetch_reports_failure_instead_of_raising():
    def broken(start, end):
        raise TimeoutError("offline")

    result = bench.fetch_benchmark_daily(fetcher=broken, now_provider=lambda: NOW)
    assert result.status == "failed" and result.closes == []
    assert result.error_code == "benchmark_fetch_failed"


def test_fetch_requests_a_bounded_window_and_returns_closes():
    seen = {}

    def fetcher(start, end):
        seen["window"] = (start, end)
        return payload([["2026-12-03", "1", "4059.93", "1", "1", "1"]])

    result = bench.fetch_benchmark_daily(days=30, fetcher=fetcher, now_provider=lambda: NOW)
    assert result.status == "ok" and result.closes[0].close == 4059.93
    assert seen["window"] == (date(2026, 11, 4), date(2026, 12, 3))
