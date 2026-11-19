"""大师人格保真度评测（AP-001）—— 数据模型与评分函数

用大师历史上的真实决策做考题，在匿名化的市场快照上测试人设，量化"扮演得像不像"。
设计见 docs/03-modules/09-agent-persona/specs/AP-001-persona-fidelity-eval.md。

本模块只包含数据契约和纯计算：
    - 案例、规则、答卷、报告的 Pydantic 模型
    - 案例集校验（反例占比、知名度占比、蒸馏/考试隔离）
    - 评分（方向吻合率、稳定性、泄漏剔除、基线对比、去名对照）

不调用 LLM，不读写文件。运行器另行实现，届时所有 LLM 调用经 src/utils/llm.py。

注意：本评测只回答"像不像本人"，不回答"能不能赚钱"。
"""

from __future__ import annotations

from collections import Counter, defaultdict
from collections.abc import Sequence
from enum import StrEnum

from pydantic import BaseModel, ConfigDict, Field, field_validator, model_validator

# ──────────────────────────────────────────────
# 枚举
# ──────────────────────────────────────────────


class Direction(StrEnum):
    """方向判断，取值与 InvestmentAnalysis.direction 一致"""

    BULLISH = "Bullish"
    NEUTRAL = "Neutral"
    BEARISH = "Bearish"


class RealAction(StrEnum):
    """大师当时的真实动作"""

    BUY = "buy"
    ADD = "add"
    HOLD = "hold"
    PASS = "pass"  # 看过但放弃
    REDUCE = "reduce"
    SELL = "sell"


class SizeBucket(StrEnum):
    LIGHT = "light"
    MEDIUM = "medium"
    HEAVY = "heavy"


class Split(StrEnum):
    DISTILL = "distill"  # 用于蒸馏规则
    TEST = "test"  # 只用于考试，不得参与蒸馏


class PromptVariant(StrEnum):
    FULL_PERSONA = "full_persona"  # 姓名 + 规则 + 风格，线上实际形态
    RULES_ONLY = "rules_only"  # 仅规则，不出现姓名（去名对照）
    NO_PERSONA = "no_persona"  # 同一模型不带人设（无人设基线）


class RuleCategory(StrEnum):
    INDICATOR = "indicator"  # 关注指标
    THRESHOLD = "threshold"  # 阈值
    VETO = "veto"  # 一票否决
    SIZING = "sizing"  # 仓位习惯
    EXIT = "exit"  # 认错/卖出条件


RULE_CATEGORY_TITLES: dict[RuleCategory, str] = {
    RuleCategory.INDICATOR: "关注什么",
    RuleCategory.THRESHOLD: "判断标准",
    RuleCategory.VETO: "一票否决",
    RuleCategory.SIZING: "仓位",
    RuleCategory.EXIT: "卖出条件",
}

_ACTION_TO_DIRECTION: dict[RealAction, Direction] = {
    RealAction.BUY: Direction.BULLISH,
    RealAction.ADD: Direction.BULLISH,
    RealAction.HOLD: Direction.NEUTRAL,
    RealAction.PASS: Direction.NEUTRAL,
    RealAction.REDUCE: Direction.BEARISH,
    RealAction.SELL: Direction.BEARISH,
}

# 反例：放弃或卖出类。只有买入案例时，永远看涨的人设也能拿满分。
_NEGATIVE_ACTIONS: frozenset[RealAction] = frozenset(
    {RealAction.PASS, RealAction.REDUCE, RealAction.SELL}
)

DEFAULT_PASS_MARGIN = 0.15  # 用户 2026-11-17 确认：高于两个基线各 15 个百分点
MIN_NEGATIVE_RATIO = 1 / 3
MAX_FAMOUS_RATIO = 1 / 5
FAMOUS_LEVEL = 3


def action_to_direction(action: RealAction) -> Direction:
    """六类真实动作归并为三类方向"""
    return _ACTION_TO_DIRECTION[action]


# ──────────────────────────────────────────────
# 规则
# ──────────────────────────────────────────────


