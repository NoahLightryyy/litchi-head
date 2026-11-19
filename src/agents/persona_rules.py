"""大师决策规则的线上加载

规则文件在 data/persona_rules/<skill_id>.json，由 AP-001 的评测流程产出。
只有标记了 approved_for_live 的规则集才会进入线上辩论的提示词；
其余情况（没有文件、尚未批准、文件损坏）一律退回到原有人设，辩论照常进行。

文件损坏不会让辩论中断，但会记录错误日志，并且大师输出中的 rules_version 为空，
据此可以发现规则没有生效。
"""

from __future__ import annotations

import json
import logging
from pathlib import Path

from pydantic import ValidationError

from src.agents.persona_eval import MasterRules
from src.utils.config import settings

logger = logging.getLogger(__name__)

RULES_DIR = Path(settings.data_dir) / "persona_rules"

RULES_PROMPT_HEADER = (
    "以下是你的决策规则。判断时必须逐条对照，方向和理由要与规则一致；"
    "规则没有覆盖的情况按你一贯的原则处理。"
)


def load_live_rules(skill_id: str, rules_dir: Path | None = None) -> MasterRules | None:
    """读取可用于线上的规则集；不可用时返回 None"""
    path = (rules_dir or RULES_DIR) / f"{skill_id}.json"
    if not path.is_file():
        return None
    try:
        rules = MasterRules.model_validate(json.loads(path.read_text(encoding="utf-8")))
    except (OSError, json.JSONDecodeError, ValidationError) as exc:
        logger.error("大师规则文件无法读取，本次辩论不使用规则 path=%s: %s", path, exc)
        return None
    if rules.skill_id != skill_id:
        logger.error(
            "大师规则文件的 skill_id 与文件名不一致，本次辩论不使用规则 path=%s skill_id=%s",
            path,
            rules.skill_id,
        )
        return None
    if not rules.approved_for_live:
        logger.info("大师规则尚未批准上线，沿用原有人设 skill_id=%s", skill_id)
        return None
    if not rules.rules:
        logger.error("大师规则文件没有任何规则，本次辩论不使用规则 path=%s", path)
        return None
    return rules


def with_rules(system_prompt: str, rules: MasterRules | None) -> str:
    """把规则附加到人设提示词之后；没有规则时原样返回"""
    if rules is None:
        return system_prompt
    return f"{system_prompt}\n\n{RULES_PROMPT_HEADER}\n\n{rules.as_prompt_text()}"
