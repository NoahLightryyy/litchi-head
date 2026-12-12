"""导出后端会显示给用户的中文提示语，写入 frontend/scripts/i18n/backend-strings.json。

前端渲染这些文字时会过同一本词典：整句命中直接翻，f-string 生成的句子按 {0} 句式匹配。
不改接口、不改后端行为；后端仍返回中文原文，中文界面完全不受影响。

    .venv/bin/python scripts/i18n_extract_backend.py

只扫描数据层和接口层（backend/、src/data/、src/utils/）；跳过文档字符串、日志、异常内部信息、
提示词文件和关键词表——这些不会原样出现在页面上。
"""

from __future__ import annotations

import ast
import json
import re
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
OUT = ROOT / "frontend" / "scripts" / "i18n" / "backend-strings.json"
DIRS = ("backend", "src/data", "src/utils")
SKIP_FILES = {"related_keywords.py", "llm.py", "logger.py"}
SKIP_PARTS = {"prompts", "tests", "__pycache__"}
LOG_CALLS = {"debug", "info", "warning", "error", "exception", "critical", "log"}
CJK = re.compile(r"[一-鿿]")
MAX_LEN = 160
REGEX_LIKE = re.compile(r"\\|\(\?|\.\*|\.\+|\[\^|\|.*\|")  # 正则表达式，不是界面文字


def _docstring_ids(tree: ast.AST) -> set[int]:
    ids: set[int] = set()
    for node in ast.walk(tree):
        if (
            isinstance(node, (ast.Module, ast.FunctionDef, ast.AsyncFunctionDef, ast.ClassDef))
            and node.body
        ):
            first = node.body[0]
            if isinstance(first, ast.Expr) and isinstance(first.value, ast.Constant):
                ids.add(id(first.value))
    return ids


def _log_arg_ids(tree: ast.AST) -> set[int]:
    """logger.xxx(...) 参数里的字符串只进日志，不上页面。"""
    ids: set[int] = set()
    for node in ast.walk(tree):
        if (
            isinstance(node, ast.Call)
            and isinstance(node.func, ast.Attribute)
            and node.func.attr in LOG_CALLS
        ):
            for arg in node.args:
                for sub in ast.walk(arg):
                    ids.add(id(sub))
    return ids


def _fstring(node: ast.JoinedStr) -> str:
    out, index = [], 0
    for value in node.values:
        if isinstance(value, ast.Constant) and isinstance(value.value, str):
            out.append(value.value.replace("{", "").replace("}", ""))
        else:
            out.append(f"{{{index}}}")
            index += 1
    return "".join(out)


def _format_template(text: str) -> str | None:
    """'共 {count} 条'.format(...) 这类：命名占位符依次改成 {0}{1}…；含 % 格式化的跳过。"""
    if re.search(r"%[sd]", text):
        return None
    counter = iter(range(100))
    return re.sub(r"\{[^{}]*\}", lambda _m: f"{{{next(counter)}}}", text)


def extract() -> list[str]:
    found: set[str] = set()
    for base in DIRS:
        for path in (ROOT / base).rglob("*.py"):
            if path.name in SKIP_FILES or SKIP_PARTS & set(path.parts):
                continue
            try:
                tree = ast.parse(path.read_text("utf-8"))
            except SyntaxError:
                continue
            skip = _docstring_ids(tree) | _log_arg_ids(tree)
            fstring_parts: set[int] = set()
            for node in ast.walk(tree):
                if isinstance(node, ast.JoinedStr):
                    fstring_parts.update(id(v) for v in node.values)
            for node in ast.walk(tree):
                if id(node) in skip:
                    continue
                text: str | None = None
                if isinstance(node, ast.JoinedStr):
                    text = _fstring(node)
                elif (
                    isinstance(node, ast.Constant)
                    and isinstance(node.value, str)
                    and id(node) not in fstring_parts
                ):
                    text = _format_template(node.value) if "{" in node.value else node.value
                if text and CJK.search(text):
                    core = text.strip()
                    if len(core) <= MAX_LEN and "\n" not in core and not REGEX_LIKE.search(core):
                        found.add(core)
    return sorted(found)


if __name__ == "__main__":
    strings = extract()
    OUT.write_text(json.dumps(strings, ensure_ascii=False, indent=1) + "\n", "utf-8")
    print(len(strings))
