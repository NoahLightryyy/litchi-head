"use client";
import { T } from "@/components/shared/t";
import { MachineText } from "@/components/shared/machine-text";
import { useLocale } from "@/components/shared/locale-provider";
import { Suspense, useEffect, useMemo, useState } from "react";
import dynamic from "next/dynamic";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { useQuery } from "@tanstack/react-query";
import { api } from "@/lib/api/client";
import { requireEtfKline } from "@/lib/etf-kline";
import { useRawDaily } from "@/lib/hooks/use-raw-daily";
import { useStockQuote } from "@/lib/hooks/use-stock";
import { aggregateRawPeriod, periodLabels, type DisplayPeriod } from "@/lib/raw-period";
import { indicatorView } from "@/lib/three/indicator-signals";
import { DEFAULT_LAYERS, LAYER_LABELS, signalColor, signalPick, signalWord, type Layers } from "@/components/three/indicator-layers";
import { Glass, SceneMessage, useReducedMotion } from "@/components/three/scene-kit";
import type { Pick } from "@/components/three/stock-scene";

const KlineHallScene = dynamic(() => import("@/components/three/kline-hall").then(m => m.KlineHallScene), {
  ssr: false, loading: () => <SceneMessage title="正在搭 K 线馆…" />,
});
const SIZES = [60, 120, 250] as const;

export default function KlineHallPage() {
  const { t: tr } = useLocale(); return <Suspense fallback={<SceneMessage title={tr("正在读取 K 线…")} />}><Hall /></Suspense>; }

