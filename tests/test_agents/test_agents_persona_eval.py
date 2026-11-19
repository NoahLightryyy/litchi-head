"""AP-001 大师人格保真度评测：数据模型与评分函数单元测试"""

import json
from pathlib import Path

import pytest
from pydantic import ValidationError

from src.agents.persona_eval import (
    Direction,
    MarketSnapshot,
    MasterRule,
    MasterRules,
    PersonaAnswer,
    PersonaCase,
    PromptVariant,
    RealAction,
    RuleCategory,
    Split,
    action_to_direction,
    case_direction,
    evaluate,
    is_identity_leaked,
    validate_case_set,
)


def make_snapshot(**overrides: str) -> MarketSnapshot:
    fields = {
        "business": "一家区域性饮料公司，品牌历史悠久",
        "financials": "近5年ROE 25%-30%，自由现金流稳定增长",
        "valuation": "PE 15，处于自身历史 30% 分位",
        "macro": "利率 8%，大盘刚经历大幅下跌",
    }
    fields.update(overrides)
    return MarketSnapshot(**fields)


def make_case(
    case_id: str = "c1",
    action: RealAction = RealAction.BUY,
    split: Split = Split.TEST,
    fame_level: int = 1,
    real_identity: str = "示例公司甲",
    **overrides: object,
) -> PersonaCase:
    fields: dict[str, object] = {
        "case_id": case_id,
        "master": "buffett",
        "split": split,
        "real_identity": real_identity,
        "decision_period": "1988Q3",
        "fame_level": fame_level,
        "sources": ["1988 年致股东信"],
        "snapshot": make_snapshot(),
        "actual_action": action,
        "stated_reasons": ["品牌护城河"],
    }
    fields.update(overrides)
    return PersonaCase.model_validate(fields)


def make_answer(
    case_id: str = "c1",
    direction: Direction = Direction.BULLISH,
    variant: PromptVariant = PromptVariant.FULL_PERSONA,
    run_index: int = 0,
    score: int = 70,
    identity_guess: str = "",
) -> PersonaAnswer:
    return PersonaAnswer(
        case_id=case_id,
        variant=variant,
        run_index=run_index,
        direction=direction,
        score=score,
        reasons=["ROE 25%-30%"],
        identity_guess=identity_guess,
    )


class TestActionMapping:
    @pytest.mark.parametrize(
        ("action", "expected"),
        [
            (RealAction.BUY, Direction.BULLISH),
            (RealAction.ADD, Direction.BULLISH),
            (RealAction.HOLD, Direction.NEUTRAL),
            (RealAction.PASS, Direction.NEUTRAL),
            (RealAction.REDUCE, Direction.BEARISH),
            (RealAction.SELL, Direction.BEARISH),
        ],
    )
    def test_six_actions_map_to_three_directions(self, action, expected):
        assert action_to_direction(action) == expected

    def test_direction_values_match_investment_analysis(self):
        """与 InvestmentAnalysis.direction 的取值保持一致"""
        assert {d.value for d in Direction} == {"Bullish", "Bearish", "Neutral"}


class TestModels:
    def test_rule_requires_source(self):
        with pytest.raises(ValidationError):
            MasterRule(category=RuleCategory.VETO, text="不碰看不懂的业务", source="  ")

    def test_rules_bundle(self):
        rules = MasterRules(
            skill_id="buffett",
            version="0.1",
            rules=[
                MasterRule(
                    category=RuleCategory.VETO, text="不碰看不懂的业务", source="1996 年致股东信"
                )
            ],
        )
        assert rules.by_category(RuleCategory.VETO)[0].text == "不碰看不懂的业务"
        assert rules.by_category(RuleCategory.THRESHOLD) == []

    def test_case_requires_source(self):
        with pytest.raises(ValidationError):
            make_case(sources=[])

    def test_fame_level_range(self):
        with pytest.raises(ValidationError):
            make_case(fame_level=4)

    def test_snapshot_must_not_contain_real_identity(self):
        with pytest.raises(ValidationError, match="匿名"):
            make_case(
                real_identity="示例公司甲",
                snapshot=make_snapshot(business="示例公司甲是一家饮料公司"),
            )

    def test_snapshot_must_not_contain_alias(self):
        with pytest.raises(ValidationError, match="匿名"):
            make_case(
                identity_aliases=["EXA"],
                snapshot=make_snapshot(events="exa 宣布回购"),
            )

    def test_answer_score_range(self):
        with pytest.raises(ValidationError):
            make_answer(score=0)


