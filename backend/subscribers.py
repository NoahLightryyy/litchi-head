"""Daily-picks email subscribers: SQLite storage, confirmation and the daily send.

The owner adds addresses on this machine. A new address gets a confirmation email
and receives nothing else until it is confirmed, either through the link (when
``LITCHI_PUBLIC_URL`` makes this backend reachable) or by the owner after the
recipient replies. Every daily mail carries an unsubscribe route, and each
recipient gets a separate mail so addresses are never shown to each other.
"""

from __future__ import annotations

import logging
import os
import secrets
import sqlite3
import threading
from collections.abc import Callable, Iterator
from contextlib import contextmanager
from datetime import datetime
from html import escape as e
from pathlib import Path

from backend.market_funnel import SHANGHAI
from backend.market_funnel_contract import FunnelRun
from backend.subscribers_contract import MAX_SUBSCRIBERS, Subscriber, SubscriberCreate

logger = logging.getLogger(__name__)
DEFAULT_DB = "data/user_profiles/subscribers.sqlite3"
CONFIRM_SUBJECT = "请确认是否订阅「荔枝头每日优选」"

Sender = Callable[[str, str, str, dict[str, str]], None]
"""(to, subject, html, extra headers) → raises on failure."""


class SubscriberError(Exception):
    """A rule the owner can fix: duplicate address, list full, wrong state."""

    def __init__(self, code: str, message: str) -> None:
        super().__init__(message)
        self.code = code
        self.message = message


def _now() -> datetime:
    return datetime.now(SHANGHAI)


def _ts(value: str | None) -> datetime | None:
    return datetime.fromisoformat(value) if value else None


class SubscriberStore:
    def __init__(self, path: str | Path) -> None:
        self._path = Path(path)
        self._path.parent.mkdir(parents=True, exist_ok=True)
        self._lock = threading.Lock()
        with self._conn() as c:
            c.execute(
                """CREATE TABLE IF NOT EXISTS subscribers(
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                email TEXT NOT NULL UNIQUE, name TEXT NOT NULL DEFAULT '',
                status TEXT NOT NULL DEFAULT 'pending', stop_reason TEXT,
                token TEXT NOT NULL UNIQUE, created_at TEXT NOT NULL,
                confirm_sent_at TEXT, confirmed_at TEXT, stopped_at TEXT,
                last_sent_at TEXT, last_result TEXT)"""
            )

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
    def _row(r: sqlite3.Row) -> Subscriber:
        return Subscriber(
            id=r["id"],
            email=r["email"],
            name=r["name"],
            status=r["status"],
            stop_reason=r["stop_reason"],
            created_at=datetime.fromisoformat(r["created_at"]),
            confirm_sent_at=_ts(r["confirm_sent_at"]),
            confirmed_at=_ts(r["confirmed_at"]),
            stopped_at=_ts(r["stopped_at"]),
            last_sent_at=_ts(r["last_sent_at"]),
            last_result=r["last_result"],
        )

    def _one(self, c: sqlite3.Connection, sql: str, args: tuple[object, ...]) -> Subscriber | None:
        row = c.execute(f"SELECT * FROM subscribers WHERE {sql}", args).fetchone()
        return self._row(row) if row else None

    def get(self, sub_id: int) -> Subscriber | None:
        with self._conn() as c:
            return self._one(c, "id=?", (sub_id,))

    def token(self, sub_id: int) -> str | None:
        with self._conn() as c:
            row = c.execute("SELECT token FROM subscribers WHERE id=?", (sub_id,)).fetchone()
        return row["token"] if row else None

    def by_token(self, token: str) -> Subscriber | None:
        with self._conn() as c:
            return self._one(c, "token=?", (token,))

    def list(self) -> list[Subscriber]:
        with self._conn() as c:
            rows = c.execute("SELECT * FROM subscribers ORDER BY id").fetchall()
        return [self._row(r) for r in rows]

    def add(self, req: SubscriberCreate) -> Subscriber:
        """New address, or a stopped one added again (back to pending, new token)."""
        email = req.email.lower()
        now = _now().isoformat(timespec="seconds")
        with self._conn() as c:
            existing = self._one(c, "email=?", (email,))
            if existing and existing.status != "stopped":
                raise SubscriberError("SUBSCRIBER_EXISTS", "这个邮箱已经在名单里了")
            if existing:
                c.execute(
                    "UPDATE subscribers SET name=?, status='pending', stop_reason=NULL,"
                    " stopped_at=NULL, confirmed_at=NULL, confirm_sent_at=NULL, token=?"
                    " WHERE id=?",
                    (req.name, secrets.token_urlsafe(24), existing.id),
                )
                found = self._one(c, "id=?", (existing.id,))
                assert found is not None
                return found
            count = c.execute(
                "SELECT COUNT(*) FROM subscribers WHERE status!='stopped'"
            ).fetchone()[0]
            if count >= MAX_SUBSCRIBERS:
                raise SubscriberError(
                    "SUBSCRIBER_LIMIT",
                    f"名单最多 {MAX_SUBSCRIBERS} 位（个人邮箱每天发信数量有限），请先删除不用的",
                )
            cur = c.execute(
                "INSERT INTO subscribers(email,name,token,created_at) VALUES(?,?,?,?)",
                (email, req.name, secrets.token_urlsafe(24), now),
            )
            found = self._one(c, "id=?", (cur.lastrowid,))
            assert found is not None
            return found

    def _set(self, sub_id: int, sql: str, args: tuple[object, ...]) -> Subscriber | None:
        with self._conn() as c:
            c.execute(f"UPDATE subscribers SET {sql} WHERE id=?", (*args, sub_id))
            return self._one(c, "id=?", (sub_id,))

    def mark_confirm_sent(self, sub_id: int) -> Subscriber | None:
        return self._set(sub_id, "confirm_sent_at=?", (_now().isoformat(timespec="seconds"),))

    def confirm(self, sub_id: int) -> Subscriber:
        sub = self.get(sub_id)
        if sub is None:
            raise SubscriberError("SUBSCRIBER_NOT_FOUND", "名单里没有这个邮箱")
        if sub.status == "stopped":
            raise SubscriberError(
                "SUBSCRIBER_STOPPED", "这个邮箱已停用；想恢复，请删除后重新添加并等对方确认"
            )
        if sub.status == "active":
            return sub
        done = self._set(
            sub_id, "status='active', confirmed_at=?", (_now().isoformat(timespec="seconds"),)
        )
        assert done is not None
        return done

    def stop(self, sub_id: int, reason: str) -> Subscriber:
        sub = self.get(sub_id)
        if sub is None:
            raise SubscriberError("SUBSCRIBER_NOT_FOUND", "名单里没有这个邮箱")
        if sub.status == "stopped":
            return sub
        done = self._set(
            sub_id,
            "status='stopped', stop_reason=?, stopped_at=?",
            (reason, _now().isoformat(timespec="seconds")),
        )
        assert done is not None
        return done

    def delete(self, sub_id: int) -> bool:
        with self._conn() as c:
            return c.execute("DELETE FROM subscribers WHERE id=?", (sub_id,)).rowcount > 0

    def record_send(self, sub_id: int, result: str, *, sent: bool) -> None:
        if sent:
            self._set(
                sub_id,
                "last_sent_at=?, last_result=?",
                (_now().isoformat(timespec="seconds"), result),
            )
        else:
            self._set(sub_id, "last_result=?", (result,))


