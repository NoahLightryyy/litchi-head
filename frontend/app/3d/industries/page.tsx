"use client";
import { T } from "@/components/shared/t";
import { MachineText } from "@/components/shared/machine-text";
import { useLocale } from "@/components/shared/locale-provider";
import { useMemo, useState } from "react";
import dynamic from "next/dynamic";
import Link from "next/link";
import { useQuery } from "@tanstack/react-query";
import { readSectors } from "@/lib/three/scene-data";
import { Glass, SceneMessage, useReducedMotion } from "@/components/three/scene-kit";

const TideScene = dynamic(() => import("@/components/three/more-worlds").then(m => m.TideScene), {
  ssr: false, loading: () => <SceneMessage title="正在涨潮…" />,
});
const CATS = [["all", "全部板块"], ["industry", "行业"], ["concept", "概念"]] as const;

/** 行业研究 · 3D：资金潮汐。右边红柱往上＝净流入最多，左边绿柱往下＝净流出最多；点柱子看详情、进产业链。 */
export default function IndustriesWorldPage() {
  const { t: tr } = useLocale();
  const reducedMotion = useReducedMotion();
  const [cat, setCat] = useState<(typeof CATS)[number][0]>("all");
  const [selected, setSelected] = useState<string | null>(null);
  const q = useQuery({ queryKey: ["3d", "sectors"], queryFn: readSectors, staleTime: 60_000, retry: false });
  const shown = useMemo(() => (q.data?.sectors ?? []).filter(s => cat === "all" || s.category === cat), [q.data, cat]);
  if (q.isPending) return <SceneMessage title={tr("正在读取板块资金…")} />;
  if (q.isError) return <SceneMessage title={tr("板块数据读取失败")}><p className="mb-3 text-white/70"><T s={q.error instanceof Error ? q.error.message : "请稍后重试"} /></p><button onClick={() => void q.refetch()} className="rounded-full bg-white/15 px-4 py-1.5 hover:bg-white/25"><T s={"重试"} /></button></SceneMessage>;
  const pick = shown.find(s => s.id === selected);
  const withFlow = shown.filter(s => s.fund_flow != null).length;

  return <div className="relative h-full w-full">
    <div className="absolute inset-0"><TideScene sectors={shown} selected={selected} onSelect={setSelected} reducedMotion={reducedMotion} /></div>
    <Glass className="absolute left-4 top-20 z-10 w-80">
      <p className="text-base font-semibold text-white"><T s={"资金潮汐"} /></p>
      <p className="mt-1 text-xs text-white/60"><T s={"右边红柱往上＝今天净流入最多的 12 个板块，左边绿柱往下＝净流出最多的 12 个。柱子高度是资金量（单位亿元，接口原样），不是涨跌幅。"} /></p>
      <div className="mt-3 flex gap-1 text-xs">{CATS.map(([id, label]) => <button key={id} aria-pressed={cat === id} onClick={() => { setCat(id); setSelected(null); }} className={`rounded-full px-3 py-1 ${cat === id ? "bg-white/25 text-white" : "bg-white/5 text-white/60 hover:bg-white/10"}`}><T s={label} /></button>)}</div>
      <p className="mt-2 text-[11px] text-white/45"><T s={"共 {0} 个板块，{1} 个有资金数据 · 来源"} v={[shown.length, withFlow]} /><T s={" "} /><T s={q.data.source ?? "—"} /> · <T s={q.data.asOf ? q.data.asOf.slice(5, 16).replace("T", " ") : "时间未知"} /><T s={" "} /><T s={"· 分类沿用数据源口径"} /></p>
      <Link href="/3d/galaxy" className="mt-2 inline-block text-xs text-white/60 underline"><T s={"按涨跌看：去行业星系"} /></Link>
    </Glass>
    {pick && <Glass className="absolute right-4 top-20 z-10 w-72">
      <div className="flex items-start justify-between"><p className="text-base font-semibold text-white"><MachineText text={pick.name} /></p><button onClick={() => setSelected(null)} aria-label={tr("关闭")} className="text-white/60 hover:text-white">✕</button></div>
      <dl className="mt-2 space-y-1 text-sm">
        <div className="flex justify-between"><dt className="text-white/55"><T s={"净流入"} /></dt><dd style={{ color: (pick.fund_flow ?? 0) >= 0 ? "#e5534b" : "#2ea043" }}><T s={pick.fund_flow == null ? "—" : `${pick.fund_flow.toFixed(2)} 亿`} /></dd></div>
        <div className="flex justify-between"><dt className="text-white/55"><T s={"涨跌幅"} /></dt><dd style={{ color: (pick.change_pct ?? 0) > 0 ? "#e5534b" : (pick.change_pct ?? 0) < 0 ? "#2ea043" : undefined }}><T s={pick.change_pct == null ? "—" : `${pick.change_pct > 0 ? "+" : ""}${pick.change_pct.toFixed(2)}%`} /></dd></div>
        <div className="flex justify-between"><dt className="text-white/55"><T s={"分类"} /></dt><dd className="text-white"><T s={pick.category === "concept" ? "概念" : pick.category === "industry" ? "行业" : pick.category || "—"} /></dd></div>
      </dl>
      <Link href={`/3d/chain?sector=${encodeURIComponent(pick.id)}&name=${encodeURIComponent(pick.name)}`} className="mt-3 inline-block rounded-full bg-[#7aa2f7]/80 px-3 py-1 text-xs font-medium text-white hover:bg-[#7aa2f7]"><T s={"产业链 3D →"} /></Link>
      <Link href={`/3d/sector?id=${encodeURIComponent(pick.id)}`} className="ml-2 mt-3 inline-block rounded-full bg-white/10 px-3 py-1 text-xs text-white/85 hover:bg-white/20"><T s={"板块城 3D"} /></Link>
    </Glass>}
  </div>;
}
