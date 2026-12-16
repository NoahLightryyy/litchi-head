"""Identity, evidence, persistence and failures for per-stock company interpretation."""

from datetime import UTC, datetime
from unittest.mock import AsyncMock, patch

import httpx
import pytest
from fastapi import FastAPI
from fastapi.testclient import TestClient

from backend.company_research import (
    CitedInsight,
    CompanyEvidence,
    CompanyInterpretation,
    CompanyResearch,
    CompanyResearchStore,
    CompanySource,
    StockImpact,
    fetch_evidence,
    parse_profile,
    parse_report,
    report_links,
)
from backend.routers import company_research as module


def evidence(code="920344"):
    return CompanyEvidence(stock_code=code, company_name="测试药业股份有限公司",
                           fetched_at=datetime.now(UTC), gaps=["仅有主营业务资料"], sources=[
        CompanySource(id="profile", title="公司资料", url="https://example.com/profile",
                      excerpt="研发、生产和销售生物药"),
    ])


def interpretation():
    insight = CitedInsight(text="依据主营业务推断为药品研发生产环节。",
                           basis="inference", source_ids=["profile"],
                           stock_impact=StockImpact(mechanism="成本下降可能改善盈利预期",
                               horizon="中期1至3个月", conditions="需观察毛利率兑现，降价可能抵消"))
    return CompanyInterpretation(niche=insight, upstream=insight, role=insight,
                                 downstream=insight, highlights=[insight], watchpoints=[insight],
                                 competition=[insight])


@pytest.fixture
def client(tmp_path, monkeypatch):
    monkeypatch.setattr(module, "store", CompanyResearchStore(tmp_path / "research.db"))
    module._busy.clear()
    module.limiter.reset()
    app = FastAPI()
    app.state.limiter = module.limiter
    app.include_router(module.router)
    yield TestClient(app)
    module._busy.clear()


def test_get_is_free_and_empty_until_explicit_generation(client):
    with patch.object(module, "fetch_evidence", AsyncMock(return_value=evidence())) as fetch, \
            patch.object(module.llm_service, "invoke_structured",
                         AsyncMock(return_value=interpretation())) as generate:
        assert client.get("/api/stocks/920344/company-research").json() is None
        fetch.assert_not_called()
        generate.assert_not_called()
        response = client.post("/api/stocks/920344/company-research")
        assert response.status_code == 200
        stored = client.get("/api/stocks/920344/company-research").json()
        assert stored == response.json()
        assert stored["purpose"] == "company_context_only"
        assert stored["review_status"] == "ai_unreviewed"
        assert client.get("/api/stocks/600519/company-research").json() is None
        assert generate.await_count == 1


def test_new_store_instance_restores_and_rejects_corruption(client):
    snapshot = CompanyResearch(**evidence().model_dump(), generated_at=datetime.now(UTC),
                               model="test", interpretation=interpretation())
    module.store.save(snapshot)
    reopened = CompanyResearchStore(module.store.path)
    assert reopened.get("920344") == snapshot
    with reopened._connect() as connection:
        connection.execute("UPDATE company_research SET digest='corrupt'")
    assert client.get("/api/stocks/920344/company-research").status_code == 503


@pytest.mark.parametrize("bad", ["unknown", "duplicate"])
def test_generated_references_must_exist_and_be_unique(client, bad):
    output = interpretation()
    output.niche.source_ids = ["fake"] if bad == "unknown" else ["profile", "profile"]
    with patch.object(module, "fetch_evidence", AsyncMock(return_value=evidence())), \
            patch.object(module.llm_service, "invoke_structured", AsyncMock(return_value=output)):
        assert client.post("/api/stocks/920344/company-research").status_code == 502
    assert module.store.get("920344") is None
    assert not module._busy


@pytest.mark.parametrize("failure,status", [(TimeoutError(), 504), (ValueError(), 502)])
def test_failed_refresh_retains_previous_result(client, failure, status):
    snapshot = CompanyResearch(**evidence().model_dump(), generated_at=datetime.now(UTC),
                               model="test", interpretation=interpretation())
    module.store.save(snapshot)
    with patch.object(module, "fetch_evidence", AsyncMock(return_value=evidence())), \
            patch.object(module.llm_service, "invoke_structured", AsyncMock(side_effect=failure)):
        assert client.post("/api/stocks/920344/company-research").status_code == status
    assert module.store.get("920344") == snapshot
    assert not module._busy


def test_missing_profile_or_busy_never_calls_model(client):
    with patch.object(module, "fetch_evidence", AsyncMock(side_effect=ValueError())), \
            patch.object(module.llm_service, "invoke_structured", AsyncMock()) as generate:
        assert client.post("/api/stocks/920344/company-research").status_code == 503
        module._busy.add("920344")
        assert client.post("/api/stocks/920344/company-research").status_code == 429
        assert client.post("/api/stocks/bad/company-research").status_code == 422
        generate.assert_not_called()


