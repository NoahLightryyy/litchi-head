"""界面词典批量翻译（开发时运行，不在产品里运行）。

读 frontend/scripts/i18n/ 下的 strings.json（前端，extract.mjs 导出）和
backend-strings.json（后端，i18n_extract_backend.py 导出），按术语表用 DeepSeek 翻成英文。
结果累积在 en.json（已翻过的不再花钱），再合并 overrides.json（人工修订，优先级最高），
生成 frontend/lib/messages/en.ts。

    .venv/bin/python scripts/i18n_translate.py            # 只翻新增的
    .venv/bin/python scripts/i18n_translate.py --write-only  # 不调模型，只重新生成 en.ts

所有模型调用经 src/utils/llm.py。
"""

from __future__ import annotations

import argparse
import asyncio
import json
import re
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT))

I18N = ROOT / "frontend" / "scripts" / "i18n"
STRINGS = I18N / "strings.json"
BACKEND_STRINGS = I18N / "backend-strings.json"
CACHE = I18N / "en.json"
OVERRIDES = I18N / "overrides.json"
GLOSSARY = I18N / "glossary.json"
OUTPUT = ROOT / "frontend" / "lib" / "messages" / "en.ts"

BATCH = 60
CJK = re.compile(r"[一-鿿]")
PLACEHOLDER = re.compile(r"\{\d+\}")

SYSTEM = (
    "You translate the user interface of a Chinese A-share investment research app "
    "into concise, natural English.\n"
    "Rules:\n"
    "- Return ONLY a JSON object mapping each input string (exact key) to its English.\n"
    "- Keep placeholders like {0} {1} exactly, each once; you may reorder them.\n"
    "- Keep stock codes, numbers, %, URLs, symbols (·, →, /) and Latin text unchanged.\n"
    "- Use the glossary translations for these terms consistently.\n"
    "- Short labels stay short; sentences stay plain and calm.\n"
    "- No explanations. Never leave Chinese characters in the output.\n"
    "- Company or person names without a common English name: use pinyin.\n"
    "Glossary:\n"
)


def _load(path: Path) -> dict[str, str]:
    return json.loads(path.read_text("utf-8")) if path.exists() else {}


def _valid(zh: str, en: object) -> bool:
    if not isinstance(en, str) or not en.strip() or CJK.search(en):
        return False
    return sorted(PLACEHOLDER.findall(zh)) == sorted(PLACEHOLDER.findall(en))


async def _translate_batch(batch: list[str], glossary: dict[str, str]) -> dict[str, str]:
    from src.utils.llm import LLMConfig, llm_service  # noqa: PLC0415

    terms = "\n".join(f"{k} = {v}" for k, v in glossary.items() if not k.startswith("_"))
    prompt = json.dumps(batch, ensure_ascii=False)
    text = await llm_service.ainvoke(
        prompt,
        system_prompt=SYSTEM + terms,
        agent_name="i18n.translate",
        llm_config=LLMConfig(temperature=0.1, max_tokens=8192),
    )
    match = re.search(r"\{.*\}", text, re.S)
    if not match:
        return {}
    data = json.loads(match.group(0))
    return {zh: data[zh].strip() for zh in batch if _valid(zh, data.get(zh))}


def _save_cache(cache: dict[str, str]) -> None:
    text = json.dumps(dict(sorted(cache.items())), ensure_ascii=False, indent=1)
    CACHE.write_text(text + "\n", "utf-8")


def _write_ts(table: dict[str, str]) -> None:
    lines = [
        "/** 由 scripts/i18n_translate.py 生成的界面英文词典（键为中文原文）。",
        " * 机器翻译初稿 + frontend/scripts/i18n/overrides.json 人工修订；不要直接改本文件。 */",
        "export const EN_GENERATED: Readonly<Record<string, string>> = {",
    ]
    lines += [
        f"  {json.dumps(k, ensure_ascii=False)}: {json.dumps(v, ensure_ascii=False)},"
        for k, v in sorted(table.items())
    ]
    lines.append("};")
    OUTPUT.write_text("\n".join(lines) + "\n", "utf-8")


async def main() -> None:
    parser = argparse.ArgumentParser()
    parser.add_argument("--write-only", action="store_true")
    parser.add_argument(
        "--import",
        dest="imports",
        nargs="*",
        default=[],
        help="合并外部译好的 JSON（只收通过校验的）",
    )
    args = parser.parse_args()

    strings: list[str] = sorted(
        set(json.loads(STRINGS.read_text("utf-8")))
        | set(json.loads(BACKEND_STRINGS.read_text("utf-8")) if BACKEND_STRINGS.exists() else [])
    )
    cache = _load(CACHE)
    for extra in args.imports:
        data = _load(Path(extra))
        good = {zh: en.strip() for zh, en in data.items() if zh in strings and _valid(zh, en)}
        print(f"import {extra}: {len(good)}/{len(data)}")
        cache.update(good)
    if args.imports:
        CACHE.write_text(
            json.dumps(dict(sorted(cache.items())), ensure_ascii=False, indent=1) + "\n", "utf-8"
        )
    glossary = _load(GLOSSARY)
    todo = [s for s in strings if s not in cache]
    if not args.write_only and todo:
        batches = [todo[i : i + BATCH] for i in range(0, len(todo), BATCH)]
        sem = asyncio.Semaphore(4)

        async def run(batch: list[str]) -> dict[str, str]:
            async with sem:
                try:
                    return await _translate_batch(batch, glossary)
                except Exception as exc:  # noqa: BLE001 - 单批失败不影响其他批，下次重跑补上
                    print(f"batch failed: {exc}", file=sys.stderr)
                    return {}

        for i, result in enumerate(await asyncio.gather(*(run(b) for b in batches))):
            cache.update(result)
            print(f"batch {i + 1}/{len(batches)}: {len(result)}/{len(batches[i])}")
        CACHE.write_text(
            json.dumps(dict(sorted(cache.items())), ensure_ascii=False, indent=1) + "\n", "utf-8"
        )

    table = {k: v for k, v in cache.items() if k in set(strings)}
    for zh, en in _load(OVERRIDES).items():
        if not zh.startswith("_") and _valid(zh, en):
            table[zh] = en
    _write_ts(table)
    missing = [s for s in strings if s not in table]
    print(f"strings={len(strings)} translated={len(table)} missing={len(missing)}")


if __name__ == "__main__":
    asyncio.run(main())
