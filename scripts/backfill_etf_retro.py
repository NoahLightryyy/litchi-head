"""Add retro records for completed ETF debates that ran before ETFs entered retro.

Until 2026-12, only stock debates wrote a retro record. This one-off script reads
completed ETF sessions from the debate store and adds the missing records, using
the session's own verdict and creation time. Sessions without any vote (every
school failed) are skipped, matching the live rule. It previews by default;
``--apply`` writes after backing up ``records.json``.

Usage:
    python scripts/backfill_etf_retro.py            # preview
    python scripts/backfill_etf_retro.py --apply    # write
"""

from __future__ import annotations

import argparse
import json
import shutil
import sqlite3
import sys
from datetime import datetime
from pathlib import Path
from typing import Any
from uuid import uuid4

ROOT = Path(__file__).resolve().parents[1]
if str(ROOT) not in sys.path:
    sys.path.insert(0, str(ROOT))

from src.retro.models import RetroRecord  # noqa: E402

DEFAULT_DB = ROOT / "data" / "debate" / "sessions.db"
DEFAULT_RETRO_DIR = ROOT / "data" / "retro"


def _existing(retro_dir: Path) -> dict[str, dict[str, Any]]:
    path = retro_dir / "records.json"
    if not path.exists():
        return {}
    return json.loads(path.read_text(encoding="utf-8"))


def plan(db: Path, retro_dir: Path) -> list[RetroRecord]:
    """Records that would be added, oldest first."""
    known = {item.get("session_id") for item in _existing(retro_dir).values()}
    conn = sqlite3.connect(f"file:{db}?mode=ro", uri=True)
    try:
        rows = conn.execute(
            "SELECT session_id, stock_code, created_at, payload_json FROM debate_sessions"
            " WHERE status = 'completed' ORDER BY created_at"
        ).fetchall()
    finally:
        conn.close()
    records: list[RetroRecord] = []
    for session_id, code, created_at, payload_json in rows:
        payload = json.loads(payload_json)
        result = payload.get("result") or {}
        if payload.get("instrument_type") != "etf" or result.get("instrument_type") != "etf":
            continue
        if session_id in known:
            continue
        votes = result.get("vote_summary") or {}
        if not votes.get("total_votes"):
            continue
        records.append(RetroRecord(
            record_id=f"retro_{uuid4().hex[:12]}",
            session_id=session_id,
            stock_code=code,
            instrument_type="etf",
            stock_name=result.get("stock_name") or code,
            # 与辩论路由一致：复盘记录用不带时区的本机时间（datetime.now()）
            created_at=datetime.fromisoformat(created_at).astimezone().replace(tzinfo=None),
            debate_latency_ms=round(float(result.get("total_latency_ms") or 0.0), 0),
            consensus=votes.get("consensus", ""),
            weighted_score=round(float(votes.get("weighted_score") or 0.0), 2),
            confidence=round(float(votes.get("confidence") or 0.0), 4),
            direction_distribution=dict(votes.get("direction_distribution") or {}),
            avg_score=round(float(votes.get("average_score") or 0.0), 2),
            rating_distribution=dict(votes.get("rating_distribution") or {}),
            notes="2026-12 补建：ETF 纳入复盘前的辩论",
        ))
    return records


def apply(records: list[RetroRecord], retro_dir: Path) -> Path | None:
    """Write records after backing up records.json; returns the backup path."""
    path = retro_dir / "records.json"
    backup: Path | None = None
    if path.exists():
        backup = path.with_name(f"records.json.bak-{datetime.now():%Y%m%d%H%M%S}")
        shutil.copy2(path, backup)
    data = _existing(retro_dir)
    for record in records:
        data[record.record_id] = record.model_dump(mode="json")
    retro_dir.mkdir(parents=True, exist_ok=True)
    tmp = path.with_suffix(".json.tmp")
    tmp.write_text(json.dumps(data, ensure_ascii=False, indent=2), encoding="utf-8")
    tmp.replace(path)
    return backup


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description="补建 ETF 纳入复盘前的复盘记录")
    parser.add_argument("--db", type=Path, default=DEFAULT_DB)
    parser.add_argument("--retro-dir", type=Path, default=DEFAULT_RETRO_DIR)
    parser.add_argument("--apply", action="store_true", help="write the records (default: preview)")
    args = parser.parse_args(argv)
    if not args.db.exists():
        print(f"找不到辩论库：{args.db}")
        return 1
    records = plan(args.db, args.retro_dir)
    for r in records:
        print(f"{r.created_at:%Y-%m-%d %H:%M} {r.stock_code} {r.stock_name} "
              f"{r.consensus} 置信度 {r.confidence:.2f}  ({r.session_id})")
    if not records:
        print("没有需要补建的 ETF 复盘记录。")
        return 0
    if not args.apply:
        print(f"预览：将补建 {len(records)} 条。确认后加 --apply 写入。")
        return 0
    backup = apply(records, args.retro_dir)
    print(f"已补建 {len(records)} 条。" + (f"原文件已备份到 {backup}" if backup else ""))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