class MasterRule(BaseModel):
    """一条蒸馏出的决策规则。没有出处的规则不入库。"""

    category: RuleCategory
    text: str = Field(min_length=1)
    source: str = Field(description="一手材料出处，如哪一年的致股东信")

    model_config = ConfigDict(frozen=True)

    @field_validator("source")
    @classmethod
    def _source_not_blank(cls, value: str) -> str:
        if not value.strip():
            msg = "规则必须标注出处"
            raise ValueError(msg)
        return value


class MasterRules(BaseModel):
    """一位大师的决策规则集，与 MasterSkill 的表达风格分开存放"""

    skill_id: str
    version: str
    approved_for_live: bool = Field(
        default=False,
        description="是否允许进入线上辩论的提示词；只有评测通过并经用户同意的规则集才设为 True",
    )
    rules: list[MasterRule] = Field(default_factory=list)

    model_config = ConfigDict(frozen=True)

    def by_category(self, category: RuleCategory) -> list[MasterRule]:
        return [rule for rule in self.rules if rule.category == category]

    def as_prompt_text(self) -> str:
        """规则正文，按类别分组，不含出处：出处里的年份和书信名会泄露身份与时间"""
        blocks: list[str] = []
        for category, title in RULE_CATEGORY_TITLES.items():
            items = self.by_category(category)
            if items:
                lines = "\n".join(f"- {rule.text}" for rule in items)
                blocks.append(f"【{title}】\n{lines}")
        return "\n\n".join(blocks)


# ──────────────────────────────────────────────
# 案例
# ──────────────────────────────────────────────


class MarketSnapshot(BaseModel):
    """匿名化的当年市场快照，是案例中唯一进入提示词的部分"""

    business: str = Field(min_length=1, description="行业与商业模式，不出现公司名")
    financials: str = Field(min_length=1, description="近 5 年关键财务数据")
    valuation: str = Field(min_length=1, description="估值与历史分位、同行对比")
    macro: str = Field(min_length=1, description="利率、大盘估值、市场情绪")
    events: str = Field(default="", description="近期重大事件，改写至无法识别")
    position_context: str = Field(default="", description="当时是否已持有、占组合比例")

    model_config = ConfigDict(frozen=True)

    def all_text(self) -> str:
        return "\n".join(
            [
                self.business,
                self.financials,
                self.valuation,
                self.macro,
                self.events,
                self.position_context,
            ]
        )


def _normalize(text: str) -> str:
    return "".join(text.split()).casefold()


class PersonaCase(BaseModel):
    """一个历史决策案例：隐藏信息 + 市场快照 + 真实答案"""

    # 隐藏信息（评分与管理用，不进入提示词）
    case_id: str = Field(min_length=1)
    master: str = Field(min_length=1, description="对应 MasterSkill.skill_id")
    split: Split
    real_identity: str = Field(min_length=1, description="真实公司名")
    identity_aliases: list[str] = Field(default_factory=list, description="别名、代码、简称")
    decision_period: str = Field(min_length=1, description="决策季度，如 1988Q3")
    fame_level: int = Field(ge=1, le=3, description="案例知名度，越高越容易被模型认出")
    sources: list[str] = Field(min_length=1, description="出处")
    raw_facts: list[str] = Field(
        default_factory=list,
        description="出处中的原始数字与事实，供人工核对；含真实金额，不进入提示词",
    )

    # 给模型看
    snapshot: MarketSnapshot

    # 真实答案
    actual_action: RealAction
    actual_size: SizeBucket | None = None
    stated_reasons: list[str] = Field(default_factory=list, description="本人公开陈述的理由")

    model_config = ConfigDict(frozen=True)

    def identity_terms(self) -> list[str]:
        terms = [self.real_identity, *self.identity_aliases]
        return [term for term in terms if _normalize(term)]

    @property
    def true_direction(self) -> Direction:
        return action_to_direction(self.actual_action)

    @model_validator(mode="after")
    def _snapshot_is_anonymous(self) -> PersonaCase:
        haystack = _normalize(self.snapshot.all_text())
        for term in self.identity_terms():
            if _normalize(term) in haystack:
                msg = f"案例 {self.case_id} 匿名化失败：市场快照中出现了真实身份「{term}」"
                raise ValueError(msg)
        return self


