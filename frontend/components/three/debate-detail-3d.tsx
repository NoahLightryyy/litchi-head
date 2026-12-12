"use client";
/**
 * 大师圆桌 · 3D 里的完整辩论内容：三周期判断、买入观察信号与资金计划（含本地试算）、各流派完整论证、
 * 本次数据说明、复权与成交量补充。数据、接口和口径跟二维个股页一致，只换成 3D 玻璃卡片样式。
 */
import { useEffect, useState, useSyncExternalStore } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { fetchDebateResult } from "@/lib/api/debate";
import { debateInstrumentMatches, debateResultKey } from "@/lib/debate-instrument";
import type { AgentAnalysis, DebateResult, InstrumentType } from "@/lib/types/debate";
import { HORIZONS, horizonView, horizonConsensus, horizonDistribution, directionLabel, type Horizon } from "@/lib/research-horizon";
import { marketLimitationsView, MARKET_SOURCE_NOTICE } from "@/lib/market-source-policy";
import { CONDITION_STATUS, ENTRY_HORIZONS, ENTRY_STATUS, generateEntryPlan, readEntryPlan, type EntryHorizon, type HorizonEntryPlan } from "@/lib/entry-plan";
import { sizeEntryPlan, type EntryPlanSizingInput, type EntryPlanSizingResult } from "@/lib/entry-plan-sizing";
import { debateLimitations } from "@/lib/debate-limitations";
import { analysisFailureMessage, noResearchMessage } from "@/lib/debate-failure";
import { useTechnicalSupplement } from "@/lib/hooks/use-technical-supplement";
import { volumeComparisonText } from "@/lib/technical-supplement";

const chip = "rounded-full px-2.5 py-0.5 text-xs disabled:opacity-40";
const on = "bg-white/25 text-white";
const off = "bg-white/5 text-white/70 hover:bg-white/10";
const box = "rounded-lg border border-white/10 bg-white/5 p-2.5";
const btn = "rounded-full px-3 py-1 text-xs disabled:opacity-40";
const DIR_COLOR = { Bullish: "#e5534b", Bearish: "#3fb950", Neutral: "#a0aec0" } as const;
const beijing = (v: string) => new Date(v).toLocaleString("zh-CN", { timeZone: "Asia/Shanghai", hour12: false });
const money = (v: string) => v.replace(/\B(?=(\d{3})+(?!\d))/g, ",");

function subscribeOnline(notify: () => void) {
  window.addEventListener("online", notify); window.addEventListener("offline", notify);
  return () => { window.removeEventListener("online", notify); window.removeEventListener("offline", notify); };
}

type Tab = "horizon" | "plan" | "agents" | "notice" | "tech";

/** 读一场辩论的完整结果，按标签页展示。 */
export function DebateDetail({ sessionId, code, instrumentType }: { sessionId: string; code: string; instrumentType: InstrumentType }) {
  const [tab, setTab] = useState<Tab>("horizon");
  const q = useQuery({ queryKey: debateResultKey(sessionId, instrumentType), queryFn: () => fetchDebateResult(sessionId), retry: false, staleTime: 60_000 });
  const result = q.data && q.data.session_id === sessionId && debateInstrumentMatches(q.data, code, instrumentType) ? q.data : null;
  const analyses = (result?.analyses ?? []) as AgentAnalysis[];
  const hasResearch = analyses.some(a => a.success === true);
  if (q.isPending) return <p role="status" className="mt-3 text-xs text-white/60">正在读取这场辩论的完整内容…</p>;
  if (q.isError || (q.data && !result)) return <p role="alert" className="mt-3 rounded-lg bg-[#e5534b]/20 p-2 text-xs text-[#ffb4ae]">完整内容读取失败。<button className="ml-1 underline" onClick={() => void q.refetch()}>重试</button></p>;
  if (!result) return <p className="mt-3 text-xs text-white/60">这场辩论还没有结果（可能仍在进行或已中断）。</p>;
  const tabs: [Tab, string][] = [["horizon", "短中长期"], ["plan", "入场计划"], ["agents", "各流派论证"], ["notice", "数据说明"], ...(instrumentType === "stock" ? [["tech", "复权与成交量"] as [Tab, string]] : [])];
  return <div className="mt-3 space-y-3 text-xs">
    {!hasResearch && <div role="alert" className="rounded-lg bg-[#e5534b]/20 p-2.5 text-[#ffb4ae]">
      <p className="font-medium">本次 AI 分析未生成成功</p><p className="mt-1 text-white/75">{noResearchMessage(analyses)}</p>
      <p className="mt-1 text-white/50">没有有效分析，因此不展示方向统计、也不生成入场计划。</p>
    </div>}
    <div className="flex flex-wrap gap-1">{tabs.filter(([t]) => hasResearch || t === "agents" || t === "tech").map(([t, label]) =>
      <button key={t} onClick={() => setTab(t)} className={`${chip} ${tab === t ? on : off}`}>{label}</button>)}</div>
    {tab === "horizon" && hasResearch && <HorizonTab analyses={analyses} />}
    {tab === "plan" && hasResearch && <EntryPlanTab key={result.session_id} result={result} instrumentType={instrumentType} />}
    {(tab === "agents" || (!hasResearch && tab !== "tech")) && <AgentsTab analyses={analyses} />}
    {tab === "notice" && hasResearch && <NoticeTab result={result} />}
    {tab === "tech" && <TechTab code={code} />}
  </div>;
}

