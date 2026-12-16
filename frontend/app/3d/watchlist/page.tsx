"use client";
import { T } from "@/components/shared/t";
import { MachineText } from "@/components/shared/machine-text";
import { useLocale } from "@/components/shared/locale-provider";
import { useState } from "react";
import dynamic from "next/dynamic";
import Link from "next/link";
import { useQueries } from "@tanstack/react-query";
import { useResearchList } from "@/lib/hooks/use-research-list";
import { fetchQuote } from "@/lib/api/stocks";
import { changeColor } from "@/lib/three/world";
import { Glass, SceneMessage, useReducedMotion } from "@/components/three/scene-kit";

const WatchScene = dynamic(() => import("@/components/three/watch-scene").then(m => m.WatchScene), {
  ssr: false, loading: () => <SceneMessage title="正在排好轨道…" />,
});

const MAX = 24; // 太多会挤成一团，3D 里只画前 24 只

export default function WatchWorldPage() {
  const { t: tr } = useLocale();
  const reducedMotion = useReducedMotion();
  const { entries, error } = useResearchList();
  const [selected, setSelected] = useState<string | null>(null);
  const shown = entries.slice(0, MAX);
  const quotes = useQueries({ queries: shown.map(e => ({ queryKey: ["stocks", e.code, "quote"], queryFn: async () => { const q = await fetchQuote(e.code); if (!q || q.code !== e.code) throw new Error("报价暂未取得"); return q; }, retry: false, refetchInterval: 60_000, staleTime: 15_000 })) });

  if (error) return <SceneMessage title={tr("本机自选数据无法读取")}><p className="text-white/70"><T s={error} /></p></SceneMessage>;
  if (!entries.length) return <SceneMessage title={tr("还没有自选股")}><p className="mb-3 text-white/70"><T s={"先在自选页加一只你关心的股票。"} /></p><Link href="/watchlist" className="rounded-full bg-white/15 px-4 py-1.5 text-white hover:bg-white/25"><T s={"去添加"} /></Link></SceneMessage>;

  const stocks = shown.map((e, i) => ({ code: e.code, name: e.name, change_pct: quotes[i]?.data?.change_pct ?? null }));
  const failed = quotes.filter(q => q.isError).length;
  const pending = quotes.filter(q => q.isPending).length;
  const i = shown.findIndex(e => e.code === selected);
  const pick = i >= 0 ? shown[i] : null;
  const pq = i >= 0 ? quotes[i] : null;

  return <div className="relative h-full w-full">
    <div className="absolute inset-0"><WatchScene stocks={stocks} selected={selected} onSelect={setSelected} reducedMotion={reducedMotion} /></div>
    <Glass className="absolute left-4 top-20 z-10 w-72">
      <p className="text-base font-semibold text-white"><T s={"自选轨道"} /></p>
      <p className="mt-1 text-xs text-white/60"><T s={"每颗行星是一只自选股：红涨绿跌，涨跌越大越亮，灰色＝还没拿到报价。鼠标停上去它会停下，点它看详情。"} /></p>
      <p className="mt-2 text-xs text-white/70"><T s={"共 {0} 只"} v={[entries.length]} /><T s={entries.length > MAX ? `，3D 里画前 ${MAX} 只` : ""} /></p>
      {pending > 0 && <p className="mt-1 text-xs text-white/55"><T s={"{0} 只报价读取中…"} v={[pending]} /></p>}
      {failed > 0 && <p className="mt-1 text-xs text-[#ffb4ae]"><T s={"{0} 只报价没取到（显示为灰色，不是平盘）"} v={[failed]} /></p>}
      <Link href="/watchlist" className="mt-2 inline-block text-xs text-white/60 underline"><T s={"打开原来的自选页（添加、备注）"} /></Link>
    </Glass>
    {pick && <Glass className="absolute right-4 top-20 z-10 w-80">
      <div className="flex items-start justify-between"><p className="text-base font-semibold text-white"><MachineText text={pick.name} /> <span className="text-xs text-white/50"><T s={pick.code} /></span></p><button onClick={() => setSelected(null)} aria-label={tr("关闭")} className="text-white/60 hover:text-white">✕</button></div>
      {pq?.data ? <>
        <p className="mt-1 text-2xl font-semibold" style={{ color: changeColor(pq.data.change_pct) }}><T s={pq.data.price.toFixed(2)} /> <span className="text-base"><T s={pq.data.change_pct > 0 ? "+" : ""} /><T s={pq.data.change_pct.toFixed(2)} />%</span></p>
        <p className="text-[11px] text-white/45"><T s={"来源"} /><T s={" "} /><T s={pq.data.source ?? "—"} /> · <T s={pq.data.fetched_at ? pq.data.fetched_at.slice(5, 16).replace("T", " ") : "时间未知"} /><T s={" "} /><T s={"· 单一来源"} /></p>
      </> : <p className="mt-1 text-sm text-white/60"><T s={pq?.isError ? "报价没取到" : "报价读取中…"} /></p>}
      {pick.note && <p className="mt-3 whitespace-pre-line rounded bg-white/5 p-2 text-sm text-white/85"><MachineText text={pick.note} /></p>}
      <Link href={`/stock/${pick.code}`} className="mt-3 inline-block rounded-full bg-white/15 px-3 py-1 text-xs text-white hover:bg-white/25"><T s={"走进这只股票的 3D 世界 →"} /></Link>
    </Glass>}
  </div>;
}
