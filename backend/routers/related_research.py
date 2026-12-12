"""Automatic display-only policy and industry retrieval; never starts paid jobs."""

import logging
import re

from fastapi import APIRouter, HTTPException, Query

from backend.async_utils import run_sync
from backend.policy_library import PolicyLibraryResult, search_policy_library
from backend.related_keywords import extract_keywords
from backend.related_research import related_research
from backend.related_research_contract import RelatedResearchResult, SubjectKind

logger = logging.getLogger(__name__)
router = APIRouter(prefix="/api/research")


@router.get("/related", response_model=RelatedResearchResult)
async def related(
    kind: SubjectKind,
    code: str = Query(min_length=2, max_length=40),
    name: str = Query("", max_length=120),
    q: str = Query("", max_length=80),
) -> RelatedResearchResult:
    pattern = r"(?:BK\d{4}|sina:[A-Za-z0-9_]+)" if kind == "sector" else r"\d{6}"
    if not re.fullmatch(pattern, code):
        raise HTTPException(422, "标的代码格式无效")
    if q.strip() and not extract_keywords(kind, code, name, query=q):
        raise HTTPException(422, "请填写中文关键词或至少两个字符的名称，多个词可用空格分隔。")
    try:
        return await related_research(kind, code, name.strip(), q.strip())
    except Exception as exc:
        logger.exception("Related research request failed")
        raise HTTPException(503, "相关资料检索暂不可用，请重试。") from exc


@router.get("/policy-library", response_model=PolicyLibraryResult)
async def policy_library(q: str = Query(min_length=2, max_length=40)) -> PolicyLibraryResult:
    """中国政府网国务院政策文件库检索：文号、发文机关、日期和原文链接。只检索，不调用 AI。"""
    try:
        return await run_sync(search_policy_library, q)
    except ValueError as exc:
        raise HTTPException(422, str(exc)) from exc
    except Exception as exc:
        logger.exception("Policy library request failed")
        raise HTTPException(503, "政策文件库检索暂不可用，请重试。") from exc
