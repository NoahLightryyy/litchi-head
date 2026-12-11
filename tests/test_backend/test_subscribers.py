"""Daily-picks subscribers: storage, confirmation, unsubscribe and the daily send (offline)."""

from __future__ import annotations

from datetime import date, datetime, timedelta
from unittest.mock import patch

import pytest

from backend import daily_digest as dd
from backend import subscribers as subs
from backend.market_funnel import SHANGHAI
from backend.market_funnel_contract import FunnelCandidate, FunnelRun, FunnelScore, FunnelStep
from backend.subscribers_contract import MAX_SUBSCRIBERS, SubscriberCreate

NOW = datetime(2026, 12, 11, 18, 5, tzinfo=SHANGHAI)
CFG = {
    "host": "smtp.x",
    "port": "465",
    "user": "owner@qq.com",
    "password": "p",
    "to": "owner@qq.com",
}


def _run(finished: datetime | None = NOW, warnings: list[str] | None = None) -> FunnelRun:
    cand = FunnelCandidate(
        code="600001",
        name="好<公司>",
        industry="白酒Ⅱ",
        score=FunnelScore(fundamental=30, valuation=20, activity=20, funds=10, total=80),
        roe_pct=[30, 28, 25],
        revenue_yoy_pct=[20, 20, 20],
        profit_yoy_pct=[20, 20, 20],
    )
    return FunnelRun(
        status="succeeded",
        message="ok",
        finished_at=finished,
        annual_report_dates=[date(2025, 12, 31)],
        latest_report_date=date(2026, 9, 30),
        steps=[FunnelStep(label="全部", remaining=5000)],
        candidates=[cand],
        warnings=warnings or [],
    )


class Outbox:
    def __init__(self, fail_for: str = "") -> None:
        self.sent: list[tuple[str, str, str, dict[str, str]]] = []
        self.fail_for = fail_for

    def __call__(self, to: str, subject: str, html: str, headers: dict[str, str]) -> None:
        if to == self.fail_for:
            raise OSError("mailbox full")
        self.sent.append((to, subject, html, headers))


def _active(store: subs.SubscriberStore, email: str, name: str = "") -> int:
    sub = store.add(SubscriberCreate(email=email, name=name))
    store.confirm(sub.id)
    return sub.id


# ───────── store ─────────
def test_new_address_is_pending_and_duplicates_are_refused(_isolated_subscribers) -> None:
    store = _isolated_subscribers
    sub = store.add(SubscriberCreate(email="  Mum@QQ.com ", name="妈妈"))
    assert (sub.email, sub.name, sub.status) == ("mum@qq.com", "妈妈", "pending")
    with pytest.raises(subs.SubscriberError) as err:
        store.add(SubscriberCreate(email="mum@qq.com"))
    assert err.value.code == "SUBSCRIBER_EXISTS"


def test_stopped_address_added_again_needs_a_new_confirmation(_isolated_subscribers) -> None:
    store = _isolated_subscribers
    sid = _active(store, "a@qq.com")
    old_token = store.token(sid)
    store.stop(sid, "unsubscribed")
    again = store.add(SubscriberCreate(email="a@qq.com", name="阿姨"))
    assert again.id == sid and again.status == "pending" and again.stop_reason is None
    assert store.token(sid) != old_token  # the old unsubscribe link cannot re-confirm


