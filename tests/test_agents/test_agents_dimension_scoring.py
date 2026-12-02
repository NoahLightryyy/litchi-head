"""AP-002 分项打分与大师权重：配置、清洗、汇总的单元测试（不调用 LLM）"""

from pathlib import Path

import pytest
from pydantic import ValidationError

from src.agents.dimension_scoring import (
    Dimension,
    DimensionScore,
    FactAnswer,
    FactCheck,
    HardRule,
    HardRuleEffect,
    MasterWeights,
    ScoringOutput,
    Thresholds,
    VerdictDirection,
    aggregate,
    build_scorecard,
    build_scoring_prompt,
    load_fact_questions,
    load_scales,
    load_weights,
)
from src.agents.persona_eval import MarketSnapshot

DATA_DIR = Path(__file__).resolve().parents[2] / "data" / "dimension_scoring"
D = Dimension


def weights(
    hard_rules: list[HardRule] | None = None,
    bullish_requires: dict[Dimension, int] | None = None,
    **values: int,
) -> MasterWeights:
    table = dict.fromkeys(Dimension, 0)
    table.update({Dimension(key): value for key, value in values.items()})
    return MasterWeights(
        skill_id="tester",
        weights=table,
        hard_rules=hard_rules or [],
        bullish_requires=bullish_requires or {},
    )


def card(facts: dict[str, FactAnswer] | None = None, **values: int | None):
    scores = [
        DimensionScore(dimension=Dimension(key), value=value, evidence="依据")
        for key, value in values.items()
    ]
    checks = [
        FactCheck(fact_id=fact_id, answer=answer, evidence="依据")
        for fact_id, answer in (facts or {}).items()
    ]
    return build_scorecard(ScoringOutput(scores=scores, facts=checks), list(facts or {}))


class TestConfigModels:
    def test_weights_must_cover_all_dimensions(self):
        with pytest.raises(ValidationError, match="全部七个维度"):
            MasterWeights(skill_id="x", weights={Dimension.QUALITY: 1})

    def test_weights_range(self):
        with pytest.raises(ValidationError, match="0 到 3"):
            weights(quality=4)

    def test_weights_cannot_all_be_zero(self):
        with pytest.raises(ValidationError, match="全为 0"):
            weights()

    def test_threshold_must_be_positive(self):
        with pytest.raises(ValidationError):
            Thresholds(direction=0)


class TestBuildScorecard:
    def test_score_without_evidence_is_voided(self):
        output = ScoringOutput(
            scores=[DimensionScore(dimension=D.QUALITY, value=2, evidence=" ")], facts=[]
        )
        result = build_scorecard(output, [])
        assert result.value(D.QUALITY) is None
        assert any("没有依据" in note for note in result.notes)

    def test_both_output_fields_are_required_in_schema(self):
        """带默认值的字段不是必填项，模型会整段省略"""
        assert set(ScoringOutput.model_json_schema()["required"]) == {"scores", "facts"}
        with pytest.raises(ValidationError):
            ScoringOutput.model_validate({"scores": []})

    def test_missing_dimension_becomes_unknown_and_is_noted(self):
        result = build_scorecard(ScoringOutput(scores=[], facts=[]), [])
        assert all(result.value(dimension) is None for dimension in Dimension)
        assert len([n for n in result.notes if "没有作答" in n]) == len(Dimension)

    def test_duplicate_dimension_keeps_first(self):
        output = ScoringOutput(
            scores=[
                DimensionScore(dimension=D.GROWTH, value=1, evidence="a"),
                DimensionScore(dimension=D.GROWTH, value=-2, evidence="b"),
            ],
            facts=[],
        )
        assert build_scorecard(output, []).value(D.GROWTH) == 1

    def test_yes_without_evidence_becomes_unknown(self):
        output = ScoringOutput(scores=[], facts=[FactCheck(fact_id="f1", answer=FactAnswer.YES)])
        result = build_scorecard(output, ["f1"])
        assert result.fact("f1") == FactAnswer.UNKNOWN

    def test_unasked_fact_is_dropped_and_missing_fact_is_unknown(self):
        output = ScoringOutput(
            scores=[], facts=[FactCheck(fact_id="other", answer=FactAnswer.YES, evidence="x")]
        )
        result = build_scorecard(output, ["f1"])
        assert "other" not in result.facts
        assert result.fact("f1") == FactAnswer.UNKNOWN

    def test_value_range_enforced(self):
        with pytest.raises(ValidationError):
            DimensionScore(dimension=D.QUALITY, value=3, evidence="x")


