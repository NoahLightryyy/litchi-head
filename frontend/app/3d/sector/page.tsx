"use client";
import { T } from "@/components/shared/t";
import { MachineText } from "@/components/shared/machine-text";
import { useLocale } from "@/components/shared/locale-provider";
import { Suspense, useState } from "react";
import dynamic from "next/dynamic";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { useSectorDetail } from "@/lib/hooks/use-market";
import { MarketDataNotice } from "@/components/macro/market-data-notice";
import { PolicyCard } from "@/components/three/policy-cards";
import { Glass, SceneMessage, useReducedMotion } from "@/components/three/scene-kit";
import type { SectorStock } from "@/lib/types/market";

const SectorCityScene = dynamic(() => import("@/components/three/more-worlds").then(m => m.SectorCityScene<SectorStock>), {
  ssr: false, loading: () => <SceneMessage title="正在盖板块城…" />,
});
const HEAT = { high: "高", medium: "中", low: "低" } as const;
const pct = (v: number | null | undefined) => (v == null ? "—" : `${v > 0 ? "+" : ""}${v.toFixed(2)}%`);
const tone = (v: number | null | undefined) => (v == null || v === 0 ? undefined : v > 0 ? "#e5534b" : "#2ea043");

export default function SectorWorldPage() {
  const { t: tr } = useLocale(); return <Suspense fallback={<SceneMessage title={tr("正在读取板块…")} />}><Sector /></Suspense>; }

