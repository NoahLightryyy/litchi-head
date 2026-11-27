"""分项打分与大师权重（AP-002）

模型只做一件事：读材料，给七个维度各打一个带刻度的分值，并回答若干事实核对题。
每位大师看重什么写成一组权重，一票否决写成硬规则，由本模块的代码汇总成方向与强度。

    材料 ──模型──▶ 分项分值 + 事实核对 ──代码（权重、硬规则）──▶ 各位大师的方向

设计文档 AP-002 保存在单独的资料仓库（本地位于 docs/03-modules/09-agent-persona/specs/）。

本模块不调用 LLM。刻度、事实核对题、权重在 data/dimension_scoring/ 下，均为草稿值。
汇总结果目前只用于评测，没有进入线上辩论。
"""

from __future__ import annotations

import json
from collections.abc import Mapping, Sequence
from enum import StrEnum
from pathlib import Path

from pydantic import BaseModel, ConfigDict, Field, create_model, model_validator

from src.agents.persona_eval import Direction, MarketSnapshot

MIN_VALUE = -2
MAX_VALUE = 2
MAX_WEIGHT = 3


class Dimension(StrEnum):
    QUALITY = "quality"
    VALUATION = "valuation"
    GROWTH = "growth"
    FINANCIAL_STRENGTH = "financial_strength"
    MANAGEMENT = "management"
    MACRO_LIQUIDITY = "macro_liquidity"
    SENTIMENT_TREND = "sentiment_trend"


class FactAnswer(StrEnum):
    YES = "yes"
    NO = "no"
    UNKNOWN = "unknown"


class HardRuleEffect(StrEnum):
    AT_MOST_NEUTRAL = "at_most_neutral"  # 方向不得为看涨
    FORCE_BEARISH = "force_bearish"  # 方向为看跌


class VerdictDirection(StrEnum):
    """汇总后的方向。比 Direction 多一个"资料不足"。"""

    BULLISH = "Bullish"
    NEUTRAL = "Neutral"
    BEARISH = "Bearish"
    INSUFFICIENT = "Insufficient"

    def as_direction(self) -> Direction | None:
        return None if self is VerdictDirection.INSUFFICIENT else Direction(self.value)


# ──────────────────────────────────────────────
# 配置：刻度、事实核对题、权重
# ──────────────────────────────────────────────


class DimensionScale(BaseModel):
    id: Dimension
    name: str = Field(min_length=1)
    question: str = Field(min_length=1)
    scale: dict[int, str]

    model_config = ConfigDict(frozen=True)

    @model_validator(mode="after")
    def _five_levels(self) -> DimensionScale:
        if set(self.scale) != set(range(MIN_VALUE, MAX_VALUE + 1)):
            msg = f"维度 {self.id.value} 的刻度必须恰好包含 -2 到 +2 五档"
            raise ValueError(msg)
        if any(not text.strip() for text in self.scale.values()):
            msg = f"维度 {self.id.value} 的刻度存在空白描述"
            raise ValueError(msg)
        return self


class Scales(BaseModel):
    version: str
    note: str = ""
    dimensions: list[DimensionScale]

    model_config = ConfigDict(frozen=True)

    @model_validator(mode="after")
    def _all_dimensions_once(self) -> Scales:
        ids = [item.id for item in self.dimensions]
        if sorted(ids) != sorted(Dimension):
            msg = "刻度文件必须恰好覆盖全部七个维度各一次"
            raise ValueError(msg)
        return self


class FactQuestion(BaseModel):
    id: str = Field(min_length=1)
    question: str = Field(min_length=1)

    model_config = ConfigDict(frozen=True)


class FactQuestions(BaseModel):
    version: str
    facts: list[FactQuestion]

    model_config = ConfigDict(frozen=True)

    def ids(self) -> set[str]:
        return {fact.id for fact in self.facts}


class HardRule(BaseModel):
    """某个事实成立时，对这位大师的方向施加的限制"""

    fact_id: str = Field(min_length=1)
    effect: HardRuleEffect
    unless_fact: str | None = Field(default=None, description="该事实成立时本规则不生效")

    model_config = ConfigDict(frozen=True)


