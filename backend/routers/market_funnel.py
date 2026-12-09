"""Whole-market screening funnel API."""

from __future__ import annotations

import logging

from fastapi import APIRouter
from fastapi.responses import JSONResponse
from pydantic import ValidationError

from backend import market_funnel
from backend.market_funnel_contract import FunnelRefreshResponse, FunnelRun, FunnelSettings

logger = logging.getLogger("backend.market_funnel")
router = APIRouter(prefix="/api/funnel", tags=["market-funnel"])


def _error(*, status: int, code: str, message: str, retryable: bool) -> JSONResponse:
    return JSONResponse(
        status_code=status,
        content={"error": {"code": code, "message": message, "retryable": retryable}},
    )


@router.get("/latest", response_model=FunnelRun)
def latest_run() -> FunnelRun:
    """最近一次筛选结果；``status`` 为 running 时表示正在运行。"""
    return market_funnel.get_runtime().latest


@router.post("/refresh", response_model=FunnelRefreshResponse, status_code=202)
def refresh() -> FunnelRefreshResponse | JSONResponse:
    """在后台开始一次筛选。已在运行时不重复启动（accepted=false）。"""
    try:
        market_funnel.load_settings()
    except (ValidationError, ValueError) as exc:
        return _error(
            status=422,
            code="FUNNEL_SETTINGS_INVALID",
            message=f"config/market_funnel.yaml 有误：{exc}"[:500],
            retryable=False,
        )
    runtime = market_funnel.get_runtime()
    accepted = runtime.start()
    return FunnelRefreshResponse(accepted=accepted, run=runtime.latest)


@router.get("/settings", response_model=FunnelSettings)
def settings() -> FunnelSettings | JSONResponse:
    """当前生效的筛选规则（来自 config/market_funnel.yaml，缺省项用默认值）。"""
    try:
        return market_funnel.load_settings()
    except (ValidationError, ValueError) as exc:
        return _error(
            status=422,
            code="FUNNEL_SETTINGS_INVALID",
            message=f"config/market_funnel.yaml 有误：{exc}"[:500],
            retryable=False,
        )
