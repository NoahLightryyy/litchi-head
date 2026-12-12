"use client";
import { useLocale } from "@/components/shared/locale-provider";
import { T } from "@/components/shared/t";
import type { SemanticZoom } from "@/lib/chart-zoom";
import { useRawDaily } from "@/lib/hooks/use-raw-daily";
import { aggregateRawPeriod, periodLabels, type DisplayPeriod } from "@/lib/raw-period";
import { priceJumps } from "@/lib/price-jumps";
import { CandlestickChart } from "./candlestick-chart";

export function RawDailyChart({code, zoom, period = "daily"}: {code:string; zoom?: SemanticZoom; period?: DisplayPeriod}) {
  const { t: tr } = useLocale();
  const label = periodLabels[period];
  const days = period === "daily" ? 240 : 900;
  const query = useRawDaily(code, days);
  return <section className="space-y-3" aria-label={tr(String((`腾讯备用不复权${label}`) || "")) || undefined}>
    <div className="flex flex-wrap items-start gap-3 text-xs text-text-muted">
      <span className="rounded bg-bg-tertiary px-2 py-1"><T s={"不复权"} /></span>
      <span className="py-1"><T s={"腾讯 ·"} /><T s={" "} /><T s={period === "daily" ? "备用日线" : `日线聚合${label}`} /></span>
      <details className="ml-auto max-w-lg py-1">
        <summary className="cursor-pointer text-accent-blue"><T s={"数据说明"} /></summary>
        <p className="mt-2 leading-relaxed"><T s={"原前复权{0}当前不可用，使用腾讯历史日线。不复权保留当日实际成交价格，除权除息可能形成价格跳空；不与前复权序列拼接，仅展示已结束交易日。"} v={[label]} /></p>
      </details>
    </div>
    {query.isPending ? <p role="status"><T s={"正在获取备用{0}…"} v={[label]} /></p> : query.isError ? <p role="alert"><T s={"备用{0}也未取得有效数据，请稍后重试。"} v={[label]} /></p> : <>
      <p className="text-xs text-text-muted"><T s={"{0} — {1} · {2} 根日线"} v={[query.data.start, query.data.end, query.data.bars.length]} /></p>
      {period !== "daily" && <p className="text-xs text-text-muted"><T s={"按已取得日线聚合为 {0} 根{1}；首尾周期可能不完整，交易日覆盖尚未核验，不含今日行情。"} v={[aggregateRawPeriod(query.data.bars, period).length, label]} /></p>}
      <CandlestickChart data={aggregateRawPeriod(query.data.bars, period)} zoom={zoom} jumps={priceJumps(query.data.bars)} />
    </>}
    <button disabled={query.isFetching} className="text-sm text-accent-blue" onClick={() => void query.refetch()}><T s={"刷新备用{0}"} v={[label]} /></button>
  </section>;
}