# ───────────────────────── links and mail bodies ─────────────────────────
def public_url() -> str | None:
    """Base URL a recipient can open (e.g. http://192.168.1.8:8000); None if not set."""
    value = os.getenv("LITCHI_PUBLIC_URL", "").strip().rstrip("/")
    return value if value.startswith(("http://", "https://")) else None


def link(kind: str, token: str) -> str | None:
    base = public_url()
    return f"{base}/api/subscribers/{kind}?token={token}" if base else None


def _page(body: str) -> str:
    from backend.daily_digest import WRAP  # noqa: PLC0415

    head = '<!DOCTYPE html><html><head><meta charset="utf-8"></head>'
    return f'{head}<body><div style="{WRAP}">{body}</div></body></html>'


BUTTON = (
    "display:inline-block;padding:10px 20px;background:#0969da;color:#fff;"
    "border-radius:6px;text-decoration:none"
)


def confirm_email(sub: Subscriber, token: str, sender: str) -> str:
    hello = f"{e(sub.name)}，你好：" if sub.name else "你好："
    url = link("confirm", token)
    action = (
        f'<p><a href="{e(url)}" style="{BUTTON}">确认订阅</a></p>'
        "<p>不想收到的话，忽略这封邮件就好，不会再打扰你。</p>"
        if url
        else "<p>愿意收到的话，请<b>直接回复这封邮件「确认」</b>。"
        "不想收到的话，忽略这封邮件就好，不会再打扰你。</p>"
    )
    return _page(
        f"<p>{hello}</p>"
        f"<p>{e(sender)} 把你的邮箱加进了「荔枝头每日优选」的试用名单。</p>"
        "<p>确认之后，每个工作日傍晚你会收到一封邮件，内容是从沪深 A 股财报里"
        "按固定规则筛出的约 10 只研究候选。它们<b>是研究线索，不是买入清单，"
        "不构成投资建议</b>。</p>"
        f"{action}"
        '<p style="color:#6a737d;font-size:12px">确认前不会给你发任何其他邮件。'
        "以后随时可以退订。</p>"
    )


