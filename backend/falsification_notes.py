"""Falsification notes: SQLite storage and daily checks.

People set the rules while calm; the machine reminds them while they panic.
Only conditions that are newly triggered since the previous check count as new,
so the same signal is not pushed every day.
"""

from __future__ import annotations

import json
import logging
import os
import sqlite3
import threading
from collections.abc import Callable, Iterator
from contextlib import contextmanager
from datetime import date, datetime
from pathlib import Path
from typing import cast

import pandas as pd

from backend.falsification_contract import (
    CONDITION_LABELS,
    AlertHit,
    CheckResult,
    ConditionKey,
    Note,
    NoteAlert,
    NoteCreate,
)
from backend.market_funnel import SHANGHAI, num

logger = logging.getLogger(__name__)
DEFAULT_DB = "data/user_profiles/falsification.sqlite3"


class NoteStore:
    def __init__(self, path: str | Path) -> None:
        self._path = Path(path)
        self._path.parent.mkdir(parents=True, exist_ok=True)
        self._lock = threading.Lock()
        with self._conn() as c:
            c.execute(
                """CREATE TABLE IF NOT EXISTS falsification_notes(
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                stock_code TEXT NOT NULL, stock_name TEXT NOT NULL DEFAULT '',
                reason TEXT NOT NULL, conditions TEXT NOT NULL, custom TEXT NOT NULL DEFAULT '',
                ref_price REAL, created_at TEXT NOT NULL,
                active INTEGER NOT NULL DEFAULT 1, triggered TEXT NOT NULL DEFAULT '[]')"""
            )
            columns = {r[1] for r in c.execute("PRAGMA table_info(falsification_notes)")}
            for col, sql_type in (("ref_close", "REAL"), ("ref_close_date", "TEXT")):
                if col not in columns:  # databases created before the split adjustment
                    c.execute(f"ALTER TABLE falsification_notes ADD COLUMN {col} {sql_type}")

    @contextmanager
    def _conn(self) -> Iterator[sqlite3.Connection]:
        with self._lock:
            conn = sqlite3.connect(self._path)
            conn.row_factory = sqlite3.Row
            try:
                yield conn
                conn.commit()
            finally:
                conn.close()

    @staticmethod
    def _note(r: sqlite3.Row) -> Note:
        return Note(
            id=r["id"],
            stock_code=r["stock_code"],
            stock_name=r["stock_name"],
            reason=r["reason"],
            conditions=json.loads(r["conditions"]),
            custom=r["custom"],
            ref_price=r["ref_price"],
            ref_close=r["ref_close"],
            ref_close_date=date.fromisoformat(r["ref_close_date"]) if r["ref_close_date"] else None,
            created_at=datetime.fromisoformat(r["created_at"]),
            active=bool(r["active"]),
            triggered=json.loads(r["triggered"]),
        )

    def add(
        self,
        req: NoteCreate,
        *,
        stock_name: str,
        ref_price: float | None,
        ref_close: float | None = None,
        ref_close_date: date | None = None,
    ) -> Note:
        now = datetime.now(SHANGHAI).isoformat(timespec="seconds")
        with self._conn() as c:
            cur = c.execute(
                "INSERT INTO falsification_notes"
                "(stock_code,stock_name,reason,conditions,custom,ref_price,"
                "ref_close,ref_close_date,created_at)"
                " VALUES(?,?,?,?,?,?,?,?,?)",
                (
                    req.stock_code,
                    stock_name,
                    req.reason,
                    json.dumps(sorted(set(req.conditions))),
                    req.custom,
                    ref_price,
                    ref_close,
                    ref_close_date.isoformat() if ref_close_date else None,
                    now,
                ),
            )
            row = c.execute(
                "SELECT * FROM falsification_notes WHERE id=?", (cur.lastrowid,)
            ).fetchone()
        return self._note(row)

    def list(self, *, active_only: bool = True) -> list[Note]:
        sql = (
            "SELECT * FROM falsification_notes"
            + (" WHERE active=1" if active_only else "")
            + " ORDER BY id DESC"
        )
        with self._conn() as c:
            return [self._note(r) for r in c.execute(sql).fetchall()]

    def deactivate(self, note_id: int) -> bool:
        with self._conn() as c:
            return (
                c.execute(
                    "UPDATE falsification_notes SET active=0 WHERE id=? AND active=1", (note_id,)
                ).rowcount
                > 0
            )

    def set_triggered(self, note_id: int, keys: list[str], stock_name: str | None = None) -> None:
        with self._conn() as c:
            c.execute(
                "UPDATE falsification_notes SET triggered=? WHERE id=?",
                (json.dumps(sorted(keys)), note_id),
            )
            if stock_name:
                c.execute(
                    "UPDATE falsification_notes SET stock_name=? WHERE id=? AND stock_name=''",
                    (stock_name, note_id),
                )