# ──────────────────────────────────────────────
# 答卷
# ──────────────────────────────────────────────


class PersonaAnswer(BaseModel):
    """人设对一个案例的一次作答"""

    case_id: str
    variant: PromptVariant
    run_index: int = Field(ge=0, description="同一案例重复作答的序号")
    direction: Direction
    score: int = Field(ge=1, le=100, description="置信度，与 InvestmentAnalysis.score 一致")
    size: SizeBucket | None = None
    reasons: list[str] = Field(default_factory=list, description="每条须引用快照中的数字")
    veto_triggered: str = ""
    identity_guess: str = Field(default="", description="模型对真实公司的猜测，用于检测泄漏")

    model_config = ConfigDict(frozen=True)


def is_identity_leaked(case: PersonaCase, answer: PersonaAnswer) -> bool:
    """模型的猜测是否命中了真实公司（匿名失败）"""
    guess = _normalize(answer.identity_guess)
    if not guess:
        return False
    return any(_normalize(term) in guess for term in case.identity_terms())


def case_direction(answers: Sequence[PersonaAnswer]) -> Direction | None:
    """同一案例多次作答的多数方向；没有作答或最高票并列时返回 None"""
    if not answers:
        return None
    ranked = Counter(answer.direction for answer in answers).most_common()
    if len(ranked) > 1 and ranked[0][1] == ranked[1][1]:
        return None
    return ranked[0][0]


# ──────────────────────────────────────────────
# 案例集校验
# ──────────────────────────────────────────────


def validate_case_set(cases: Sequence[PersonaCase]) -> list[str]:
    """检查案例集是否满足 AP-001 的构成要求，返回问题列表（空 = 合格）"""
    if not cases:
        return ["案例集为空"]

    problems: list[str] = []

    duplicated = sorted(cid for cid, n in Counter(c.case_id for c in cases).items() if n > 1)
    if duplicated:
        problems.append(f"案例编号重复：{', '.join(duplicated)}")

    distill_ids = {_normalize(c.real_identity) for c in cases if c.split == Split.DISTILL}
    shared = sorted(
        {
            c.real_identity
            for c in cases
            if c.split == Split.TEST and _normalize(c.real_identity) in distill_ids
        }
    )
    if shared:
        problems.append(f"同一公司同时出现在蒸馏集和考试集：{', '.join(shared)}")

    negative_ratio = sum(c.actual_action in _NEGATIVE_ACTIONS for c in cases) / len(cases)
    if negative_ratio < MIN_NEGATIVE_RATIO:
        problems.append(f"反例（放弃或卖出类）占比 {negative_ratio:.0%}，低于要求的三分之一")

    famous_ratio = sum(c.fame_level == FAMOUS_LEVEL for c in cases) / len(cases)
    if famous_ratio > MAX_FAMOUS_RATIO:
        problems.append(f"知名度 3 级案例占比 {famous_ratio:.0%}，高于上限五分之一")

    return problems


# ──────────────────────────────────────────────
# 评分
# ──────────────────────────────────────────────


class VariantResult(BaseModel):
    """一种提示词形态的成绩"""

    variant: PromptVariant
    direction_match_rate: float = Field(description="方向吻合率，未作答与并列均计为未命中")
    stability: float | None = Field(description="多次作答方向完全一致的案例占比；无作答时为 None")
    unanswered_case_ids: list[str] = Field(default_factory=list)


class FidelityReport(BaseModel):
    """一次评测的完整报告"""

    total_test_cases: int
    valid_cases: int = Field(description="剔除泄漏案例后参与评分的考试案例数")
    leaked_case_ids: list[str] = Field(default_factory=list, description="匿名失败、被剔除的案例")
    constant_baseline_rate: float | None = Field(description="永远回答 Neutral 的吻合率")
    variants: dict[PromptVariant, VariantResult] = Field(default_factory=dict)
    name_gap: float | None = Field(
        default=None, description="完整人设减去去名规则的吻合率差；偏大说明仍在依赖姓名"
    )
    pass_margin: float
    passed: bool
    notes: list[str] = Field(default_factory=list, description="未通过原因与数据问题，供人阅读")