/** 板块详情 · 3D：板块城。中间是板块，成分股是一圈楼（涨的往上、跌的往下）；AI 分析、政策资料在玻璃面板里，产业链进 3D 产业链。 */
function Sector() {
  const { t: tr } = useLocale();
  const reducedMotion = useReducedMotion();
  const id = useSearchParams().get("id") ?? "";
  const [policyQ, setPolicyQ] = useState("");
  const [selected, setSelected] = useState<string | null>(null);
  const [panel, setPanel] = useState<"ai" | "related" | null>(null);
  const q = useSectorDetail(id);
  const sector = q.data?.data;
  if (!id) return <SceneMessage title={tr("先选一个板块")}><Link href="/3d/galaxy" className="rounded-full bg-white/15 px-4 py-1.5 text-white hover:bg-white/25"><T s={"去行业星系"} /></Link></SceneMessage>;
  if (q.isPending) return <SceneMessage title={tr("正在读取板块…")} />;
  if (!sector) return <SceneMessage title={q.isError ? "板块读取失败" : "没有找到这个板块"}><p className="mb-3 text-white/70"><T s={q.error instanceof Error ? q.error.message : "请稍后重试"} /></p><button onClick={() => void q.refetch()} className="rounded-full bg-white/15 px-4 py-1.5 hover:bg-white/25"><T s={"重试"} /></button></SceneMessage>;
  const pick = sector.stocks.find(s => s.code === selected);
  const drawn = sector.stocks.filter(s => Number.isFinite(s.change_pct)).length;

  return <div className="relative h-full w-full">
    <div className="absolute inset-0"><SectorCityScene name={sector.name} changePct={sector.change_pct} stocks={sector.stocks} selected={selected} onSelect={setSelected} reducedMotion={reducedMotion} /></div>
    <Glass className="absolute left-4 top-20 z-10 w-80 max-h-[calc(100%-7rem)] overflow-y-auto">
      <p className="text-base font-semibold text-white"><MachineText text={sector.name} /> <span className="text-xs text-white/45"><T s={sector.id} /></span></p>
      <dl className="mt-2 space-y-1 text-sm">
        <div className="flex justify-between"><dt className="text-white/55"><T s={"涨跌幅"} /></dt><dd style={{ color: tone(sector.change_pct) }}><T s={pct(sector.change_pct)} /></dd></div>
        <div className="flex justify-between"><dt className="text-white/55"><T s={"资金流"} /></dt><dd style={{ color: tone(sector.fund_flow) }}><T s={sector.fund_flow == null ? "—" : `${sector.fund_flow > 0 ? "+" : ""}${sector.fund_flow.toFixed(2)} 亿`} /></dd></div>
        <div className="flex justify-between"><dt className="text-white/55"><T s={"热度"} /></dt><dd className="text-white"><T s={HEAT[sector.heat] ?? sector.heat} /></dd></div>
        <div className="flex justify-between"><dt className="text-white/55"><T s={"成分股"} /></dt><dd className="text-white"><T s={"{0} 只"} v={[sector.stocks.length]} /><T s={sector.stocks.length > 36 ? `（画涨跌最靠前/靠后的 36 只）` : ""} /></dd></div>
      </dl>
      <p className="mt-2 text-xs text-white/60"><T s={"每栋楼是一只成分股：涨的往上长、跌的往下沉（每 1% 一截，±10% 封顶）。点楼看详情。"} /><T s={drawn < sector.stocks.length ? ` ${sector.stocks.length - drawn} 只没有涨跌数据，没画。` : ""} /></p>
      <div className="space-theme mt-2 text-xs"><MarketDataNotice meta={q.data?.meta} refreshError={q.isError} /></div>
      <div className="mt-3 flex flex-wrap gap-2 text-xs">
        <Link href={`/3d/chain?sector=${encodeURIComponent(sector.id)}&name=${encodeURIComponent(sector.name)}`} className="rounded-full bg-[#7aa2f7]/80 px-3 py-1 font-medium text-white hover:bg-[#7aa2f7]"><T s={"产业链 3D →"} /></Link>
        <button onClick={() => setPanel(p => (p === "ai" ? null : "ai"))} className="rounded-full bg-white/10 px-3 py-1 text-white/85 hover:bg-white/20"><T s={"AI 分析"} /></button>
        <button onClick={() => setPanel(p => (p === "related" ? null : "related"))} className="rounded-full bg-white/10 px-3 py-1 text-white/85 hover:bg-white/20"><T s={"政策与相关资料"} /></button>
      </div>
    </Glass>
    {panel === "ai" && <Glass className="absolute bottom-24 left-4 z-20 w-[34rem] max-w-[calc(100%-2rem)] max-h-[45%] overflow-y-auto">
      <div className="flex justify-between"><p className="font-semibold text-white"><T s={"AI 板块分析"} /></p><button onClick={() => setPanel(null)} aria-label={tr("关闭")} className="text-white/60 hover:text-white">✕</button></div>
      <p className="mt-2 whitespace-pre-line text-sm leading-6 text-white/85"><T s={sector.ai_analysis || "暂无 AI 分析。"} /></p>
      <p className="mt-2 text-[11px] text-white/40"><T s={"AI 生成，仅供研究参考，不构成投资建议。"} /></p>
    </Glass>}
    {panel === "related" && <Glass className="absolute bottom-24 left-4 z-20 w-[30rem] max-w-[calc(100%-2rem)] max-h-[50%] overflow-y-auto"><p className="text-base font-semibold text-white"><T s={"政策馆"} /></p><PolicyCard subject={{ kind: "sector", code: sector.id, name: sector.name }} q={policyQ} onQuery={setPolicyQ} /></Glass>}
    {pick && <Glass className="absolute right-4 top-20 z-10 w-72">
      <div className="flex items-start justify-between"><p className="text-base font-semibold text-white"><MachineText text={pick.name} /> <span className="text-xs text-white/50"><T s={pick.code} /></span></p><button onClick={() => setSelected(null)} aria-label={tr("关闭")} className="text-white/60 hover:text-white">✕</button></div>
      <p className="mt-1 text-2xl font-semibold" style={{ color: tone(pick.change_pct) }}><T s={pick.price.toFixed(2)} /> <span className="text-base"><T s={pct(pick.change_pct)} /></span></p>
      <dl className="mt-2 space-y-1 text-sm">
        <div className="flex justify-between"><dt className="text-white/55"><T s={"资金流"} /></dt><dd style={{ color: tone(pick.fund_flow) }}><T s={pick.fund_flow == null ? "—" : `${pick.fund_flow.toFixed(2)} 亿`} /></dd></div>
        {pick.ai_rating && <div className="flex justify-between"><dt className="text-white/55"><T s={"AI 评级"} /></dt><dd className="text-white"><T s={pick.ai_rating} /></dd></div>}
      </dl>
      <Link href={`/stock/${pick.code}`} className="mt-3 inline-block rounded-full bg-white/15 px-3 py-1 text-xs text-white hover:bg-white/25"><T s={"走进这只股票的 3D 世界 →"} /></Link>
    </Glass>}
  </div>;
}