class MasterWeights(BaseModel):
    skill_id: str = Field(min_length=1)
    weights: dict[Dimension, int]
    hard_rules: list[HardRule] = Field(default_factory=list)
    bullish_requires: dict[Dimension, int] = Field(
        default_factory=dict,
        description="看涨的前提：这些维度的分值不得低于给定下限；分值未知视为未达到",
    )

    model_config = ConfigDict(frozen=True)

    @model_validator(mode="after")
    def _check(self) -> MasterWeights:
        if any(not MIN_VALUE <= value <= MAX_VALUE for value in self.bullish_requires.values()):
            msg = f"{self.skill_id} 的看涨前提必须在 {MIN_VALUE} 到 {MAX_VALUE} 之间"
            raise ValueError(msg)
        if set(self.weights) != set(Dimension):
            msg = f"{self.skill_id} 的权重必须覆盖全部七个维度"
            raise ValueError(msg)
        if any(not 0 <= value <= MAX_WEIGHT for value in self.weights.values()):
            msg = f"{self.skill_id} 的权重必须在 0 到 {MAX_WEIGHT} 之间"
            raise ValueError(msg)
        if sum(self.weights.values()) == 0:
            msg = f"{self.skill_id} 的权重不能全为 0"
            raise ValueError(msg)
        return self


class Thresholds(BaseModel):
    direction: float = Field(default=0.5, gt=0, le=MAX_VALUE, description="强度超过它才给出方向")
    min_coverage: float = Field(default=0.6, ge=0, le=1, description="覆盖度低于它判为资料不足")

    model_config = ConfigDict(frozen=True)


class WeightsFile(BaseModel):
    version: str
    note: str = ""
    thresholds: Thresholds = Field(default_factory=Thresholds)
    masters: list[MasterWeights]

    model_config = ConfigDict(frozen=True)

    def for_master(self, skill_id: str) -> MasterWeights | None:
        return next((m for m in self.masters if m.skill_id == skill_id), None)

    def referenced_fact_ids(self) -> set[str]:
        ids: set[str] = set()
        for master in self.masters:
            for rule in master.hard_rules:
                ids.add(rule.fact_id)
                if rule.unless_fact:
                    ids.add(rule.unless_fact)
        return ids


def load_scales(path: Path) -> Scales:
    return Scales.model_validate(json.loads(path.read_text(encoding="utf-8")))


def load_fact_questions(path: Path) -> FactQuestions:
    return FactQuestions.model_validate(json.loads(path.read_text(encoding="utf-8")))


def load_weights(path: Path) -> WeightsFile:
    return WeightsFile.model_validate(json.loads(path.read_text(encoding="utf-8")))


# ──────────────────────────────────────────────
# 模型的输出
# ──────────────────────────────────────────────


class DimensionScore(BaseModel):
    dimension: Dimension
    value: int | None = Field(default=None, ge=MIN_VALUE, le=MAX_VALUE, description="未知时为空")
    evidence: str = Field(default="", description="材料中的依据")

    model_config = ConfigDict(frozen=True)


class FactCheck(BaseModel):
    fact_id: str
    answer: FactAnswer = FactAnswer.UNKNOWN
    evidence: str = ""

    model_config = ConfigDict(frozen=True)


class ScoringOutput(BaseModel):
    """要求模型输出的结构

    两个字段都是必填。带默认值的字段在函数调用的 schema 里不是必填项，
    2026-11-26 首次验证时模型 42 次作答全部省略了 facts。
    """

    scores: list[DimensionScore] = Field(description="七个维度各一项")
    facts: list[FactCheck] = Field(description="每道事实核对题各一项，不得省略")


class ScoreAnswer(BaseModel):
    value: int | None = Field(
        ge=MIN_VALUE, le=MAX_VALUE, description="-2 到 +2；材料不足以判断时填 null"
    )
    evidence: str = Field(description="材料中的具体数字或事实；value 为 null 时写明缺什么")


class FactAnswerItem(BaseModel):
    answer: FactAnswer = Field(description="yes、no 或 unknown")
    evidence: str = Field(description="回答 yes 时必须写出依据；否则可简述")


SCORE_FIELD_PREFIX = "score_"
FACT_FIELD_PREFIX = "fact_"


