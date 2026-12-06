"""Records written by the live debate route carry naive local times; records
from other paths may carry an offset. Listing and summary must handle both."""

from datetime import UTC, datetime

import pytest

from src.retro.models import RetroRecord, compute_retro_summary
from src.retro.store import RetroStore


def records():
    return [
        RetroRecord(
            record_id="naive", stock_code="600519", created_at=datetime(2026, 11, 26, 9, 0)
        ),
        RetroRecord(
            record_id="aware", stock_code="560780", created_at=datetime(2026, 11, 27, 1, tzinfo=UTC)
        ),
    ]


@pytest.mark.asyncio
async def test_listing_mixes_naive_and_aware_times(tmp_path):
    store = RetroStore(tmp_path)
    for record in records():
        await store.put(record)
    listed = await store.list_records()
    assert [r.record_id for r in listed] == ["aware", "naive"]


def test_summary_mixes_naive_and_aware_times():
    summary = compute_retro_summary(records())
    assert summary.total_records == 2 and summary.last_record_at is not None
