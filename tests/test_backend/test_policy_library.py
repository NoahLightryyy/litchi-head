"""政策文件库解析与失败语义；不联网。"""

import pytest

from backend import policy_library as mod


def payload(*items, cat="gongwen"):
    return {"code": 200, "searchVO": {"catMap": {cat: {"listVO": list(items)}}}}


def item(**kw):
    base = {
        "id": "1",
        "title": "国务院关于<em>人工智能</em>的意见",
        "pcode": "国发〔2025〕11号",
        "puborg": "国务院",
        "childtype": "科技、教育\\科技",
        "ptime": 1755705600000,
        "pubtime": 1756224000000,
        "url": "https://www.gov.cn/zhengce/content/202508/content_1.htm",
        "summary": "<em>人工智能</em>+ 行动",
    }
    return {**base, **kw}


def test_parse_strips_tags_and_keeps_provenance():
    [doc] = mod.parse_documents(payload(item()), "人工智能")
    assert doc.title == "国务院关于人工智能的意见"
    assert doc.document_number == "国发〔2025〕11号"
    assert doc.category == "国务院文件"
    assert doc.topic == "科技、教育 · 科技"
    assert doc.written_at.isoformat() == "2025-08-21"
    assert doc.published_at.isoformat() == "2025-08-27"


def test_rejects_foreign_links_and_empty_titles():
    docs = mod.parse_documents(
        payload(item(url="https://evil.example/x"), item(id="2", title="")), "人工智能"
    )
    assert docs == []
    assert mod.parse_documents({"code": 1001, "msg": "没有找到"}, "x") == []
    with pytest.raises(ValueError):
        mod.parse_documents({"code": 500}, "x")


def test_split_terms():
    assert mod.split_terms("人工智能 芯片，芯片、半导体 集成电路") == ["人工智能", "芯片", "半导体"]
    assert mod.split_terms("A") == []


def test_merge_partial_and_unavailable(monkeypatch):
    mod._cache.clear()

    def search(term, field):
        if term == "芯片":
            raise RuntimeError("down")
        return mod.parse_documents(payload(item()), term)

    monkeypatch.setattr(mod, "_search_term", search)
    result = mod.search_policy_library("人工智能 芯片")
    assert result.status == "partial" and len(result.documents) == 1
    mod._cache.clear()
    monkeypatch.setattr(
        mod, "_search_term", lambda t, f: (_ for _ in ()).throw(RuntimeError("down"))
    )
    assert mod.search_policy_library("芯片").status == "unavailable"
    with pytest.raises(ValueError):
        mod.search_policy_library(" ")
