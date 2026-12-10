"""Bulk filings and daily market data for the whole-market screening funnel.

Sources (approved for the funnel only; existing research sources are untouched):
- Eastmoney earnings report / balance sheet, whole market per report date
  (fetched page by page with retries; akshare's versions have no timeout or retry)
- Tencent daily bars (provider QFQ) with volume, turnover and amount
- Eastmoney valuation history (PE TTM)
- SSE / SZSE margin trading detail per trading day

Every call is cached on disk, because a cold run downloads several years of
filings, and every call is recorded in the data-source health stats.
"""

from __future__ import annotations

import datetime as dt
import hashlib
import logging
import os
import pickle
import threading
import time
from collections.abc import Callable
from pathlib import Path
from typing import Any, TypeVar, cast

import httpx
import pandas as pd

logger = logging.getLogger(__name__)

T = TypeVar("T")
HOUR = 3600.0
DAY = 24 * HOUR
MIN_MARGIN_TARGETS = 300  # each exchange lists well over 1000 margin targets
FULL_COVERAGE = 3000  # a report date counts as disclosed once this many companies filed

_CACHE_DIR = Path(os.getenv("LITCHI_FUNNEL_CACHE_DIR", "data/cache/market_funnel"))
_locks: dict[str, threading.Lock] = {}
_locks_guard = threading.Lock()


def _record(
    endpoint: str, started: float, error: str | None = None, *, empty: bool = False
) -> None:
    try:
        from src.data.collector import get_health_stats  # noqa: PLC0415

        get_health_stats().record_call(
            endpoint,
            (time.monotonic() - started) * 1000,
            error=error,
            empty=empty,
            error_code="FUNNEL_SOURCE_FAILED" if error else None,
        )
    except Exception:  # health stats must never break data access
        logger.debug("health stats unavailable", exc_info=True)


def cached(key: str, ttl_seconds: float, endpoint: str, fetch: Callable[[], T]) -> T:
    """Return a disk-cached value; on miss call ``fetch`` and record source health."""
    _CACHE_DIR.mkdir(parents=True, exist_ok=True)
    path = _CACHE_DIR / (hashlib.md5(key.encode()).hexdigest() + ".pkl")
    with _locks_guard:
        lock = _locks.setdefault(key, threading.Lock())
    with lock:
        if path.exists() and time.time() - path.stat().st_mtime < ttl_seconds:
            try:
                with path.open("rb") as f:
                    return pickle.load(f)  # noqa: S301 - our own cache directory
            except Exception:
                logger.warning("funnel cache unreadable, refetching: %s", key)
        started = time.monotonic()
        try:
            value = fetch()
        except Exception as exc:
            _record(endpoint, started, f"{type(exc).__name__}: {exc}"[:300])
            raise
        empty = isinstance(value, pd.DataFrame | pd.Series) and value.empty
        _record(endpoint, started, empty=empty)
        with path.open("wb") as f:
            pickle.dump(value, f)
        return value


def _ak():  # imported lazily: akshare is slow to import
    import akshare as ak  # noqa: PLC0415

    return ak


def market(code: str) -> str:
    return "sh" if code.startswith(("6", "9")) else "sz"


SHANGHAI = dt.timezone(dt.timedelta(hours=8))
# Tencent's daily bar is final a little after the 15:00 close
SESSION_FINAL = dt.time(15, 30)


def now() -> dt.datetime:
    """Shanghai time: A-share dates must not follow this machine's time zone."""
    return dt.datetime.now(SHANGHAI)


def today() -> dt.date:
    return now().date()


def session_final(at: dt.datetime | None = None) -> bool:
    """Whether today's daily bar is final (after the close, Shanghai time)."""
    return (at or now()).time() >= SESSION_FINAL


def drop_unfinished_bar(df: pd.DataFrame, at: dt.datetime | None = None) -> pd.DataFrame:
    """Drop today's bar before it is final: a half-day bar skews volume and turnover."""
    at = at or now()
    if session_final(at) or df.empty:
        return df
    return cast(pd.DataFrame, df[df["date"].dt.date < at.date()].reset_index(drop=True))


def quarter_ends(n: int, until: dt.date | None = None) -> list[str]:
    """Most recent ``n`` quarter-end dates (YYYYMMDD) on or before ``until``."""
    until = until or today()
    out: list[str] = []
    year = until.year
    while len(out) < n:
        for md in ("1231", "0930", "0630", "0331"):
            d = dt.date(year, int(md[:2]), int(md[2:]))
            if d <= until:
                out.append(f"{year}{md}")
        year -= 1
    return out[:n]


def same_period_last_year(report_date: str) -> str:
    return f"{int(report_date[:4]) - 1}{report_date[4:]}"


