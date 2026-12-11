"""Daily digest: run the funnel and the falsification checks, render HTML, optionally email.

Off by default. Turn on with ``LITCHI_DAILY_DIGEST=1``; it then runs on weekdays at
``LITCHI_DAILY_DIGEST_TIME`` (Shanghai time, default 18:00). Exchange holidays are
not skipped: on a holiday the digest simply repeats the last trading day.
Email is sent only when SMTP is configured; otherwise the digest is still
available from ``GET /api/daily-digest/latest``. n8n users can call
``POST /api/daily-digest/run`` and send the returned HTML themselves.
"""

from __future__ import annotations

import asyncio
import logging
import os
import smtplib
import ssl
from datetime import datetime, timedelta
from email.header import Header
from email.mime.text import MIMEText
from html import escape as e
from pathlib import Path

from pydantic import BaseModel, ConfigDict, Field

from backend import falsification_notes, market_funnel, subscribers
from backend.falsification_contract import CheckResult
from backend.market_funnel import SHANGHAI
from backend.market_funnel_contract import FunnelRun

logger = logging.getLogger(__name__)
LATEST_PATH = Path(os.getenv("LITCHI_DIGEST_LATEST", "data/cache/daily_digest/latest.json"))


class DigestResult(BaseModel):
    model_config = ConfigDict(extra="forbid")
    generated_at: datetime
    subject: str
    html: str
    funnel: FunnelRun
    falsification: CheckResult | None = None
    falsification_error: str | None = None
    emailed: bool = False
    email_status: str = Field(description="已发送 / 未配置邮箱 / 发送失败原因")
    subscribers_status: str | None = Field(
        default=None, description="每日优选发给订阅者的结果；本次不发送时为空"
    )


# ───────────────────────── rendering ─────────────────────────
WRAP = (
    "font-family:-apple-system,'PingFang SC','Microsoft YaHei',sans-serif;max-width:760px;"
    "margin:0 auto;color:#1f2328;line-height:1.6;font-size:14px"
)
H2 = "font-size:18px;margin:28px 0 8px;border-bottom:2px solid #eee;padding-bottom:6px"
TBL = "border-collapse:collapse;width:100%;font-size:13px"
TH = (
    "text-align:left;padding:6px 8px;background:#f6f8fa;"
    "border-bottom:1px solid #ddd;white-space:nowrap"
)
TD = "padding:6px 8px;border-bottom:1px solid #eee;vertical-align:top"
MUTED = "color:#6a737d;font-size:12px"


def _f(v: float | None, digits: int = 1, suffix: str = "") -> str:
    return "—" if v is None else f"{v:,.{digits}f}{suffix}"


def funnel_html(run: FunnelRun, *, for_subscriber: bool = False) -> str:
    out = [f'<h2 style="{H2}">① 全市场漏斗筛选</h2>']
    for w in run.warnings:
        out.append(f'<p style="{MUTED}">⚠️ {e(w)}</p>')
    if run.status != "succeeded":
        out.append(f"<p>{e(run.message)}</p>")
        return "".join(out)
    dates = "、".join(f"{d:%Y}" for d in run.annual_report_dates)
    out.append(
        f'<p style="{MUTED}">年报：{dates}　最新一期：{run.latest_report_date}'
        f'　融资对比：{e(run.margin_window or "暂无")}</p><table style="{TBL}">'
    )
    for s in run.steps:
        out.append(
            f'<tr><td style="{TD}">{e(s.label)}</td>'
            f'<td style="{TD};text-align:right"><b>{s.remaining}</b> 只</td></tr>'
        )
    out.append("</table>")
    if not run.candidates:
        out.append(
            "<p>今天没有股票通过全部条件。</p>"
            if for_subscriber
            else "<p>今天没有股票通过全部条件，可以在 config/market_funnel.yaml 里适当放宽。</p>"
        )
        return "".join(out)
    heads = [
        "#",
        "股票",
        "总分",
        "基本面",
        "估值",
        "活跃",
        "资金",
        "ROE近3年",
        "PE分位",
        "量比",
        "换手%",
    ]
    out.append(
        f'<h2 style="{H2}">② 研究候选（总分100）</h2><table style="{TBL}"><tr>'
        + "".join(f'<th style="{TH}">{h}</th>' for h in heads)
        + "</tr>"
    )
    for i, c in enumerate(run.candidates, 1):
        s = c.score
        cells = [
            str(i),
            f'{e(c.name)}<br><span style="{MUTED}">{c.code} · {e(c.industry or "")}</span>',
            f"<b>{s.total}</b>",
            str(s.fundamental),
            str(s.valuation),
            str(s.activity),
            str(s.funds),
            "/".join(_f(x, 0) for x in c.roe_pct),
            _f(c.pe_percentile_5y, 0, "%"),
            _f(c.volume_ratio, 2),
            _f(c.turnover_pct, 2),
        ]
        out.append("<tr>" + "".join(f'<td style="{TD}">{x}</td>' for x in cells) + "</tr>")
    out.append("</table>")
    out.append(
        f'<p style="{MUTED}">打分：基本面看 ROE、增速、现金流；'
        "估值看 PE 在自身5年的分位和 PEG；活跃度看量比 1~2.5、"
        "换手 1~7% 最健康（过高扣分）；资金看近20日融资余额变化（涨太快也扣分）。<br>"
        "⚠️ 高增长公司的利润涨得比股价快，PE 会自然走低，所以估值分常常偏高。"
        "「PE 处于历史低位」只说明比它自己过去便宜，"
        "<b>不代表市场错了</b>。"
        + ("" if for_subscriber else "想深入研究，请在荔枝头里打开个股详情发起分析。")
        + "</p>"
    )
    return "".join(out)