class TestAggregate:
    def test_weighted_mean_and_direction(self):
        verdict = aggregate(card(quality=2, valuation=-1), weights(quality=3, valuation=1))
        assert verdict.strength == pytest.approx((6 - 1) / 4)
        assert verdict.coverage == pytest.approx(1.0)
        assert verdict.direction == VerdictDirection.BULLISH

    def test_same_card_different_weights_diverge(self):
        """AP-002 的核心：同一份分项，权重不同，方向不同"""
        scores = card(quality=2, valuation=-2, financial_strength=1)
        quality_first = aggregate(scores, weights(quality=3, valuation=1, financial_strength=1))
        value_first = aggregate(scores, weights(quality=0, valuation=3, financial_strength=1))
        assert quality_first.direction == VerdictDirection.BULLISH
        assert value_first.direction == VerdictDirection.BEARISH

    def test_neutral_between_thresholds(self):
        verdict = aggregate(card(quality=1, valuation=-1), weights(quality=1, valuation=1))
        assert verdict.strength == pytest.approx(0.0)
        assert verdict.direction == VerdictDirection.NEUTRAL

    def test_threshold_is_inclusive(self):
        verdict = aggregate(card(quality=1, valuation=0), weights(quality=1, valuation=1))
        assert verdict.strength == pytest.approx(0.5)
        assert verdict.direction == VerdictDirection.BULLISH

    def test_unknown_is_excluded_not_treated_as_zero(self):
        verdict = aggregate(card(quality=2, valuation=None), weights(quality=1, valuation=1))
        assert verdict.strength == pytest.approx(2.0)
        assert verdict.coverage == pytest.approx(0.5)
        assert verdict.unknown_dimensions.count(D.VALUATION) == 1

    def test_low_coverage_is_insufficient(self):
        verdict = aggregate(card(quality=2, valuation=None), weights(quality=1, valuation=1))
        assert verdict.direction == VerdictDirection.INSUFFICIENT

    def test_zero_weight_dimension_does_not_count_for_coverage(self):
        verdict = aggregate(card(quality=2), weights(quality=1))
        assert verdict.coverage == pytest.approx(1.0)
        assert verdict.direction == VerdictDirection.BULLISH

    def test_nothing_known(self):
        verdict = aggregate(card(), weights(quality=1))
        assert verdict.strength is None
        assert verdict.direction == VerdictDirection.INSUFFICIENT

    def test_contributions_sorted_and_helpers(self):
        verdict = aggregate(
            card(quality=2, valuation=-2, growth=1), weights(quality=3, valuation=1, growth=1)
        )
        assert [c.dimension for c in verdict.contributions] == [D.QUALITY, D.GROWTH, D.VALUATION]
        assert [c.dimension for c in verdict.top_supports()] == [D.QUALITY, D.GROWTH]
        drag = verdict.top_drag()
        assert drag is not None and drag.dimension == D.VALUATION


class TestHardRules:
    CAP = HardRule(fact_id="too_hard", effect=HardRuleEffect.AT_MOST_NEUTRAL)
    SELL = HardRule(fact_id="trust_broken", effect=HardRuleEffect.FORCE_BEARISH)

    def test_cap_turns_bullish_into_neutral(self):
        verdict = aggregate(
            card({"too_hard": FactAnswer.YES}, quality=2), weights([self.CAP], quality=1)
        )
        assert verdict.weighted_direction == VerdictDirection.BULLISH
        assert verdict.direction == VerdictDirection.NEUTRAL
        assert verdict.triggered_rules == [self.CAP]

    def test_cap_does_not_touch_bearish(self):
        verdict = aggregate(
            card({"too_hard": FactAnswer.YES}, quality=-2), weights([self.CAP], quality=1)
        )
        assert verdict.direction == VerdictDirection.BEARISH

    def test_unknown_or_no_does_not_trigger(self):
        for answer in (FactAnswer.NO, FactAnswer.UNKNOWN):
            verdict = aggregate(
                card({"too_hard": answer}, quality=2), weights([self.CAP], quality=1)
            )
            assert verdict.direction == VerdictDirection.BULLISH
            assert verdict.triggered_rules == []

    def test_force_bearish_overrides_everything(self):
        verdict = aggregate(
            card({"trust_broken": FactAnswer.YES}, quality=2), weights([self.SELL], quality=1)
        )
        assert verdict.direction == VerdictDirection.BEARISH

    def test_force_bearish_applies_even_when_insufficient(self):
        verdict = aggregate(card({"trust_broken": FactAnswer.YES}), weights([self.SELL], quality=1))
        assert verdict.weighted_direction == VerdictDirection.INSUFFICIENT
        assert verdict.direction == VerdictDirection.BEARISH

    def test_unless_fact_disables_rule(self):
        rule = HardRule(
            fact_id="above_limits", effect=HardRuleEffect.AT_MOST_NEUTRAL, unless_fact="net_net"
        )
        facts = {"above_limits": FactAnswer.YES, "net_net": FactAnswer.YES}
        verdict = aggregate(card(facts, valuation=2), weights([rule], valuation=1))
        assert verdict.direction == VerdictDirection.BULLISH
        assert verdict.triggered_rules == []