DATACENTER_URL = "https://datacenter-web.eastmoney.com/api/data/v1/get"
PAGE_SIZE = 200  # big pages were cut off mid-transfer by the server
PAGE_TIMEOUT = 20.0
PAGE_ATTEMPTS = 4

# Eastmoney field -> the column names the funnel uses (same names akshare gives them)
EARNINGS_FIELDS = {
    "SECURITY_CODE": "股票代码",
    "SECURITY_NAME_ABBR": "股票简称",
    "BASIC_EPS": "每股收益",
    "TOTAL_OPERATE_INCOME": "营业总收入-营业总收入",
    "YSTZ": "营业总收入-同比增长",
    "PARENT_NETPROFIT": "净利润-净利润",
    "SJLTZ": "净利润-同比增长",
    "WEIGHTAVG_ROE": "净资产收益率",
    "MGJYXJJE": "每股经营现金流量",
    "XSMLL": "销售毛利率",
    "PUBLISHNAME": "所处行业",
    "NOTICE_DATE": "最新公告日期",
}
BALANCE_FIELDS = {
    "SECURITY_CODE": "股票代码",
    "SECURITY_NAME_ABBR": "股票简称",
    "DEBT_ASSET_RATIO": "资产负债率",
    "NOTICE_DATE": "公告日期",
}


def _dashed(report_date: str) -> str:
    return f"{report_date[:4]}-{report_date[4:6]}-{report_date[6:]}"


def _datacenter_get(client: httpx.Client, params: dict[str, str]) -> dict[str, Any]:
    """One page, retried with backoff: the server sometimes ends a response early."""
    for attempt in range(1, PAGE_ATTEMPTS + 1):
        try:
            response = client.get(DATACENTER_URL, params=params)
            response.raise_for_status()
            result = response.json().get("result")
            if not isinstance(result, dict):
                raise ValueError("Eastmoney datacenter returned no result")
            return result
        except (httpx.HTTPError, ValueError):
            if attempt == PAGE_ATTEMPTS:
                raise
            logger.info(
                "datacenter page %s retry %s/%s",
                params.get("pageNumber"),
                attempt,
                PAGE_ATTEMPTS - 1,
            )
            time.sleep(2.0 * attempt)
    raise AssertionError("unreachable")


def datacenter_table(
    report_name: str,
    sort_column: str,
    filter_expr: str,
    fields: dict[str, str],
    *,
    transport: httpx.BaseTransport | None = None,
) -> pd.DataFrame:
    """Download every page of an Eastmoney datacenter report, indexed by stock code."""
    params = {
        "sortColumns": f"{sort_column},SECURITY_CODE",
        "sortTypes": "-1,-1",
        "pageSize": str(PAGE_SIZE),
        "pageNumber": "1",
        "reportName": report_name,
        "columns": ",".join(fields),
        "filter": filter_expr,
    }
    headers = {"User-Agent": "Mozilla/5.0", "Referer": "https://data.eastmoney.com/"}
    rows: list[dict[str, Any]] = []
    with httpx.Client(headers=headers, timeout=PAGE_TIMEOUT, transport=transport) as client:
        first = _datacenter_get(client, params)
        pages = int(first.get("pages") or 0)
        rows.extend(first.get("data") or [])
        for page in range(2, pages + 1):
            rows.extend(
                _datacenter_get(client, {**params, "pageNumber": str(page)}).get("data") or []
            )
    df = pd.DataFrame(rows, columns=list(fields)).rename(columns=fields)
    for column in df.columns:
        if column not in ("股票代码", "股票简称", "所处行业", "最新公告日期", "公告日期"):
            df[column] = pd.to_numeric(df[column], errors="coerce")
    df["股票代码"] = df["股票代码"].astype(str).str.zfill(6)
    return df.drop_duplicates("股票代码").set_index("股票代码")


def earnings_report(report_date: str) -> pd.DataFrame:
    """业绩报表：营收、净利润、同比、ROE、毛利率、每股经营现金流，按股票代码索引。"""
    recent = (today() - dt.datetime.strptime(report_date, "%Y%m%d").date()).days < 200
    return cached(
        f"yjbb:{report_date}",
        12 * HOUR if recent else 30 * DAY,
        "funnel_earnings_report",
        lambda: datacenter_table(
            "RPT_LICO_FN_CPD",
            "UPDATE_DATE",
            f"(REPORTDATE='{_dashed(report_date)}')",
            EARNINGS_FIELDS,
        ),
    )


def balance_sheet(report_date: str) -> pd.DataFrame:
    return cached(
        f"zcfz:{report_date}",
        30 * DAY,
        "funnel_balance_sheet",
        lambda: datacenter_table(
            "RPT_DMSK_FN_BALANCE",
            "NOTICE_DATE",
            '(SECURITY_TYPE_CODE in ("058001001","058001008"))'
            '(TRADE_MARKET_CODE!="069001017")'
            f"(REPORT_DATE='{_dashed(report_date)}')",
            BALANCE_FIELDS,
        ),
    )