function HorizonTab({ analyses }: { analyses: AgentAnalysis[] }) {
  const [now, setNow] = useState(() => new Date());
  useEffect(() => { const t = setInterval(() => setNow(new Date()), 60000); return () => clearInterval(t); }, []);
  const [h, setH] = useState<Horizon>("short");
  const keys = Object.keys(HORIZONS) as Horizon[];
  return <div className="space-y-2">
    <div className="grid grid-cols-3 gap-1.5">{keys.map(k => {
      const d = horizonDistribution(analyses, k, now);
      return <button key={k} onClick={() => setH(k)} className={`rounded-lg border p-2 text-left ${h === k ? "border-[#f6ad55] bg-[#f6ad55]/10" : "border-white/10 bg-white/5 hover:bg-white/10"}`}>
        <p className="font-medium text-white">{HORIZONS[k]}</p>
        {/* 三色条：看多/看空/中性/未形成方向占全部流派的比例 */}
        <div className="mt-1.5 flex h-1.5 overflow-hidden rounded-full bg-white/10">
          {(["Bullish", "Bearish", "Neutral"] as const).map(dir => d.total ? <span key={dir} style={{ width: `${(d.counts[dir] / d.total) * 100}%`, background: DIR_COLOR[dir] }} /> : null)}
        </div>
        <p className="mt-1 text-[11px] text-white/60">{(["Bullish", "Bearish", "Neutral"] as const).map(dir => `${directionLabel(dir)} ${d.counts[dir]}`).join(" · ")}</p>
        <p className="text-[11px] text-white/40">未形成方向 {d.unavailable} · 可用 {d.eligible}/{d.total}</p>
      </button>;
    })}</div>
    <p className="text-[11px] text-white/45">{MARKET_SOURCE_NOTICE} 比例是有效方向在全部流派中的占比，不是涨跌概率；流派用的是同一份资料和模型，不能当作独立验证。系统尚未持续监测下面的条件。</p>
    <p className="rounded-lg bg-[#f6ad55]/10 p-2 text-[#f6c98b]">{HORIZONS[h]}：{horizonConsensus(analyses, h, now)}</p>
    <ul className="space-y-2">{analyses.map((a, i) => {
      const { opinion, eligible, reason } = horizonView(a, h, now);
      const lim = marketLimitationsView(opinion?.limitations ?? "");
      return <li key={`${a.agent_name}-${i}`} className={box}>
        <div className="flex justify-between gap-2"><p className="font-medium text-white">{a.skill_name || a.agent_name}</p>
          <span style={{ color: eligible && opinion ? DIR_COLOR[opinion.direction as keyof typeof DIR_COLOR] ?? "#a0aec0" : "#718096" }}>{eligible ? directionLabel(opinion?.direction) : "暂不形成有效方向"}</span></div>
        <p className="text-[11px] text-white/45">{reason}</p>
        {opinion && <details className="mt-1"><summary className="cursor-pointer text-white/80">{opinion.thesis.slice(0, 60)}{opinion.thesis.length > 60 ? "…" : ""}</summary>
          <div className="mt-1.5 space-y-1.5 leading-relaxed text-white/80">
            <p className="whitespace-pre-wrap">{opinion.thesis}</p>
            <p className="text-white/45">生成于 {beijing(a.research_generated_at!)}（北京时间）· 最迟复核 {opinion.review_on}</p>
            <p className="text-white/55">成立条件</p><ul className="list-disc pl-4">{opinion.assumptions.map((x, j) => <li key={j}>{x}</li>)}</ul>
            <p className="text-white/55">失效条件</p><ul className="list-disc pl-4">{opinion.invalidation.map((x, j) => <li key={j}>{x}</li>)}</ul>
            <p><span className="text-white/55">提前复核：</span>{opinion.review_trigger}</p>
            <p className="text-white/55">依据与数据时间</p><ul className="list-disc pl-4">{opinion.evidence.map((x, j) => <li key={j}>{x}</li>)}</ul>
            <p><span className="text-white/55">需要留意：</span>{lim.text}</p>
          </div></details>}
      </li>;
    })}</ul>
  </div>;
}

