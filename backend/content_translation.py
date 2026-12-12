"""动态内容机器翻译（只用于显示）。

新闻标题、公告标题、政策原文标题和 AI 生成的分析正文在英文界面下按需翻译：
- 只翻译、不改写：译文只用于显示，原文、证据和所有计算都不变；
- 结果缓存在 data/translations/<lang>.json，同一句话只花一次钱；
- 模型不可用（断网、余额不足等）时返回 unavailable，页面照常显示中文原文，并说明原因。

所有模型调用经 src/utils/llm.py。
"""

from __future__ import annotations

import asyncio
import json
import logging
import re
import threading
from pathlib import Path
from typing import Literal

from pydantic import BaseModel, Field

from src.utils.config import settings

logger = logging.getLogger(__name__)

Target = Literal["en"]
MAX_TEXTS = 40
MAX_CHARS = 4000
MAX_CACHE = 50_000
CJK = re.compile(r"[一-鿿]")

SYSTEM = (
    "You translate Chinese text from an A-share investment research app into English "
    "for display only.\n"
    "Rules:\n"
    "- Input is a JSON array of strings. Return ONLY a JSON array of the same length, "
    "same order, each item the English translation.\n"
    "- Translate faithfully. Do not summarise, add, soften or strengthen any claim, "
    "number, date, rating or risk.\n"
    "- Keep numbers, stock codes, dates, %, URLs and document numbers exactly.\n"
    "- Company or person names without a common English name: pinyin.\n"
    "- Finance terms: 归母净利润 = net profit attributable to shareholders; "
    "主力资金 = main-force capital; 净流入 = net inflow; 同比 = YoY; 环比 = QoQ; "
    "公告 = announcement; 板块 = sector; 看多 = bullish; 看空 = bearish."
)


class TranslateRequest(BaseModel):
    texts: list[str] = Field(min_length=1, max_length=MAX_TEXTS)
    target: Target = "en"


class TranslatedItem(BaseModel):
    text: str
    translation: str | None


class TranslateResponse(BaseModel):
    target: Target
    status: Literal["ready", "partial", "unavailable"]
    items: list[TranslatedItem]
    machine_translated: bool = True
    note: str | None = None


class _Cache:
    """进程内 + 文件持久化缓存。写文件失败只记日志，不影响返回。"""

    def __init__(self, path: Path) -> None:
        self._path = path
        self._lock = threading.Lock()
        self._data: dict[str, str] | None = None

    def _loaded(self) -> dict[str, str]:
        if self._data is None:
            try:
                raw = json.loads(self._path.read_text("utf-8"))
                self._data = (
                    {str(k): str(v) for k, v in raw.items()} if isinstance(raw, dict) else {}
                )
            except FileNotFoundError:
                self._data = {}
            except (OSError, ValueError):
                logger.warning("translation cache unreadable, starting empty: %s", self._path)
                self._data = {}
        return self._data

    def get(self, text: str) -> str | None:
        with self._lock:
            return self._loaded().get(text)

    def put_many(self, pairs: dict[str, str]) -> None:
        if not pairs:
            return
        with self._lock:
            data = self._loaded()
            data.update(pairs)
            while len(data) > MAX_CACHE:
                data.pop(next(iter(data)))
            try:
                self._path.parent.mkdir(parents=True, exist_ok=True)
                tmp = self._path.with_suffix(".tmp")
                tmp.write_text(json.dumps(data, ensure_ascii=False), "utf-8")
                tmp.replace(self._path)
            except OSError:
                logger.exception("translation cache write failed: %s", self._path)


_caches: dict[str, _Cache] = {}


def _cache(target: str) -> _Cache:
    if target not in _caches:
        _caches[target] = _Cache(Path(settings.data_dir) / "translations" / f"{target}.json")
    return _caches[target]


def _parse(raw: str, expected: int) -> list[str] | None:
    match = re.search(r"\[.*\]", raw, re.S)
    if not match:
        return None
    try:
        data = json.loads(match.group(0))
    except ValueError:
        return None
    if not isinstance(data, list) or len(data) != expected:
        return None
    if not all(isinstance(item, str) and item.strip() for item in data):
        return None
    return [item.strip() for item in data]


async def _call_model(texts: list[str]) -> list[str] | None:
    from src.utils.llm import LLMConfig, llm_service  # noqa: PLC0415 - 避免启动时加载模型层

    raw = await llm_service.ainvoke(
        json.dumps(texts, ensure_ascii=False),
        system_prompt=SYSTEM,
        agent_name="content.translate",
        llm_config=LLMConfig(temperature=0.1, max_tokens=8192),
    )
    return _parse(str(raw), len(texts))


def _unavailable_note(exc: Exception) -> str:
    message = str(exc)
    if "INSUFFICIENT_BALANCE" in message:
        return "翻译服务暂不可用：模型服务余额不足。已显示中文原文。"
    if "API_KEY" in message:
        return "翻译服务未配置模型密钥。已显示中文原文。"
    return "翻译服务暂时不可用，已显示中文原文，可稍后重试。"


async def translate_texts(request: TranslateRequest) -> TranslateResponse:
    cache = _cache(request.target)
    texts = [text[:MAX_CHARS] for text in request.texts]
    results: dict[str, str | None] = {}
    todo: list[str] = []
    for text in texts:
        if not CJK.search(text):
            results[text] = text  # 没有中文，原样返回
        elif (hit := cache.get(text)) is not None:
            results[text] = hit
        elif text not in todo:
            todo.append(text)

    note: str | None = None
    if todo:
        try:
            translated = await asyncio.wait_for(_call_model(todo), timeout=90)
        except Exception as exc:  # noqa: BLE001 - 任何失败都退回原文显示
            logger.warning("content translation failed: %s", exc)
            translated = None
            note = _unavailable_note(exc)
        if translated is None:
            note = note or "翻译结果格式不对，已显示中文原文，可稍后重试。"
        else:
            pairs = dict(zip(todo, translated, strict=True))
            cache.put_many(pairs)
            results.update(pairs)

    items = [TranslatedItem(text=text, translation=results.get(text)) for text in texts]
    done = sum(item.translation is not None for item in items)
    status: Literal["ready", "partial", "unavailable"] = (
        "ready" if done == len(items) else "partial" if done else "unavailable"
    )
    return TranslateResponse(target=request.target, status=status, items=items, note=note)