def test_list_is_capped(_isolated_subscribers, monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setattr(subs, "MAX_SUBSCRIBERS", 2)
    store = _isolated_subscribers
    store.add(SubscriberCreate(email="a@qq.com"))
    store.add(SubscriberCreate(email="b@qq.com"))
    with pytest.raises(subs.SubscriberError) as err:
        store.add(SubscriberCreate(email="c@qq.com"))
    assert err.value.code == "SUBSCRIBER_LIMIT"
    assert MAX_SUBSCRIBERS == 50


def test_stopped_cannot_be_confirmed_by_owner(_isolated_subscribers) -> None:
    store = _isolated_subscribers
    sid = _active(store, "a@qq.com")
    store.stop(sid, "owner")
    with pytest.raises(subs.SubscriberError) as err:
        store.confirm(sid)
    assert err.value.code == "SUBSCRIBER_STOPPED"


# ───────── mail bodies ─────────
def test_confirmation_without_public_url_asks_for_a_reply(_isolated_subscribers) -> None:
    store = _isolated_subscribers
    sub = store.add(SubscriberCreate(email="a@qq.com", name="<阿姨>"))
    out = Outbox()
    status = subs.send_confirmation(store, sub, out, "owner@qq.com")
    to, subject, html, _ = out.sent[0]
    assert to == "a@qq.com" and subject == subs.CONFIRM_SUBJECT
    assert "回复这封邮件「确认」" in html and "&lt;阿姨&gt;" in html and "http" not in html
    assert "不构成投资建议" in html
    assert status.startswith("确认邮件已发送") and store.get(sub.id).confirm_sent_at  # type: ignore[union-attr]


def test_confirmation_with_public_url_has_a_link(
    _isolated_subscribers, monkeypatch: pytest.MonkeyPatch
) -> None:
    monkeypatch.setenv("LITCHI_PUBLIC_URL", "http://192.168.1.8:8000/")
    store = _isolated_subscribers
    sub = store.add(SubscriberCreate(email="a@qq.com"))
    out = Outbox()
    subs.send_confirmation(store, sub, out, "owner@qq.com")
    token = store.token(sub.id)
    assert f"http://192.168.1.8:8000/api/subscribers/confirm?token={token}" in out.sent[0][2]


def test_confirmation_failures_are_reported(_isolated_subscribers) -> None:
    store = _isolated_subscribers
    sub = store.add(SubscriberCreate(email="a@qq.com"))
    assert "未配置发信邮箱" in subs.send_confirmation(store, sub, None, "")
    failed = subs.send_confirmation(store, sub, Outbox(fail_for="a@qq.com"), "o@qq.com")
    assert failed.startswith("确认邮件发送失败") and store.get(sub.id).confirm_sent_at is None  # type: ignore[union-attr]


def test_picks_mail_has_disclaimer_unsubscribe_and_no_private_notes(
    _isolated_subscribers,
) -> None:
    store = _isolated_subscribers
    sid = _active(store, "a@qq.com", "阿姨")
    sub = store.get(sid)
    assert sub is not None
    html = subs.picks_email(_run(), NOW, sub, store.token(sid) or "")
    assert "不是买入清单，不构成投资建议" in html and "回复这封邮件「退订」" in html
    assert "好&lt;公司&gt;" in html and "阿姨，你好" in html
    assert "证伪" not in html and "market_funnel.yaml" not in html and "个股详情" not in html


# ───────── daily send ─────────
def test_only_confirmed_subscribers_get_separate_mails(
    _isolated_subscribers, monkeypatch: pytest.MonkeyPatch
) -> None:
    monkeypatch.setenv("LITCHI_PUBLIC_URL", "https://litchi.example")
    store = _isolated_subscribers
    a = _active(store, "a@qq.com")
    _active(store, "b@qq.com")
    store.add(SubscriberCreate(email="pending@qq.com"))
    stopped = _active(store, "gone@qq.com")
    store.stop(stopped, "unsubscribed")
    out = Outbox()
    summary = subs.send_picks(store, _run(), NOW, out)
    assert summary == "已发给 2 位订阅者"
    assert [m[0] for m in out.sent] == ["a@qq.com", "b@qq.com"]
    token_a = store.token(a)
    assert f"unsubscribe?token={token_a}" in out.sent[0][2]
    assert out.sent[0][3]["List-Unsubscribe-Post"] == "List-Unsubscribe=One-Click"
    assert token_a not in out.sent[1][2]  # nobody sees another subscriber's link
    assert store.get(a).last_result == "12-11 已发送"  # type: ignore[union-attr]


def test_one_failure_does_not_stop_the_others(_isolated_subscribers) -> None:
    store = _isolated_subscribers
    bad = _active(store, "bad@qq.com")
    _active(store, "ok@qq.com")
    summary = subs.send_picks(store, _run(), NOW, Outbox(fail_for="bad@qq.com"))
    assert summary == "已发给 1 位订阅者，1 位发送失败"
    record = store.get(bad)
    assert record is not None and record.last_sent_at is None
    assert record.last_result is not None and "发送失败" in record.last_result


@pytest.mark.parametrize(
    "run",
    [
        _run(finished=NOW - timedelta(days=1)),
        _run(warnings=["最近一次刷新失败（x），下面是 12-10 18:07 的结果"]),
        FunnelRun(status="failed", message="筛选失败"),
    ],
)
def test_old_or_failed_results_are_never_sent(_isolated_subscribers, run: FunnelRun) -> None:
    store = _isolated_subscribers
    sid = _active(store, "a@qq.com")
    out = Outbox()
    summary = subs.send_picks(store, run, NOW, out)
    assert out.sent == [] and "没有成功完成" in summary
    assert "未发送" in (store.get(sid).last_result or "")  # type: ignore[union-attr]


def test_digest_sends_picks_but_not_when_n8n_sends(_isolated_subscribers) -> None:
    store = _isolated_subscribers
    _active(store, "a@qq.com")
    runtime = dd.market_funnel.get_runtime()
    with (
        patch.object(runtime, "run_now"),
        patch.object(
            type(runtime), "latest", property(lambda _self: _run(finished=datetime.now(SHANGHAI)))
        ),
        patch.object(dd.falsification_notes, "check_notes", side_effect=RuntimeError("x")),
        patch.object(dd, "smtp_config", return_value=CFG),
        patch.object(dd, "send_email") as send,
        patch.object(dd, "LATEST_PATH", dd.LATEST_PATH.parent / "_test_latest.json"),
    ):
        result = dd.run_digest(send=True)
        assert result.subscribers_status == "已发给 1 位订阅者"
        assert [c.kwargs.get("to") for c in send.call_args_list] == [None, "a@qq.com"]
        send.reset_mock()
        quiet = dd.run_digest(send=False)
        assert quiet.subscribers_status is None and send.call_count == 0
    (dd.LATEST_PATH.parent / "_test_latest.json").unlink(missing_ok=True)


# ───────── API ─────────
def test_owner_api_flow(client, _isolated_subscribers) -> None:
    with (
        patch.object(dd, "smtp_config", return_value=CFG),
        patch.object(dd, "send_email") as send,
    ):
        empty = client.get("/api/subscribers").json()
        assert empty["data"] == [] and empty["mail_ready"] is True
        assert empty["links_enabled"] is False and empty["max_subscribers"] == 50
        created = client.post("/api/subscribers", json={"email": "a@qq.com", "name": "阿姨"})
        assert created.status_code == 201
        body = created.json()
        assert body["subscriber"]["status"] == "pending" and "token" not in body["subscriber"]
        assert body["email_status"].startswith("确认邮件已发送")
        assert send.call_args.kwargs["to"] == "a@qq.com"
        sid = body["subscriber"]["id"]
        dup = client.post("/api/subscribers", json={"email": "A@qq.com"})
        assert dup.status_code == 409 and dup.json()["error"]["code"] == "SUBSCRIBER_EXISTS"
        assert client.post(f"/api/subscribers/{sid}/resend-confirmation").status_code == 200
        assert client.post(f"/api/subscribers/{sid}/confirm").json()["status"] == "active"
        again = client.post(f"/api/subscribers/{sid}/resend-confirmation")
        assert again.status_code == 409
        stopped = client.post(f"/api/subscribers/{sid}/stop").json()
        assert stopped["status"] == "stopped" and stopped["stop_reason"] == "owner"
        assert client.delete(f"/api/subscribers/{sid}").status_code == 204
        assert client.delete(f"/api/subscribers/{sid}").status_code == 404
        assert client.get("/api/subscribers").json()["data"] == []


def test_add_without_smtp_still_lists_the_address(client) -> None:
    with patch.object(dd, "smtp_config", return_value=None):
        resp = client.post("/api/subscribers", json={"email": "a@qq.com"})
    assert resp.status_code == 201 and "未配置发信邮箱" in resp.json()["email_status"]


@pytest.mark.parametrize("email", ["", "no-at", "a@b", "a b@qq.com", "a@@qq.com"])
def test_bad_addresses_are_rejected(client, email: str) -> None:
    assert client.post("/api/subscribers", json={"email": email}).status_code == 422


def test_links_need_a_button_press(client, _isolated_subscribers) -> None:
    """Opening a link (as mail scanners do) changes nothing; the POST does."""
    store = _isolated_subscribers
    sub = store.add(SubscriberCreate(email="a@qq.com"))
    token = store.token(sub.id)
    page = client.get(f"/api/subscribers/confirm?token={token}")
    assert page.status_code == 200 and "确认订阅" in page.text
    assert store.get(sub.id).status == "pending"  # type: ignore[union-attr]
    done = client.post(
        "/api/subscribers/confirm",
        content=f"token={token}",
        headers={"Content-Type": "application/x-www-form-urlencoded"},
    )
    assert done.status_code == 200 and store.get(sub.id).status == "active"  # type: ignore[union-attr]
    client.get(f"/api/subscribers/unsubscribe?token={token}")
    assert store.get(sub.id).status == "active"  # type: ignore[union-attr]
    # one-click unsubscribe from a mail app: token in the link, fixed body
    gone = client.post(
        f"/api/subscribers/unsubscribe?token={token}",
        content="List-Unsubscribe=One-Click",
        headers={"Content-Type": "application/x-www-form-urlencoded"},
    )
    record = store.get(sub.id)
    assert gone.status_code == 200 and record is not None
    assert (record.status, record.stop_reason) == ("stopped", "unsubscribed")
    # an unsubscribed address cannot be re-confirmed with the old link
    again = client.post(
        "/api/subscribers/confirm",
        content=f"token={token}",
        headers={"Content-Type": "application/x-www-form-urlencoded"},
    )
    assert again.status_code == 404 and store.get(sub.id).status == "stopped"  # type: ignore[union-attr]


def test_unknown_token_pages(client) -> None:
    assert client.get("/api/subscribers/confirm?token=nope").status_code == 404
    assert client.get("/api/subscribers/unsubscribe?token=nope").status_code == 404


def test_preview_warns_when_nothing_would_be_sent(client) -> None:
    runtime = dd.market_funnel.get_runtime()
    with patch.object(
        type(runtime), "latest", property(lambda _self: _run(finished=NOW - timedelta(days=3)))
    ):
        html = client.get("/api/subscribers/preview/html").text
    assert "订阅者<b>不会</b>收到" in html and "不构成投资建议" in html
