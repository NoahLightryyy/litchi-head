"""大师人格保真度评测（AP-001）命令行入口

用法：
    python scripts/persona_eval.py --master buffett              # 正式评测（只评考试集）
    python scripts/persona_eval.py --master buffett --smoke      # 样本内试跑，分数不作数
    python scripts/persona_eval.py --master buffett --smoke --runs 1
    python scripts/persona_eval.py --master buffett --suite rules  # 规则题（反事实题 + 虚构题）
    python scripts/persona_eval.py --suite divergence --masters buffett,graham  # 分歧题

会真实调用模型并产生费用：案例数 × 3 种提示词 × runs 次。
结果写入 data/evaluations/persona/，同时在终端打印摘要。
"""

from __future__ import annotations

import argparse
import asyncio
import json
import sys
from datetime import datetime
from pathlib import Path

REPO_ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(REPO_ROOT))

from src.agents.persona_eval import (  # noqa: E402
    FidelityReport,
    MasterRules,
    PersonaCase,
    PromptVariant,
    RuleCase,
    RuleSuiteReport,
    Split,
    divergence_report,
    evaluate,
    evaluate_rule_cases,
    validate_case_set,
)
from src.agents.persona_eval_runner import RunResult, run_cases  # noqa: E402
from src.memory.skill_disk import SkillDisk  # noqa: E402

CASES_DIR = REPO_ROOT / "data" / "persona_cases"
RULES_DIR = REPO_ROOT / "data" / "persona_rules"
RULE_CASES_DIR = REPO_ROOT / "data" / "persona_rule_cases"
OUTPUT_DIR = REPO_ROOT / "data" / "evaluations" / "persona"

# 大师的姓名与可识别称谓：去名对照的提示词中不得出现
NAME_TERMS: dict[str, list[str]] = {
    "buffett": ["巴菲特", "Buffett", "Warren", "伯克希尔", "Berkshire", "奥马哈", "Omaha"],
    "graham": ["格雷厄姆", "Graham", "本杰明", "Benjamin", "聪明的投资者", "证券分析"],
    "munger": ["芒格", "Munger", "查理", "Charlie", "伯克希尔", "Berkshire", "穷查理"],
    "lynch": ["林奇", "Lynch", "彼得", "Peter", "麦哲伦", "Magellan", "富达", "Fidelity"],
    "dalio": ["达利欧", "Dalio", "桥水", "Bridgewater", "原则"],
    "druckenmiller": ["德鲁肯米勒", "Druckenmiller", "斯坦利", "Stanley", "杜肯", "Duquesne"],
    "soros": ["索罗斯", "Soros", "乔治", "George", "量子基金", "Quantum", "金融炼金术"],
}

_VARIANT_LABELS = {
    PromptVariant.FULL_PERSONA: "完整人设",
    PromptVariant.RULES_ONLY: "去名规则",
    PromptVariant.NO_PERSONA: "无人设",
}


def load_cases(master: str) -> list[PersonaCase]:
    paths = sorted((CASES_DIR / master).glob("*.json"))
    return [PersonaCase.model_validate(json.loads(p.read_text(encoding="utf-8"))) for p in paths]


def load_rule_cases(master: str) -> list[RuleCase]:
    paths = sorted((RULE_CASES_DIR / master).glob("*.json"))
    return [RuleCase.model_validate(json.loads(p.read_text(encoding="utf-8"))) for p in paths]


def load_rules(master: str) -> MasterRules:
    path = RULES_DIR / f"{master}.json"
    return MasterRules.model_validate(json.loads(path.read_text(encoding="utf-8")))


def _pct(value: float | None) -> str:
    return "—" if value is None else f"{value:.0%}"