/** K 线馆：单独一个场景看 K 线，能往前翻全部历史；指标用全部历史算，翻到哪都不失真。 */
function Hall() {
  const { t: tr } = useLocale();
  const reducedMotion = useReducedMotion();
  const params = useSearchParams();
  const code = params.get("code") ?? "";
  const etf = params.get("kind") === "etf";
  const valid = /^\d{6}$/.test(code);
  const stockQ = useRawDaily(code, 950, valid && !etf);
  const quoteQ = useStockQuote(etf ? "" : code);
  const etfQ = useQuery({ queryKey: ["etf", code, "kline", 730], enabled: valid && etf, retry: false, staleTime: 300_000,
    queryFn: async ({ signal }) => requireEtfKline(await api.getRaw<unknown>(`/etfs/${code}/kline`, { days: "730" }, { signal: AbortSignal.any([signal, AbortSignal.timeout(22_000)]) }), code) });
  const q = etf ? etfQ : stockQ;
  const raw = etf ? etfQ.data?.bars : stockQ.data?.bars;
  const [period, setPeriod] = useState<DisplayPeriod>("daily");
  const [size, setSize] = useState<number>(120);
  const [end, setEnd] = useState<number | null>(null);
  const [layers, setLayers] = useState<Layers>(DEFAULT_LAYERS);
  const [pick, setPick] = useState<Pick | null>(null);
  const rows = useMemo(() => (raw?.length ? aggregateRawPeriod(raw, period) : []), [raw, period]);
  const span = Math.min(size, rows.length);
  const stop = Math.max(span, Math.min(rows.length, end ?? rows.length));
  const bars = useMemo(() => rows.slice(stop - span, stop), [rows, stop, span]);
  const view = useMemo(() => indicatorView(rows, { limit: span, end: stop }), [rows, span, stop]);
  const move = (d: number) => { setEnd(Math.max(span, Math.min(rows.length, stop + d))); setPick(null); };
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.target as HTMLElement)?.closest?.("input,textarea,select")) return;
      if (e.key === "ArrowLeft") { e.preventDefault(); move(-Math.max(1, Math.round(span / 4))); }
      if (e.key === "ArrowRight") { e.preventDefault(); move(Math.max(1, Math.round(span / 4))); }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  });

  if (!valid) return <SceneMessage title={tr("代码格式无效")}><Link href="/3d/search" className="rounded-full bg-white/15 px-4 py-1.5 text-white hover:bg-white/25"><T s={"去搜索"} /></Link></SceneMessage>;
  const back = etf ? `/3d/etf?code=${code}` : `/stock/${code}`;
  if (q.isPending) return <SceneMessage title={tr("正在读取历史 K 线…")} />;
  if (!rows.length) return <SceneMessage title={q.isError ? "K 线读取失败" : "暂无 K 线"}>
    <p className="mb-3 text-white/70"><T s={q.error instanceof Error ? q.error.message : "来源暂时没有返回日线"} /></p>
    <div className="flex justify-center gap-2"><button onClick={() => void q.refetch()} className="rounded-full bg-white/15 px-4 py-1.5 hover:bg-white/25"><T s={"重试"} /></button><Link href={back} className="rounded-full bg-white/10 px-4 py-1.5 hover:bg-white/20"><T s={"返回"} /></Link></div>
  </SceneMessage>;

  const name = etf ? (etfQ.data?.identity.name ?? code) : (quoteQ.data?.name ?? code);
  const digits = etf ? 3 : 2;
  const first = bars[0], last = bars[bars.length - 1];
  const change = ((last.close - first.close) / first.close) * 100;
  const signals = [...view.signals].filter(s => (s.line === "ma" ? layers.ma : layers[s.line])).reverse();
  const source = etf ? `${etfQ.data?.source === "sina" ? "新浪" : "腾讯"} · 场内交易价，不是基金净值` : "腾讯原始日线（未复权），单一来源";

  return <div className="relative h-full w-full">
    <div className="absolute inset-0"><KlineHallScene bars={bars} view={view} layers={layers} digits={digits} volumeUnit={etf ? "份" : "股"} onPick={setPick} reducedMotion={reducedMotion} /></div>
    <Glass className="absolute left-4 top-20 z-10 w-72 max-h-[calc(100%-12rem)] overflow-y-auto">
      <div className="flex items-start justify-between gap-2">
        <div><p className="text-xs text-[#9fb4ff]"><T s={"K 线馆"} /></p><p className="text-base font-semibold text-white"><T s={name} /> <span className="text-xs text-white/50"><T s={code} /></span></p></div>
        <Link href={back} className="shrink-0 rounded-full bg-white/10 px-2.5 py-1 text-xs text-white/80 hover:bg-white/20"><T s={"← 返回"} /></Link>
      </div>
      <div className="mt-3 flex gap-1 text-xs">{(Object.keys(periodLabels) as DisplayPeriod[]).map(p => <button key={p} aria-pressed={period === p} onClick={() => { setPeriod(p); setEnd(null); setPick(null); }} className={`rounded px-2.5 py-1 ${period === p ? "bg-white/25 text-white" : "bg-white/5 text-white/70 hover:bg-white/10"}`}><T s={periodLabels[p]} /></button>)}</div>
      <div className="mt-2 flex items-center gap-1 text-xs"><span className="text-white/50"><T s={"一屏"} /></span>{SIZES.map(n => <button key={n} aria-pressed={size === n} onClick={() => { setSize(n); setPick(null); }} className={`rounded px-2 py-1 ${size === n ? "bg-white/25 text-white" : "bg-white/5 text-white/70 hover:bg-white/10"}`}><T s={"{0} 根"} v={[n]} /></button>)}</div>
      <div className="mt-2 flex flex-wrap gap-1 text-xs">{LAYER_LABELS.map(([k, label]) => <button key={k} aria-pressed={layers[k]} onClick={() => setLayers(l => ({ ...l, [k]: !l[k] }))} className={`rounded px-2 py-1 ${layers[k] ? "bg-[#7aa2f7]/70 text-white" : "bg-white/5 text-white/55 hover:bg-white/10"}`}><T s={label} /></button>)}</div>
      <p className="mt-3 text-xs text-white/60"><T s={"这一屏 {0} → {1}，"} v={[first.date, last.date]} /><span style={{ color: change > 0 ? "#e5534b" : change < 0 ? "#2ea043" : undefined }}><T s={change > 0 ? "+" : ""} /><T s={change.toFixed(2)} />%</span>{view.jumps.length > 0 && <span className="text-[#f6d39b]"><T s={"（含价格跳变，不是真实涨跌）"} /></span>}</p>
      {view.distorted && <p className="mt-3 rounded bg-[#f6ad55]/15 px-2 py-1.5 text-[11px] leading-5 text-[#f6d39b]"><T s={"⚠ 这一段有价格跳变（单根超过 35%，多半是份额拆分或除权）。数据不复权，跳变后 60 根以内的均线、指标和信号都会失真，带“?”的信号别当真。"} /></p>}
      <p className="mt-3 text-xs font-medium text-white/80"><T s={"这一屏的信号（{0}）"} v={[signals.length]} /></p>
      {signals.length ? <ul className="mt-1 space-y-0.5 text-xs">{signals.map(s => <li key={`${s.line}${s.index}${s.kind}`}>
        <button onClick={() => setPick(signalPick(s))} className="flex w-full justify-between gap-2 rounded px-1 py-0.5 text-left hover:bg-white/10">
          <span className="text-white/55"><T s={s.date.slice(2)} /></span><span className="flex-1 text-white/85"><T s={s.title.replace(/金叉|死叉|进入超买区|进入超卖区/, "")} /></span><span className={s.distorted ? "opacity-50" : ""} style={{ color: signalColor(s) }}><T s={signalWord(s)} /><T s={s.distorted ? "?" : ""} /></span>
        </button></li>)}</ul>
        : <p className="mt-1 text-xs text-white/50"><T s={"这一屏没有已打开指标的交叉信号。"} /></p>}
      <p className="mt-3 text-[11px] leading-5 text-white/45"><T s={"金色箭头＝金叉/超卖，银色＝死叉/超买。指标用全部 {0} 根{1}计算，和二维图同一套公式；信号会反复出现、也会失灵，不是涨跌概率。"} v={[rows.length, periodLabels[period]]} /><T s={period !== "daily" && "周线/月线由日线聚合，首尾周期可能不完整。"} /></p>
      <p className="mt-1 text-[11px] text-white/40"><T s={source} /></p>
    </Glass>
    <Glass className="absolute bottom-6 left-1/2 z-10 w-[min(44rem,calc(100%-2rem))] -translate-x-1/2">
      <div className="flex items-center gap-2 text-xs">
        <button onClick={() => move(-span)} disabled={stop <= span} className="rounded bg-white/10 px-2 py-1 text-white/85 hover:bg-white/20 disabled:opacity-40"><T s={"◀ 往前一屏"} /></button>
        <input type="range" aria-label={tr("翻看历史 K 线")} min={span} max={rows.length} value={stop} onChange={e => { setEnd(Number(e.target.value)); setPick(null); }} className="flex-1 accent-[#7aa2f7]" />
        <button onClick={() => move(span)} disabled={stop >= rows.length} className="rounded bg-white/10 px-2 py-1 text-white/85 hover:bg-white/20 disabled:opacity-40"><T s={"往后一屏 ▶"} /></button>
        <button onClick={() => { setEnd(null); setPick(null); }} disabled={stop >= rows.length} className="rounded bg-[#7aa2f7]/70 px-2 py-1 text-white hover:bg-[#7aa2f7] disabled:opacity-40"><T s={"最新"} /></button>
      </div>
      <p className="mt-1 text-center text-[11px] text-white/45"><T s={"共 {0} 根{1}（{2} 起）· 键盘 ← → 也能翻 · 拖动画面转视角、右键平移"} v={[rows.length, periodLabels[period], rows[0].date]} /></p>
    </Glass>
    {pick && <Glass className="absolute right-4 top-20 z-10 w-72">
      <div className="flex items-start justify-between gap-2"><p className="text-base font-semibold text-white"><MachineText text={pick.title} /></p><button onClick={() => setPick(null)} aria-label={tr("关闭")} className="text-white/60 hover:text-white">✕</button></div>
      <dl className="mt-2 space-y-1 text-sm">{pick.lines.map(([a, b]) => <div key={a} className="flex justify-between gap-3"><dt className="shrink-0 text-white/55"><T s={a} /></dt><dd className="text-right text-white"><T s={b} /></dd></div>)}</dl>
    </Glass>}
  </div>;
}