def test_wrong_evidence_stock_never_calls_model(client):
    with patch.object(module, "fetch_evidence", AsyncMock(return_value=evidence("600519"))), \
            patch.object(module.llm_service, "invoke_structured", AsyncMock()) as generate:
        assert client.post("/api/stocks/920344/company-research").status_code == 503
        generate.assert_not_called()


@pytest.mark.asyncio
async def test_unavailable_reports_preserve_profile_and_explicit_gaps():
    profile = '<h1 id="stockName">测试药业 (920344.BJ)</h1><table id="comInfo1">' \
              '<tr><td>公司名称：</td><td>测试药业股份有限公司</td></tr>' \
              '<tr><td>主营业务：</td><td>研发生产销售生物药</td></tr></table>'

    async def get(url):
        status = 200 if "vCI_CorpInfo" in url else 503
        return httpx.Response(status, content=profile.encode("gb18030"),
                              request=httpx.Request("GET", url))

    with patch("backend.company_research.httpx.AsyncClient") as constructor:
        constructor.return_value.__aenter__.return_value.get = AsyncMock(side_effect=get)
        result = await fetch_evidence("920344")
    assert len(result.sources) == 1
    assert any("缺少财报正文" in gap for gap in result.gaps)


def test_profile_requires_stock_identity_and_business():
    html = '<h1 id="stockName">三元基因 (920344.BJ)</h1><table id="comInfo1">' \
           '<tr><td>公司名称：</td><td>测试药业股份有限公司</td></tr>' \
           '<tr><td>主营业务：</td><td>研发、生产和销售生物药。</td></tr></table>'
    assert parse_profile(html, "920344")[0] == "测试药业股份有限公司"
    with pytest.raises(ValueError):
        parse_profile(html, "600519")
    with pytest.raises(ValueError):
        parse_profile(html.replace("主营业务", "公司简介"), "920344")


def test_report_links_bound_to_symbol_and_host():
    html = '<a href="https://evil.test/corp/view/vCB_AllBulletinDetail.php?' \
           'stockid=920344&id=123">三元基因：2025年年度报告</a>' \
           '<a href="/corp/view/vCB_AllBulletinDetail.php?stockid=600519&id=456">' \
           '茅台：2025年年度报告</a>'
    links = report_links(html, "920344")
    assert len(links) == 1
    assert links[0][1].startswith("https://vip.stock.finance.sina.com.cn/")


@pytest.mark.parametrize("change", ["company", "date", "future"])
def test_report_identity_and_publication_date(change):
    html = '<div>公告日期:2025-08-26</div><div id="content">测试药业股份有限公司 主营业务</div>'
    assert parse_report(html, "测试药业股份有限公司", "2025半年报", "https://example.com", "r")
    if change == "company":
        html = html.replace("测试药业", "其他公司")
    elif change == "date":
        html = html.replace("公告日期", "未知日期")
    else:
        html = html.replace("2025-08-26", "2099-08-26")
    with pytest.raises(ValueError):
        parse_report(html, "测试药业股份有限公司", "半年报", "https://example.com", "r")


def test_report_identity_ignores_bracket_width_but_not_the_name():
    html = '<div>公告日期:2026-03-31</div>' \
           '<div id="content">东鹏饮料（集团）股份有限公司 年度报告</div>'
    report = parse_report(html, "东鹏饮料(集团)股份有限公司", "年报", "https://example.com", "r")
    assert "东鹏饮料（集团）股份有限公司" in report.excerpt
    for other in ("东鹏饮料股份有限公司", "东鹏控股(集团)股份有限公司", " "):
        with pytest.raises(ValueError, match="mismatch"):
            parse_report(html, other, "年报", "https://example.com", "r")


def test_incomplete_model_output_retries_before_saving(client):
    with patch.object(module, "fetch_evidence", AsyncMock(return_value=evidence())), \
            patch.object(module.llm_service, "invoke_structured", AsyncMock(
                side_effect=[ValueError("missing upstream"), interpretation()],
            )) as generate:
        response = client.post("/api/stocks/920344/company-research")
        assert response.status_code == 200
        assert generate.await_count == 2
        assert "七个顶层字段" in generate.call_args_list[0].kwargs["prompt"]
        assert "上次响应未通过" in generate.call_args_list[1].kwargs["prompt"]
        assert module.store.get("920344") is not None


def test_repeated_invalid_output_preserves_saved_result(client):
    saved = CompanyResearch(**evidence().model_dump(), generated_at=datetime.now(UTC),
                            model="test", interpretation=interpretation())
    module.store.save(saved)
    with patch.object(module, "fetch_evidence", AsyncMock(return_value=evidence())), \
            patch.object(module.llm_service, "invoke_structured", AsyncMock(
                side_effect=ValueError("missing fields"),
            )) as generate:
        assert client.post("/api/stocks/920344/company-research").status_code == 502
        assert generate.await_count == 2
        assert module.store.get("920344") == saved


def test_legacy_company_result_reads_without_inventing_competition(client):
    output = interpretation().model_dump()
    del output["competition"]
    restored = CompanyInterpretation.model_validate(output)
    assert restored.competition == []