def _falsification_html(check: CheckResult | None, error: str | None) -> str:
    out = [f'<h2 style="{H2}">③ 证伪盯梢</h2>']
    if error:
        return "".join(out) + f"<p>⚠️ 本次检查失败：{e(error)}</p>"
    if check is None or check.checked == 0:
        return (
            "".join(out) + f'<p style="{MUTED}">还没有研究笔记。在荔枝头里写下「为什么看好」'
            "和「什么情况说明我错了」，系统会每天替你盯着。</p>"
        )
    out.append(
        f'<p style="{MUTED}">检查了 {check.checked} 条笔记，'
        f"新触发 {check.new_count} 条。{e(check.reminder)}</p>"
    )
    for w in check.warnings:
        out.append(f'<p style="{MUTED}">⚠️ {e(w)}</p>')
    for a in check.alerts:
        n = a.note
        badge = "🆕 新触发" if a.is_new else "持续中"
        out.append(
            '<div style="border:1px solid #f1c0c0;border-radius:8px;'
            'padding:10px 14px;margin:12px 0">'
            f"<b>{e(n.stock_name)}（{n.stock_code}）</b> "
            f'<span style="{MUTED}">{badge} · 记录于 {n.created_at:%Y-%m-%d}'
            f"，记录价 {_f(n.ref_price, 2)}</span><p><b>你当时的看好理由：</b>{e(n.reason)}</p><ul>"
        )
        out.extend(f"<li>🔴 <b>{e(h.label)}</b>：{e(h.detail)}</li>" for h in a.hits)
        out.append("</ul>")
        if n.custom:
            out.append(f"<p><b>你的自定义条件（请人工检查）：</b>{e(n.custom)}</p>")
        out.append("</div>")
    return "".join(out)


def render(
    run: FunnelRun, check: CheckResult | None, check_error: str | None, now: datetime
) -> str:
    body = (
        f'<h1 style="font-size:22px;margin:0 0 4px">📈 荔枝头 · 每日研究简报 {now:%Y-%m-%d}</h1>'
        + funnel_html(run)
        + _falsification_html(check, check_error)
        + f'<p style="{MUTED};margin-top:32px;border-top:1px solid #eee;padding-top:12px">'
        "研究候选不是买入清单，提醒不是卖出指令；以上均不构成投资建议。</p>"
    )
    head = '<!DOCTYPE html><html><head><meta charset="utf-8"></head>'
    return f'{head}<body><div style="{WRAP}">{body}</div></body></html>'


def subject(run: FunnelRun, check: CheckResult | None, now: datetime) -> str:
    parts = [f"📈 荔枝头简报 {now:%m-%d}"]
    if run.status == "succeeded":
        names = "、".join(c.name for c in run.candidates[:3])
        parts.append(f"{len(run.candidates)}只候选" + (f"：{names}等" if names else ""))
    else:
        parts.append("筛选未完成")
    if check and check.new_count:
        parts.append(f"🔔 {check.new_count}条证伪提醒")
    return "｜".join(parts)


# ───────────────────────── email ─────────────────────────
def smtp_config() -> dict[str, str] | None:
    from src.utils.credentials import credential_manager  # noqa: PLC0415

    host, user = os.getenv("LITCHI_SMTP_HOST", ""), os.getenv("LITCHI_SMTP_USER", "")
    password = credential_manager.get("LITCHI_SMTP_PASSWORD") or ""
    if not (host and user and password):
        return None
    return {
        "host": host,
        "port": os.getenv("LITCHI_SMTP_PORT", "465"),
        "user": user,
        "password": password,
        "to": os.getenv("LITCHI_DIGEST_TO", user),
    }