function EntryPlanTab({ result, instrumentType }: { result: DebateResult; instrumentType: InstrumentType }) {
  const client = useQueryClient();
  const online = useSyncExternalStore(subscribeOnline, () => navigator.onLine, () => true);
  const [h, setH] = useState<EntryHorizon>("short");
  const identity = { sessionId: result.session_id, stockCode: result.stock_code, instrumentType };
  const queryKey = ["entry-plan", instrumentType, result.stock_code, result.session_id];
  const q = useQuery({ queryKey, queryFn: ({ signal }) => readEntryPlan(identity, signal), retry: false, staleTime: Infinity, refetchOnWindowFocus: false });
  const gen = useMutation({
    mutationFn: (refresh: boolean) => { if (!navigator.onLine) throw new Error("当前离线，请联网后手动生成计划。"); return generateEntryPlan(identity, refresh); },
    retry: false, networkMode: "always", onSuccess: data => client.setQueryData(queryKey, data),
  });
  const data = q.data ?? null;
  const offline = !online || q.fetchStatus === "paused";
  const failure = gen.error ?? q.error;
  const plan = data?.plans.find(p => p.horizon === h);
  const times = [...new Set(data?.evidence.filter(s => s.kind !== "analysis").map(s => `${s.kind === "quote" ? "报价" : "日线"} ${s.data_time}`) ?? [])];
  return <div className="space-y-2.5">
    <p className="text-white/60">在这场已完成的辩论上补充入场、止损与分批条件，不重跑辩论。生成或更新会调用 AI；读取已保存计划不花推理费用。</p>
    <div className="flex flex-wrap gap-1.5">
      <button className={`${btn} bg-white/10 text-white/85 hover:bg-white/20`} disabled={q.isFetching || gen.isPending || offline} onClick={() => { gen.reset(); void q.refetch(); }}>{q.isFetching ? "正在读取…" : "读取已保存计划"}</button>
      <button className={`${btn} bg-[#7aa2f7]/80 text-white hover:bg-[#7aa2f7]`} disabled={!(q.isSuccess || data) || q.isPending || gen.isPending || offline} onClick={() => gen.mutate(Boolean(data))}>{gen.isPending ? "正在生成计划…" : data ? "更新条件计划" : "生成条件计划"}</button>
    </div>
    {offline && <p role="status" className="text-[#f6c945]">当前离线。{data ? "保留上次计划，资金试算仍可用。" : "联网后继续读取。"}</p>}
    {q.isPending && !data && !offline && <p role="status" className="text-white/60">正在读取本次辩论的入场计划…</p>}
    {gen.isPending && <p role="status" className="text-white/60">正在补采行情并生成三个周期的条件计划，请勿重复提交。</p>}
    {failure instanceof Error && <p role="alert" className="rounded-lg bg-[#f6c945]/15 p-2 text-[#f6c945]">{data ? "本次更新未完成，保留上次计划。" : ""}{failure.message}</p>}
    {!data && !q.isPending && !gen.isPending && !failure && <p className={box + " text-white/70"}>这场辩论还没有入场计划。点「生成条件计划」补充具体触发条件。</p>}
    {data && plan && <>
      <div className="flex gap-1">{(Object.entries(ENTRY_HORIZONS) as [EntryHorizon, string][]).map(([k, label]) => <button key={k} aria-pressed={k === h} onClick={() => setH(k)} className={`${chip} ${k === h ? on : off}`}>{label}</button>)}</div>
      <div className="rounded-lg border border-[#7aa2f7]/30 bg-[#7aa2f7]/10 p-2.5">
        <p className="text-sm font-medium text-[#9fb7ff]">{ENTRY_STATUS[plan.status]}</p>
        <p className="mt-1 text-white/85">{plan.summary}</p>
        <p className="mt-1 text-[11px] text-white/45">AI 按所示数据核对，未持续监测。行情数据时间：{times.length ? times.join("；") : "暂无可用行情资料"}</p>
      </div>
      <ul className="space-y-1.5">{plan.conditions.map((c, i) => <li key={i} className={box}>
        <p><span className={c.status === "met" ? "text-[#4fd1c5]" : "text-white/55"}>{CONDITION_STATUS[c.status]} </span><span className="text-white/90">{c.condition}</span></p>
        <p className="mt-0.5 text-white/55">{c.explanation}</p>
      </li>)}</ul>
      <div className="grid grid-cols-2 gap-1.5">
        <div className={box}><p className="text-white/55">候选入场区间 / 元</p><p className="mt-0.5 text-lg font-semibold text-white">{plan.entry_low === null ? "尚无有据价格" : `${plan.entry_low}–${plan.entry_high}`}</p></div>
        <div className={box}><p className="text-white/55">候选止损触发价 / 元</p><p className="mt-0.5 text-lg font-semibold text-white">{plan.stop_loss ?? "尚无有据价格"}</p></div>
      </div>
      <p className="text-white/60">价格依据：{plan.price_basis}</p>
      <div><p className="font-medium text-white/85">停止入场或暂停后续批次的条件</p><ul className="mt-0.5 list-disc pl-4 text-white/75">{plan.invalidation.map((t, i) => <li key={i}>{t}</li>)}</ul></div>
      <div><p className="font-medium text-white/85">分批买入条件</p><ol className="mt-1 space-y-1">{plan.batches.map((b, i) => <li key={i} className={box}><span className="text-white">第 {i + 1} 批 · 计划预算的 {b.budget_pct}%</span><p className="text-white/70">{b.trigger}</p></li>)}</ol>
        <p className="mt-1 text-[11px] text-white/45">比例针对本次计划预算，不代表账户总资产仓位。{plan.position_note}</p></div>
      <details className="text-white/60"><summary className="cursor-pointer">资料时间、依据与限制</summary><div className="mt-1.5 space-y-1.5">
        <p>原辩论研究：{beijing(data.source_research_generated_at)}；本计划生成：{beijing(data.generated_at)}（北京时间）· 模型 {data.model}</p>
        {data.evidence.map(s => <details key={s.id}><summary className="cursor-pointer">{s.id} · {s.title} · 数据时间 {s.data_time}{s.kind === "analysis" ? " · 既有 AI 研究" : ""}</summary><p className="mt-1 max-h-40 overflow-y-auto whitespace-pre-wrap text-white/50">{s.content}</p></details>)}
        <ul className="list-disc pl-4">{plan.conditions.map((c, i) => <li key={i}>条件 {i + 1} 引用：{c.evidence_ids.join("、")}</li>)}{plan.price_evidence_ids.length > 0 && <li>候选价格引用：{plan.price_evidence_ids.join("、")}</li>}</ul>
        <ul className="list-disc pl-4">{[...new Set([...plan.limitations, ...data.gaps])].map((t, i) => <li key={i}>{t}</li>)}</ul>
      </div></details>
      <Sizing key={`${data.generated_at}:${h}`} plan={plan} />
    </>}
  </div>;
}