# ───────────────────────── pure evaluation ─────────────────────────
def evaluate(
    note: Note,
    fundamentals: pd.Series | None,
    previous_revenue_yoy: float | None,
    last_close: float | None,
    ref_adjust: float = 1.0,
) -> list[AlertHit]:
    """Which of the note's conditions hold right now. Missing data never triggers.

    ``ref_adjust`` converts the recorded price to today's forward-adjusted basis, so a
    bonus share issue or dividend since the note is not mistaken for a price drop.
    """

    def v(col: str) -> float | None:
        return num(fundamentals.get(col)) if fundamentals is not None else None

    hits: list[AlertHit] = []
    for key in note.conditions:
        detail: str | None = None
        if key == "rev_neg2":
            a, b = v("q_rev_yoy"), previous_revenue_yoy
            if a is not None and b is not None and a < 0 and b < 0:
                detail = f"最近两期营收同比 {b:.1f}% → {a:.1f}%"
        elif key == "gm_drop2":
            a, b = v("q_gm"), v("q_gm_ly")
            if a is not None and b is not None and a - b < -2:
                detail = f"毛利率 {b:.1f}% → {a:.1f}%（同比 {a - b:+.1f} 个百分点）"
        elif key == "ocf_low":
            r = v("q_ocf_ratio")
            if r is not None and r < 0.5:
                detail = f"最新一期 经营现金流/净利润 = {r:.2f}"
        elif key == "np_neg":
            r = v("q_np_yoy")
            if r is not None and r < 0:
                detail = f"最新一期净利润同比 {r:.1f}%"
        elif key == "price_drop20":
            if note.ref_price and last_close:
                ref = note.ref_price * ref_adjust
                chg = (last_close / ref - 1) * 100
                if chg <= -20:
                    basis = (
                        f"记录价 {note.ref_price:.2f}（按期间送转/分红折算为 {ref:.2f}）"
                        if abs(ref_adjust - 1) > 1e-6
                        else f"记录价 {note.ref_price:.2f}"
                    )
                    detail = f"{basis} → 最新收盘 {last_close:.2f}（{chg:.0f}%）"
        elif key == "st":
            name = str(fundamentals.get("name", "")) if fundamentals is not None else ""
            if "ST" in name or "退" in name:
                detail = f"当前简称：{name}"
        if detail:
            hits.append(AlertHit(key=key, label=CONDITION_LABELS[key], detail=detail))
    return hits


def price_now(note: Note, bars: pd.DataFrame) -> tuple[float | None, float, str | None]:
    """(latest close, factor from the recorded price to today's basis, warning).

    ``bars`` are forward-adjusted, so the latest close is the real price and older
    closes are scaled for every bonus issue and dividend since. The recorded close on
    ``ref_close_date`` against the adjusted close of that day gives the factor.
    """
    close = num(bars["close"].iloc[-1]) if len(bars) else None
    if close is None:
        return None, 1.0, f"{note.stock_code} 行情暂未取到，股价条件本次无法判断"
    if note.ref_close is None or note.ref_close_date is None:
        return (
            close,
            1.0,
            (
                f"{note.stock_code} 的笔记建于旧版本，没有复权基准；"
                "如果记录后有送转或分红，「股价下跌20%」可能误报"
            ),
        )
    same_day = bars.loc[pd.to_datetime(bars["date"]).dt.date == note.ref_close_date, "close"]
    adjusted = num(same_day.iloc[-1]) if len(same_day) else None
    if adjusted is None or adjusted <= 0:
        return (
            None,
            1.0,
            (
                f"{note.stock_code} 行情里找不到记录日 {note.ref_close_date} 的收盘价，"
                "股价条件本次无法判断"
            ),
        )
    return close, adjusted / note.ref_close, None