def build_flat_output_model(facts: FactQuestions) -> type[BaseModel]:
    """生成给模型用的扁平输出结构：每个维度、每道事实题各是一个必填的顶层字段

    2026-11-26 的两次验证里，用"scores 列表 + facts 列表"的结构时，模型先是全部省略 facts，
    改成必填后仍有约三成作答漏掉整个 facts 字段。把每一项都提到顶层并标为必填，
    漏掉任何一项都会被结构校验拦下，而不是悄悄变成"无法判断"。
    """
    fields: dict[str, tuple[type, object]] = {}
    for dimension in Dimension:
        fields[f"{SCORE_FIELD_PREFIX}{dimension.value}"] = (ScoreAnswer, Field(...))
    for fact in facts.facts:
        fields[f"{FACT_FIELD_PREFIX}{fact.id}"] = (
            FactAnswerItem,
            Field(..., description=fact.question),
        )
    return create_model("FlatScoringOutput", **fields)  # type: ignore[call-overload]


def from_flat_output(raw: BaseModel) -> ScoringOutput:
    """把扁平输出还原成 ScoringOutput"""
    data = raw.model_dump()
    scores = [
        DimensionScore(dimension=dimension, **data[f"{SCORE_FIELD_PREFIX}{dimension.value}"])
        for dimension in Dimension
    ]
    facts = [
        FactCheck(fact_id=key[len(FACT_FIELD_PREFIX) :], **value)
        for key, value in data.items()
        if key.startswith(FACT_FIELD_PREFIX)
    ]
    return ScoringOutput(scores=scores, facts=facts)


class Scorecard(BaseModel):
    """清洗后的分项结果：每个维度恰好一项，每道事实题恰好一项"""

    scores: dict[Dimension, DimensionScore]
    facts: dict[str, FactCheck]
    notes: list[str] = Field(default_factory=list, description="清洗时作废或补全的内容")

    model_config = ConfigDict(frozen=True)

    def value(self, dimension: Dimension) -> int | None:
        return self.scores[dimension].value

    def fact(self, fact_id: str) -> FactAnswer:
        check = self.facts.get(fact_id)
        return check.answer if check else FactAnswer.UNKNOWN


def build_scorecard(output: ScoringOutput, fact_ids: Sequence[str]) -> Scorecard:
    """把模型输出整理成完整的记分卡

    - 没有依据的分值作废，记为未知。
    - 同一维度出现多次时只取第一次。
    - 模型漏掉的维度记为未知；漏掉或没有依据却回答"是"的事实题记为无法判断。
    每一处改动都写进 notes，不悄悄处理。
    """
    notes: list[str] = []
    scores: dict[Dimension, DimensionScore] = {}
    for score in output.scores:
        if score.dimension in scores:
            notes.append(f"维度 {score.dimension.value} 重复出现，只取第一次")
            continue
        if score.value is not None and not score.evidence.strip():
            notes.append(f"维度 {score.dimension.value} 的分值没有依据，已作废")
            score = DimensionScore(dimension=score.dimension)
        scores[score.dimension] = score
    for dimension in Dimension:
        if dimension not in scores:
            notes.append(f"维度 {dimension.value} 没有作答，记为未知")
            scores[dimension] = DimensionScore(dimension=dimension)

    facts: dict[str, FactCheck] = {}
    wanted = list(dict.fromkeys(fact_ids))
    for check in output.facts:
        if check.fact_id not in wanted or check.fact_id in facts:
            continue
        if check.answer == FactAnswer.YES and not check.evidence.strip():
            notes.append(f"事实题 {check.fact_id} 回答为是但没有依据，记为无法判断")
            check = FactCheck(fact_id=check.fact_id)
        facts[check.fact_id] = check
    for fact_id in wanted:
        if fact_id not in facts:
            notes.append(f"事实题 {fact_id} 没有作答，记为无法判断")
            facts[fact_id] = FactCheck(fact_id=fact_id)

    return Scorecard(scores=scores, facts=facts, notes=notes)


# ──────────────────────────────────────────────
# 汇总
# ──────────────────────────────────────────────


class Contribution(BaseModel):
    dimension: Dimension
    value: int
    weight: int
    contribution: float = Field(description="权重 × 分值 / 已知维度的权重和")