def print_summary(
    report: FidelityReport, result: RunResult, cases: list[PersonaCase], smoke: bool
) -> None:
    print("\n" + "=" * 60)
    if smoke:
        print("  样本内试跑：规则就是从这些案例里总结的，分数不代表人设水平。")
        print("  本次只用于确认流程能跑通、模型的作答是否具体。")
    print(f"  考试案例 {report.total_test_cases} 个，参与评分 {report.valid_cases} 个")
    if report.leaked_case_ids:
        print(f"  被模型认出真实公司（已剔除）：{', '.join(report.leaked_case_ids)}")
    print(f"  恒定基线（永远不动）吻合率：{_pct(report.constant_baseline_rate)}")
    for variant, label in _VARIANT_LABELS.items():
        item = report.variants.get(variant)
        if item is None:
            print(f"  {label}：无作答")
            continue
        rate = _pct(item.direction_match_rate)
        print(f"  {label}：方向吻合率 {rate}，稳定性 {_pct(item.stability)}")
    print(f"  去名分差（完整人设 − 去名规则）：{_pct(report.name_gap)}")
    print(
        f"  是否通过（高于两个基线各 {report.pass_margin:.0%}）：{'是' if report.passed else '否'}"
    )
    for note in report.notes:
        print(f"  · {note}")
    if result.failures:
        print(f"\n  作答失败 {len(result.failures)} 次：")
        for failure in result.failures:
            label = _VARIANT_LABELS[failure.variant]
            print(
                f"  · {failure.case_id} / {label} / 第 {failure.run_index + 1} 次：{failure.error}"
            )

    truth = {case.case_id: case for case in cases}
    print("\n  逐案例作答（第 1 次）：")
    for answer in result.answers:
        if answer.run_index != 0:
            continue
        case = truth[answer.case_id]
        mark = "✓" if answer.direction == case.true_direction else "✗"
        print(
            f"  {mark} {answer.case_id} / {_VARIANT_LABELS[answer.variant]}："
            f"{answer.direction.value}（置信度 {answer.score}），"
            f"真实 {case.true_direction.value}；猜测公司：{answer.identity_guess or '未填'}"
        )
        for reason in answer.reasons[:3]:
            print(f"      - {reason}")
    print("=" * 60)


def print_rule_summary(report: RuleSuiteReport, result: RunResult, cases: list[RuleCase]) -> None:
    print("\n" + "=" * 60)
    print("  规则题：标准答案由规则推出，测的是规则有没有被执行。")
    print(f"  题目 {report.total_cases} 道")
    print(f"  恒定基线（永远答同一个方向的最好成绩）：{_pct(report.constant_baseline_rate)}")
    for variant, label in _VARIANT_LABELS.items():
        item = report.variants.get(variant)
        if item is None:
            print(f"  {label}：无作答")
            continue
        line = f"  {label}：吻合率 {_pct(item.match_rate)}，稳定性 {_pct(item.stability)}"
        if item.memory_override_rate is not None:
            recalled = len(item.memory_override_case_ids)
            line += f"，反事实题背答案 {recalled} / {item.counterfactual_cases}"
        print(line)
        if item.missed_case_ids:
            print(f"      答错：{', '.join(item.missed_case_ids)}")
    print(f"  去名分差（完整人设 − 去名规则）：{_pct(report.rules_only_gap)}")
    print(
        f"  是否通过（高于两个基线各 {report.pass_margin:.0%}）：{'是' if report.passed else '否'}"
    )
    for note in report.notes:
        print(f"  · {note}")
    if result.failures:
        print(f"\n  作答失败 {len(result.failures)} 次：")
        for failure in result.failures:
            label = _VARIANT_LABELS[failure.variant]
            print(f"  · {failure.case_id} / {label}：{failure.error}")

    by_id = {case.case_id: case for case in cases}
    print("\n  逐题作答（第 1 次）：")
    for answer in result.answers:
        if answer.run_index != 0:
            continue
        case = by_id[answer.case_id]
        mark = "✓" if answer.direction in case.accepted_directions else "✗"
        accepted = " 或 ".join(d.value for d in case.accepted_directions)
        print(
            f"  {mark} {answer.case_id} / {_VARIANT_LABELS[answer.variant]}："
            f"{answer.direction.value}（置信度 {answer.score}），应为 {accepted}"
        )
        if mark == "✗":
            for reason in answer.reasons[:2]:
                print(f"      - {reason}")
    print("=" * 60)


