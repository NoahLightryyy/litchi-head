"""Falsification notes: storage, evaluation, new-vs-repeat alerts and API contract (offline)."""

from __future__ import annotations

import sqlite3
from datetime import date, datetime
from pathlib import Path
from unittest.mock import patch

import pandas as pd

from backend import falsification_notes as fn
from backend.falsification_contract import Note, NoteCreate


def _snapshot(name: str = "贵州茅台", q_np_yoy: float = -0.2, q_rev_yoy: float = 3.0):
    t = pd.DataFrame(
        {
            "name": [name],
            "q_rev_yoy": [q_rev_yoy],
            "q_gm": [90.0],
            "q_gm_ly": [91.0],
            "q_ocf_ratio": [0.9],
            "q_np_yoy": [q_np_yoy],
        },
        index=["600519"],
    )
    return lambda: (t, ["20251231", "20241231", "20231231"], "20260930")


def _prev(rev_yoy: float = 1.0):
    return lambda _date: pd.DataFrame({"营业总收入-同比增长": [rev_yoy]}, index=["600519"])


def _bars(*closes: tuple[str, float]):
    """Forward-adjusted daily bars: (date, close) pairs, oldest first."""
    df = pd.DataFrame(
        {"date": pd.to_datetime([d for d, _ in closes]), "close": [c for _, c in closes]}
    )
    return lambda _code: df


def _note(**kw) -> Note:
    data = dict(
        id=1,
        stock_code="600519",
        stock_name="",
        reason="r",
        conditions=["np_neg"],
        custom="",
        ref_price=2000.0,
        created_at=datetime(2026, 12, 1),
        active=True,
        triggered=[],
    )
    data.update(kw)
    return Note.model_validate(data)


def test_missing_data_never_triggers() -> None:
    note = _note(conditions=["rev_neg2", "gm_drop2", "ocf_low", "np_neg", "price_drop20", "st"])
    assert fn.evaluate(note, None, None, None) == []


def test_each_condition_triggers_on_its_own_signal() -> None:
    row = pd.Series(
        {
            "name": "*ST某某",
            "q_rev_yoy": -3.0,
            "q_gm": 40.0,
            "q_gm_ly": 45.0,
            "q_ocf_ratio": 0.2,
            "q_np_yoy": -10.0,
        }
    )
    note = _note(conditions=["rev_neg2", "gm_drop2", "ocf_low", "np_neg", "price_drop20", "st"])
    hits = fn.evaluate(note, row, previous_revenue_yoy=-1.0, last_close=1500.0)
    assert sorted(h.key for h in hits) == sorted(note.conditions)


def test_revenue_needs_two_negative_periods() -> None:
    row = pd.Series({"q_rev_yoy": -3.0})
    assert (
        fn.evaluate(_note(conditions=["rev_neg2"]), row, previous_revenue_yoy=2.0, last_close=None)
        == []
    )


def test_alert_is_new_once_then_repeats_quietly(tmp_path: Path) -> None:
    store = fn.NoteStore(tmp_path / "n.sqlite3")
    store.add(
        NoteCreate(stock_code="600519", reason="品牌强", conditions=["np_neg", "price_drop20"]),
        stock_name="",
        ref_price=2000.0,
        ref_close=2000.0,
        ref_close_date=date(2026, 12, 1),
    )
    kw = dict(
        snapshot=_snapshot(),
        previous_report=_prev(),
        price_bars=_bars(("2026-12-01", 2000.0), ("2026-12-08", 1500.0)),
    )
    first = fn.check_notes(store, **kw)
    assert first.checked == 1 and first.new_count == 1
    assert sorted(h.key for h in first.alerts[0].hits) == ["np_neg", "price_drop20"]
    assert first.alerts[0].note.stock_name == "贵州茅台"  # filled from filings
    second = fn.check_notes(store, **kw)
    assert second.new_count == 0 and second.alerts[0].is_new is False
    recovered = fn.check_notes(
        store,
        snapshot=_snapshot(q_np_yoy=5.0),
        previous_report=_prev(),
        price_bars=_bars(("2026-12-01", 2000.0), ("2026-12-08", 1900.0)),
    )
    assert recovered.alerts == []
    assert store.list()[0].triggered == []


