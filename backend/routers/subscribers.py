"""Daily-picks subscribers API.

Owner actions (list, add, confirm after a reply, stop, delete) are used by the
settings page on this machine. ``/confirm`` and ``/unsubscribe`` are the links in
the emails: GET only shows a page with a button, the POST does the change, so mail
scanners that open links cannot confirm or unsubscribe anyone.
"""

from __future__ import annotations

import logging
import os
from html import escape as e
from urllib.parse import parse_qs

from fastapi import APIRouter, Query, Request, Response
from fastapi.responses import HTMLResponse, JSONResponse

from backend import daily_digest, market_funnel, subscribers
from backend.subscribers import SubscriberError
from backend.subscribers_contract import (
    Subscriber,
    SubscriberActionResult,
    SubscriberCreate,
    SubscriberListResponse,
)

logger = logging.getLogger("backend.subscribers")
router = APIRouter(prefix="/api/subscribers", tags=["subscribers"])

ERROR_STATUS = {
    "SUBSCRIBER_EXISTS": 409,
    "SUBSCRIBER_LIMIT": 409,
    "SUBSCRIBER_STOPPED": 409,
    "SUBSCRIBER_NOT_FOUND": 404,
}


def _error(err: SubscriberError) -> JSONResponse:
    return JSONResponse(
        status_code=ERROR_STATUS.get(err.code, 400),
        content={"error": {"code": err.code, "message": err.message, "retryable": False}},
    )


def _sender() -> tuple[subscribers.Sender | None, str]:
    cfg = daily_digest.smtp_config()
    return daily_digest.subscriber_sender(cfg), (cfg or {}).get("user", "")


@router.get("", response_model=SubscriberListResponse)
def list_subscribers() -> SubscriberListResponse:
    """订阅名单，以及发信邮箱、确认链接、每日定时是否就绪。"""
    return SubscriberListResponse(
        data=subscribers.get_store().list(),
        mail_ready=daily_digest.smtp_config() is not None,
        links_enabled=subscribers.public_url() is not None,
        schedule_enabled=daily_digest.enabled(),
        schedule_time=os.getenv("LITCHI_DAILY_DIGEST_TIME", "18:00"),
    )


@router.post("", response_model=SubscriberActionResult, status_code=201)
def add_subscriber(req: SubscriberCreate) -> SubscriberActionResult | JSONResponse:
    """把试用者的邮箱加入名单，并发出确认邮件；对方确认前不会收到每日优选。"""
    store = subscribers.get_store()
    try:
        sub = store.add(req)
    except SubscriberError as err:
        return _error(err)
    send, sender = _sender()
    status = subscribers.send_confirmation(store, sub, send, sender)
    return SubscriberActionResult(subscriber=store.get(sub.id) or sub, email_status=status)


@router.post("/{sub_id}/resend-confirmation", response_model=SubscriberActionResult)
def resend_confirmation(sub_id: int) -> SubscriberActionResult | JSONResponse:
    store = subscribers.get_store()
    sub = store.get(sub_id)
    if sub is None:
        return _error(SubscriberError("SUBSCRIBER_NOT_FOUND", "名单里没有这个邮箱"))
    if sub.status != "pending":
        return _error(SubscriberError("SUBSCRIBER_STOPPED", "只有待确认的邮箱需要重发确认邮件"))
    send, sender = _sender()
    status = subscribers.send_confirmation(store, sub, send, sender)
    return SubscriberActionResult(subscriber=store.get(sub_id) or sub, email_status=status)


@router.post("/{sub_id}/confirm", response_model=Subscriber)
def owner_confirm(sub_id: int) -> Subscriber | JSONResponse:
    """对方回复邮件同意后，由你手动标记为已确认。"""
    try:
        return subscribers.get_store().confirm(sub_id)
    except SubscriberError as err:
        return _error(err)


@router.post("/{sub_id}/stop", response_model=Subscriber)
def owner_stop(sub_id: int) -> Subscriber | JSONResponse:
    """停用：保留在名单里，但不再发送（对方回复「退订」时用这个）。"""
    try:
        return subscribers.get_store().stop(sub_id, "owner")
    except SubscriberError as err:
        return _error(err)


@router.delete("/{sub_id}", status_code=204)
def delete_subscriber(sub_id: int) -> Response:
    if not subscribers.get_store().delete(sub_id):
        return _error(SubscriberError("SUBSCRIBER_NOT_FOUND", "名单里没有这个邮箱"))
    return Response(status_code=204)


