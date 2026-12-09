"""Daily digest API: funnel + falsification checks as one HTML report."""

from __future__ import annotations

import logging

from fastapi import APIRouter, Query
from fastapi.responses import HTMLResponse, JSONResponse

from backend import daily_digest
from backend.daily_digest import DigestResult

logger = logging.getLogger("backend.daily_digest")
router = APIRouter(prefix="/api/daily-digest", tags=["daily-digest"])


@router.post("/run", response_model=DigestResult)
def run(
    send: bool = Query(True, description="配置了邮箱时是否发送邮件；n8n 自己发信时传 false"),
) -> DigestResult:
    """立即生成简报（同步，首次运行可能要5~10分钟）。

    n8n 调这个接口后用返回的 subject/html 发邮件。
    """
    return daily_digest.run_digest(send=send)


@router.get("/latest", response_model=DigestResult)
def latest() -> DigestResult | JSONResponse:
    result = daily_digest.latest_digest()
    if result is None:
        return JSONResponse(
            status_code=404,
            content={
                "error": {
                    "code": "DIGEST_NOT_FOUND",
                    "message": "还没有生成过简报",
                    "retryable": False,
                }
            },
        )
    return result


@router.get("/latest/html", response_class=HTMLResponse)
def latest_html() -> HTMLResponse:
    """在浏览器里查看最近一次简报。"""
    result = daily_digest.latest_digest()
    if result is None:
        return HTMLResponse(
            "<p>还没有生成过简报。调用 POST /api/daily-digest/run 生成一次。</p>", status_code=404
        )
    return HTMLResponse(result.html)