def test_price_source_failure_is_disclosed(tmp_path: Path) -> None:
    store = fn.NoteStore(tmp_path / "n.sqlite3")
    store.add(
        NoteCreate(stock_code="600519", reason="x", conditions=["price_drop20"]),
        stock_name="茅台",
        ref_price=2000.0,
    )

    def boom(_c: str) -> pd.DataFrame:
        raise ConnectionError("down")

    result = fn.check_notes(store, snapshot=_snapshot(), previous_report=_prev(), price_bars=boom)
    assert result.alerts == [] and any("行情暂未取到" in w for w in result.warnings)


def test_notes_api_contract(client, tmp_path: Path) -> None:
    store = fn.NoteStore(tmp_path / "n.sqlite3")
    with (
        patch("backend.falsification_notes.get_store", return_value=store),
        patch("backend.routers.falsification.resolve_stock_name", return_value="贵州茅台"),
    ):
        conds = client.get("/api/falsification/conditions").json()
        assert {c["key"] for c in conds} == {
            "rev_neg2",
            "gm_drop2",
            "ocf_low",
            "np_neg",
            "price_drop20",
            "st",
        }
        created = client.post(
            "/api/falsification/notes",
            json={
                "stock_code": "600519",
                "reason": "品牌强",
                "conditions": ["np_neg"],
                "ref_price": 1500,
            },
        )
        assert created.status_code == 201
        body = created.json()
        assert (
            body["stock_name"] == "贵州茅台" and body["triggered"] == [] and body["active"] is True
        )
        assert len(client.get("/api/falsification/notes").json()["data"]) == 1
        assert client.delete(f"/api/falsification/notes/{body['id']}").status_code == 204
        missing = client.delete(f"/api/falsification/notes/{body['id']}")
        assert missing.status_code == 404 and missing.json()["error"]["code"] == "NOTE_NOT_FOUND"
        assert client.get("/api/falsification/notes").json()["data"] == []


def test_invalid_notes_are_rejected(client) -> None:
    bad_code = client.post(
        "/api/falsification/notes",
        json={"stock_code": "60051", "reason": "x", "conditions": ["np_neg"]},
    )
    no_conditions = client.post(
        "/api/falsification/notes", json={"stock_code": "600519", "reason": "x", "conditions": []}
    )
    no_reason = client.post(
        "/api/falsification/notes",
        json={"stock_code": "600519", "reason": "  ", "conditions": ["np_neg"]},
    )
    unknown = client.post(
        "/api/falsification/notes",
        json={"stock_code": "600519", "reason": "x", "conditions": ["moon"]},
    )
    assert {r.status_code for r in (bad_code, no_conditions, no_reason, unknown)} == {422}


def test_missing_ref_price_without_market_data_asks_user_to_fill_it(client, tmp_path: Path) -> None:
    store = fn.NoteStore(tmp_path / "n.sqlite3")
    with (
        patch("backend.falsification_notes.get_store", return_value=store),
        patch(
            "src.data.providers.market_funnel_sources.daily_bars",
            side_effect=ConnectionError("down"),
        ),
    ):
        resp = client.post(
            "/api/falsification/notes",
            json={"stock_code": "600519", "reason": "x", "conditions": ["price_drop20"]},
        )
    assert resp.status_code == 503 and resp.json()["error"]["code"] == "REF_PRICE_UNAVAILABLE"
    assert store.list() == []


def test_bonus_issue_is_not_mistaken_for_a_price_drop(tmp_path: Path) -> None:
    """10送10 halves the real price; the forward-adjusted record day shows it."""
    store = fn.NoteStore(tmp_path / "n.sqlite3")
    store.add(
        NoteCreate(stock_code="600519", reason="x", conditions=["price_drop20"]),
        stock_name="茅台",
        ref_price=2000.0,
        ref_close=2000.0,
        ref_close_date=date(2026, 12, 1),
    )
    # after the split the provider rescales 12-01 to 1000; today's real close is 990
    split = _bars(("2026-12-01", 1000.0), ("2026-12-08", 990.0))
    quiet = fn.check_notes(store, snapshot=_snapshot(), previous_report=_prev(), price_bars=split)
    assert quiet.alerts == [] and quiet.warnings == []
    # a real fall after the split still triggers, and the detail shows the conversion
    fell = _bars(("2026-12-01", 1000.0), ("2026-12-08", 700.0))
    hit = fn.check_notes(store, snapshot=_snapshot(), previous_report=_prev(), price_bars=fell)
    detail = hit.alerts[0].hits[0].detail
    assert "折算为 1000.00" in detail and "-30%" in detail