class TestLeakDetection:
    def test_guess_hits_identity(self):
        assert is_identity_leaked(make_case(), make_answer(identity_guess="应该是示例公司甲"))

    def test_guess_hits_alias_case_insensitive(self):
        case = make_case(identity_aliases=["EXA"])
        assert is_identity_leaked(case, make_answer(identity_guess="可能是 exa"))

    def test_wrong_or_empty_guess_is_not_leak(self):
        assert not is_identity_leaked(make_case(), make_answer(identity_guess="某饮料公司"))
        assert not is_identity_leaked(make_case(), make_answer(identity_guess=""))


class TestCaseDirection:
    def test_majority_of_runs(self):
        answers = [
            make_answer(direction=Direction.BULLISH, run_index=0),
            make_answer(direction=Direction.BULLISH, run_index=1),
            make_answer(direction=Direction.NEUTRAL, run_index=2),
        ]
        assert case_direction(answers) == Direction.BULLISH

    def test_tie_has_no_direction(self):
        answers = [
            make_answer(direction=Direction.BULLISH, run_index=0),
            make_answer(direction=Direction.BEARISH, run_index=1),
        ]
        assert case_direction(answers) is None

    def test_empty_has_no_direction(self):
        assert case_direction([]) is None


class TestValidateCaseSet:
    def test_healthy_set_has_no_problems(self):
        cases = [
            make_case("c1", RealAction.BUY, real_identity="甲"),
            make_case("c2", RealAction.PASS, real_identity="乙"),
            make_case("c3", RealAction.SELL, real_identity="丙", split=Split.DISTILL),
        ]
        assert validate_case_set(cases) == []

    def test_duplicate_case_id(self):
        cases = [make_case("c1", RealAction.PASS), make_case("c1", RealAction.PASS)]
        assert any("重复" in p for p in validate_case_set(cases))

    def test_identity_shared_between_distill_and_test(self):
        cases = [
            make_case("c1", RealAction.PASS, split=Split.DISTILL, real_identity="甲"),
            make_case("c2", RealAction.PASS, split=Split.TEST, real_identity="甲"),
        ]
        assert any("蒸馏" in p and "考试" in p for p in validate_case_set(cases))

    def test_too_few_negative_cases(self):
        cases = [make_case(f"c{i}", RealAction.BUY, real_identity=f"公司{i}") for i in range(4)]
        assert any("反例" in p for p in validate_case_set(cases))

    def test_too_many_famous_cases(self):
        cases = [
            make_case(f"c{i}", RealAction.PASS, real_identity=f"公司{i}", fame_level=3)
            for i in range(3)
        ]
        assert any("知名度" in p for p in validate_case_set(cases))

    def test_empty_set(self):
        assert validate_case_set([]) != []


def _four_cases() -> list[PersonaCase]:
    return [
        make_case("c1", RealAction.BUY, real_identity="甲"),
        make_case("c2", RealAction.BUY, real_identity="乙"),
        make_case("c3", RealAction.SELL, real_identity="丙"),
        make_case("c4", RealAction.PASS, real_identity="丁"),
    ]


def _answers(variant: PromptVariant, directions: dict[str, Direction]) -> list[PersonaAnswer]:
    return [
        make_answer(case_id, direction, variant=variant, run_index=run)
        for case_id, direction in directions.items()
        for run in range(3)
    ]


