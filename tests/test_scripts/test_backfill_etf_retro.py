import json
import sqlite3
from pathlib import Path

from scripts import backfill_etf_retro as backfill


def make_db(path: Path, rows):
    conn = sqlite3.connect(path)
    conn.execute(
        "CREATE TABLE debate_sessions (session_id TEXT PRIMARY KEY, stock_code TEXT, status TEXT,"
        " progress INTEGER, schema_version INTEGER, payload_json TEXT, payload_sha256 TEXT,"
        " created_at TEXT, updated_at TEXT)"
    )
    for sid, code, status, kind, votes, created in rows:
        payload = {
            "session_id": sid, "stock_code": code, "status": status, "instrument_type": kind,
            "result": {
                "stock_name": f"名称{code}", "instrument_type": kind, "total_latency_ms": 1000.0,
                "vote_summary": {
                    "consensus": "观望", "weighted_score": 40.0, "confidence": 0.8,
                    "average_score": 41.0, "total_votes": votes,
                    "direction_distribution": {"Neutral": votes} if votes else {},
                    "rating_distribution": {"观望": votes} if votes else {},
                },
            },
        }
        conn.execute(
            "INSERT INTO debate_sessions VALUES (?,?,?,?,?,?,?,?,?)",
            (sid, code, status, 100, 1, json.dumps(payload, ensure_ascii=False), "x",
             created, created),
        )
    conn.commit()
    conn.close()


def test_backfill_adds_only_completed_etf_sessions_with_votes(tmp_path):
    db = tmp_path / "sessions.db"
    make_db(db, [
        ("deb_etf1", "560780", "completed", "etf", 3, "2026-10-26T19:57:24+00:00"),
        ("deb_etf0", "588110", "completed", "etf", 0, "2026-11-04T15:02:54+00:00"),
        ("deb_fail", "560780", "failed", "etf", 0, "2026-11-17T08:43:49+00:00"),
        ("deb_stock", "600519", "completed", "stock", 5, "2026-11-26T08:06:42+00:00"),
        ("deb_done", "588110", "completed", "etf", 5, "2026-11-04T14:32:10+00:00"),
    ])
    retro = tmp_path / "retro"
    retro.mkdir()
    (retro / "records.json").write_text(json.dumps({
        "retro_old": {"record_id": "retro_old", "session_id": "deb_done", "stock_code": "588110"}
    }))
    planned = backfill.plan(db, retro)
    assert [r.session_id for r in planned] == ["deb_etf1"]
    record = planned[0]
    assert record.instrument_type == "etf" and record.stock_name == "名称560780"
    from datetime import datetime

    expected = datetime.fromisoformat("2026-10-26T19:57:24+00:00").astimezone()
    assert record.created_at == expected.replace(tzinfo=None)
    assert record.direction_distribution == {"Neutral": 3}

    # 默认只预览，不写文件
    assert backfill.main(["--db", str(db), "--retro-dir", str(retro)]) == 0
    assert "deb_etf1" not in (retro / "records.json").read_text()

    assert backfill.main(["--db", str(db), "--retro-dir", str(retro), "--apply"]) == 0
    stored = json.loads((retro / "records.json").read_text())
    assert {v["session_id"] for v in stored.values()} == {"deb_done", "deb_etf1"}
    assert list(retro.glob("records.json.bak-*"))
    # 再跑一次不会重复
    assert backfill.plan(db, retro) == []