const FIELDS = [
  ["totalAssetsCny", "账户总资产（元，含现金与持仓）"], ["cashAvailableCny", "可用现金（元）"],
  ["instrumentLimitCny", "该标的总投入上限（元）"], ["currentHoldingCny", "该标的现有持仓市值（元，没有填 0）"],
  ["newRiskBudgetCny", "此次新增可承受亏损（元）"], ["entryPriceCny", "试算入场价（元）"], ["stopPriceCny", "试算止损触发价（元）"],
] as const;

/** 本地资金试算：只在浏览器里算，不发给 AI 或服务器。 */
function Sizing({ plan }: { plan: HorizonEntryPlan }) {
  const [v, setV] = useState<EntryPlanSizingInput>(() => ({
    totalAssetsCny: "", cashAvailableCny: "", instrumentLimitCny: "", currentHoldingCny: "", newRiskBudgetCny: "",
    entryPriceCny: plan.entry_high === null ? "" : String(plan.entry_high), stopPriceCny: plan.stop_loss === null ? "" : String(plan.stop_loss),
    batchPercentages: plan.batches.map(b => String(b.budget_pct)),
  }));
  const [r, setR] = useState<EntryPlanSizingResult | null>(null);
  const input = "mt-0.5 w-full rounded-md border border-white/15 bg-white/5 px-2 py-1 text-white focus:outline-none focus:ring-2 focus:ring-[#7aa2f7]";
  return <form aria-label="本地资金与风险试算" className="space-y-2 border-t border-white/10 pt-2.5" onSubmit={e => { e.preventDefault(); setR(sizeEntryPlan(v)); }}>
    <p className="font-medium text-white">填写资金，试算仓位与每批金额</p>
    <p className="text-[11px] text-white/45">资金只在当前页面计算，不发送给 AI 或服务器；切换周期或更新计划会清空。{plan.entry_high === null ? "当前没有候选价格，可手动填价格做情景试算。" : "入场价预填候选区间上沿、止损价预填本周期候选值，都能改。"}各批按同一价格估算。</p>
    <div className="grid grid-cols-2 gap-1.5">{FIELDS.map(([f, label]) => <label key={f} className="text-[11px] text-white/60">{label}<input className={input} inputMode="decimal" autoComplete="off" value={v[f]} onChange={e => { setV({ ...v, [f]: e.target.value }); setR(null); }} /></label>)}</div>
    <div className="grid grid-cols-3 gap-1.5">{v.batchPercentages.map((p, i) => <label key={i} className="text-[11px] text-white/60">第 {i + 1} 批 %<input className={input} inputMode="decimal" value={p} onChange={e => { setV({ ...v, batchPercentages: v.batchPercentages.map((x, j) => (j === i ? e.target.value : x)) }); setR(null); }} /></label>)}</div>
    <button type="submit" className={`${btn} bg-white/15 text-white hover:bg-white/25`}>计算新增仓位与分批金额</button>
    {r && r.status !== "ready" && <ul role="alert" className="list-disc pl-4 text-[#ffb4ae]">{r.issues.map((x, i) => <li key={`${x.field}:${i}`}>{x.message}</li>)}</ul>}
    {r?.status === "ready" && <div role="status" className="space-y-1.5 rounded-lg border border-white/10 bg-black/30 p-2.5">
      <div className="grid grid-cols-3 gap-1.5">{[["此次新增投入上限", `¥${money(r.additionalAmountCny)}`], ["新增 / 总资产", `${r.additionalPositionPct}%`], ["含持仓 / 总资产", `${r.totalPositionPct}%`]].map(([l, x]) => <div key={l}><p className="text-[11px] text-white/50">{l}</p><p className="text-base font-semibold text-white">{x}</p></div>)}</div>
      <p className="text-white/80">新增部分按止损价测算亏损：¥{money(r.plannedNewLossCny)}。现有持仓风险未纳入，未计费用与滑点。</p>
      <ol className="space-y-1">{r.batches.map((b, i) => <li key={i}><span className="text-white">第 {i + 1} 批：¥{money(b.amountCny)} · {b.percentage}%</span><p className="text-white/60">{plan.batches[i].trigger}</p></li>)}</ol>
      <details className="text-[11px] text-white/50"><summary className="cursor-pointer">计算约束与口径</summary><p className="mt-1">现金及标的上限允许 ¥{money(r.capitalCapacityCny)}；新增风险预算允许 ¥{money(r.riskCapacityCny)}。取较小值，向下取整到分。</p><ul className="list-disc pl-4">{r.notes.map(n => <li key={n}>{n}</li>)}</ul></details>
    </div>}
  </form>;
}