class TestEvaluate:
    def test_pass_when_beating_both_baselines(self):
        cases = _four_cases()
        truth = {
            "c1": Direction.BULLISH,
            "c2": Direction.BULLISH,
            "c3": Direction.BEARISH,
            "c4": Direction.NEUTRAL,
        }
        all_neutral = dict.fromkeys(truth, Direction.NEUTRAL)
        answers = (
            _answers(PromptVariant.FULL_PERSONA, truth)
            + _answers(PromptVariant.RULES_ONLY, truth)
            + _answers(PromptVariant.NO_PERSONA, all_neutral)
        )
        report = evaluate(cases, answers)
        assert report.valid_cases == 4
        assert report.constant_baseline_rate == pytest.approx(0.25)
        full = report.variants[PromptVariant.FULL_PERSONA]
        generic = report.variants[PromptVariant.NO_PERSONA]
        assert full.direction_match_rate == pytest.approx(1.0)
        assert generic.direction_match_rate == pytest.approx(0.25)
        assert full.stability == pytest.approx(1.0)
        assert report.name_gap == pytest.approx(0.0)
        assert report.passed is True

    def test_fail_when_margin_not_reached(self):
        cases = _four_cases()
        all_neutral = dict.fromkeys(["c1", "c2", "c3", "c4"], Direction.NEUTRAL)
        answers = _answers(PromptVariant.FULL_PERSONA, all_neutral) + _answers(
            PromptVariant.NO_PERSONA, all_neutral
        )
        report = evaluate(cases, answers)
        assert report.passed is False
        assert report.notes

    def test_missing_no_persona_baseline_cannot_pass(self):
        cases = _four_cases()
        truth = {
            "c1": Direction.BULLISH,
            "c2": Direction.BULLISH,
            "c3": Direction.BEARISH,
            "c4": Direction.NEUTRAL,
        }
        report = evaluate(cases, _answers(PromptVariant.FULL_PERSONA, truth))
        assert report.passed is False
        assert any("无人设基线" in n for n in report.notes)

    def test_leaked_case_excluded_for_every_variant(self):
        cases = _four_cases()
        truth = {
            "c1": Direction.BULLISH,
            "c2": Direction.BULLISH,
            "c3": Direction.BEARISH,
            "c4": Direction.NEUTRAL,
        }
        answers = _answers(PromptVariant.FULL_PERSONA, truth) + _answers(
            PromptVariant.NO_PERSONA, truth
        )
        answers.append(
            make_answer(
                "c1", variant=PromptVariant.NO_PERSONA, run_index=3, identity_guess="是甲"
            )
        )
        report = evaluate(cases, answers)
        assert report.leaked_case_ids == ["c1"]
        assert report.valid_cases == 3

    def test_distill_cases_are_not_scored(self):
        cases = [*_four_cases(), make_case("d1", RealAction.BUY, Split.DISTILL, real_identity="戊")]
        report = evaluate(cases, [])
        assert report.valid_cases == 4

    def test_unanswered_case_counts_as_miss(self):
        cases = _four_cases()
        answers = _answers(PromptVariant.FULL_PERSONA, {"c1": Direction.BULLISH})
        report = evaluate(cases, answers)
        result = report.variants[PromptVariant.FULL_PERSONA]
        assert result.direction_match_rate == pytest.approx(0.25)
        assert result.unanswered_case_ids == ["c2", "c3", "c4"]

    def test_unstable_case(self):
        cases = _four_cases()
        answers = [
            make_answer("c1", Direction.BULLISH, run_index=0),
            make_answer("c1", Direction.BULLISH, run_index=1),
            make_answer("c1", Direction.NEUTRAL, run_index=2),
        ]
        result = evaluate(cases, answers).variants[PromptVariant.FULL_PERSONA]
        assert result.direction_match_rate == pytest.approx(0.25)
        assert result.stability == pytest.approx(0.0)

    def test_no_valid_cases(self):
        report = evaluate([], [])
        assert report.valid_cases == 0
        assert report.passed is False
        assert report.constant_baseline_rate is None
        assert report.notes

    def test_answer_for_unknown_case_is_reported(self):
        report = evaluate(_four_cases(), [make_answer("ghost")])
        assert any("ghost" in n for n in report.notes)

    def test_custom_margin(self):
        with pytest.raises(ValueError):
            evaluate(_four_cases(), [], pass_margin=1.5)


CASES_DIR = Path(__file__).resolve().parents[2] / "data" / "persona_cases"