class FlipCondition(BaseModel):
    """某个维度变化一档就会改变方向"""

    dimension: Dimension
    from_value: int
    to_value: int
    new_direction: VerdictDirection


class MasterVerdict(BaseModel):
    skill_id: str
    direction: VerdictDirection
    strength: float | None = Field(description="加权平均，-2 到 +2；没有任何已知维度时为空")
    coverage: float = Field(description="已知维度的权重和 / 全部权重和")
    weighted_direction: VerdictDirection = Field(description="只按权重得出、未经硬规则限制的方向")
    triggered_rules: list[HardRule] = Field(default_factory=list)
    unmet_preconditions: list[Dimension] = Field(
        default_factory=list, description="本应看涨、但因这些维度没有达到看涨前提而降为中性"
    )
    contributions: list[Contribution] = Field(default_factory=list, description="按贡献从大到小")
    unknown_dimensions: list[Dimension] = Field(default_factory=list)
    flip_conditions: list[FlipCondition] = Field(default_factory=list)

    def top_supports(self, count: int = 2) -> list[Contribution]:
        return [c for c in self.contributions if c.contribution > 0][:count]

    def top_drag(self) -> Contribution | None:
        negatives = [c for c in self.contributions if c.contribution < 0]
        return min(negatives, key=lambda c: c.contribution) if negatives else None


def _weighted(
    values: Mapping[Dimension, int | None], weights: Mapping[Dimension, int]
) -> tuple[float | None, float]:
    known = {d: v for d, v in values.items() if v is not None and weights[d] > 0}
    total = sum(weights.values())
    known_weight = sum(weights[d] for d in known)
    coverage = known_weight / total
    if known_weight == 0:
        return None, coverage
    return sum(weights[d] * v for d, v in known.items()) / known_weight, coverage


def _direction_from(
    strength: float | None, coverage: float, thresholds: Thresholds
) -> VerdictDirection:
    if strength is None or coverage < thresholds.min_coverage:
        return VerdictDirection.INSUFFICIENT
    if strength >= thresholds.direction:
        return VerdictDirection.BULLISH
    if strength <= -thresholds.direction:
        return VerdictDirection.BEARISH
    return VerdictDirection.NEUTRAL


def _apply_rules(
    direction: VerdictDirection, rules: Sequence[HardRule], card: Scorecard
) -> tuple[VerdictDirection, list[HardRule]]:
    triggered = [
        rule
        for rule in rules
        if card.fact(rule.fact_id) == FactAnswer.YES
        and not (rule.unless_fact and card.fact(rule.unless_fact) == FactAnswer.YES)
    ]
    if any(rule.effect == HardRuleEffect.FORCE_BEARISH for rule in triggered):
        return VerdictDirection.BEARISH, triggered
    if triggered and direction == VerdictDirection.BULLISH:
        return VerdictDirection.NEUTRAL, triggered
    return direction, triggered


def _unmet_preconditions(
    values: Mapping[Dimension, int | None], master: MasterWeights
) -> list[Dimension]:
    return [
        dimension
        for dimension in Dimension
        if dimension in master.bullish_requires
        and ((value := values[dimension]) is None or value < master.bullish_requires[dimension])
    ]


def _decide(
    values: Mapping[Dimension, int | None],
    master: MasterWeights,
    card: Scorecard,
    limits: Thresholds,
) -> tuple[VerdictDirection, VerdictDirection, list[HardRule], list[Dimension]]:
    """返回（最终方向，只按权重的方向，触发的硬规则，挡住看涨的前提）"""
    strength, coverage = _weighted(values, master.weights)
    weighted_direction = _direction_from(strength, coverage, limits)
    direction, triggered = _apply_rules(weighted_direction, master.hard_rules, card)
    unmet: list[Dimension] = []
    if direction == VerdictDirection.BULLISH:
        unmet = _unmet_preconditions(values, master)
        if unmet:
            direction = VerdictDirection.NEUTRAL
    return direction, weighted_direction, triggered, unmet