def send_email(
    cfg: dict[str, str],
    subj: str,
    html: str,
    *,
    to: str | None = None,
    headers: dict[str, str] | None = None,
) -> None:
    """Send one HTML mail; ``to`` overrides the owner's LITCHI_DIGEST_TO."""
    recipients = [x.strip() for x in (to or cfg["to"]).split(",") if x.strip()]
    msg = MIMEText(html, "html", "utf-8")
    msg["Subject"] = str(Header(subj, "utf-8"))
    msg["From"], msg["To"] = cfg["user"], ", ".join(recipients)
    for key, value in (headers or {}).items():
        msg[key] = value
    port = int(cfg["port"])
    if port == 465:
        with smtplib.SMTP_SSL(
            cfg["host"], port, context=ssl.create_default_context(), timeout=30
        ) as s:
            s.login(cfg["user"], cfg["password"])
            s.sendmail(cfg["user"], recipients, msg.as_string())
    else:
        with smtplib.SMTP(cfg["host"], port, timeout=30) as s:
            s.starttls(context=ssl.create_default_context())
            s.login(cfg["user"], cfg["password"])
            s.sendmail(cfg["user"], recipients, msg.as_string())


def subscriber_sender(cfg: dict[str, str] | None) -> subscribers.Sender | None:
    """One mail per subscriber, addressed to them alone; None without SMTP."""
    if cfg is None:
        return None

    def send(to: str, subj: str, html: str, headers: dict[str, str]) -> None:
        send_email(cfg, subj, html, to=to, headers=headers)

    return send


# ───────────────────────── run ─────────────────────────
def run_digest(*, send: bool = True) -> DigestResult:
    now = datetime.now(SHANGHAI)
    market_funnel.get_runtime().run_now()
    run = (
        market_funnel.get_runtime().latest
    )  # on failure this keeps the last good result, marked stale
    check: CheckResult | None = None
    check_error: str | None = None
    try:
        check = falsification_notes.check_notes(falsification_notes.get_store())
    except Exception as exc:
        logger.exception("falsification check failed in digest")
        check_error = f"{type(exc).__name__}: {exc}"[:300]
    html, subj = render(run, check, check_error, now), subject(run, check, now)
    emailed, status = False, "未配置邮箱（结果可在 /api/daily-digest/latest 查看）"
    cfg = smtp_config() if send else None
    if not send:
        status = "本次调用未要求发送"
    elif cfg:
        try:
            send_email(cfg, subj, html)
            emailed, status = True, f"已发送到 {cfg['to']}"
        except Exception as exc:
            logger.exception("digest email failed")
            status = f"发送失败：{type(exc).__name__}: {exc}"[:300]
    subs_status: str | None = None
    if send:
        try:
            subs_status = subscribers.send_picks(
                subscribers.get_store(), run, now, subscriber_sender(cfg)
            )
        except Exception as exc:  # the owner's digest must not be lost to this
            logger.exception("daily picks to subscribers failed")
            subs_status = f"发给订阅者失败：{type(exc).__name__}: {exc}"[:300]
    result = DigestResult(
        generated_at=now,
        subject=subj,
        html=html,
        funnel=run,
        falsification=check,
        falsification_error=check_error,
        emailed=emailed,
        email_status=status,
        subscribers_status=subs_status,
    )
    LATEST_PATH.parent.mkdir(parents=True, exist_ok=True)
    LATEST_PATH.write_text(result.model_dump_json(), encoding="utf-8")
    return result


def latest_digest() -> DigestResult | None:
    try:
        return DigestResult.model_validate_json(LATEST_PATH.read_text(encoding="utf-8"))
    except FileNotFoundError:
        return None


# ───────────────────────── scheduler ─────────────────────────
def enabled() -> bool:
    return os.getenv("LITCHI_DAILY_DIGEST", "0") == "1"


def parse_time(value: str) -> tuple[int, int]:
    hh, mm = value.strip().split(":")
    h, m = int(hh), int(mm)
    if not (0 <= h < 24 and 0 <= m < 60):
        raise ValueError(f"LITCHI_DAILY_DIGEST_TIME 应为 HH:MM，收到 {value!r}")
    return h, m


def next_run(now: datetime, hour: int, minute: int) -> datetime:
    """Next weekday (Mon–Fri) at hour:minute strictly after ``now``."""
    candidate = now.replace(hour=hour, minute=minute, second=0, microsecond=0)
    if candidate <= now:
        candidate += timedelta(days=1)
    while candidate.weekday() >= 5:
        candidate += timedelta(days=1)
    return candidate


async def run_digest_loop() -> None:
    hour, minute = parse_time(os.getenv("LITCHI_DAILY_DIGEST_TIME", "18:00"))
    logger.info("每日简报已开启：工作日 %02d:%02d（上海时间）", hour, minute)
    while True:
        target = next_run(datetime.now(SHANGHAI), hour, minute)
        while (wait := (target - datetime.now(SHANGHAI)).total_seconds()) > 0:
            await asyncio.sleep(min(wait, 600))
        try:
            result = await asyncio.to_thread(run_digest)
            logger.info("每日简报完成：%s（%s）", result.subject, result.email_status)
        except Exception:
            logger.exception("每日简报失败")