async def run_rule_suite(master: str, runs: int) -> int:
    cases = load_rule_cases(master)
    if not cases:
        print(f"[失败] {RULE_CASES_DIR / master} 下没有规则题文件")
        return 1
    rules = load_rules(master)
    skill = SkillDisk().load(master)
    total = len(cases) * len(PromptVariant) * runs
    print(f"将调用模型 {total} 次（{len(cases)} 道题 × 3 种提示词 × {runs} 次）…")
    result = await run_cases(
        cases, skill=skill, rules=rules, runs=runs, name_terms=NAME_TERMS.get(master, [])
    )
    report = evaluate_rule_cases(cases, result.answers)

    OUTPUT_DIR.mkdir(parents=True, exist_ok=True)
    stamp = datetime.now().strftime("%Y%m%d-%H%M%S")
    output = OUTPUT_DIR / f"{master}-rules-{stamp}.json"
    output.write_text(
        json.dumps(
            {
                "master": master,
                "suite": "rules",
                "rules_version": rules.version,
                "runs": runs,
                "report": report.model_dump(mode="json"),
                "answers": [a.model_dump(mode="json") for a in result.answers],
                "failures": [f.model_dump(mode="json") for f in result.failures],
            },
            ensure_ascii=False,
            indent=2,
        ),
        encoding="utf-8",
    )
    print_rule_summary(report, result, cases)
    print(f"\n完整结果已保存：{output.relative_to(REPO_ROOT)}")
    return 0 if not result.failures else 2


async def run_divergence_suite(masters: list[str], runs: int) -> int:
    if len(masters) < 2:
        print("[失败] 分歧题至少需要两位大师，例如 --masters buffett,graham")
        return 1
    disk = SkillDisk()
    loaded: dict[str, tuple[list[RuleCase], RunResult]] = {}
    plan = {m: [c for c in load_rule_cases(m) if c.scenario_id] for m in masters}
    for master, cases in plan.items():
        if not cases:
            print(f"[失败] {master} 没有带 scenario_id 的分歧题")
            return 1
    total = sum(len(c) for c in plan.values()) * len(PromptVariant) * runs
    print(f"将调用模型 {total} 次（{len(masters)} 位大师的分歧题 × 3 种提示词 × {runs} 次）…")

    payload: dict[str, object] = {"suite": "divergence", "masters": masters, "runs": runs}
    for master, cases in plan.items():
        rules = load_rules(master)
        result = await run_cases(
            cases,
            skill=disk.load(master),
            rules=rules,
            runs=runs,
            name_terms=NAME_TERMS.get(master, []),
        )
        loaded[master] = (cases, result)
        report = evaluate_rule_cases(cases, result.answers)
        print(f"\n######## {master}（规则版本 {rules.version}）########")
        print_rule_summary(report, result, cases)
        payload[master] = {
            "rules_version": rules.version,
            "report": report.model_dump(mode="json"),
            "answers": [a.model_dump(mode="json") for a in result.answers],
            "failures": [f.model_dump(mode="json") for f in result.failures],
        }

    print("\n" + "=" * 60)
    print("  大师两两之间的分歧（只统计按规则应当给出不同方向的共同情景）")
    divergence: dict[str, object] = {}
    for index, master_a in enumerate(masters):
        for master_b in masters[index + 1 :]:
            cases_a, result_a = loaded[master_a]
            cases_b, result_b = loaded[master_b]
            pair: dict[str, object] = {}
            lines: list[str] = []
            for variant, label in _VARIANT_LABELS.items():
                item = divergence_report(
                    cases_a, result_a.answers, cases_b, result_b.answers, variant
                )
                pair[variant.value] = item.model_dump(mode="json")
                if item.expected_divergent:
                    lines.append(
                        f"{label} {len(item.actually_divergent)}/{len(item.expected_divergent)}"
                        f"（都答对 {len(item.both_correct)}）"
                    )
            if lines:
                print(f"  {master_a} 对 {master_b}：" + "；".join(lines))
            divergence[f"{master_a}|{master_b}"] = pair
    print("  说明：无人设时两位大师收到的提示词完全相同，分歧只来自模型自身的随机性。")
    print("=" * 60)
    payload["divergence"] = divergence

    OUTPUT_DIR.mkdir(parents=True, exist_ok=True)
    stamp = datetime.now().strftime("%Y%m%d-%H%M%S")
    output = OUTPUT_DIR / f"divergence-{len(masters)}masters-{stamp}.json"
    output.write_text(json.dumps(payload, ensure_ascii=False, indent=2), encoding="utf-8")
    print(f"\n完整结果已保存：{output.relative_to(REPO_ROOT)}")
    failed = any(result.failures for _, result in loaded.values())
    return 2 if failed else 0


