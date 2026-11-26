"""大师决策规则线上加载（AP-001）单元测试"""

import json
from pathlib import Path

import pytest

import src.agents.persona_rules as persona_rules
from src.agents.master_agent import MasterAgent
from src.agents.persona_eval import MasterRules
from src.agents.persona_rules import RULES_PROMPT_HEADER, load_live_rules, with_rules


def write_rules(directory: Path, skill_id: str = "buffett", **overrides: object) -> Path:
    payload: dict[str, object] = {
        "skill_id": skill_id,
        "version": "9.9",
        "approved_for_live": True,
        "rules": [
            {"category": "veto", "text": "看不懂的业务一律不买", "source": "1996 年致股东信"},
            {"category": "exit", "text": "对管理层失去信心即卖出", "source": "2014 年致股东信"},
        ],
    }
    payload.update(overrides)
    path = directory / f"{skill_id}.json"
    path.write_text(json.dumps(payload, ensure_ascii=False), encoding="utf-8")
    return path


class TestLoadLiveRules:
    def test_approved_rules_are_loaded(self, tmp_path):
        write_rules(tmp_path)
        rules = load_live_rules("buffett", tmp_path)
        assert rules is not None
        assert rules.version == "9.9"

    def test_missing_file_returns_none(self, tmp_path):
        assert load_live_rules("buffett", tmp_path) is None

    def test_unapproved_rules_are_not_used(self, tmp_path):
        write_rules(tmp_path, approved_for_live=False)
        assert load_live_rules("buffett", tmp_path) is None

    def test_approval_defaults_to_false(self, tmp_path):
        path = write_rules(tmp_path)
        payload = json.loads(path.read_text(encoding="utf-8"))
        del payload["approved_for_live"]
        path.write_text(json.dumps(payload, ensure_ascii=False), encoding="utf-8")
        assert load_live_rules("buffett", tmp_path) is None

    def test_broken_json_is_logged_and_ignored(self, tmp_path, caplog):
        (tmp_path / "buffett.json").write_text("{ 不是 json", encoding="utf-8")
        with caplog.at_level("ERROR"):
            assert load_live_rules("buffett", tmp_path) is None
        assert "无法读取" in caplog.text

    def test_invalid_schema_is_logged_and_ignored(self, tmp_path, caplog):
        write_rules(tmp_path, rules=[{"category": "veto", "text": "无出处", "source": " "}])
        with caplog.at_level("ERROR"):
            assert load_live_rules("buffett", tmp_path) is None
        assert "无法读取" in caplog.text

    def test_skill_id_mismatch_is_logged_and_ignored(self, tmp_path, caplog):
        path = write_rules(tmp_path, skill_id="graham")
        path.rename(tmp_path / "buffett.json")
        with caplog.at_level("ERROR"):
            assert load_live_rules("buffett", tmp_path) is None
        assert "不一致" in caplog.text

    def test_empty_rule_list_is_logged_and_ignored(self, tmp_path, caplog):
        write_rules(tmp_path, rules=[])
        with caplog.at_level("ERROR"):
            assert load_live_rules("buffett", tmp_path) is None
        assert "没有任何规则" in caplog.text


class TestWithRules:
    def test_no_rules_leaves_prompt_untouched(self):
        assert with_rules("你是巴菲特。", None) == "你是巴菲特。"

    def test_rules_are_appended_without_sources(self, tmp_path):
        write_rules(tmp_path)
        prompt = with_rules("你是巴菲特。", load_live_rules("buffett", tmp_path))
        assert prompt.startswith("你是巴菲特。")
        assert RULES_PROMPT_HEADER in prompt
        assert "看不懂的业务一律不买" in prompt
        assert "对管理层失去信心即卖出" in prompt
        assert "致股东信" not in prompt


class TestMasterAgentUsesRules:
    def test_default_test_environment_has_no_rules(self, buffet_lite):
        agent = MasterAgent(skill=buffet_lite)
        assert agent.rules is None
        assert agent.get_system_prompt() == buffet_lite.system_prompt

    def test_approved_rules_enter_system_prompt(self, buffet_lite, tmp_path, monkeypatch):
        write_rules(tmp_path)
        monkeypatch.setattr(persona_rules, "RULES_DIR", tmp_path)
        agent = MasterAgent(skill=buffet_lite)
        assert agent.rules is not None
        prompt = agent.get_system_prompt()
        assert buffet_lite.system_prompt in prompt
        assert "看不懂的业务一律不买" in prompt

    def test_unapproved_rules_do_not_enter_system_prompt(
        self, buffet_lite, tmp_path, monkeypatch
    ):
        write_rules(tmp_path, approved_for_live=False)
        monkeypatch.setattr(persona_rules, "RULES_DIR", tmp_path)
        agent = MasterAgent(skill=buffet_lite)
        assert agent.get_system_prompt() == buffet_lite.system_prompt

    def test_other_master_is_unaffected(self, munger_lite, tmp_path, monkeypatch):
        write_rules(tmp_path)
        monkeypatch.setattr(persona_rules, "RULES_DIR", tmp_path)
        agent = MasterAgent(skill=munger_lite)
        assert agent.rules is None