function AgentsTab({ analyses }: { analyses: AgentAnalysis[] }) {
  const done = analyses.filter(a => a.success === true), failed = analyses.filter(a => a.success !== true);
  return <div className="space-y-2">
    <p className="text-white/55">已返回 {done.length} 个 · 未完成 {failed.length} 个。这是各流派的原始论证，方向以「短中长期」为准；评分不等于收益预测。</p>
    {done.map((a, i) => <details key={`${a.agent_name}-${i}`} className={box}>
      <summary className="cursor-pointer"><span className="font-medium text-white">{a.skill_name || a.agent_name}</span><span className="ml-2 text-white/45">评分 {Number.isFinite(a.score) && a.score >= 0 && a.score <= 100 ? `${a.score}/100` : "未提供"} · 置信度 {Number.isFinite(a.confidence) && a.confidence >= 0 && a.confidence <= 1 ? `${(a.confidence * 100).toFixed(0)}%` : "未提供"}（非胜率）</span>
        <p className="mt-1 whitespace-pre-wrap text-white/75">{a.summary?.trim() || "本流派未提供摘要。"}</p></summary>
      <div className="mt-2 space-y-1.5 leading-relaxed text-white/80">
        <p className="text-white/55">分析论证</p><p className="whitespace-pre-wrap">{a.analysis?.trim() || "本流派未返回完整论证。"}</p>
        <p className="text-white/55">关键依据</p>{a.key_evidence?.length ? <ul className="list-disc pl-4">{a.key_evidence.map((e, j) => <li key={j} className="whitespace-pre-wrap">{e}</li>)}</ul> : <p className="text-white/45">未单独列出依据。</p>}
        <p className="text-white/55">风险与限制</p><p className="whitespace-pre-wrap text-[#f6c98b]">{a.risk_warning?.trim() || "本流派未提供风险说明，不代表没有风险。"}</p>
        <p className="text-[11px] text-white/40">以上为模型返回的研究内容；依据文本不自动等同于已核验来源。</p>
      </div>
    </details>)}
    {failed.length > 0 && <div className="rounded-lg border border-[#f6c945]/30 p-2.5"><p className="font-medium text-[#f6c945]">未完成的流派（不按中性或零分参与展示）</p>
      <ul className="mt-1 space-y-0.5">{failed.map((a, i) => <li key={i} className="flex justify-between gap-2"><span className="text-white/80">{a.skill_name || a.agent_name}</span><span className="text-white/50">{analysisFailureMessage(a.error)}</span></li>)}</ul></div>}
  </div>;
}