@router.get("/preview/html", response_class=HTMLResponse)
def preview() -> HTMLResponse:
    """用最近一次筛选结果预览订阅者会收到的邮件（不发送）。"""
    from datetime import datetime  # noqa: PLC0415

    from backend.subscribers_contract import Subscriber as Sub  # noqa: PLC0415

    run = market_funnel.get_runtime().latest
    now = datetime.now(subscribers.SHANGHAI)
    sample = Sub(id=0, email="preview@example.com", name="试用者", status="active", created_at=now)
    html = subscribers.picks_email(run, now, sample, "preview")
    if not subscribers.fresh(run, now):
        note = (
            '<p style="background:#fff8c5;padding:8px 12px;border-radius:6px">'
            "预览提示：今天还没有成功完成的筛选，到点时订阅者<b>不会</b>收到这封邮件。</p>"
        )
        html = html.replace("<body>", f"<body>{note}", 1)
    return HTMLResponse(html)


# ───────────────────────── links in the emails ─────────────────────────
def _link_page(title: str, body: str, status: int = 200) -> HTMLResponse:
    return HTMLResponse(
        subscribers._page(f'<h1 style="font-size:20px">{e(title)}</h1>{body}'),
        status_code=status,
    )


_BAD_LINK = "<p>链接无效或已失效。如果仍想调整订阅，请直接回复收到的邮件。</p>"


@router.get("/confirm", response_class=HTMLResponse)
def confirm_page(token: str = Query(max_length=100)) -> HTMLResponse:
    sub = subscribers.get_store().by_token(token)
    if sub is None or sub.status == "stopped":
        return _link_page("荔枝头每日优选", _BAD_LINK, 404)
    if sub.status == "active":
        return _link_page("已经确认过了", "<p>你已订阅，每个工作日傍晚会收到邮件。</p>")
    return _link_page(
        "确认订阅「荔枝头每日优选」",
        f"<p>确认后，每个工作日傍晚会收到一封研究候选邮件（不构成投资建议）。</p>"
        f'<form method="post"><input type="hidden" name="token" value="{e(token)}">'
        f'<button style="{subscribers.BUTTON};border:0;cursor:pointer">确认订阅</button></form>',
    )


async def _posted_token(request: Request) -> str:
    """Token from the form body, else the query string (one-click unsubscribe posts
    ``List-Unsubscribe=One-Click`` to the link itself, RFC 8058)."""
    body = (await request.body())[:2000].decode("utf-8", errors="replace")
    token = (parse_qs(body).get("token") or [request.query_params.get("token", "")])[0]
    return token[:100]


@router.post("/confirm", response_class=HTMLResponse)
async def confirm_by_link(request: Request) -> HTMLResponse:
    store = subscribers.get_store()
    sub = store.by_token(await _posted_token(request))
    if sub is None or sub.status == "stopped":
        return _link_page("荔枝头每日优选", _BAD_LINK, 404)
    store.confirm(sub.id)
    return _link_page("订阅成功", "<p>每个工作日傍晚会收到邮件。每封邮件底部都有退订方式。</p>")


@router.get("/unsubscribe", response_class=HTMLResponse)
def unsubscribe_page(token: str = Query(max_length=100)) -> HTMLResponse:
    sub = subscribers.get_store().by_token(token)
    if sub is None:
        return _link_page("荔枝头每日优选", _BAD_LINK, 404)
    if sub.status == "stopped":
        return _link_page("已退订", "<p>你已经退订，不会再收到每日优选。</p>")
    return _link_page(
        "退订「荔枝头每日优选」",
        f'<form method="post"><input type="hidden" name="token" value="{e(token)}">'
        f'<button style="{subscribers.BUTTON};border:0;cursor:pointer">确认退订</button></form>',
    )


@router.post("/unsubscribe", response_class=HTMLResponse)
async def unsubscribe_by_link(request: Request) -> HTMLResponse:
    """The button above, and one-click unsubscribe from mail apps."""
    store = subscribers.get_store()
    sub = store.by_token(await _posted_token(request))
    if sub is None:
        return _link_page("荔枝头每日优选", _BAD_LINK, 404)
    store.stop(sub.id, "unsubscribed")
    return _link_page("已退订", "<p>不会再收到每日优选了。</p>")