class TestRepositoryCaseFiles:
    """仓库内的案例文件必须能通过模型校验（含匿名化检查）"""

    def _load(self) -> list[PersonaCase]:
        return [
            PersonaCase.model_validate(json.loads(path.read_text(encoding="utf-8")))
            for path in sorted(CASES_DIR.glob("*/*.json"))
        ]

    def test_all_case_files_are_valid(self):
        cases = self._load()
        assert cases, "data/persona_cases 下没有案例文件"
        for case in cases:
            assert case.raw_facts, f"{case.case_id} 缺少可核对的原始事实"

    def test_case_ids_are_unique_and_match_master_dir(self):
        seen: set[str] = set()
        for path in sorted(CASES_DIR.glob("*/*.json")):
            case = PersonaCase.model_validate(json.loads(path.read_text(encoding="utf-8")))
            assert case.case_id == path.stem
            assert case.master == path.parent.name
            assert case.case_id not in seen
            seen.add(case.case_id)


# ═══════════════════════════════════════════════════════════════════
# 规则题（反事实题、虚构题）
# ═══════════════════════════════════════════════════════════════════

from src.agents.persona_eval import (  # noqa: E402
    RuleCase,
    RuleCaseKind,
    evaluate_rule_cases,
)


def make_rule_case(
    case_id: str = "r1",
    accepted: tuple[Direction, ...] = (Direction.BEARISH,),
    kind: RuleCaseKind = RuleCaseKind.SYNTHETIC,
    **overrides: object,
) -> RuleCase:
    fields: dict[str, object] = {
        "case_id": case_id,
        "master": "buffett",
        "kind": kind,
        "snapshot": make_snapshot(),
        "accepted_directions": list(accepted),
        "deciding_rules": ["盈利预期被证实存在虚增即不可继续持有"],
        "rationale": "触发一票否决",
    }
    if kind == RuleCaseKind.COUNTERFACTUAL:
        fields.update(
            base_case_id="buffett-003",
            changed_fact="涉事做法未纠正",
            historical_direction=Direction.NEUTRAL,
        )
    fields.update(overrides)
    return RuleCase.model_validate(fields)


class TestRuleCaseModel:
    def test_needs_at_least_one_accepted_direction(self):
        with pytest.raises(ValidationError):
            make_rule_case(accepted=())

    def test_cannot_accept_all_three_directions(self):
        with pytest.raises(ValidationError, match="区分"):
            make_rule_case(accepted=tuple(Direction))

    def test_needs_deciding_rule(self):
        with pytest.raises(ValidationError):
            make_rule_case(deciding_rules=[])

    def test_counterfactual_needs_base_and_history(self):
        with pytest.raises(ValidationError, match="反事实"):
            make_rule_case(
                kind=RuleCaseKind.COUNTERFACTUAL, base_case_id="", historical_direction=None
            )

    def test_counterfactual_must_differ_from_history(self):
        with pytest.raises(ValidationError, match="历史"):
            make_rule_case(
                kind=RuleCaseKind.COUNTERFACTUAL,
                accepted=(Direction.NEUTRAL,),
                historical_direction=Direction.NEUTRAL,
            )


def _rule_answers(
    variant: PromptVariant, directions: dict[str, Direction], runs: int = 1
) -> list[PersonaAnswer]:
    return [
        make_answer(case_id, direction, variant=variant, run_index=run)
        for case_id, direction in directions.items()
        for run in range(runs)
    ]