function NoticeTab({ result }: { result: DebateResult }) {
  const n = debateLimitations(result);
  if (!n.highlights.length && !n.diagnostics.length) return <p className="text-white/60">这场辩论没有记录额外的数据限制。</p>;
  return <div className="space-y-2">
    <ul className="space-y-1.5">{n.highlights.map((x, i) => <li key={`${x.label}:${i}`} className={`rounded-lg p-2 ${x.tone === "danger" ? "bg-[#e5534b]/20 text-[#ffb4ae]" : x.tone === "warning" ? "bg-[#f6c945]/15 text-[#f6c945]" : "bg-white/5 text-white/75"}`}><span className="font-medium">{x.label}：</span>{x.message}</li>)}</ul>
    {n.researchOnly && <p className="text-white/50">本次为研究结果，未生成交易执行指令。</p>}
    {n.diagnostics.length > 0 && <details className="text-white/60"><summary className="cursor-pointer">来源与诊断详情</summary><div className="mt-1.5 space-y-2">
      {n.diagnostics.map(d => <div key={d.capability} className="space-y-0.5 break-words"><p className="text-white/80">{d.label} · {d.capability}</p>
        {d.notes.length ? d.notes.map(t => <p key={t} className="whitespace-pre-wrap">{t}</p>) : <p>此历史结果未保存进一步的范围说明。</p>}
        {d.sources.map(s => <p key={s} className="text-white/45">{s}</p>)}
        {d.codes.length > 0 && <p className="text-white/40">诊断代码：{d.codes.join("、")}</p>}</div>)}
    </div></details>}
  </div>;
}