def unsubscribe_footer(token: str) -> str:
    url = link("unsubscribe", token)
    how = (
        f'<a href="{e(url)}">点这里退订</a>，或直接回复这封邮件「退订」'
        if url
        else "直接回复这封邮件「退订」即可"
    )
    return (
        '<p style="color:#6a737d;font-size:12px;margin-top:24px;border-top:1px solid #eee;'
        'padding-top:12px">你收到这封邮件，是因为你确认订阅了「荔枝头每日优选」。'
        f"不想再收：{how}。</p>"
    )


def picks_subject(run: FunnelRun, now: datetime) -> str:
    names = "、".join(c.name for c in run.candidates[:3])
    return f"📈 荔枝头每日优选 {now:%m-%d}｜{len(run.candidates)}只研究候选" + (
        f"：{names}等" if names else ""
    )


def picks_email(run: FunnelRun, now: datetime, sub: Subscriber, token: str) -> str:
    from backend.daily_digest import MUTED, funnel_html  # noqa: PLC0415

    hello = f"<p>{e(sub.name)}，你好：</p>" if sub.name else ""
    return _page(
        f'<h1 style="font-size:22px;margin:0 0 4px">📈 荔枝头每日优选 {now:%Y-%m-%d}</h1>'
        f"{hello}"
        f'<p style="{MUTED}">以下是按固定规则从沪深 A 股财报和行情里筛出的研究候选。'
        "<b>不是买入清单，不构成投资建议</b>；数据可能有延迟或错误，"
        "做任何决定前请自己核实。</p>"
        + funnel_html(run, for_subscriber=True)
        + unsubscribe_footer(token)
    )


def unsubscribe_headers(token: str) -> dict[str, str]:
    url = link("unsubscribe", token)
    if not url:
        return {}
    return {"List-Unsubscribe": f"<{url}>", "List-Unsubscribe-Post": "List-Unsubscribe=One-Click"}


# ───────────────────────── sending ─────────────────────────
def fresh(run: FunnelRun, now: datetime) -> bool:
    """Only today's successful run goes out; a kept older result is never resent as new."""
    return (
        run.status == "succeeded"
        and run.finished_at is not None
        and run.finished_at.astimezone(SHANGHAI).date() == now.date()
        and not any(w.startswith("最近一次刷新失败") for w in run.warnings)
    )


def send_confirmation(
    store: SubscriberStore, sub: Subscriber, send: Sender | None, sender: str
) -> str:
    """Send the confirmation mail; returns a status line for the owner."""
    if send is None:
        return "未配置发信邮箱，确认邮件没有发出；配置后点「重发确认邮件」"
    token = store.token(sub.id)
    if token is None:
        return "名单里没有这个邮箱"
    try:
        send(sub.email, CONFIRM_SUBJECT, confirm_email(sub, token, sender), {})
    except Exception as exc:
        logger.warning("confirmation email to subscriber %s failed", sub.id, exc_info=True)
        return f"确认邮件发送失败：{type(exc).__name__}: {exc}"[:300]
    store.mark_confirm_sent(sub.id)
    return "确认邮件已发送，等对方确认"


def send_picks(store: SubscriberStore, run: FunnelRun, now: datetime, send: Sender | None) -> str:
    """Send today's picks to every confirmed subscriber; returns a summary line."""
    active = [s for s in store.list() if s.status == "active"]
    if not active:
        return "没有已确认的订阅者"
    if send is None:
        return f"未配置发信邮箱，{len(active)} 位订阅者没有收到"
    if not fresh(run, now):
        for s in active:
            store.record_send(s.id, f"{now:%m-%d} 筛选没有成功完成，未发送", sent=False)
        return f"今天的筛选没有成功完成，没有发给 {len(active)} 位订阅者"
    subject = picks_subject(run, now)
    ok = 0
    for s in active:
        token = store.token(s.id)
        if token is None:  # deleted while sending
            continue
        try:
            send(s.email, subject, picks_email(run, now, s, token), unsubscribe_headers(token))
        except Exception as exc:
            logger.warning("daily picks to subscriber %s failed", s.id, exc_info=True)
            store.record_send(
                s.id, f"{now:%m-%d} 发送失败：{type(exc).__name__}: {exc}"[:300], sent=False
            )
            continue
        ok += 1
        store.record_send(s.id, f"{now:%m-%d} 已发送", sent=True)
    failed = len(active) - ok
    return f"已发给 {ok} 位订阅者" + (f"，{failed} 位发送失败" if failed else "")


_store: SubscriberStore | None = None


def get_store() -> SubscriberStore:
    global _store
    if _store is None:
        _store = SubscriberStore(os.getenv("LITCHI_SUBSCRIBERS_DATABASE", DEFAULT_DB))
    return _store
