"use client";
import { T } from "@/components/shared/t";
import { MachineText } from "@/components/shared/machine-text";
import { useLocale } from "@/components/shared/locale-provider";
import { useState } from "react";
import dynamic from "next/dynamic";
import Link from "next/link";
import { useQuery } from "@tanstack/react-query";
import { api } from "@/lib/api/client";
import { useDebounce } from "@/lib/hooks/use-debounce";
import { parseDiscoveryResults, type DiscoveryHit } from "@/lib/discovery-search";
import { parseRankingResult } from "@/lib/discovery-rankings";
import { Glass, SceneMessage, useReducedMotion } from "@/components/three/scene-kit";

const RadarScene = dynamic(() => import("@/components/three/more-worlds").then(m => m.RadarScene), {
  ssr: false, loading: () => <SceneMessage title="正在启动雷达…" />,
});
const KIND: Record<DiscoveryHit["kind"], string> = { stock: "股票", etf: "ETF", industry: "行业", concept: "概念" };
const hrefOf = (h: DiscoveryHit) => h.kind === "stock" ? `/stock/${h.code}` : h.kind === "etf" ? `/3d/etf?code=${h.code}` : `/3d/sector?id=${encodeURIComponent(h.code)}`;

/** 搜索与发现 · 3D：雷达盘上升起今天涨幅榜的股票；左边玻璃面板搜索股票、ETF、行业和概念。 */
export default function SearchWorldPage() {
  const { t: tr } = useLocale();
  const reducedMotion = useReducedMotion();
  const [input, setInput] = useState("");
  const keyword = useDebounce(input.trim(), 300);
  const [selected, setSelected] = useState<string | null>(null);
  const results = useQuery({ queryKey: ["discovery", "search", keyword], queryFn: async () => parseDiscoveryResults(await api.getRaw<unknown>(`/discovery/search?q=${encodeURIComponent(keyword)}`)), enabled: !!keyword, retry: false, staleTime: 60000 });
  const rank = useQuery({ queryKey: ["discovery", "rankings", "change", "latest"], queryFn: async ({ signal }) => parseRankingResult(await api.getRaw<unknown>("/discovery/rankings?metric=change&period=latest&refresh=false", undefined, { signal }), "change", "latest"), retry: false, staleTime: 60000 });
  const items = (rank.data?.data ?? []).slice(0, 20).map(r => ({ code: r.code, name: r.name, value: r.value }));
  const pick = rank.data?.data.find(r => r.code === selected);

  return <div className="relative h-full w-full">
    <div className="absolute inset-0"><RadarScene items={items} selected={selected} onSelect={setSelected} reducedMotion={reducedMotion} /></div>
    {rank.isPending && <div className="pointer-events-none absolute inset-x-0 bottom-28 text-center text-sm text-white/60"><T s={"正在读取涨幅榜…"} /></div>}
    {rank.isError && <div className="absolute inset-x-0 bottom-28 text-center text-sm text-[#ffb4ae]"><T s={"涨幅榜读取失败"} /><T s={" "} /><button className="underline" onClick={() => void rank.refetch()}><T s={"重试"} /></button></div>}

    <Glass className="space-theme absolute left-4 top-20 z-10 w-80 max-h-[calc(100%-7rem)] overflow-y-auto">
      <p className="text-base font-semibold text-white"><T s={"发现雷达"} /></p>
      <input value={input} onChange={e => setInput(e.target.value)} placeholder={tr("股票、ETF、行业或概念，代码或名称")} aria-label={tr("搜索")} className="mt-3 w-full rounded-lg border border-white/15 px-3 py-2 text-sm" />
      {keyword && <div className="mt-2 text-sm">
        {results.isPending && <p className="text-white/60"><T s={"搜索中…"} /></p>}
        {results.isError && <p className="text-[#ffb4ae]"><T s={"搜索失败，请稍后重试"} /></p>}
        {results.data && <>
          {!results.data.data.length && <p className="text-white/60"><T s={"没有找到「{0}」"} v={[keyword]} /></p>}
          <ul className="space-y-1">{results.data.data.slice(0, 12).map(h => <li key={`${h.kind}${h.code}`}><Link href={hrefOf(h)} className="flex justify-between rounded bg-white/5 px-2 py-1.5 hover:bg-white/10"><span className="text-white"><MachineText text={h.name} /> <span className="text-white/45"><T s={h.code} /></span></span><span className="text-xs text-white/50"><T s={KIND[h.kind]} /></span></Link></li>)}</ul>
          {results.data.failed_sources.length > 0 && <p className="mt-1 text-[11px] text-[#f6ad55]"><T s={"部分来源没有响应（{0}），结果可能不全。"} v={[results.data.failed_sources.join("、")]} /></p>}
        </>}
      </div>}
      <p className="mt-3 text-xs text-white/60"><T s={"雷达上升起的是今天涨幅榜前 20：越涨越高，名次越前越靠中心。点柱子看详情。"} /></p>
      {rank.data && <p className="mt-1 text-[11px] text-white/45"><T s={"来源 {0} · {1} · {2}"} v={[rank.data.source, rank.data.fetched_at.slice(5, 16).replace("T", " "), rank.data.scope]} /><T s={rank.data.status !== "ready" && rank.data.reason ? `（${rank.data.reason}）` : ""} /></p>}
    </Glass>

    {pick && <Glass className="absolute right-4 top-20 z-10 w-72">
      <div className="flex items-start justify-between"><p className="text-base font-semibold text-white"><MachineText text={pick.name} /> <span className="text-xs text-white/50"><T s={pick.code} /></span></p><button onClick={() => setSelected(null)} aria-label={tr("关闭")} className="text-white/60 hover:text-white">✕</button></div>
      <p className="mt-1 text-2xl font-semibold" style={{ color: pick.value > 0 ? "#e5534b" : pick.value < 0 ? "#2ea043" : undefined }}><T s={pick.value > 0 ? "+" : ""} /><T s={pick.value.toFixed(2)} />%</p>
      <p className="text-sm text-white/70"><T s={"价格"} /><T s={" "} /><T s={pick.price == null ? "—" : pick.price.toFixed(2)} /></p>
      <p className="text-[11px] text-white/45"><T s={"报价时间 {0}"} v={[pick.quoted_at.slice(5, 16).replace("T", " ")]} /></p>
      <Link href={`/stock/${pick.code}`} className="mt-3 inline-block rounded-full bg-white/15 px-3 py-1 text-xs text-white hover:bg-white/25"><T s={"走进这只股票的 3D 世界 →"} /></Link>
    </Glass>}
  </div>;
}
