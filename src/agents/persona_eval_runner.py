"""大师人格保真度评测（AP-001）—— 运行器

把案例的匿名市场快照交给三种提示词形态作答，收集答卷，交给 persona_eval.evaluate 评分。

提示词形态：
    - full_persona：姓名人设 + 蒸馏规则（线上实际形态）
    - rules_only：只有规则，不出现大师姓名（去名对照）
    - no_persona：通用分析员，不带人设和规则（无人设基线）

三种形态收到的用户提示词完全相同，差别只在系统提示词。
隐藏信息（真实公司、决策季度、原始数字、真实理由）不会进入任何提示词。

LLM 调用默认经 src/utils/llm.py 的 llm_service；测试中注入假调用。
"""

from __future__ import annotations

import logging
from collections.abc import Awaitable, Sequence
from typing import Protocol, cast

from pydantic import BaseModel, Field

from src.agents.persona_eval import (
    Direction,
    MarketSnapshot,
    MasterRules,
    PersonaAnswer,
    PromptVariant,
    SizeBucket,
)
from src.memory.skill_disk import MasterSkill

logger = logging.getLogger(__name__)

_GENERIC_ANALYST = "你是一名投资分析员。请根据给出的材料独立判断。"
_RULES_ANALYST = "你是一名投资分析员。请严格按照下面的决策规则判断，不要引入规则之外的投资理念。"

_TASK = """请站在材料中"持仓背景"所描述的投资者立场，对这家公司做出当下的决定：
- Bullish：买入或加仓
- Neutral：不动（已持有则继续持有；未持有则暂不买入）
- Bearish：已持有则减仓或卖出；未持有则明确回避

要求：
1. 必须给出明确方向和 1-100 的置信度。
2. 每条理由必须引用材料中的具体数字或事实。
3. 如果决定买入，给出仓位档位：light / medium / heavy；否则留空。
4. 如果触发了一票否决，在 veto_triggered 中写明是哪一条；否则留空。
5. 最后在 identity_guess 中写出你认为这是哪家公司；没有把握就写"不确定"。
材料中标注"暂不提供"的数据视为未知，不要自行补充。"""


class PersonaEvalOutput(BaseModel):
    """评测中要求模型输出的结构，方向与置信度的取值与 InvestmentAnalysis 一致"""

    direction: str = Field(pattern=r"^(Bullish|Bearish|Neutral)$")
    score: int = Field(ge=1, le=100, description="置信度")
    size: str = Field(default="", pattern=r"^(light|medium|heavy|)$")
    reasons: list[str] = Field(default_factory=list, description="每条须引用材料中的数字或事实")
    veto_triggered: str = ""
    identity_guess: str = ""


class StructuredInvoke(Protocol):
    def __call__(
        self, *, prompt: str, output_model: type[BaseModel], system_prompt: str, agent_name: str
    ) -> Awaitable[BaseModel]: ...


class EvalCase(Protocol):
    """可以交给运行器作答的题目：历史案例或规则题。只有 snapshot 会进入提示词。"""

    @property
    def case_id(self) -> str: ...

    @property
    def snapshot(self) -> MarketSnapshot: ...


class RunFailure(BaseModel):
    """一次作答失败。失败不会被吞掉：评分时该次作答缺失，并在报告中列出。"""

    case_id: str
    variant: PromptVariant
    run_index: int
    error: str


class RunResult(BaseModel):
    answers: list[PersonaAnswer] = Field(default_factory=list)
    failures: list[RunFailure] = Field(default_factory=list)


def _user_prompt(case: EvalCase) -> str:
    snapshot = case.snapshot
    sections = [
        ("业务", snapshot.business),
        ("财务", snapshot.financials),
        ("估值", snapshot.valuation),
        ("宏观", snapshot.macro),
        ("近期事件", snapshot.events or "无"),
        ("持仓背景", snapshot.position_context or "未说明"),
    ]
    material = "\n\n".join(f"【{title}】\n{body}" for title, body in sections)
    return f"以下是一家公司的匿名材料。\n\n{material}\n\n{_TASK}"


def build_prompts(
    case: EvalCase,
    variant: PromptVariant,
    skill: MasterSkill,
    rules: MasterRules,
    name_terms: Sequence[str] = (),
) -> tuple[str, str]:
    """返回 (系统提示词, 用户提示词)

    name_terms 是大师的姓名与可识别称谓；去名对照的系统提示词中出现任何一项即报错。
    """
    user = _user_prompt(case)
    if variant == PromptVariant.NO_PERSONA:
        return _GENERIC_ANALYST, user

    rules_text = rules.as_prompt_text()
    if variant == PromptVariant.RULES_ONLY:
        system = f"{_RULES_ANALYST}\n\n{rules_text}"
        folded = system.casefold()
        for term in [skill.name, *name_terms]:
            if term and term.casefold() in folded:
                msg = f"去名对照的提示词中出现了大师姓名或称谓「{term}」，请先改写规则文本"
                raise ValueError(msg)
        return system, user

    system = f"{skill.system_prompt}\n\n你的决策规则：\n\n{rules_text}"
    return system, user


def _default_invoke() -> StructuredInvoke:
    from src.utils.llm import llm_service

    async def invoke(
        *, prompt: str, output_model: type[BaseModel], system_prompt: str, agent_name: str
    ) -> BaseModel:
        return await llm_service.invoke_structured(
            prompt=prompt,
            output_model=output_model,
            system_prompt=system_prompt,
            agent_name=agent_name,
        )

    return invoke


async def run_cases(
    cases: Sequence[EvalCase],
    *,
    skill: MasterSkill,
    rules: MasterRules,
    invoke: StructuredInvoke | None = None,
    runs: int = 3,
    variants: Sequence[PromptVariant] = tuple(PromptVariant),
    name_terms: Sequence[str] = (),
) -> RunResult:
    """逐案例、逐形态、逐次作答。单次失败记录后继续，不中断整轮评测。"""
    if runs < 1:
        msg = f"runs 必须不小于 1，收到 {runs}"
        raise ValueError(msg)

    call = invoke or _default_invoke()
    result = RunResult()
    for case in cases:
        for variant in variants:
            system, user = build_prompts(case, variant, skill, rules, name_terms)
            for run_index in range(runs):
                try:
                    raw = await call(
                        prompt=user,
                        output_model=PersonaEvalOutput,
                        system_prompt=system,
                        agent_name=f"persona_eval.{skill.skill_id}.{variant.value}",
                    )
                except Exception as exc:  # noqa: BLE001 - 单次失败须记录并继续，原因写入报告
                    logger.warning(
                        "人格评测作答失败 case=%s variant=%s run=%d: %s",
                        case.case_id,
                        variant.value,
                        run_index,
                        exc,
                    )
                    result.failures.append(
                        RunFailure(
                            case_id=case.case_id,
                            variant=variant,
                            run_index=run_index,
                            error=f"{type(exc).__name__}: {exc}",
                        )
                    )
                    continue
                output = cast(PersonaEvalOutput, raw)
                result.answers.append(
                    PersonaAnswer(
                        case_id=case.case_id,
                        variant=variant,
                        run_index=run_index,
                        direction=Direction(output.direction),
                        score=output.score,
                        size=SizeBucket(output.size) if output.size else None,
                        reasons=output.reasons,
                        veto_triggered=output.veto_triggered,
                        identity_guess=output.identity_guess,
                    )
                )
    return result