class TestBullishPreconditions:
    """看涨的前提：某个维度达不到下限时，再便宜也不看涨"""

    REQUIRES = {D.QUALITY: 1}

    def test_cheap_but_poor_business_is_not_bullish(self):
        verdict = aggregate(
            card(quality=-1, valuation=2),
            weights(bullish_requires=self.REQUIRES, quality=1, valuation=3),
        )
        assert verdict.weighted_direction == VerdictDirection.BULLISH
        assert verdict.direction == VerdictDirection.NEUTRAL
        assert verdict.unmet_preconditions == [D.QUALITY]

    def test_met_precondition_changes_nothing(self):
        verdict = aggregate(
            card(quality=1, valuation=2),
            weights(bullish_requires=self.REQUIRES, quality=1, valuation=3),
        )
        assert verdict.direction == VerdictDirection.BULLISH
        assert verdict.unmet_preconditions == []

    def test_unknown_dimension_does_not_satisfy_precondition(self):
        verdict = aggregate(
            card(quality=None, valuation=2),
            weights(bullish_requires=self.REQUIRES, quality=1, valuation=3),
        )
        assert verdict.weighted_direction == VerdictDirection.BULLISH
        assert verdict.direction == VerdictDirection.NEUTRAL
        assert verdict.unmet_preconditions == [D.QUALITY]

    def test_precondition_never_touches_other_directions(self):
        bearish = aggregate(
            card(quality=-2, valuation=-2),
            weights(bullish_requires=self.REQUIRES, quality=1, valuation=1),
        )
        assert bearish.direction == VerdictDirection.BEARISH
        assert bearish.unmet_preconditions == []

    def test_flip_reports_reaching_the_precondition(self):
        verdict = aggregate(
            card(quality=0, valuation=2),
            weights(bullish_requires=self.REQUIRES, quality=1, valuation=3),
        )
        assert verdict.direction == VerdictDirection.NEUTRAL
        flips = {(f.dimension, f.to_value): f.new_direction for f in verdict.flip_conditions}
        assert flips[(D.QUALITY, 1)] == VerdictDirection.BULLISH

    def test_precondition_range_is_checked(self):
        with pytest.raises(ValidationError):
            weights(bullish_requires={D.QUALITY: 3}, quality=1)

    def test_repository_weights_apply_it_to_buffett_and_munger_only(self):
        masters = {m.skill_id: m for m in load_weights(DATA_DIR / "weights.json").masters}
        assert masters["buffett"].bullish_requires == {D.QUALITY: 1}
        assert masters["munger"].bullish_requires == {D.QUALITY: 1}
        others = [m for sid, m in masters.items() if sid not in {"buffett", "munger"}]
        assert all(not m.bullish_requires for m in others)


class TestFlipConditions:
    def test_reports_single_step_changes_that_flip_direction(self):
        verdict = aggregate(card(quality=1, valuation=0), weights(quality=1, valuation=1))
        assert verdict.direction == VerdictDirection.BULLISH
        flips = {(f.dimension, f.to_value): f.new_direction for f in verdict.flip_conditions}
        assert flips[(D.QUALITY, 0)] == VerdictDirection.NEUTRAL
        assert flips[(D.VALUATION, -1)] == VerdictDirection.NEUTRAL
        assert (D.QUALITY, 2) not in flips

    def test_no_flip_beyond_scale(self):
        verdict = aggregate(card(quality=2), weights(quality=1))
        assert all(-2 <= flip.to_value <= 2 for flip in verdict.flip_conditions)

    def test_flips_respect_hard_rules(self):
        rule = HardRule(fact_id="too_hard", effect=HardRuleEffect.AT_MOST_NEUTRAL)
        verdict = aggregate(
            card({"too_hard": FactAnswer.YES}, quality=0), weights([rule], quality=1)
        )
        assert verdict.direction == VerdictDirection.NEUTRAL
        assert all(f.new_direction != VerdictDirection.BULLISH for f in verdict.flip_conditions)