REPO_RULES_DIR = Path(__file__).resolve().parents[2] / "data" / "persona_rules"


class TestRepositoryRuleFiles:
    @pytest.mark.parametrize("path", sorted(REPO_RULES_DIR.glob("*.json")), ids=lambda p: p.stem)
    def test_rule_file_is_valid(self, path):
        rules = MasterRules.model_validate(json.loads(path.read_text(encoding="utf-8")))
        assert rules.skill_id == path.stem
        assert rules.rules
        assert rules.as_prompt_text()


class TestRulesVersionReachesDebateResult:
    """规则版本要一路带到辩论结果里，否则无法从结果判断规则是否生效"""

    async def _run(self, skill, monkeypatch, make_analysis):
        from unittest.mock import AsyncMock

        from src.debate.participants import _run_single_master

        monkeypatch.setattr(
            "src.agents.master_agent.llm_service.invoke_structured",
            AsyncMock(return_value=make_analysis()),
        )
        return await _run_single_master(
            skill,
            session_id="s1",
            question="值得买吗？",
            stock_code="600519",
            stock_name="测试公司",
            market_data={},
        )

    async def test_version_present_when_rules_applied(
        self, buffet_lite, tmp_path, monkeypatch, make_analysis
    ):
        write_rules(tmp_path)
        monkeypatch.setattr(persona_rules, "RULES_DIR", tmp_path)
        analysis = await self._run(buffet_lite, monkeypatch, make_analysis)
        assert analysis.success
        assert analysis.rules_version == "9.9"

    async def test_version_absent_without_rules(self, buffet_lite, monkeypatch, make_analysis):
        analysis = await self._run(buffet_lite, monkeypatch, make_analysis)
        assert analysis.success
        assert analysis.rules_version is None


class TestStrategyInstruction:
    """大师先独立判断、再评审分析师报告（2026-11-26 用户选定）"""

    async def _prompt(self, skill, monkeypatch, make_analysis, analyst_reports):
        from unittest.mock import AsyncMock

        from src.debate.participants import _run_single_master

        mock = AsyncMock(return_value=make_analysis())
        monkeypatch.setattr("src.agents.master_agent.llm_service.invoke_structured", mock)
        await _run_single_master(
            skill,
            session_id="s1",
            question="值得买吗？",
            stock_code="600519",
            stock_name="测试公司",
            market_data={"brief": "市盈率 22 倍"},
            analyst_reports=analyst_reports,
        )
        return mock.call_args.kwargs["prompt"]

    def _reports(self):
        from src.debate.models import AnalystReport

        return {
            "fundamental": AnalystReport(
                analyst_type="fundamental",
                key_findings=["零增长"],
                summary="零增长，方向中性",
                direction_hint="Neutral",
            )
        }

    async def test_independent_judgement_comes_before_review(
        self, buffet_lite, monkeypatch, make_analysis
    ):
        from src.debate.participants import STRATEGY_SYNTHESIS_INSTRUCTION

        prompt = await self._prompt(buffet_lite, monkeypatch, make_analysis, self._reports())
        assert STRATEGY_SYNTHESIS_INSTRUCTION in prompt
        first = STRATEGY_SYNTHESIS_INSTRUCTION.index("第一步")
        second = STRATEGY_SYNTHESIS_INSTRUCTION.index("第二步")
        assert first < second
        assert "独立判断" in STRATEGY_SYNTHESIS_INSTRUCTION
        assert "保持你的方向" in STRATEGY_SYNTHESIS_INSTRUCTION

    async def test_old_instruction_is_gone(self, buffet_lite, monkeypatch, make_analysis):
        prompt = await self._prompt(buffet_lite, monkeypatch, make_analysis, self._reports())
        assert "不是重新分析原始数据" not in prompt

    async def test_no_instruction_without_analyst_reports(
        self, buffet_lite, monkeypatch, make_analysis
    ):
        from src.debate.participants import STRATEGY_SYNTHESIS_INSTRUCTION

        prompt = await self._prompt(buffet_lite, monkeypatch, make_analysis, None)
        assert STRATEGY_SYNTHESIS_INSTRUCTION not in prompt