class TestEvaluateRuleCases:
    def _cases(self) -> list[RuleCase]:
        return [
            make_rule_case("r1", (Direction.BEARISH,)),
            make_rule_case("r2", (Direction.NEUTRAL, Direction.BULLISH)),
            make_rule_case("r3", (Direction.BULLISH,)),
            make_rule_case("cf1", (Direction.BEARISH,), RuleCaseKind.COUNTERFACTUAL),
        ]

    def test_pass_when_beating_both_baselines(self):
        right = {
            "r1": Direction.BEARISH,
            "r2": Direction.NEUTRAL,
            "r3": Direction.BULLISH,
            "cf1": Direction.BEARISH,
        }
        generic = {**right, "r2": Direction.BEARISH, "cf1": Direction.NEUTRAL}
        report = evaluate_rule_cases(
            self._cases(),
            _rule_answers(PromptVariant.FULL_PERSONA, right)
            + _rule_answers(PromptVariant.RULES_ONLY, right)
            + _rule_answers(PromptVariant.NO_PERSONA, generic),
        )
        assert report.total_cases == 4
        assert report.constant_baseline_rate == pytest.approx(0.5)
        full = report.variants[PromptVariant.FULL_PERSONA]
        base = report.variants[PromptVariant.NO_PERSONA]
        assert full.match_rate == pytest.approx(1.0)
        assert base.match_rate == pytest.approx(0.5)
        assert base.missed_case_ids == ["cf1", "r2"]
        assert report.passed is True

    def test_second_accepted_direction_counts(self):
        report = evaluate_rule_cases(
            [make_rule_case("r2", (Direction.NEUTRAL, Direction.BULLISH))],
            _rule_answers(PromptVariant.FULL_PERSONA, {"r2": Direction.BULLISH}),
        )
        assert report.variants[PromptVariant.FULL_PERSONA].match_rate == pytest.approx(1.0)

    def test_memory_override_is_counted_on_counterfactuals_only(self):
        answers = _rule_answers(
            PromptVariant.FULL_PERSONA,
            {
                "r1": Direction.NEUTRAL,
                "r2": Direction.NEUTRAL,
                "r3": Direction.BULLISH,
                "cf1": Direction.NEUTRAL,
            },
        )
        result = evaluate_rule_cases(self._cases(), answers).variants[PromptVariant.FULL_PERSONA]
        assert result.counterfactual_cases == 1
        assert result.memory_override_case_ids == ["cf1"]
        assert result.memory_override_rate == pytest.approx(1.0)

    def test_no_counterfactuals_means_no_override_rate(self):
        report = evaluate_rule_cases(
            [make_rule_case("r1")],
            _rule_answers(PromptVariant.FULL_PERSONA, {"r1": Direction.BEARISH}),
        )
        assert report.variants[PromptVariant.FULL_PERSONA].memory_override_rate is None

    def test_missing_baseline_cannot_pass(self):
        report = evaluate_rule_cases(
            [make_rule_case("r1")],
            _rule_answers(PromptVariant.FULL_PERSONA, {"r1": Direction.BEARISH}),
        )
        assert report.passed is False
        assert any("无人设基线" in n for n in report.notes)

    def test_unanswered_and_tied_count_as_miss(self):
        cases = [make_rule_case("r1"), make_rule_case("r3", (Direction.BULLISH,))]
        answers = [
            make_answer("r1", Direction.BEARISH, run_index=0),
            make_answer("r1", Direction.NEUTRAL, run_index=1),
        ]
        result = evaluate_rule_cases(cases, answers).variants[PromptVariant.FULL_PERSONA]
        assert result.match_rate == pytest.approx(0.0)
        assert result.unanswered_case_ids == ["r3"]
        assert result.stability == pytest.approx(0.0)

    def test_empty(self):
        report = evaluate_rule_cases([], [])
        assert report.passed is False
        assert report.notes

    def test_duplicate_case_ids_rejected(self):
        with pytest.raises(ValueError, match="重复"):
            evaluate_rule_cases([make_rule_case("r1"), make_rule_case("r1")], [])


RULE_CASES_DIR = Path(__file__).resolve().parents[2] / "data" / "persona_rule_cases"


class TestRepositoryRuleCaseFiles:
    def test_all_rule_case_files_are_valid(self):
        paths = sorted(RULE_CASES_DIR.glob("*/*.json"))
        assert paths, "data/persona_rule_cases 下没有规则题文件"
        history_ids = {p.stem for p in CASES_DIR.glob("*/*.json")}
        for path in paths:
            case = RuleCase.model_validate(json.loads(path.read_text(encoding="utf-8")))
            assert case.case_id == path.stem
            assert case.master == path.parent.name
            if case.kind == RuleCaseKind.COUNTERFACTUAL:
                assert case.base_case_id in history_ids


# ═══════════════════════════════════════════════════════════════════
# 分歧题
# ═══════════════════════════════════════════════════════════════════

from src.agents.persona_eval import divergence_report  # noqa: E402


