"use client";
import { T } from "@/components/shared/t";
import { MachineText } from "@/components/shared/machine-text";
import { useLocale } from "@/components/shared/locale-provider";
import { useState } from "react";
import dynamic from "next/dynamic";
import Link from "next/link";
import { useRetroRecords, useRetroSummary } from "@/lib/hooks/use-retro";
import { OUTCOME_COLORS } from "@/lib/three/more-scenes";
import { UserActionBoard } from "@/components/retro/user-action-board";
import { Glass, SceneMessage, useReducedMotion } from "@/components/three/scene-kit";
import type { RetroRecord } from "@/lib/types/retro";

const CorridorScene = dynamic(() => import("@/components/three/more-worlds").then(m => m.CorridorScene<RetroRecord>), {
  ssr: false, loading: () => <SceneMessage title="正在点亮长廊…" />,
});
const OUTCOME = { correct: "说对了", wrong: "说错了", pending: "待验证" } as const;

/** 研究与复盘 · 3D：时间长廊里每块石碑是一次 AI 研究，高度＝当时的加权分，颜色＝后来的结果。 */
export default function RetroWorldPage() {
  const { t: tr } = useLocale();
  const reducedMotion = useReducedMotion();
  const [selected, setSelected] = useState<string | null>(null);
  const [actions, setActions] = useState(false);
  const records = useRetroRecords({ limit: 200 });
  const summary = useRetroSummary();
  if (records.isPending) return <SceneMessage title={tr("正在读取研究记录…")} />;
  if (records.isError) return <SceneMessage title={tr("研究记录读取失败")}><button onClick={() => void records.refetch()} className="rounded-full bg-white/15 px-4 py-1.5 hover:bg-white/25"><T s={"重试"} /></button></SceneMessage>;
  const list = records.data ?? [];
  const pick = list.find(r => r.record_id === selected);
  const s = summary.data;

  return <div className="relative h-full w-full">
    {list.length > 0
      ? <div className="absolute inset-0"><CorridorScene records={list} selected={selected} onSelect={setSelected} label={r => `${r.stock_name} · ${r.created_at.slice(5, 10)} · ${r.consensus}`} reducedMotion={reducedMotion} /></div>
      : <SceneMessage title={tr("还没有研究记录")}><p className="text-white/70"><T s={"在个股页发起一次 AI 辩论后，这里会出现第一块石碑。"} /></p></SceneMessage>}
    <Glass className="absolute left-4 top-20 z-10 w-80 max-h-[calc(100%-7rem)] overflow-y-auto">
      <p className="text-base font-semibold text-white"><T s={"时间长廊"} /></p>
      <p className="mt-1 text-xs text-white/60"><T s={"每块石碑是一次 AI 研究，从左（早）到右（近）排开。高度＝当时的加权分；顶上的颜色是后来的结果："} /></p>
      <p className="mt-1 text-xs">{(Object.keys(OUTCOME) as (keyof typeof OUTCOME)[]).map(k => <span key={k} className="mr-3"><span style={{ color: OUTCOME_COLORS[k] }}>■</span> <T s={OUTCOME[k]} /></span>)}</p>
      {summary.isError && <p className="mt-2 text-xs text-[#ffb4ae]"><T s={"汇总读取失败"} /></p>}
      {s && <dl className="mt-3 space-y-1 text-sm">
        {([["记录总数", `${s.total_records}`], ["已验证", `${s.closed_records}（对 ${s.win_count} / 错 ${s.loss_count}）`], ["胜率", s.closed_records ? `${(s.win_rate * 100).toFixed(0)}%` : "还没有已验证记录"], ["平均置信度", `${Math.round(s.avg_confidence * 100)}%`]] as [string, string][])
          .map(([k, v]) => <div key={k} className="flex justify-between gap-2"><dt className="text-white/55"><T s={k} /></dt><dd className="text-right text-white"><T s={v} /></dd></div>)}
      </dl>}
      <button onClick={() => setActions(a => !a)} className="mt-3 rounded-full bg-white/15 px-3 py-1 text-xs text-white hover:bg-white/25"><T s={actions ? "收起" : "记录我的实际操作"} /></button>
    </Glass>
    {actions && <Glass className="space-theme absolute bottom-24 left-4 z-20 w-[34rem] max-w-[calc(100%-2rem)] max-h-[55%] overflow-y-auto"><UserActionBoard /></Glass>}
    {pick && <Glass className="absolute right-4 top-20 z-10 w-80">
      <div className="flex items-start justify-between"><p className="text-base font-semibold text-white"><MachineText text={pick.stock_name} /> <span className="text-xs text-white/50"><T s={pick.stock_code} /></span></p><button onClick={() => setSelected(null)} aria-label={tr("关闭")} className="text-white/60 hover:text-white">✕</button></div>
      <p className="mt-1 text-sm" style={{ color: OUTCOME_COLORS[pick.outcome] }}><T s={OUTCOME[pick.outcome]} /></p>
      <dl className="mt-2 space-y-1 text-sm">
        {([["时间", pick.created_at.slice(0, 16).replace("T", " ")], ["共识", pick.consensus], ["加权分", pick.weighted_score.toFixed(1)], ["置信度", `${Math.round(pick.confidence * 100)}%`], ["研究时价格", pick.price_at_debate == null ? "未记录" : pick.price_at_debate.toFixed(2)], ["之后涨跌", pick.actual_return_pct == null ? "待验证" : `${pick.actual_return_pct.toFixed(2)}%`], ["我的操作", pick.user_action ?? "未记录"]] as [string, string][])
          .map(([k, v]) => <div key={k} className="flex justify-between gap-2"><dt className="text-white/55"><T s={k} /></dt><dd className="text-right text-white"><T s={v} /></dd></div>)}
      </dl>
      {pick.notes && <p className="mt-2 whitespace-pre-line rounded bg-white/5 p-2 text-xs text-white/80"><T s={pick.notes} /></p>}
      <div className="mt-3 flex flex-wrap gap-2">
        <Link href={`/3d/debate?session=${encodeURIComponent(pick.session_id)}`} className="rounded-full bg-white/15 px-3 py-1 text-xs text-white hover:bg-white/25"><T s={"回到那次大师圆桌 →"} /></Link>
        <Link href={pick.instrument_type === "etf" ? `/3d/etf?code=${pick.stock_code}` : `/stock/${pick.stock_code}`} className="rounded-full bg-white/10 px-3 py-1 text-xs text-white/80 hover:bg-white/20"><T s={pick.instrument_type === "etf" ? "ETF 3D" : "个股 3D"} /></Link>
      </div>
      <p className="mt-2 text-[11px] text-white/40"><T s={"过去的研究记录，不是实时建议。"} /></p>
    </Glass>}
  </div>;
}
