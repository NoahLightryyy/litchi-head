"""Falsification notes API: record why you like a stock and what would prove you wrong."""

from __future__ import annotations

import logging
from datetime import date

from fastapi import APIRouter, Response
from fastapi.responses import JSONResponse

from backend import falsification_notes
from backend.falsification_contract import (
    CONDITION_HOW,
    CONDITION_LABELS,
    CheckResult,
    ConditionInfo,
    Note,
    NoteCreate,
    NoteListResponse,
)
from backend.stock_identity import resolve_stock_name

logger = logging.getLogger("backend.falsification")
router = APIRouter(prefix="/api/falsification", tags=["falsification"])


def _error(*, status: int, code: str, message: str, retryable: bool) -> JSONResponse:
    return JSONResponse(
        status_code=status,
        content={"error": {"code": code, "message": message, "retryable": retryable}},
    )


@router.get("/conditions", response_model=list[ConditionInfo])
def conditions() -> list[ConditionInfo]:
    """可选的证伪条件，以及系统具体怎么检查。"""
    return [
        ConditionInfo(key=k, label=CONDITION_LABELS[k], how_checked=CONDITION_HOW[k])
        for k in falsification_notes.condition_keys()
    ]


@router.post("/notes", response_model=Note, status_code=201)
def create_note(req: NoteCreate) -> Note | JSONResponse:
    """记录一条研究笔记。不填记录价时用最新收盘价；取不到收盘价则「股价下跌」条件无法检查。"""
    ref_price = req.ref_price
    ref_close: float | None = None
    ref_close_date: date | None = None
    if "price_drop20" in req.conditions:
        try:
            from src.data.providers import market_funnel_sources as src  # noqa: PLC0415

            last = src.daily_bars(req.stock_code).iloc[-1]
            ref_close = float(last["close"])
            ref_close_date = date.fromisoformat(str(last["date"])[:10])
        except Exception:
            logger.warning("ref price unavailable for %s", req.stock_code, exc_info=True)
            if ref_price is None:
                return _error(
                    status=503,
                    code="REF_PRICE_UNAVAILABLE",
                    message="暂时取不到最新收盘价，请手动填写记录价，或稍后再试",
                    retryable=True,
                )
        if ref_price is None:
            ref_price = ref_close
    name = resolve_stock_name(req.stock_code)
    return falsification_notes.get_store().add(
        req,
        stock_name=name,
        ref_price=ref_price,
        ref_close=ref_close,
        ref_close_date=ref_close_date,
    )


@router.get("/notes", response_model=NoteListResponse)
def list_notes() -> NoteListResponse:
    return NoteListResponse(data=falsification_notes.get_store().list())


@router.delete("/notes/{note_id}", status_code=204, response_model=None, response_class=Response)
def delete_note(note_id: int) -> Response:
    """停止盯梢（保留记录，不再检查）。"""
    if not falsification_notes.get_store().deactivate(note_id):
        return _error(
            status=404, code="NOTE_NOT_FOUND", message="没有这条笔记，或已停止盯梢", retryable=False
        )
    return Response(status_code=204)


@router.post("/check", response_model=CheckResult)
def check() -> CheckResult | JSONResponse:
    """立即检查所有笔记。首次运行若财报缓存为空，可能需要几分钟。"""
    try:
        return falsification_notes.check_notes(falsification_notes.get_store())
    except Exception as exc:
        logger.exception("falsification check failed")
        return _error(
            status=503,
            code="FALSIFICATION_CHECK_UNAVAILABLE",
            message=f"检查失败：{type(exc).__name__}",
            retryable=True,
        )