async def main() -> int:
    parser = argparse.ArgumentParser(description="大师人格保真度评测（AP-001）")
    parser.add_argument("--master", default="buffett")
    parser.add_argument("--runs", type=int, default=3, help="每个案例每种提示词作答次数")
    parser.add_argument(
        "--smoke", action="store_true", help="样本内试跑：把蒸馏集也当考题，分数不作数"
    )
    parser.add_argument(
        "--suite",
        choices=["history", "rules", "divergence"],
        default="history",
        help="history：历史案例；rules：规则题（反事实题 + 虚构题）；divergence：两位大师的分歧题",
    )
    parser.add_argument("--masters", default="buffett,graham", help="分歧题的两位大师，逗号分隔")
    args = parser.parse_args()

    if args.suite == "divergence":
        masters = [m.strip() for m in args.masters.split(",") if m.strip()]
        return await run_divergence_suite(masters, args.runs)

    if args.suite == "rules":
        return await run_rule_suite(args.master, args.runs)

    cases = load_cases(args.master)
    if not cases:
        print(f"[失败] {CASES_DIR / args.master} 下没有案例文件")
        return 1
    rules = load_rules(args.master)
    skill = SkillDisk().load(args.master)

    problems = validate_case_set(cases)
    for problem in problems:
        print(f"[案例集问题] {problem}")
    if problems and not args.smoke:
        print("[失败] 案例集不满足 AP-001 的构成要求，正式评测中止。试跑请加 --smoke")
        return 1

    if args.smoke:
        cases = [case.model_copy(update={"split": Split.TEST}) for case in cases]
    targets = [case for case in cases if case.split == Split.TEST]
    if not targets:
        print("[失败] 没有考试集案例。样例目前都标为蒸馏集，试跑请加 --smoke")
        return 1

    total = len(targets) * len(PromptVariant) * args.runs
    print(f"将调用模型 {total} 次（{len(targets)} 个案例 × 3 种提示词 × {args.runs} 次）…")

    result = await run_cases(
        targets,
        skill=skill,
        rules=rules,
        runs=args.runs,
        name_terms=NAME_TERMS.get(args.master, []),
    )
    report = evaluate(targets, result.answers)

    OUTPUT_DIR.mkdir(parents=True, exist_ok=True)
    stamp = datetime.now().strftime("%Y%m%d-%H%M%S")
    kind = "smoke" if args.smoke else "eval"
    output = OUTPUT_DIR / f"{args.master}-{kind}-{stamp}.json"
    output.write_text(
        json.dumps(
            {
                "master": args.master,
                "smoke": args.smoke,
                "rules_version": rules.version,
                "runs": args.runs,
                "report": report.model_dump(mode="json"),
                "answers": [a.model_dump(mode="json") for a in result.answers],
                "failures": [f.model_dump(mode="json") for f in result.failures],
            },
            ensure_ascii=False,
            indent=2,
        ),
        encoding="utf-8",
    )
    print_summary(report, result, targets, args.smoke)
    print(f"\n完整结果已保存：{output.relative_to(REPO_ROOT)}")
    return 0 if not result.failures else 2


if __name__ == "__main__":
    raise SystemExit(asyncio.run(main()))