def check_notes(
    store: NoteStore,
    *,
    snapshot: Callable[[], tuple[pd.DataFrame, list[str], str]] | None = None,
    previous_report: Callable[[str], pd.DataFrame] | None = None,
    price_bars: Callable[[str], pd.DataFrame] | None = None,
) -> CheckResult:
    """Check every active note; dependencies are injectable for tests."""
    from backend.market_funnel import fundamentals_snapshot  # noqa: PLC0415
    from src.data.providers import market_funnel_sources as src  # noqa: PLC0415

    notes = store.list()
    now = datetime.now(SHANGHAI)
    if not notes:
        return CheckResult(checked=0, checked_at=now, alerts=[], new_count=0)
    warnings: list[str] = []
    t, _, latest = (snapshot or fundamentals_snapshot)()
    previous_date = src.quarter_ends(24)[src.quarter_ends(24).index(latest) + 1]
    try:
        prev = (previous_report or src.earnings_report)(previous_date)
    except Exception:
        logger.warning("previous earnings report unavailable", exc_info=True)
        prev = pd.DataFrame()
        warnings.append("上一期财报暂未取到，「营收连续2期为负」本次无法判断")

    get_bars = price_bars or src.daily_bars
    alerts: list[NoteAlert] = []
    for note in notes:
        row = cast(pd.Series, t.loc[note.stock_code]) if note.stock_code in t.index else None
        if row is None and set(note.conditions) - {"price_drop20"}:
            warnings.append(
                f"{note.stock_code} 不在最新一期财报表里（代码有误、刚上市或已退市），"
                "财报类条件和 ST 条件本次无法判断"
            )
        close: float | None = None
        adjust = 1.0
        if "price_drop20" in note.conditions:
            try:
                close, adjust, warning = price_now(note, get_bars(note.stock_code))
            except Exception:
                logger.warning("last close %s unavailable", note.stock_code, exc_info=True)
                warnings.append(f"{note.stock_code} 行情暂未取到，股价条件本次无法判断")
            else:
                if warning:
                    warnings.append(warning)
        prev_rev = (
            num(prev["营业总收入-同比增长"].get(note.stock_code))
            if "营业总收入-同比增长" in prev.columns
            else None
        )
        hits = evaluate(note, row, prev_rev, close, adjust)
        keys: list[str] = sorted(h.key for h in hits)
        name = str(row["name"]) if row is not None and isinstance(row.get("name"), str) else None
        if hits:
            alerts.append(
                NoteAlert(
                    note=note.model_copy(update={"stock_name": note.stock_name or name or ""}),
                    hits=hits,
                    is_new=keys != sorted(note.triggered),
                )
            )
        store.set_triggered(note.id, keys, name)
    return CheckResult(
        checked=len(notes),
        checked_at=now,
        latest_report_date=datetime.strptime(latest, "%Y%m%d").date(),
        alerts=alerts,
        new_count=sum(1 for a in alerts if a.is_new),
        warnings=warnings,
    )


_store: NoteStore | None = None


def get_store() -> NoteStore:
    global _store
    if _store is None:
        _store = NoteStore(os.getenv("LITCHI_FALSIFICATION_DATABASE", DEFAULT_DB))
    return _store


def condition_keys() -> list[ConditionKey]:
    return cast(list[ConditionKey], list(CONDITION_LABELS))
