"""国务院政策文件库检索（www.gov.cn 政策文件库公开搜索接口）。

只做检索和展示：每条带文号、发文机关、成文/发布日期和原文链接，不做 AI 判断。
用户 2026-12-13 批准新增此数据源（见工作日志）。
"""

from __future__ import annotations

import logging
import re
import time
from datetime import date, datetime, timedelta, timezone
from threading import Lock
from typing import Any, Literal, cast

import requests
from pydantic import BaseModel, Field

logger = logging.getLogger(__name__)
URL = "https://sousuo.www.gov.cn/search-gov/data"
_TAG = re.compile(r"<[^>]+>")
_TTL_OK = 3600
_TTL_FAIL = 60
CATEGORIES = {"gongwen": "国务院文件", "bumenfile": "国务院部门文件"}


class PolicyDocument(BaseModel):
    id: str
    title: str
    document_number: str | None = None
    issuer: str | None = None
    category: Literal["国务院文件", "国务院部门文件"]
    topic: str | None = None
    written_at: date | None = None
    published_at: date | None = None
    url: str
    summary: str = ""
    matched: list[str] = Field(default_factory=list)


class PolicyLibraryResult(BaseModel):
    schema_version: Literal[1] = 1
    query: str
    terms: list[str]
    status: Literal["ready", "empty", "partial", "unavailable"]
    source: Literal["gov_cn_policy_library"] = "gov_cn_policy_library"
    documents: list[PolicyDocument] = Field(default_factory=list)
    fetched_at: datetime
    limitations: list[str] = Field(default_factory=list)


def split_terms(query: str) -> list[str]:
    """接口对多词组合常返回空，所以按空格、逗号拆开分别检索，最多 3 个词。"""
    terms = [t for t in re.split(r"[\s,，、;；]+", query.strip()) if len(t) >= 2]
    return list(dict.fromkeys(terms))[:3]


def _day(ms: Any) -> date | None:
    if not isinstance(ms, (int, float)) or ms <= 0:
        return None
    return datetime.fromtimestamp(ms / 1000, tz=timezone(timedelta(hours=8))).date()


def parse_documents(payload: dict[str, Any], term: str) -> list[PolicyDocument]:
    """只收 www.gov.cn 的原文链接；缺标题或链接的条目丢弃，不补造。"""
    if payload.get("code") != 200:
        if payload.get("code") == 1001:  # 没有找到相关结果
            return []
        raise ValueError(f"policy library error code {payload.get('code')}")
    cat_map = ((payload.get("searchVO") or {}).get("catMap")) or {}
    docs: list[PolicyDocument] = []
    for key, label in CATEGORIES.items():
        for raw in (cat_map.get(key) or {}).get("listVO") or []:
            url = str(raw.get("url") or "")
            title = _TAG.sub("", str(raw.get("title") or "")).strip()
            if not title or not re.match(r"^https://www\.gov\.cn/", url):
                continue
            docs.append(
                PolicyDocument(
                    id=str(raw.get("id") or url),
                    title=title,
                    document_number=(str(raw.get("pcode") or "").strip() or None),
                    issuer=(str(raw.get("puborg") or "").strip() or None),
                    category=cast(Literal["国务院文件", "国务院部门文件"], label),
                    topic=(str(raw.get("childtype") or "").replace("\\", " · ").strip() or None),
                    written_at=_day(raw.get("ptime")),
                    published_at=_day(raw.get("pubtime")),
                    url=url,
                    summary=_TAG.sub("", str(raw.get("summary") or "")).strip()[:240],
                    matched=[term],
                )
            )
    return docs


def _search_term(term: str, field: str) -> list[PolicyDocument]:
    response = requests.get(
        URL,
        params={
            "t": "zhengcelibrary",
            "q": term,
            "timetype": "timeqb",
            "mintime": "",
            "maxtime": "",
            "sort": "pubtime",
            "sortType": "1",
            "searchfield": field,
            "pcodeJiguan": "",
            "childtype": "",
            "subchildtype": "",
            "tsbq": "",
            "pubtimeyear": "",
            "puborg": "",
            "pcodeYear": "",
            "pcodeNum": "",
            "filetype": "",
            "p": "1",
            "n": "8",
            "inpro": "",
            "bmfl": "",
            "dup": "",
            "orpro": "",
        },
        timeout=(3, 8),
    )
    response.raise_for_status()
    return parse_documents(response.json(), term)


_cache: dict[str, tuple[float, PolicyLibraryResult]] = {}
_lock = Lock()


def search_policy_library(query: str) -> PolicyLibraryResult:
    terms = split_terms(query)
    now = datetime.now(timezone.utc)
    if not terms:
        raise ValueError("请输入至少两个字的关键词")
    key = " ".join(terms)
    with _lock:
        hit = _cache.get(key)
        if hit and time.monotonic() < hit[0]:
            return hit[1].model_copy(deep=True)
    merged: dict[str, PolicyDocument] = {}
    failed = 0
    for term in terms:
        try:
            # 只匹配标题：全文匹配实测会带出大量无关文件（例如「半导体」命中烟花爆竹监管）
            found = _search_term(term, "title")
        except Exception:
            logger.exception("gov.cn policy library search failed: term=%s", term)
            failed += 1
            continue
        for doc in found:
            if doc.id in merged:
                merged[doc.id].matched = list(dict.fromkeys([*merged[doc.id].matched, term]))
            else:
                merged[doc.id] = doc
    docs = sorted(
        merged.values(), key=lambda d: (len(d.matched), d.published_at or date.min), reverse=True
    )
    status: Literal["ready", "empty", "partial", "unavailable"] = (
        "unavailable"
        if failed == len(terms)
        else "partial"
        if failed
        else "ready"
        if docs
        else "empty"
    )
    result = PolicyLibraryResult(
        query=query.strip(),
        terms=terms,
        status=status,
        documents=docs[:20],
        fetched_at=now,
        limitations=[
            "来源：中国政府网国务院政策文件库检索，只含国务院及其部门文件，"
            "不含地方政策和征求意见稿。",
            "按关键词匹配标题，匹配不等于和这只股票直接相关；以原文为准。",
            *(["部分关键词检索失败，结果可能不全。"] if failed and failed < len(terms) else []),
        ],
    )
    with _lock:
        _cache[key] = (
            time.monotonic() + (_TTL_FAIL if status in ("unavailable", "partial") else _TTL_OK),
            result,
        )
    return result
