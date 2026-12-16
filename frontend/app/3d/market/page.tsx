"use client";
import { T } from "@/components/shared/t";
import { MachineText } from "@/components/shared/machine-text";
import { useLocale } from "@/components/shared/locale-provider";
import { useState } from "react";
import dynamic from "next/dynamic";
import Link from "next/link";
import { useQuery } from "@tanstack/react-query";
import { fetchMarketIndices } from "@/lib/api/market";
import { readSectors } from "@/lib/three/scene-data";
import { changeColor } from "@/lib/three/world";
import { Glass, SceneMessage, useReducedMotion } from "@/components/three/scene-kit";
import { openPanelOnNextPage } from "@/app/app-shell";

const MarketScene = dynamic(() => import("@/components/three/market-scene").then(m => m.MarketScene), {
  ssr: false, loading: () => <SceneMessage title="正在搭指数塔…" />,
});

const why = (e: unknown, fallback: string) => (e instanceof Error && e.message ? e.message : fallback);
const hm = (iso: string | null | undefined) => (iso ? iso.slice(5, 16).replace("T", " ") : "时间未知");

export default function MarketWorldPage() {
  const { t: tr } = useLocale();
  const reducedMotion = useReducedMotion();
  const [picked, setPicked] = useState<string | null>(null);
  const idx = useQuery({ queryKey: ["3d", "indices"], queryFn: fetchMarketIndices, refetchInterval: 60_000, retry: false });
  const sec = useQuery({ queryKey: ["3d", "sectors"], queryFn: readSectors, staleTime: 120_000, retry: false });

  if (idx.isPending) return <SceneMessage title={tr("正在读取三大指数…")} />;
  if (idx.isError) return <SceneMessage title={tr("指数读取失败")}><p className="mb-3 text-white/70"><T s={why(idx.error, "请稍后重试")} /></p><button onClick={() => void idx.refetch()} className="rounded-full bg-white/15 px-4 py-1.5 hover:bg-white/25"><T s={"重试"} /></button></SceneMessage>;
  const indices = idx.data.data;
  if (!indices.length) return <SceneMessage title={tr("数据源这次没给指数数据")} />;
  const meta = idx.data.meta as { status?: string; failed_sources?: string[] };
  const sectors = sec.data?.sectors ?? [];
  const pick = sectors.find(s => s.id === picked);

  return <div className="relative h-full w-full">
    <div className="absolute inset-0"><MarketScene indices={indices} sectors={sectors} onPickSector={setPicked} reducedMotion={reducedMotion} /></div>
    <Glass className="absolute left-4 top-20 z-10 w-72">
      <p className="text-base font-semibold text-white"><T s={"市场总览"} /></p>
      <ul className="mt-2 space-y-1 text-sm">
        {indices.map(ix => <li key={ix.code} className="flex justify-between"><span className="text-white/80"><MachineText text={ix.name} /></span><span style={{ color: changeColor(ix.change_pct) }}><T s={ix.price.toFixed(2)} /> <T s={ix.change_pct > 0 ? "+" : ""} /><T s={ix.change_pct.toFixed(2)} />%</span></li>)}
      </ul>
      <p className="mt-2 text-[11px] text-white/45"><T s={"指数时间 {0} ·"} v={[hm(indices[0]?.as_of)]} /><T s={" "} /><T s={indices.map(i => `${i.name.slice(0, 2)} ${i.source_count} 个来源`).join(" · ")} /></p>
      {meta.status === "partial" && <p className="mt-1 text-[11px] text-[#f6ad55]"><T s={"部分来源失败（"} /><T s={(meta.failed_sources ?? []).join("、") || "未知"} /><T s={"），已用其余来源。"} /></p>}
      <p className="mt-2 text-xs text-white/60"><T s={"塔越高涨得越多，红涨绿跌。两侧是今天涨幅、跌幅最大的行业，点信标看详情。"} /></p>
      {sec.isError && <p className="mt-2 text-xs text-[#ffb4ae]"><T s={"行业榜读取失败：{0}"} v={[why(sec.error, "请稍后重试")]} /></p>}
      {sec.isPending && <p className="mt-2 text-xs text-white/55"><T s={"行业榜读取中…"} /></p>}
      {sec.data && <p className="mt-2 text-[11px] text-white/45"><T s={"行业来源"} /><T s={" "} /><T s={sec.data.source ?? "—"} /> · <T s={hm(sec.data.asOf)} /></p>}
      <Link href="/" onClick={openPanelOnNextPage} className="mt-2 inline-block text-xs text-white/60 underline"><T s={"打开原来的市场总览页"} /></Link>
    </Glass>
    {pick && <Glass className="absolute right-4 top-20 z-10 w-72">
      <div className="flex items-start justify-between"><p className="text-base font-semibold text-white"><MachineText text={pick.name} /></p><button onClick={() => setPicked(null)} aria-label={tr("关闭")} className="text-white/60 hover:text-white">✕</button></div>
      <p className="mt-1 text-sm" style={{ color: changeColor(pick.change_pct) }}><T s={pick.change_pct == null ? "—" : `${pick.change_pct > 0 ? "+" : ""}${pick.change_pct.toFixed(2)}%`} /></p>
      <p className="mt-1 text-xs text-white/60"><T s={"资金流"} /><T s={" "} /><T s={pick.fund_flow == null ? "—" : `${pick.fund_flow > 0 ? "+" : ""}${pick.fund_flow.toFixed(2)}亿`} /></p>
      <div className="mt-3 flex gap-2 text-xs">
        <Link href="/3d/galaxy" className="rounded-full bg-white/15 px-3 py-1 text-white hover:bg-white/25"><T s={"去行业星系"} /></Link>
        <Link href={`/3d/chain?sector=${encodeURIComponent(pick.id)}&name=${encodeURIComponent(pick.name)}`} className="rounded-full bg-white/10 px-3 py-1 text-white/80 hover:bg-white/20"><T s={"产业链 3D"} /></Link>
      </div>
    </Glass>}
  </div>;
}
