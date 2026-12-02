"""大师人格保真度评测（AP-001）命令行入口

用法：
    python scripts/persona_eval.py --master buffett              # 正式评测（只评考试集）
    python scripts/persona_eval.py --master buffett --smoke      # 样本内试跑，分数不作数
    python scripts/persona_eval.py --master buffett --smoke --runs 1
    python scripts/persona_eval.py --master buffett --suite rules  # 规则题（反事实题 + 虚构题）
    python scripts/persona_eval.py --suite divergence --masters buffett,graham  # 分歧题
    python scripts/persona_eval.py --suite dimensions  # AP-002：分项打分 + 权重汇总，对照分歧题答案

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

from src.agents.dimension_scoring import (  # noqa: E402
    Dimension,
    MasterVerdict,
    Scorecard,
    VerdictDirection,
    aggregate,
    build_flat_output_model,
    build_scorecard,
    build_scoring_prompt,
    from_flat_output,
    load_fact_questions,
    load_scales,
    load_weights,
)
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
DIMENSION_DIR = REPO_ROOT / "data" / "dimension_scoring"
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


def _majority(directions: list[VerdictDirection]) -> VerdictDirection | None:
    counts: dict[VerdictDirection, int] = {}
    for direction in directions:
        counts[direction] = counts.get(direction, 0) + 1
    ranked = sorted(counts.items(), key=lambda item: item[1], reverse=True)
    if not ranked or (len(ranked) > 1 and ranked[0][1] == ranked[1][1]):
        return None
    return ranked[0][0]


async def run_dimension_suite(runs: int) -> int:
    """AP-002 验证第一步：模型只打分项，代码按权重和硬规则汇总，对照分歧题的标准答案"""
    from src.utils.llm import llm_service

    scales = load_scales(DIMENSION_DIR / "scales.json")
    facts = load_fact_questions(DIMENSION_DIR / "facts.json")
    weight_file = load_weights(DIMENSION_DIR / "weights.json")
    fact_ids = [fact.id for fact in facts.facts]
    output_model = build_flat_output_model(facts)

    by_scenario: dict[str, list[RuleCase]] = {}
    for master in NAME_TERMS:
        for case in load_rule_cases(master):
            if case.scenario_id:
                by_scenario.setdefault(case.scenario_id, []).append(case)
    if not by_scenario:
        print("[失败] 没有带 scenario_id 的分歧题")
        return 1

    total = len(by_scenario) * runs
    scenarios = len(by_scenario)
    print(f"将调用模型 {total} 次（{scenarios} 个情景 × {runs} 次；分项只打一次，大师共用）…")

    cards: dict[str, list[Scorecard]] = {}
    failures: list[str] = []
    for scenario in sorted(by_scenario):
        system, user = build_scoring_prompt(by_scenario[scenario][0].snapshot, scales, facts)
        cards[scenario] = []
        for run_index in range(runs):
            try:
                raw = await llm_service.invoke_structured(
                    prompt=user,
                    output_model=output_model,
                    system_prompt=system,
                    agent_name="persona_eval.dimension_scoring",
                )
            except Exception as exc:  # noqa: BLE001 - 单次失败记录后继续，写入报告
                failures.append(f"{scenario} 第 {run_index + 1} 次：{type(exc).__name__}: {exc}")
                continue
            cards[scenario].append(build_scorecard(from_flat_output(raw), fact_ids))

    if not any(cards.values()):
        print("\n" + "=" * 60)
        print(f"  [失败] {total} 次调用全部失败，没有任何打分结果，无法评测。")
        reasons = sorted({line.split("：", 1)[1] for line in failures if "：" in line})
        for reason in reasons:
            print(f"  · {reason}")
        print("=" * 60)
        return 2

    # 分项本身的质量
    cells = stable_cells = values_total = zeros = unknowns = 0
    for scenario_cards in cards.values():
        if not scenario_cards:
            continue
        for dimension in Dimension:
            observed = [card.value(dimension) for card in scenario_cards]
            cells += 1
            stable_cells += len(set(observed)) == 1
            for value in observed:
                values_total += 1
                zeros += value == 0
                unknowns += value is None

    # 各大师的方向
    totals: dict[str, int] = {}
    hits: dict[str, int] = {}
    missed: dict[str, list[str]] = {}
    majority_by_case: dict[str, VerdictDirection | None] = {}
    detail: list[tuple[RuleCase, VerdictDirection | None, bool, list[MasterVerdict]]] = []
    for scenario in sorted(by_scenario):
        for case in by_scenario[scenario]:
            master = weight_file.for_master(case.master)
            if master is None:
                failures.append(f"{case.master} 没有权重，{case.case_id} 未评")
                continue
            verdicts = [aggregate(card, master, weight_file.thresholds) for card in cards[scenario]]
            majority = _majority([v.direction for v in verdicts])
            majority_by_case[case.case_id] = majority
            hit = majority is not None and majority.as_direction() in case.accepted_directions
            totals[case.master] = totals.get(case.master, 0) + 1
            hits[case.master] = hits.get(case.master, 0) + int(hit)
            if not hit:
                missed.setdefault(case.master, []).append(case.case_id)
            detail.append((case, majority, hit, verdicts))

    # 两两分歧
    masters = sorted(totals)
    pairs: list[str] = []
    for index, master_a in enumerate(masters):
        for master_b in masters[index + 1 :]:
            expected = actual = both = 0
            for scenario, cases in by_scenario.items():
                case_a = next((c for c in cases if c.master == master_a), None)
                case_b = next((c for c in cases if c.master == master_b), None)
                if case_a is None or case_b is None:
                    continue
                if set(case_a.accepted_directions) & set(case_b.accepted_directions):
                    continue
                expected += 1
                dir_a, dir_b = (
                    majority_by_case.get(case_a.case_id),
                    majority_by_case.get(case_b.case_id),
                )
                if dir_a is None or dir_b is None:
                    continue
                actual += dir_a != dir_b
                both += (
                    dir_a.as_direction() in case_a.accepted_directions
                    and dir_b.as_direction() in case_b.accepted_directions
                )
            if expected:
                pairs.append(f"{master_a} 对 {master_b}：{actual}/{expected}（都答对 {both}）")

    print("\n" + "=" * 60)
    print(f"  AP-002 分项打分验证（刻度 {scales.version}，权重 {weight_file.version}）")
    print("  模型只给分项打分；方向由代码按权重和硬规则算出。")
    print("\n  分项质量：")
    print(f"  · 重复 {runs} 次分值完全一致的比例：{_pct(stable_cells / cells if cells else None)}")
    print(f"  · 分值为 0 的比例：{_pct(zeros / values_total if values_total else None)}")
    print(f"  · 未知的比例：{_pct(unknowns / values_total if values_total else None)}")
    fact_total = fact_unanswered = 0
    for scenario_cards in cards.values():
        for scorecard in scenario_cards:
            fact_total += len(fact_ids)
            fact_unanswered += sum("事实题" in n and "没有作答" in n for n in scorecard.notes)
    unanswered_rate = fact_unanswered / fact_total if fact_total else None
    print(f"  · 事实题没有作答的比例：{_pct(unanswered_rate)}")
    if unanswered_rate is not None and unanswered_rate > 0.2:
        print("  [警告] 大量事实题没有作答，硬规则无法生效，下面的方向不可信。")
    print("\n  各大师方向吻合率：")
    for master in masters:
        rate = hits[master] / totals[master]
        line = f"  · {master}：{hits[master]}/{totals[master]}（{rate:.0%}）"
        if missed.get(master):
            line += "  答错：" + ", ".join(missed[master])
        print(line)
    print("\n  两两分歧（应当分歧的共同情景）：")
    for line in pairs:
        print(f"  · {line}")
    if failures:
        print(f"\n  失败 {len(failures)} 项：")
        for line in failures:
            print(f"  · {line}")

    print("\n  各情景的分项（第 1 次）与答错的题：")
    order = list(Dimension)
    for scenario in sorted(cards):
        if not cards[scenario]:
            continue
        first = cards[scenario][0]
        row = " ".join(
            f"{d.value[:4]}={'?' if first.value(d) is None else format(first.value(d), '+d')}"
            for d in order
        )
        yes = [fid for fid in fact_ids if first.fact(fid).value == "yes"]
        print(f"  {scenario}: {row} | 事实成立: {', '.join(yes) or '无'}")
    for case, majority, hit, verdicts in detail:
        if hit:
            continue
        accepted = " 或 ".join(d.value for d in case.accepted_directions)
        if not verdicts:
            got = "没有作答"
        else:
            got = majority.value if majority else "多次作答不一致"
        line = f"  ✗ {case.case_id}：得到 {got}，应为 {accepted}"
        if verdicts:
            first_verdict = verdicts[0]
            strength = "无" if first_verdict.strength is None else f"{first_verdict.strength:+.2f}"
            rules_hit = ", ".join(r.fact_id for r in first_verdict.triggered_rules) or "无"
            unmet = ", ".join(d.value for d in first_verdict.unmet_preconditions) or "无"
            line += (
                f"；强度 {strength}，按权重 {first_verdict.weighted_direction.value}，"
                f"触发规则 {rules_hit}，未达到的看涨前提 {unmet}"
            )
        print(line)
    print("=" * 60)

    OUTPUT_DIR.mkdir(parents=True, exist_ok=True)
    stamp = datetime.now().strftime("%Y%m%d-%H%M%S")
    output = OUTPUT_DIR / f"dimensions-{stamp}.json"
    output.write_text(
        json.dumps(
            {
                "suite": "dimensions",
                "scales_version": scales.version,
                "weights_version": weight_file.version,
                "runs": runs,
                "scorecards": {
                    scenario: [card.model_dump(mode="json") for card in scenario_cards]
                    for scenario, scenario_cards in cards.items()
                },
                "cases": [
                    {
                        "case_id": case.case_id,
                        "accepted": [d.value for d in case.accepted_directions],
                        "majority": majority.value if majority else None,
                        "hit": hit,
                        "verdicts": [v.model_dump(mode="json") for v in verdicts],
                    }
                    for case, majority, hit, verdicts in detail
                ],
                "failures": failures,
            },
            ensure_ascii=False,
            indent=2,
        ),
        encoding="utf-8",
    )
    print(f"\n完整结果已保存：{output.relative_to(REPO_ROOT)}")
    return 2 if failures else 0


async def main() -> int:
    parser = argparse.ArgumentParser(description="大师人格保真度评测（AP-001）")
    parser.add_argument("--master", default="buffett")
    parser.add_argument("--runs", type=int, default=3, help="每个案例每种提示词作答次数")
    parser.add_argument(
        "--smoke", action="store_true", help="样本内试跑：把蒸馏集也当考题，分数不作数"
    )
    parser.add_argument(
        "--suite",
        choices=["history", "rules", "divergence", "dimensions"],
        default="history",
        help="history：历史案例；rules：规则题（反事实题 + 虚构题）；divergence：两位大师的分歧题",
    )
    parser.add_argument("--masters", default="buffett,graham", help="分歧题的两位大师，逗号分隔")
    args = parser.parse_args()

    if args.suite == "dimensions":
        return await run_dimension_suite(args.runs)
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