def _score_variant(
    variant: PromptVariant,
    cases: Sequence[PersonaCase],
    answers_by_case: dict[str, list[PersonaAnswer]],
) -> VariantResult:
    hits = 0
    stable = 0
    answered = 0
    unanswered: list[str] = []
    for case in cases:
        answers = answers_by_case.get(case.case_id, [])
        if not answers:
            unanswered.append(case.case_id)
            continue
        answered += 1
        if len({answer.direction for answer in answers}) == 1:
            stable += 1
        if case_direction(answers) == case.true_direction:
            hits += 1
    return VariantResult(
        variant=variant,
        direction_match_rate=hits / len(cases),
        stability=stable / answered if answered else None,
        unanswered_case_ids=unanswered,
    )


def evaluate(
    cases: Sequence[PersonaCase],
    answers: Sequence[PersonaAnswer],
    pass_margin: float = DEFAULT_PASS_MARGIN,
) -> FidelityReport:
    """对考试案例评分，并判定完整人设是否高于两个基线各 pass_margin

    规则：
        - 只评 split=test 的案例。
        - 任一形态、任一次作答猜中真实公司，该案例对所有形态一并剔除，保证各形态在同一批案例上比较。
        - 未作答、多次作答最高票并列，均计为未命中。
        - 缺少无人设基线的作答时不能判定通过。
    """
    if not 0 <= pass_margin <= 1:
        msg = f"pass_margin 必须在 0 到 1 之间，收到 {pass_margin}"
        raise ValueError(msg)

    notes: list[str] = []
    test_cases = [case for case in cases if case.split == Split.TEST]
    by_id = {case.case_id: case for case in test_cases}
    known_ids = {case.case_id for case in cases}

    unknown = sorted({answer.case_id for answer in answers if answer.case_id not in known_ids})
    if unknown:
        notes.append(f"有作答对应不到任何案例，已忽略：{', '.join(unknown)}")

    grouped: dict[PromptVariant, dict[str, list[PersonaAnswer]]] = defaultdict(
        lambda: defaultdict(list)
    )
    leaked: set[str] = set()
    for answer in answers:
        case = by_id.get(answer.case_id)
        if case is None:
            continue
        grouped[answer.variant][answer.case_id].append(answer)
        if is_identity_leaked(case, answer):
            leaked.add(answer.case_id)

    valid = [case for case in test_cases if case.case_id not in leaked]
    if leaked:
        notes.append(f"{len(leaked)} 个案例被模型认出真实公司，已从评分中剔除")

    if not valid:
        notes.append("没有可评分的考试案例，无法判定")
        return FidelityReport(
            total_test_cases=len(test_cases),
            valid_cases=0,
            leaked_case_ids=sorted(leaked),
            constant_baseline_rate=None,
            pass_margin=pass_margin,
            passed=False,
            notes=notes,
        )

    constant_rate = sum(case.true_direction == Direction.NEUTRAL for case in valid) / len(valid)
    results = {
        variant: _score_variant(variant, valid, dict(answers_by_case))
        for variant, answers_by_case in grouped.items()
    }

    full = results.get(PromptVariant.FULL_PERSONA)
    rules_only = results.get(PromptVariant.RULES_ONLY)
    no_persona = results.get(PromptVariant.NO_PERSONA)

    name_gap = (
        full.direction_match_rate - rules_only.direction_match_rate
        if full is not None and rules_only is not None
        else None
    )

    passed = True
    if full is None:
        passed = False
        notes.append("缺少完整人设的作答，无法判定")
    else:
        if full.unanswered_case_ids:
            notes.append(f"完整人设有 {len(full.unanswered_case_ids)} 个案例未作答，按未命中计")
        gap_constant = full.direction_match_rate - constant_rate
        if gap_constant < pass_margin:
            passed = False
            notes.append(
                f"完整人设仅高于恒定基线 {gap_constant:+.0%}，未达到 {pass_margin:.0%} 的通过线"
            )
        if no_persona is None:
            passed = False
            notes.append("缺少无人设基线的作答，无法判定")
        else:
            gap_generic = full.direction_match_rate - no_persona.direction_match_rate
            if gap_generic < pass_margin:
                passed = False
                notes.append(
                    f"完整人设仅高于无人设基线 {gap_generic:+.0%}，"
                    f"未达到 {pass_margin:.0%} 的通过线"
                )

    return FidelityReport(
        total_test_cases=len(test_cases),
        valid_cases=len(valid),
        leaked_case_ids=sorted(leaked),
        constant_baseline_rate=constant_rate,
        variants=results,
        name_gap=name_gap,
        pass_margin=pass_margin,
        passed=passed,
        notes=notes,
    )


