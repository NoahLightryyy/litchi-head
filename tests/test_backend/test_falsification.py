"""Falsification notes: storage, evaluation, new-vs-repeat alerts and API contract (offline)."""

from __future__ import annotations

from datetime import datetime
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
    )
    kw = dict(snapshot=_snapshot(), previous_report=_prev(), last_close=lambda _c: 1500.0)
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
        last_close=lambda _c: 1900.0,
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

    def boom(_c: str) -> float:
        raise ConnectionError("down")

    result = fn.check_notes(store, snapshot=_snapshot(), previous_report=_prev(), last_close=boom)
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