def aggregate(
    card: Scorecard, master: MasterWeights, thresholds: Thresholds | None = None
) -> MasterVerdict:
    """按一位大师的权重和硬规则，把记分卡汇总成方向与强度

    强度 = Σ(权重 × 分值) / Σ(权重)，只统计已知且权重大于 0 的维度。
    覆盖度不足时判为资料不足；硬规则在此之后生效，强制看跌的规则不受覆盖度限制。
    最后检查看涨前提：方向为看涨、但有前提维度没有达到下限（或未知）时，降为中性。
    """
    limits = thresholds or Thresholds()
    values = {dimension: card.value(dimension) for dimension in Dimension}
    strength, coverage = _weighted(values, master.weights)
    direction, weighted_direction, triggered, unmet = _decide(values, master, card, limits)

    known_weight = sum(
        master.weights[d] for d, v in values.items() if v is not None and master.weights[d] > 0
    )
    contributions = sorted(
        (
            Contribution(
                dimension=d,
                value=v,
                weight=master.weights[d],
                contribution=master.weights[d] * v / known_weight,
            )
            for d, v in values.items()
            if v is not None and master.weights[d] > 0
        ),
        key=lambda c: c.contribution,
        reverse=True,
    )

    flips: list[FlipCondition] = []
    for dimension, value in values.items():
        if value is None or master.weights[dimension] == 0:
            continue
        for step in (-1, 1):
            changed = value + step
            if not MIN_VALUE <= changed <= MAX_VALUE:
                continue
            new_direction = _decide({**values, dimension: changed}, master, card, limits)[0]
            if new_direction != direction:
                flips.append(
                    FlipCondition(
                        dimension=dimension,
                        from_value=value,
                        to_value=changed,
                        new_direction=new_direction,
                    )
                )

    return MasterVerdict(
        skill_id=master.skill_id,
        direction=direction,
        strength=strength,
        coverage=coverage,
        weighted_direction=weighted_direction,
        triggered_rules=triggered,
        unmet_preconditions=unmet,
        contributions=contributions,
        unknown_dimensions=[d for d, v in values.items() if v is None],
        flip_conditions=flips,
    )


# ──────────────────────────────────────────────
# 提示词
# ──────────────────────────────────────────────

SCORING_SYSTEM_PROMPT = (
    "你是一名只负责核对事实的研究助理。你不给投资建议，不判断该买还是该卖。"
    "你的任务是对照给定的刻度，根据材料给每个维度选择最贴近的一档，并回答事实核对题。"
)


def build_scoring_prompt(
    snapshot: MarketSnapshot, scales: Scales, facts: FactQuestions
) -> tuple[str, str]:
    """返回 (系统提示词, 用户提示词)。提示词与任何一位大师无关。"""
    sections = [
        ("业务", snapshot.business),
        ("财务", snapshot.financials),
        ("估值", snapshot.valuation),
        ("宏观", snapshot.macro),
        ("近期事件", snapshot.events or "无"),
        ("持仓背景", snapshot.position_context or "未说明"),
    ]
    material = "\n\n".join(f"【{title}】\n{body}" for title, body in sections)

    scale_blocks: list[str] = []
    for item in scales.dimensions:
        levels = "\n".join(
            f"  {value:+d}：{item.scale[value]}" for value in range(MAX_VALUE, MIN_VALUE - 1, -1)
        )
        scale_blocks.append(f"{item.id.value}（{item.name}：{item.question}）\n{levels}")
    fact_lines = "\n".join(f"- {fact.id}：{fact.question}" for fact in facts.facts)

    user = (
        f"以下是一家公司的材料。\n\n{material}\n\n"
        "一、给七个维度打分。每个维度从 -2、-1、0、+1、+2 中选最贴近的一档；"
        "材料没有提供足以判断的信息时，value 留空表示未知，不要用 0 代替未知。"
        "每个分值必须在 evidence 中引用材料里的具体数字或事实。"
        "只描述这一维度本身，不要因为其他维度好或坏而调整。\n\n"
        + "\n\n".join(scale_blocks)
        + "\n\n二、回答事实核对题，每道题都要回答，不得省略。"
        "answer 填 yes、no 或 unknown；回答 yes 时必须在 evidence 中写出依据。\n\n" + fact_lines
    )
    return SCORING_SYSTEM_PROMPT, user