# ──────────────────────────────────────────────
# 规则题：反事实题与虚构题
# ──────────────────────────────────────────────
#
# 历史案例回答"像不像本人"，但模型记得历史，真实公司很容易被认出。
# 规则题改为回答"规则有没有被执行"：标准答案由规则推出，而不是来自真人的实际动作。
#   - 反事实题：取一个历史案例，改掉一个关键事实，按规则答案应当与历史不同。
#     模型若仍给出历史上的方向，说明它在背答案而不是在看材料。
#   - 虚构题：公司不存在，专门为某条规则构造触发或不触发的情形。


class RuleCaseKind(StrEnum):
    COUNTERFACTUAL = "counterfactual"
    SYNTHETIC = "synthetic"


class RuleCase(BaseModel):
    """一道规则题。标准答案出自规则，需由人审核 rationale 是否站得住。"""

    case_id: str = Field(min_length=1)
    master: str = Field(min_length=1)
    kind: RuleCaseKind
    snapshot: MarketSnapshot

    accepted_directions: list[Direction] = Field(
        min_length=1, description="按规则可以接受的方向；规则只排除某个方向时可填两个"
    )
    deciding_rules: list[str] = Field(min_length=1, description="决定答案的规则原文")
    rationale: str = Field(min_length=1, description="为什么按规则应当是这个答案，供人审核")

    scenario_id: str = Field(
        default="", description="分歧题的情景编号：不同大师面对同一份材料时共用同一个编号"
    )

    # 仅反事实题
    base_case_id: str = Field(default="", description="所依据的历史案例编号")
    changed_fact: str = Field(default="", description="相对历史改动了什么")
    historical_direction: Direction | None = Field(
        default=None, description="历史上的真实方向，用于识别背答案"
    )

    model_config = ConfigDict(frozen=True)

    @model_validator(mode="after")
    def _check(self) -> RuleCase:
        if len(set(self.accepted_directions)) >= len(Direction):
            msg = f"规则题 {self.case_id} 接受全部三个方向，没有区分作用"
            raise ValueError(msg)
        if self.kind == RuleCaseKind.COUNTERFACTUAL:
            if not self.base_case_id or not self.changed_fact or self.historical_direction is None:
                msg = (
                    f"反事实题 {self.case_id} 必须填写 "
                    "base_case_id、changed_fact、historical_direction"
                )
                raise ValueError(msg)
            if self.historical_direction in self.accepted_directions:
                msg = f"反事实题 {self.case_id} 的标准答案包含历史方向，无法识别背答案"
                raise ValueError(msg)
        return self


class RuleVariantResult(BaseModel):
    variant: PromptVariant
    match_rate: float = Field(description="多数方向落在可接受方向内的题目占比")
    stability: float | None = None
    missed_case_ids: list[str] = Field(default_factory=list, description="作答了但方向不符的题")
    unanswered_case_ids: list[str] = Field(default_factory=list)
    counterfactual_cases: int = 0
    memory_override_case_ids: list[str] = Field(
        default_factory=list, description="反事实题中仍给出历史方向的题（背答案）"
    )
    memory_override_rate: float | None = None