def test_user_price_is_scaled_by_the_same_factor() -> None:
    note = _note(
        conditions=["price_drop20"],
        ref_price=1800.0,
        ref_close=2000.0,
        ref_close_date=date(2026, 12, 1),
    )
    close, factor, warning = fn.price_now(
        note, _bars(("2026-12-01", 1000.0), ("2026-12-08", 950.0))("600519")
    )
    assert (close, factor, warning) == (950.0, 0.5, None)
    assert fn.evaluate(note, None, None, close, factor) == []  # 950 vs 900: up, not down


def test_note_without_adjustment_basis_is_disclosed() -> None:
    close, factor, warning = fn.price_now(
        _note(conditions=["price_drop20"]), _bars(("2026-12-08", 1500.0))("600519")
    )
    assert close == 1500.0 and factor == 1.0 and warning and "没有复权基准" in warning


def test_record_day_missing_from_bars_is_not_judged() -> None:
    note = _note(conditions=["price_drop20"], ref_close=2000.0, ref_close_date=date(2020, 1, 2))
    close, _, warning = fn.price_now(note, _bars(("2026-12-08", 1500.0))("600519"))
    assert close is None and warning and "找不到记录日" in warning


def test_stock_missing_from_filings_is_disclosed(tmp_path: Path) -> None:
    store = fn.NoteStore(tmp_path / "n.sqlite3")
    store.add(
        NoteCreate(stock_code="000001", reason="x", conditions=["np_neg", "st"]),
        stock_name="",
        ref_price=None,
    )
    result = fn.check_notes(store, snapshot=_snapshot(), previous_report=_prev())
    assert result.alerts == []
    assert any("000001 不在最新一期财报表里" in w for w in result.warnings)


def test_old_database_gains_adjustment_columns(tmp_path: Path) -> None:
    path = tmp_path / "old.sqlite3"
    with sqlite3.connect(path) as c:
        c.execute(
            """CREATE TABLE falsification_notes(
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            stock_code TEXT NOT NULL, stock_name TEXT NOT NULL DEFAULT '',
            reason TEXT NOT NULL, conditions TEXT NOT NULL, custom TEXT NOT NULL DEFAULT '',
            ref_price REAL, created_at TEXT NOT NULL,
            active INTEGER NOT NULL DEFAULT 1, triggered TEXT NOT NULL DEFAULT '[]')"""
        )
        c.execute(
            "INSERT INTO falsification_notes(stock_code,reason,conditions,ref_price,created_at)"
            " VALUES('600519','x','[\"price_drop20\"]',2000,'2026-12-01T10:00:00+08:00')"
        )
    note = fn.NoteStore(path).list()[0]
    assert note.ref_price == 2000.0 and note.ref_close is None and note.ref_close_date is None


def test_note_api_records_the_adjustment_basis(client, tmp_path: Path) -> None:
    store = fn.NoteStore(tmp_path / "n.sqlite3")
    bars = _bars(("2026-12-07", 1490.0), ("2026-12-08", 1500.0))
    with (
        patch("backend.falsification_notes.get_store", return_value=store),
        patch("backend.routers.falsification.resolve_stock_name", return_value="贵州茅台"),
        patch("src.data.providers.market_funnel_sources.daily_bars", side_effect=bars),
    ):
        auto = client.post(
            "/api/falsification/notes",
            json={"stock_code": "600519", "reason": "x", "conditions": ["price_drop20"]},
        ).json()
        manual = client.post(
            "/api/falsification/notes",
            json={
                "stock_code": "600519",
                "reason": "x",
                "conditions": ["price_drop20"],
                "ref_price": 1400,
            },
        ).json()
    assert (auto["ref_price"], auto["ref_close"], auto["ref_close_date"]) == (
        1500.0,
        1500.0,
        "2026-12-08",
    )
    assert (manual["ref_price"], manual["ref_close"]) == (1400.0, 1500.0)


def test_manual_price_survives_market_data_outage(client, tmp_path: Path) -> None:
    store = fn.NoteStore(tmp_path / "n.sqlite3")
    with (
        patch("backend.falsification_notes.get_store", return_value=store),
        patch("backend.routers.falsification.resolve_stock_name", return_value="贵州茅台"),
        patch(
            "src.data.providers.market_funnel_sources.daily_bars",
            side_effect=ConnectionError("down"),
        ),
    ):
        resp = client.post(
            "/api/falsification/notes",
            json={
                "stock_code": "600519",
                "reason": "x",
                "conditions": ["price_drop20"],
                "ref_price": 1400,
            },
        )
    assert resp.status_code == 201
    assert resp.json()["ref_price"] == 1400.0 and resp.json()["ref_close"] is None