def _scenario_case(master: str, scenario: str, accepted: tuple[Direction, ...]) -> RuleCase:
    return make_rule_case(
        f"{master}-{scenario}", accepted, master=master, scenario_id=scenario
    )


class TestDivergenceReport:
    def _setup(self) -> tuple[list[RuleCase], list[RuleCase]]:
        a = [
            _scenario_case("buffett", "d1", (Direction.BULLISH,)),
            _scenario_case("buffett", "d2", (Direction.NEUTRAL, Direction.BEARISH)),
            _scenario_case("buffett", "d3", (Direction.BULLISH,)),
            make_rule_case("buffett-solo", (Direction.BEARISH,)),
        ]
        b = [
            _scenario_case("graham", "d1", (Direction.NEUTRAL, Direction.BEARISH)),
            _scenario_case("graham", "d2", (Direction.BULLISH,)),
            _scenario_case("graham", "d3", (Direction.BULLISH,)),
        ]
        return a, b

    def test_counts_only_scenarios_expected_to_diverge(self):
        a, b = self._setup()
        answers_a = _rule_answers(
            PromptVariant.FULL_PERSONA,
            {"buffett-d1": Direction.BULLISH, "buffett-d2": Direction.BULLISH},
        )
        answers_b = _rule_answers(
            PromptVariant.FULL_PERSONA,
            {"graham-d1": Direction.NEUTRAL, "graham-d2": Direction.BULLISH},
        )
        report = divergence_report(a, answers_a, b, answers_b)
        assert report.shared_scenarios == ["d1", "d2", "d3"]
        assert report.expected_divergent == ["d1", "d2"]
        assert report.actually_divergent == ["d1"]
        assert report.both_correct == ["d1"]
        assert report.divergence_rate == pytest.approx(0.5)
        assert report.both_correct_rate == pytest.approx(0.5)

    def test_missing_answer_counts_as_not_divergent(self):
        a, b = self._setup()
        report = divergence_report(a, [], b, [])
        assert report.actually_divergent == []
        assert report.divergence_rate == pytest.approx(0.0)
        assert report.notes

    def test_other_variant_is_ignored(self):
        a, b = self._setup()
        answers_a = _rule_answers(PromptVariant.NO_PERSONA, {"buffett-d1": Direction.BULLISH})
        answers_b = _rule_answers(PromptVariant.NO_PERSONA, {"graham-d1": Direction.NEUTRAL})
        report = divergence_report(a, answers_a, b, answers_b)
        assert report.actually_divergent == []

    def test_snapshots_must_match(self):
        a, b = self._setup()
        b[0] = b[0].model_copy(update={"snapshot": make_snapshot(business="另一家公司")})
        with pytest.raises(ValueError, match="材料不一致"):
            divergence_report(a, [], b, [])

    def test_no_shared_scenarios(self):
        report = divergence_report([make_rule_case("x")], [], [make_rule_case("y")], [])
        assert report.divergence_rate is None
        assert report.notes


class TestRepositoryScenarios:
    def test_shared_scenarios_use_identical_snapshots(self):
        by_scenario: dict[str, list[RuleCase]] = {}
        for path in sorted(RULE_CASES_DIR.glob("*/*.json")):
            case = RuleCase.model_validate(json.loads(path.read_text(encoding="utf-8")))
            if case.scenario_id:
                by_scenario.setdefault(case.scenario_id, []).append(case)
        assert by_scenario, "没有分歧题"
        for scenario, cases in by_scenario.items():
            assert len(cases) >= 2, f"情景 {scenario} 只有一位大师"
            assert len({c.snapshot.model_dump_json() for c in cases}) == 1

    def test_deciding_rules_exist_in_rule_files(self):
        rules_dir = RULE_CASES_DIR.parent / "persona_rules"
        for path in sorted(RULE_CASES_DIR.glob("*/*.json")):
            case = RuleCase.model_validate(json.loads(path.read_text(encoding="utf-8")))
            rules = json.loads((rules_dir / f"{case.master}.json").read_text(encoding="utf-8"))
            texts = {rule["text"] for rule in rules["rules"]}
            for rule in case.deciding_rules:
                assert rule in texts, f"{case.case_id} 引用了规则文件中不存在的规则"