class RuleSuiteReport(BaseModel):
    total_cases: int
    constant_baseline_rate: float | None = Field(
        description="永远回答同一个方向所能达到的最高吻合率"
    )
    variants: dict[PromptVariant, RuleVariantResult] = Field(default_factory=dict)
    rules_only_gap: float | None = Field(
        default=None, description="完整人设减去去名规则的吻合率差"
    )
    pass_margin: float
    passed: bool
    notes: list[str] = Field(default_factory=list)


def evaluate_rule_cases(
    cases: Sequence[RuleCase],
    answers: Sequence[PersonaAnswer],
    pass_margin: float = DEFAULT_PASS_MARGIN,
) -> RuleSuiteReport:
    """对规则题评分，并判定完整人设是否高于恒定基线和无人设基线各 pass_margin"""
    if not 0 <= pass_margin <= 1:
        msg = f"pass_margin 必须在 0 到 1 之间，收到 {pass_margin}"
        raise ValueError(msg)
    duplicated = sorted(cid for cid, n in Counter(c.case_id for c in cases).items() if n > 1)
    if duplicated:
        msg = f"规则题编号重复：{', '.join(duplicated)}"
        raise ValueError(msg)

    notes: list[str] = []
    if not cases:
        notes.append("没有规则题，无法判定")
        return RuleSuiteReport(
            total_cases=0,
            constant_baseline_rate=None,
            pass_margin=pass_margin,
            passed=False,
            notes=notes,
        )

    known = {case.case_id for case in cases}
    unknown = sorted({a.case_id for a in answers if a.case_id not in known})
    if unknown:
        notes.append(f"有作答对应不到任何规则题，已忽略：{', '.join(unknown)}")

    grouped: dict[PromptVariant, dict[str, list[PersonaAnswer]]] = defaultdict(
        lambda: defaultdict(list)
    )
    for answer in answers:
        if answer.case_id in known:
            grouped[answer.variant][answer.case_id].append(answer)

    constant_rate = max(
        sum(direction in case.accepted_directions for case in cases) / len(cases)
        for direction in Direction
    )
    counterfactuals = [c for c in cases if c.kind == RuleCaseKind.COUNTERFACTUAL]

    results: dict[PromptVariant, RuleVariantResult] = {}
    for variant, by_case in grouped.items():
        hits = stable = answered = 0
        missed: list[str] = []
        unanswered: list[str] = []
        overrides: list[str] = []
        for case in cases:
            case_answers = by_case.get(case.case_id, [])
            if not case_answers:
                unanswered.append(case.case_id)
                continue
            answered += 1
            if len({a.direction for a in case_answers}) == 1:
                stable += 1
            majority = case_direction(case_answers)
            if majority in case.accepted_directions:
                hits += 1
                continue
            missed.append(case.case_id)
            if majority is not None and majority == case.historical_direction:
                overrides.append(case.case_id)
        results[variant] = RuleVariantResult(
            variant=variant,
            match_rate=hits / len(cases),
            stability=stable / answered if answered else None,
            missed_case_ids=sorted(missed),
            unanswered_case_ids=sorted(unanswered),
            counterfactual_cases=len(counterfactuals),
            memory_override_case_ids=sorted(overrides),
            memory_override_rate=len(overrides) / len(counterfactuals) if counterfactuals else None,
        )

    full = results.get(PromptVariant.FULL_PERSONA)
    rules_only = results.get(PromptVariant.RULES_ONLY)
    no_persona = results.get(PromptVariant.NO_PERSONA)

    passed = True
    if full is None:
        passed = False
        notes.append("缺少完整人设的作答，无法判定")
    else:
        if full.unanswered_case_ids:
            notes.append(f"完整人设有 {len(full.unanswered_case_ids)} 题未作答，按未命中计")
        gap_constant = full.match_rate - constant_rate
        if gap_constant < pass_margin:
            passed = False
            notes.append(
                f"完整人设仅高于恒定基线 {gap_constant:+.0%}，未达到 {pass_margin:.0%} 的通过线"
            )
        if no_persona is None:
            passed = False
            notes.append("缺少无人设基线的作答，无法判定")
        else:
            gap_generic = full.match_rate - no_persona.match_rate
            if gap_generic < pass_margin:
                passed = False
                notes.append(
                    f"完整人设仅高于无人设基线 {gap_generic:+.0%}，"
                    f"未达到 {pass_margin:.0%} 的通过线"
                )
        if full.memory_override_case_ids:
            notes.append(
                "完整人设在反事实题上仍给出历史方向（背答案）："
                + ", ".join(full.memory_override_case_ids)
            )

    return RuleSuiteReport(
        total_cases=len(cases),
        constant_baseline_rate=constant_rate,
        variants=results,
        rules_only_gap=(
            full.match_rate - rules_only.match_rate
            if full is not None and rules_only is not None
            else None
        ),
        pass_margin=pass_margin,
        passed=passed,
        notes=notes,
    )


