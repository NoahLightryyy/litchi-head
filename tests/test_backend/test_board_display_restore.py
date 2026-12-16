"""Historical display recovery must stay explicit and isolated from live collectors."""
import sqlite3
from datetime import UTC, datetime, timedelta
from unittest.mock import patch

import pandas as pd
import pytest

from backend.routers import market
from src.data.board_store import BoardSnapshotStore
from src.data.providers.eastmoney_boards import (
    BoardMemberSnapshot,
    BoardMembersSnapshot,
    BoardQuoteSnapshot,
    BoardSnapshot,
)


@pytest.mark.parametrize("mode", ["saved", "missing", "corrupt"])
async def test_board_display_restore(client, tmp_path, mode):
    store = BoardSnapshotStore(tmp_path / "boards.db")
    at = datetime(2026, 9, 28, 7, tzinfo=UTC)
    if mode != "missing":
        store.record_success(BoardSnapshot(kind="industry", fetched_at=at, quotes=(
            BoardQuoteSnapshot(code="BK0001", name="历史板块", change_pct=1.2,
                               fund_flow=100000000, as_of=at),
        )))
    if mode == "corrupt":
        with sqlite3.connect(store.path) as connection:
            connection.execute("UPDATE board_display_v1 SET digest='invalid'")
    frames = {"industry": pd.DataFrame(), "concept": pd.DataFrame()}
    with patch.object(market.board_snapshots, "store", store), patch.object(
        market, "_fetch_board_perf_sources", return_value=(frames, ["industry", "concept"])
    ):
        response = client.get("/api/market/sectors")
    if mode != "saved":
        assert response.status_code == 503
        return
    result = response.json()
    assert response.status_code == 200
    assert result["meta"]["status"] == "stale"
    assert result["meta"]["cached"] is True
    assert result["meta"]["failed_sources"] == ["industry", "concept"]
    assert result["data"][0]["as_of"] == at.isoformat().replace("+00:00", "Z")
    assert result["data"][0]["fund_flow"] == 1
    assert any(x["code"] == "BOARD_HISTORY_ONLY" for x in result["meta"]["limitations"])
    assert "BK0001" not in market.board_snapshots._cache


def _detail_store(tmp_path, *, members_at: datetime, board_at: datetime) -> BoardSnapshotStore:
    store = BoardSnapshotStore(tmp_path / "boards.db")
    store.record_success(BoardSnapshot(kind="industry", fetched_at=board_at, quotes=(
        BoardQuoteSnapshot(code="BK0448", name="通信设备", change_pct=1.2,
                           fund_flow=100000000, as_of=board_at),
    )))
    store.record_success(BoardMembersSnapshot(
        board_code="BK0448", kind="industry", fetched_at=members_at, members=(
            BoardMemberSnapshot(code="300308", name="中际旭创", price=100, change_pct=2.5,
                                fund_flow=50000000, as_of=members_at),
            BoardMemberSnapshot(code="600000", name="停牌股", price=None, change_pct=None,
                                fund_flow=None, as_of=members_at),
        )))
    return store


def _detail_during_outage(client, store, code="BK0448", failure=None):
    frames = {"industry": pd.DataFrame(), "concept": pd.DataFrame()}
    failures = {"industry": "upstream_failed", "concept": "upstream_failed"}
    with patch.object(market.board_snapshots, "store", store), patch.object(
        market, "_fetch_board_dataframes", return_value=(frames, failures)
    ), patch.object(market, "_fetch_single_board_snapshot", return_value=None,
                    side_effect=failure):
        return client.get(f"/api/market/sector/{code}")


AT = datetime(2026, 9, 28, 7, tzinfo=UTC)


@pytest.mark.parametrize("failure", [None, ValueError("bad"), TimeoutError()])
async def test_detail_outage_shows_saved_data_with_its_time(client, tmp_path, failure):
    store = _detail_store(tmp_path, members_at=AT, board_at=AT)
    response = _detail_during_outage(client, store, failure=failure)
    assert response.status_code == 200
    body = response.json()
    assert body["meta"]["status"] == "stale" and body["meta"]["cached"] is True
    assert body["meta"]["failed_sources"]
    assert body["data"]["name"] == "通信设备" and body["data"]["change_pct"] == 1.2
    assert [item["code"] for item in body["data"]["stocks"]] == ["300308"]
    assert body["data"]["ai_analysis"] == ""
    messages = {item["code"]: item["message"] for item in body["meta"]["limitations"]}
    assert "BOARD_HISTORY_ONLY" in messages
    assert "不是实时行情" in messages["BOARD_SNAPSHOT_MAY_BE_DELAYED"]
    assert "2026-09-28 15:00（北京时间）" in messages["BOARD_SNAPSHOT_MAY_BE_DELAYED"]
    assert "MEMBER_QUOTE_UNAVAILABLE" in messages
    assert "BK0448" not in market.board_snapshots._members_cache


async def test_detail_members_failure_uses_saved_data(client, tmp_path):
    store = _detail_store(tmp_path, members_at=AT, board_at=AT)
    saved = store.load("boards:industry")
    assert saved is not None and isinstance(saved.snapshot, BoardSnapshot)
    frames = {"industry": market._snapshot_frame(saved.snapshot), "concept": pd.DataFrame()}
    with patch.object(market.board_snapshots, "store", store), patch.object(
        market, "_fetch_board_dataframes", return_value=(frames, {})
    ), patch.object(market, "_fetch_board_members_snapshot", side_effect=ValueError("502")):
        body = client.get("/api/market/sector/BK0448").json()
    assert body["meta"]["status"] == "stale"


async def test_detail_never_mixes_board_and_members_from_different_days(client, tmp_path):
    store = _detail_store(tmp_path, members_at=AT, board_at=AT + timedelta(days=1))
    body = _detail_during_outage(client, store).json()
    assert body["data"]["change_pct"] is None and body["data"]["fund_flow"] is None
    assert len(body["data"]["stocks"]) == 1
    assert "BOARD_QUOTE_UNAVAILABLE" in {x["code"] for x in body["meta"]["limitations"]}


async def test_detail_without_usable_saved_data_still_fails(client, tmp_path):
    store = _detail_store(tmp_path, members_at=AT, board_at=AT)
    assert _detail_during_outage(client, store, code="BK9999").status_code == 503
    assert _detail_during_outage(client, None).status_code == 503
    with sqlite3.connect(store.path) as connection:
        connection.execute("UPDATE board_display_v1 SET digest='invalid'")
    assert _detail_during_outage(client, store).status_code == 503