class TestPrompt:
    def _snapshot(self) -> MarketSnapshot:
        return MarketSnapshot(
            business="一家企业服务公司",
            financials="营收增长",
            valuation="市盈率 14 倍",
            macro="平稳",
        )

    def test_prompt_contains_material_scales_and_facts(self):
        scales = load_scales(DATA_DIR / "scales.json")
        facts = load_fact_questions(DATA_DIR / "facts.json")
        system, user = build_scoring_prompt(self._snapshot(), scales, facts)
        assert "不给投资建议" in system
        assert "市盈率 14 倍" in user
        for dimension in Dimension:
            assert dimension.value in user
        for fact in facts.facts:
            assert fact.id in user
        assert "不要用 0 代替未知" in user

    def test_prompt_names_no_master(self):
        scales = load_scales(DATA_DIR / "scales.json")
        facts = load_fact_questions(DATA_DIR / "facts.json")
        text = "".join(build_scoring_prompt(self._snapshot(), scales, facts))
        for name in ("巴菲特", "格雷厄姆", "芒格", "林奇", "达利欧", "德鲁肯米勒", "索罗斯"):
            assert name not in text


class TestRepositoryFiles:
    def test_files_load_and_are_consistent(self):
        scales = load_scales(DATA_DIR / "scales.json")
        facts = load_fact_questions(DATA_DIR / "facts.json")
        weight_file = load_weights(DATA_DIR / "weights.json")
        assert len(scales.dimensions) == len(Dimension)
        assert weight_file.referenced_fact_ids() <= facts.ids()
        assert facts.ids() <= weight_file.referenced_fact_ids(), "有事实题没有被任何硬规则使用"

    def test_every_master_with_rules_has_weights(self):
        weight_file = load_weights(DATA_DIR / "weights.json")
        rules_dir = DATA_DIR.parent / "persona_rules"
        for path in rules_dir.glob("*.json"):
            assert weight_file.for_master(path.stem) is not None, f"{path.stem} 没有权重"


class TestFlatOutput:
    def _facts(self):
        return load_fact_questions(DATA_DIR / "facts.json")

    def test_every_dimension_and_fact_is_a_required_top_level_field(self):
        from src.agents.dimension_scoring import build_flat_output_model

        facts = self._facts()
        schema = build_flat_output_model(facts).model_json_schema()
        expected = {f"score_{d.value}" for d in Dimension} | {f"fact_{f.id}" for f in facts.facts}
        assert set(schema["required"]) == expected
        assert set(schema["properties"]) == expected

    def test_missing_fact_is_rejected_by_the_schema(self):
        from src.agents.dimension_scoring import build_flat_output_model

        model = build_flat_output_model(self._facts())
        payload = {f"score_{d.value}": {"value": 0, "evidence": "x"} for d in Dimension}
        with pytest.raises(ValidationError):
            model.model_validate(payload)

    def test_round_trip_to_scorecard(self):
        from src.agents.dimension_scoring import build_flat_output_model, from_flat_output

        facts = self._facts()
        model = build_flat_output_model(facts)
        payload: dict[str, object] = {
            f"score_{d.value}": {"value": 1, "evidence": "依据"} for d in Dimension
        }
        payload["score_valuation"] = {"value": None, "evidence": "材料没有估值数据"}
        for fact in facts.facts:
            payload[f"fact_{fact.id}"] = {"answer": "no", "evidence": ""}
        payload["fact_too_hard"] = {"answer": "yes", "evidence": "行业第一名十年换了三次"}
        result = build_scorecard(
            from_flat_output(model.model_validate(payload)), [f.id for f in facts.facts]
        )
        assert result.value(D.QUALITY) == 1
        assert result.value(D.VALUATION) is None
        assert result.fact("too_hard") == FactAnswer.YES
        assert result.fact("bad_incentives") == FactAnswer.NO
        assert result.notes == []