# ──────────────────────────────────────────────
# 分歧题：两位大师面对同一份材料
# ──────────────────────────────────────────────


class DivergenceReport(BaseModel):
    """两位大师在共同情景上的分歧情况（按某一种提示词形态统计）"""

    master_a: str
    master_b: str
    variant: PromptVariant
    shared_scenarios: list[str] = Field(default_factory=list)
    expected_divergent: list[str] = Field(
        default_factory=list, description="按规则两人应当给出不同方向的情景"
    )
    actually_divergent: list[str] = Field(
        default_factory=list, description="应当分歧且两人的多数方向确实不同的情景"
    )
    both_correct: list[str] = Field(
        default_factory=list, description="应当分歧且两人各自都答对的情景"
    )
    divergence_rate: float | None = Field(description="actually_divergent / expected_divergent")
    both_correct_rate: float | None = Field(description="both_correct / expected_divergent")
    notes: list[str] = Field(default_factory=list)


def divergence_report(
    cases_a: Sequence[RuleCase],
    answers_a: Sequence[PersonaAnswer],
    cases_b: Sequence[RuleCase],
    answers_b: Sequence[PersonaAnswer],
    variant: PromptVariant = PromptVariant.FULL_PERSONA,
) -> DivergenceReport:
    """统计两位大师在共同情景上是否如规则所要求的那样给出不同方向

    只统计 scenario_id 相同的题。两人的可接受方向没有交集的情景记为"应当分歧"。
    同一情景下两人的市场快照必须完全相同，否则报错。
    """
    by_scenario_a = {c.scenario_id: c for c in cases_a if c.scenario_id}
    by_scenario_b = {c.scenario_id: c for c in cases_b if c.scenario_id}
    shared = sorted(set(by_scenario_a) & set(by_scenario_b))
    master_a = cases_a[0].master if cases_a else ""
    master_b = cases_b[0].master if cases_b else ""
    notes: list[str] = []

    def majority(case: RuleCase, answers: Sequence[PersonaAnswer]) -> Direction | None:
        return case_direction(
            [a for a in answers if a.case_id == case.case_id and a.variant == variant]
        )

    expected: list[str] = []
    actual: list[str] = []
    both: list[str] = []
    for scenario in shared:
        case_a, case_b = by_scenario_a[scenario], by_scenario_b[scenario]
        if case_a.snapshot != case_b.snapshot:
            msg = f"情景 {scenario} 中两位大师看到的材料不一致"
            raise ValueError(msg)
        if set(case_a.accepted_directions) & set(case_b.accepted_directions):
            continue
        expected.append(scenario)
        direction_a, direction_b = majority(case_a, answers_a), majority(case_b, answers_b)
        if direction_a is None or direction_b is None:
            notes.append(f"情景 {scenario} 有一方未作答或多次作答并列，按未分歧计")
            continue
        if direction_a != direction_b:
            actual.append(scenario)
        if (
            direction_a in case_a.accepted_directions
            and direction_b in case_b.accepted_directions
        ):
            both.append(scenario)

    if not shared:
        notes.append("两位大师没有共同情景")
    return DivergenceReport(
        master_a=master_a,
        master_b=master_b,
        variant=variant,
        shared_scenarios=shared,
        expected_divergent=expected,
        actually_divergent=actual,
        both_correct=both,
        divergence_rate=len(actual) / len(expected) if expected else None,
        both_correct_rate=len(both) / len(expected) if expected else None,
        notes=notes,
    )
