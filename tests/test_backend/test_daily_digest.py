"""Daily digest: rendering, email switch, scheduler timing and API (offline)."""

from __future__ import annotations

from datetime import date, datetime
from pathlib import Path
from unittest.mock import MagicMock, patch

import pytest

from backend import daily_digest as dd
from backend.falsification_contract import AlertHit, CheckResult, Note, NoteAlert
from backend.market_funnel import SHANGHAI
from backend.market_funnel_contract import FunnelCandidate, FunnelRun, FunnelScore, FunnelStep


def _run() -> FunnelRun:
    cand = FunnelCandidate(
        code="600001",
        name="好<公司>",
        industry="白酒Ⅱ",
        score=FunnelScore(fundamental=30, valuation=20, activity=20, funds=10, total=80),
        roe_pct=[30, 28, 25],
        revenue_yoy_pct=[20, 20, 20],
        profit_yoy_pct=[20, 20, 20],
    )
    return FunnelRun(
        status="succeeded",
        message="ok",
        annual_report_dates=[date(2025, 12, 31)],
        latest_report_date=date(2026, 9, 30),
        steps=[FunnelStep(label="全部", remaining=5000)],
        candidates=[cand],
    )


def _check(new: bool = True) -> CheckResult:
    note = Note(
        id=1,
        stock_code="600519",
        stock_name="贵州茅台",
        reason="品牌强",
        conditions=["np_neg"],
        custom="提价失败",
        ref_price=2000.0,
        created_at=datetime(2026, 12, 1),
        active=True,
        triggered=[],
    )
    alert = NoteAlert(
        note=note,
        hits=[AlertHit(key="np_neg", label="净利润同比转为下滑", detail="-0.2%")],
        is_new=new,
    )
    return CheckResult(
        checked=1, checked_at=datetime(2026, 12, 8), alerts=[alert], new_count=int(new)
    )


def test_render_escapes_names_and_shows_both_sections() -> None:
    html = dd.render(_run(), _check(), None, datetime(2026, 12, 8, tzinfo=SHANGHAI))
    assert "好&lt;公司&gt;" in html and "好<公司>" not in html
    assert "品牌强" in html and "提价失败" in html and "🆕 新触发" in html
    assert "不构成投资建议" in html


def test_subject_mentions_candidates_and_new_alerts() -> None:
    s = dd.subject(_run(), _check(), datetime(2026, 12, 8))
    assert "1只候选" in s and "1条证伪提醒" in s
    assert "证伪提醒" not in dd.subject(_run(), _check(new=False), datetime(2026, 12, 8))


def test_failed_check_is_shown_instead_of_hidden() -> None:
    html = dd.render(_run(), None, "ConnectionError: down", datetime(2026, 12, 8))
    assert "本次检查失败" in html


@pytest.fixture()
def digest_env(tmp_path: Path):
    runtime = MagicMock()
    runtime.latest = _run()
    with (
        patch.object(dd, "LATEST_PATH", tmp_path / "latest.json"),
        patch("backend.market_funnel.get_runtime", return_value=runtime),
        patch("backend.falsification_notes.check_notes", return_value=_check()),
        patch("backend.falsification_notes.get_store"),
    ):
        yield runtime


def test_digest_without_email_config_is_still_saved(digest_env) -> None:
    with patch.object(dd, "smtp_config", return_value=None):
        result = dd.run_digest()
    assert result.emailed is False and "未配置邮箱" in result.email_status
    assert dd.latest_digest() is not None
    digest_env.run_now.assert_called_once()


def test_digest_sends_email_when_configured(digest_env) -> None:
    cfg = {
        "host": "smtp.qq.com",
        "port": "465",
        "user": "a@qq.com",
        "password": "x",
        "to": "a@qq.com",
    }
    with patch.object(dd, "smtp_config", return_value=cfg), patch.object(dd, "send_email") as send:
        result = dd.run_digest()
    send.assert_called_once()
    assert result.emailed is True and "已发送" in result.email_status


def test_email_failure_is_reported(digest_env) -> None:
    cfg = {"host": "h", "port": "465", "user": "u", "password": "p", "to": "u"}
    with (
        patch.object(dd, "smtp_config", return_value=cfg),
        patch.object(dd, "send_email", side_effect=OSError("auth failed")),
    ):
        result = dd.run_digest()
    assert result.emailed is False and "auth failed" in result.email_status


def test_next_run_skips_weekends() -> None:
    friday_evening = datetime(2026, 12, 11, 19, 0, tzinfo=SHANGHAI)
    assert dd.next_run(friday_evening, 18, 0) == datetime(2026, 12, 14, 18, 0, tzinfo=SHANGHAI)
    monday_morning = datetime(2026, 12, 14, 9, 0, tzinfo=SHANGHAI)
    assert dd.next_run(monday_morning, 18, 0) == datetime(2026, 12, 14, 18, 0, tzinfo=SHANGHAI)


def test_invalid_schedule_time_is_rejected() -> None:
    with pytest.raises(ValueError):
        dd.parse_time("25:00")


def test_digest_is_off_unless_enabled(monkeypatch) -> None:
    monkeypatch.delenv("LITCHI_DAILY_DIGEST", raising=False)
    assert dd.enabled() is False
    monkeypatch.setenv("LITCHI_DAILY_DIGEST", "1")
    assert dd.enabled() is True


def test_digest_api(client, digest_env) -> None:
    with patch.object(dd, "smtp_config", return_value=None):
        assert client.get("/api/daily-digest/latest").status_code == 404
        resp = client.post("/api/daily-digest/run?send=false")
        assert resp.status_code == 200 and resp.json()["email_status"] == "本次调用未要求发送"
        assert client.get("/api/daily-digest/latest").json()["subject"] == resp.json()["subject"]
        assert "荔枝头" in client.get("/api/daily-digest/latest/html").text