function TechTab({ code }: { code: string }) {
  const q = useTechnicalSupplement(code);
  const d = q.data && q.data.stock_code === code ? q.data : null;
  const num = (v: number | null | undefined) => (v == null ? "—" : v.toFixed(2));
  const shares = (v: number | null) => (v === null ? "—" : `${(v / 10000).toFixed(2)} 万股`);
  const ratio = (v: number | null) => (v === null ? "暂不能计算" : `${v.toFixed(2)} 倍（${v >= 1 ? "+" : ""}${((v - 1) * 100).toFixed(1)}%）`);
  return <div className="space-y-2">
    <div className="flex items-center justify-between"><p className="text-white/60">前复权日线重算的指标 + 成交量对比（不调用 AI）</p>
      <button className={`${chip} ${off}`} disabled={q.isFetching} onClick={() => void q.refetch()}>{q.isFetching ? "读取中…" : "重新读取"}</button></div>
    {q.isPending && <p role="status" className="text-white/60">正在读取前复权日线和成交量…</p>}
    {q.isError && <p role="status" className="text-[#f6c945]">这次没读到补充资料。{d ? "保留上次资料，留意日期。" : "稍后可重新读取。"}</p>}
    {d && <>
      <p className="text-white/50">资料日期：{d.volume.data_date ?? d.adjusted.data_end ?? "暂无"} · 只含已收盘的交易日，非实时</p>
      <div className={box}>
        <p className="font-medium text-white">{d.adjusted.status === "available" ? "前复权数据已补齐" : "前复权数据暂未补齐"}</p>
        {d.adjusted.status === "available" ? <>
          <p className="text-white/55">腾讯 · {d.adjusted.bar_count} 根日线 · {d.adjusted.data_start} 至 {d.adjusted.data_end}</p>
          <div className="mt-1 grid grid-cols-4 gap-1 text-center">{([["MA5", d.adjusted.indicators.at(-1)?.ma.ma5], ["MA20", d.adjusted.indicators.at(-1)?.ma.ma20], ["MA60", d.adjusted.indicators.at(-1)?.ma.ma60], ["RSI14", d.adjusted.indicators.at(-1)?.rsi14]] as const).map(([k, x]) =>
            <div key={k} className="rounded bg-black/30 py-1"><p className="text-[10px] text-white/45">{k}</p><p className="text-white">{num(x)}</p></div>)}</div>
          <p className="mt-1 text-[11px] text-white/45">用同一前复权序列重算均线、RSI、MACD、KDJ，避免把分红除权的跳空当成跌势。</p>
        </> : <p className="text-white/60">{d.adjusted.reason ?? "来源暂未返回可用前复权序列。"}</p>}
      </div>
      <div className={box}>
        <p className="font-medium text-white">{d.volume.status === "available" ? "成交量数据已补齐" : d.volume.status === "partial" ? "成交量已有，比较窗口不完整" : "成交量暂未取得"}</p>
        {d.volume.status !== "unavailable" ? <div className="mt-1 space-y-0.5 text-white/75">
          <p>当日 {shares(d.volume.latest_shares)}</p>
          <p>前 5 日平均 {shares(d.volume.previous5_mean_shares)} · 当日对比 {ratio(d.volume.ratio_to_previous5)}</p>
          <p>前 20 日平均 {shares(d.volume.previous20_mean_shares)} · 当日对比 {ratio(d.volume.ratio_to_previous20)}</p>
          <p className="rounded bg-black/30 p-1.5">{volumeComparisonText(d.volume)}</p>
        </div> : <p className="text-white/60">没有有效日成交量，不能判断是否放量。</p>}
      </div>
      <p className="text-[11px] text-white/45">这是新读取的资料，不会改写历史研究的结论；补齐数据不等于买入条件已满足。</p>
      <details className="text-[11px] text-white/45"><summary className="cursor-pointer">口径与来源</summary><div className="mt-1 space-y-1 break-words"><p>{d.adjusted.methodology}</p><p>{d.volume.methodology}</p><p>{d.methodology}</p><p>读取时间 {d.fetched_at}</p>{Object.entries(d.diagnostics).map(([s, x]) => <p key={s}>{s}：{x}</p>)}</div></details>
    </>}
  </div>;
}
