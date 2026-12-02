"""AP-001 评测运行器单元测试（不调用真实 LLM）"""

import pytest
from pydantic import BaseModel

from src.agents.persona_eval import (
    Direction,
    MarketSnapshot,
    MasterRule,
    MasterRules,
    PersonaCase,
    PromptVariant,
    RealAction,
    RuleCategory,
    Split,
)
from src.agents.persona_eval_runner import (
    PersonaEvalOutput,
    build_prompts,
    run_cases,
)
from src.memory.skill_disk import MasterSkill

SKILL = MasterSkill(
    skill_id="tester",
    name="测试大师",
    system_prompt="你是测试大师，说话风趣。",
)
RULES = MasterRules(
    skill_id="tester",
    version="0.1",
    rules=[
        MasterRule(category=RuleCategory.VETO, text="不碰看不懂的业务", source="某年致股东信"),
        MasterRule(
            category=RuleCategory.EXIT, text="对管理层失去信心即卖出", source="某年致股东信"
        ),
    ],
)
NAME_TERMS = ["测试大师"]


def make_case(case_id: str = "c1") -> PersonaCase:
    return PersonaCase(
        case_id=case_id,
        master="tester",
        split=Split.TEST,
        real_identity="示例公司甲",
        decision_period="2011Q3",
        fame_level=1,
        sources=["年报"],
        raw_facts=["营收 99,870 百万美元"],
        snapshot=MarketSnapshot(
            business="一家企业服务公司",
            financials="营收指数 100 / 109",
            valuation="市盈率 14.8 倍",
            macro="复苏期",
            position_context="此前未持有",
        ),
        actual_action=RealAction.BUY,
        stated_reasons=["客户黏性"],
    )


class TestBuildPrompts:
    def test_full_persona_has_name_and_rules(self):
        system, user = build_prompts(make_case(), PromptVariant.FULL_PERSONA, SKILL, RULES)
        assert "测试大师" in system
        assert "不碰看不懂的业务" in system
        assert "市盈率 14.8 倍" in user

    def test_rules_only_has_rules_but_no_name(self):
        system, _ = build_prompts(
            make_case(), PromptVariant.RULES_ONLY, SKILL, RULES, name_terms=NAME_TERMS
        )
        assert "对管理层失去信心即卖出" in system
        assert "测试大师" not in system

    def test_rules_only_rejects_rules_that_leak_the_name(self):
        leaky = MasterRules(
            skill_id="tester",
            version="0.1",
            rules=[MasterRule(category=RuleCategory.VETO, text="测试大师从不加杠杆", source="信")],
        )
        with pytest.raises(ValueError, match="姓名"):
            build_prompts(
                make_case(), PromptVariant.RULES_ONLY, SKILL, leaky, name_terms=NAME_TERMS
            )

    def test_no_persona_has_neither(self):
        system, _ = build_prompts(make_case(), PromptVariant.NO_PERSONA, SKILL, RULES)
        assert "测试大师" not in system
        assert "不碰看不懂的业务" not in system

    def test_rule_sources_are_not_shown(self):
        """出处常含年份和信件名，会泄露身份与时间"""
        system, _ = build_prompts(make_case(), PromptVariant.FULL_PERSONA, SKILL, RULES)
        assert "某年致股东信" not in system

    @pytest.mark.parametrize("variant", list(PromptVariant))
    def test_hidden_fields_never_reach_prompts(self, variant):
        system, user = build_prompts(make_case(), variant, SKILL, RULES, name_terms=NAME_TERMS)
        text = system + user
        for hidden in ("示例公司甲", "2011Q3", "99,870", "客户黏性", "c1"):
            assert hidden not in text

    def test_user_prompt_is_identical_across_variants(self):
        prompts = {
            build_prompts(make_case(), variant, SKILL, RULES, name_terms=NAME_TERMS)[1]
            for variant in PromptVariant
        }
        assert len(prompts) == 1


class FakeLLM:
    def __init__(self, fail_on: set[int] | None = None) -> None:
        self.calls: list[dict[str, object]] = []
        self.fail_on = fail_on or set()

    async def __call__(
        self, *, prompt: str, output_model: type[BaseModel], system_prompt: str, agent_name: str
    ) -> BaseModel:
        index = len(self.calls)
        self.calls.append({"prompt": prompt, "system_prompt": system_prompt, "agent": agent_name})
        if index in self.fail_on:
            raise RuntimeError("余额不足")
        return PersonaEvalOutput(
            direction="Bullish", score=80, reasons=["市盈率 14.8 倍"], identity_guess="不确定"
        )


class TestRunCases:
    async def test_runs_every_case_variant_and_repeat(self):
        llm = FakeLLM()
        result = await run_cases(
            [make_case("c1"), make_case("c2")],
            skill=SKILL,
            rules=RULES,
            invoke=llm,
            runs=3,
            name_terms=NAME_TERMS,
        )
        assert len(llm.calls) == 2 * 3 * 3
        assert len(result.answers) == 18
        assert result.failures == []
        first = result.answers[0]
        assert first.direction == Direction.BULLISH
        assert {a.run_index for a in result.answers} == {0, 1, 2}
        assert {a.variant for a in result.answers} == set(PromptVariant)

    async def test_failure_is_recorded_and_run_continues(self):
        llm = FakeLLM(fail_on={1})
        result = await run_cases(
            [make_case("c1")],
            skill=SKILL,
            rules=RULES,
            invoke=llm,
            runs=1,
            name_terms=NAME_TERMS,
        )
        assert len(result.answers) == 2
        assert len(result.failures) == 1
        failure = result.failures[0]
        assert failure.case_id == "c1"
        assert "余额不足" in failure.error

    async def test_runs_must_be_positive(self):
        with pytest.raises(ValueError):
            await run_cases([make_case()], skill=SKILL, rules=RULES, invoke=FakeLLM(), runs=0)

    async def test_variant_subset(self):
        llm = FakeLLM()
        result = await run_cases(
            [make_case()],
            skill=SKILL,
            rules=RULES,
            invoke=llm,
            runs=1,
            variants=[PromptVariant.NO_PERSONA],
        )
        assert [a.variant for a in result.answers] == [PromptVariant.NO_PERSONA]