def test_new_generation_requires_cited_competition(client):
    output = interpretation()
    output.competition = []
    with patch.object(module, "fetch_evidence", AsyncMock(return_value=evidence())), \
            patch.object(module.llm_service, "invoke_structured", AsyncMock(return_value=output)):
        assert client.post("/api/stocks/920344/company-research").status_code == 502
    assert module.store.get("920344") is None


def test_new_generation_requires_conditional_stock_impacts(client):
    output = interpretation()
    output.highlights[0].stock_impact = None
    with patch.object(module, "fetch_evidence", AsyncMock(return_value=evidence())), \
            patch.object(module.llm_service, "invoke_structured", AsyncMock(return_value=output)):
        assert client.post("/api/stocks/920344/company-research").status_code == 502
    assert module.store.get("920344") is None

def test_invalid_output_is_repaired_once(client):
    bad = interpretation()
    bad.niche.source_ids = ["invented"]
    with patch.object(module, "fetch_evidence", AsyncMock(return_value=evidence())), \
            patch.object(module.llm_service, "invoke_structured",
                         AsyncMock(side_effect=[bad, interpretation()])) as generate:
        response = client.post("/api/stocks/920344/company-research")
    assert response.status_code == 200
    assert generate.await_count == 2
    assert "上次响应未通过" in generate.call_args.kwargs["prompt"]
    assert module.store.get("920344") is not None


def test_exhausted_validation_has_specific_error_without_fake_history(client):
    with patch.object(module, "fetch_evidence", AsyncMock(return_value=evidence())), \
            patch.object(module.llm_service, "invoke_structured",
                         AsyncMock(side_effect=ValueError("invalid schema"))) as generate:
        response = client.post("/api/stocks/920344/company-research")
    assert response.status_code == 502
    assert response.json()["error"]["code"] == "COMPANY_RESEARCH_INVALID_OUTPUT"
    assert "已保存" not in response.json()["error"]["message"]
    assert generate.await_count == 2
    assert module.store.get("920344") is None


def test_wrapped_provider_error_is_not_retried_as_validation(client):
    failure = ValueError("LLM invocation failed")
    failure.__cause__ = ConnectionError("upstream unavailable")
    with patch.object(module, "fetch_evidence", AsyncMock(return_value=evidence())), \
            patch.object(module.llm_service, "invoke_structured",
                         AsyncMock(side_effect=failure)) as generate:
        response = client.post("/api/stocks/920344/company-research")
    assert response.json()["error"]["code"] == "COMPANY_RESEARCH_GENERATION_FAILED"
    assert generate.await_count == 1
    assert not module._busy


def test_storage_failure_is_distinct_and_preserves_snapshot(client):
    snapshot = CompanyResearch(**evidence().model_dump(), generated_at=datetime.now(UTC),
                               model="test", interpretation=interpretation())
    module.store.save(snapshot)
    with patch.object(module, "fetch_evidence", AsyncMock(return_value=evidence())), \
            patch.object(module.llm_service, "invoke_structured",
                         AsyncMock(return_value=interpretation())), \
            patch.object(module.store, "save", side_effect=OSError("disk full")):
        response = client.post("/api/stocks/920344/company-research")
    assert response.status_code == 503
    assert response.json()["error"]["code"] == "COMPANY_RESEARCH_SAVE_FAILED"
    assert module.store.get("920344") == snapshot
    assert not module._busy


@pytest.mark.asyncio
async def test_dns_failure_uses_other_sina_hostname_and_keeps_official_source_url():
    profile = '<h1 id="stockName">测试药业 (920344.BJ)</h1><table id="comInfo1">' \
              '<tr><td>公司名称：</td><td>测试药业股份有限公司</td></tr>' \
              '<tr><td>主营业务：</td><td>研发生产销售生物药</td></tr></table>'

    async def get(url):
        if url.startswith("https://vip.stock.finance.sina.com.cn/"):
            raise httpx.ConnectError("nodename nor servname provided, or not known")
        assert url.startswith("https://money.finance.sina.com.cn/corp/")
        return httpx.Response(200 if "vCI_CorpInfo" in url else 503,
                              content=profile.encode("gb18030"),
                              request=httpx.Request("GET", url))

    with patch("backend.company_research.httpx.AsyncClient") as constructor:
        constructor.return_value.__aenter__.return_value.get = AsyncMock(side_effect=get)
        result = await fetch_evidence("920344")
    assert result.company_name == "测试药业股份有限公司"
    assert result.sources[0].url.startswith("https://vip.stock.finance.sina.com.cn/")


@pytest.mark.asyncio
async def test_both_sina_hostnames_down_still_fails():
    with patch("backend.company_research.httpx.AsyncClient") as constructor:
        get = AsyncMock(side_effect=httpx.ConnectError("dns"))
        constructor.return_value.__aenter__.return_value.get = get
        with pytest.raises(httpx.ConnectError):
            await fetch_evidence("920344")
    assert get.await_count == 2
