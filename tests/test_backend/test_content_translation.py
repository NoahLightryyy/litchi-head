"""动态内容机器翻译：缓存、失败退回原文、格式校验。不调用真实模型。"""

from __future__ import annotations

import asyncio
from pathlib import Path

import pytest

from backend import content_translation as ct


@pytest.fixture(autouse=True)
def _isolated_cache(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setattr(ct.settings, "data_dir", str(tmp_path))
    ct._caches.clear()


def _run(texts: list[str]) -> ct.TranslateResponse:
    return asyncio.run(ct.translate_texts(ct.TranslateRequest(texts=texts)))


def test_translates_once_then_serves_from_cache(monkeypatch: pytest.MonkeyPatch) -> None:
    calls: list[list[str]] = []

    async def fake(texts: list[str]) -> list[str]:
        calls.append(texts)
        return [f"EN:{t}" for t in texts]

    monkeypatch.setattr(ct, "_call_model", fake)
    first = _run(["宁德时代发布公告", "ABC 123", "宁德时代发布公告"])
    assert first.status == "ready"
    assert [i.translation for i in first.items] == [
        "EN:宁德时代发布公告",
        "ABC 123",
        "EN:宁德时代发布公告",
    ]
    assert calls == [["宁德时代发布公告"]]  # 无中文的不送模型，重复的只送一次

    ct._caches.clear()  # 模拟重启：从文件读回
    second = _run(["宁德时代发布公告"])
    assert second.items[0].translation == "EN:宁德时代发布公告"
    assert len(calls) == 1


def test_model_failure_keeps_original_and_explains(monkeypatch: pytest.MonkeyPatch) -> None:
    async def broke(texts: list[str]) -> list[str]:
        raise RuntimeError("LLM_INSUFFICIENT_BALANCE: 模型服务余额不足")

    monkeypatch.setattr(ct, "_call_model", broke)
    result = _run(["公告标题"])
    assert result.status == "unavailable"
    assert result.items[0].translation is None
    assert result.note and "余额不足" in result.note


def test_rejects_wrong_shape_model_output() -> None:
    assert ct._parse('["a", "b"]', 2) == ["a", "b"]
    assert ct._parse('["a"]', 2) is None
    assert ct._parse('["a", ""]', 2) is None
    assert ct._parse("not json", 1) is None


def test_request_limits() -> None:
    with pytest.raises(ValueError):
        ct.TranslateRequest(texts=[])
    with pytest.raises(ValueError):
        ct.TranslateRequest(texts=["x"] * (ct.MAX_TEXTS + 1))