def disclosed_report_dates(k: int, *, annual_only: bool) -> list[str]:
    """The latest ``k`` report dates that most companies have already filed."""
    out: list[str] = []
    for d in quarter_ends(24):
        if annual_only and not d.endswith("1231"):
            continue
        try:
            if len(earnings_report(d)) >= FULL_COVERAGE:
                out.append(d)
        except Exception:
            logger.warning("earnings report %s unavailable", d, exc_info=True)
        if len(out) >= k:
            break
    return out


def daily_bars(code: str) -> pd.DataFrame:
    """近5年腾讯前复权日线：date/open/close/high/low/volume/turnover(比例)/amount(元)。

    收盘前不含当天这根未走完的 K 线。
    """

    def fetch() -> pd.DataFrame:
        start = (today() - dt.timedelta(days=365 * 5 + 10)).strftime("%Y%m%d")
        df = _ak().stock_zh_a_hist_tx(
            symbol=market(code) + code,
            start_date=start,
            end_date=today().strftime("%Y%m%d"),
            adjust="qfq",
        )
        df["date"] = pd.to_datetime(df["date"])
        return drop_unfinished_bar(df.sort_values("date").reset_index(drop=True))

    # before and after the close are different data: a midday copy must not serve the evening
    phase = "final" if session_final() else "intraday"
    return cached(f"hist:{code}:{today()}:{phase}", 6 * HOUR, "funnel_tencent_daily", fetch)


def valuation_history(code: str) -> pd.DataFrame:
    def fetch() -> pd.DataFrame:
        df = _ak().stock_value_em(symbol=code)
        df["数据日期"] = pd.to_datetime(df["数据日期"])
        return df.sort_values("数据日期").reset_index(drop=True)

    return cached(f"value:{code}:{today()}", 6 * HOUR, "funnel_valuation_history", fetch)


def trading_dates() -> list[pd.Timestamp]:
    return list(daily_bars("600519")["date"])


def margin_complete(s: pd.Series) -> bool:
    """Both exchanges present (Shanghai codes start with 6, Shenzhen with 0/3)."""
    codes = s.index.astype(str)
    sh = int(codes.str.startswith("6").sum())
    return sh >= MIN_MARGIN_TARGETS and len(codes) - sh >= MIN_MARGIN_TARGETS


def margin_balance(trade_date: str) -> pd.Series | None:
    """某交易日两市每只融资标的的融资余额（元）；数据未发布时返回 None。"""

    def fetch() -> pd.Series:
        ak = _ak()
        # both exchanges or nothing: a half-market series cached for 30 days would
        # silently give every stock of the missing exchange a neutral funds score
        sh = ak.stock_margin_detail_sse(date=trade_date)
        sz = ak.stock_margin_detail_szse(date=trade_date)
        parts = [
            pd.Series(sh["融资余额"].to_numpy(), index=sh["标的证券代码"].astype(str).str.zfill(6)),
            pd.Series(sz["融资余额"].to_numpy(), index=sz["证券代码"].astype(str).str.zfill(6)),
        ]
        s = cast(pd.Series, pd.to_numeric(pd.concat(parts), errors="coerce"))
        s = cast(pd.Series, s[~s.index.duplicated()])
        if not margin_complete(s):
            raise ValueError(
                f"margin detail {trade_date} incomplete: SSE {len(parts[0])}, SZSE {len(parts[1])}"
            )
        return s

    key = f"margin:{trade_date}"
    try:
        s = cached(key, 30 * DAY, "funnel_margin_detail", fetch)
    except Exception:
        # not yet published (next morning), or one exchange failed: nothing is cached
        logger.warning("margin detail %s unavailable", trade_date, exc_info=True)
        return None
    if not margin_complete(s):  # a half-market copy written by an older version
        logger.warning("cached margin detail %s incomplete, discarding", trade_date)
        (_CACHE_DIR / (hashlib.md5(key.encode()).hexdigest() + ".pkl")).unlink(missing_ok=True)
        return None
    return s


def margin_change_20d() -> tuple[pd.Series | None, str | None]:
    """(每只股票近20个交易日融资余额变化%, "MM-DD→MM-DD")；取不到时为 (None, None)。"""
    dates = trading_dates()
    if len(dates) < 30:
        return None, None
    for back in range(4):
        end = dates[-1 - back]
        s_end = margin_balance(end.strftime("%Y%m%d"))
        if s_end is not None:
            break
    else:
        return None, None
    start = dates[-1 - back - 20]
    s_start = margin_balance(start.strftime("%Y%m%d"))
    if s_start is None:
        return None, None
    change = (s_end / s_start - 1) * 100
    return change.dropna(), f"{start:%m-%d}→{end:%m-%d}"
