"use client";

import { T } from "@/components/shared/t";
import { useLocale } from "@/components/shared/locale-provider";
import { useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { priceJumps } from "@/lib/price-jumps";
import { api } from "@/lib/api/client";
import { etfKlineSnapshotNote, requireEtfKline, type EtfKline } from "@/lib/etf-kline";
import { aggregateRawPeriod, periodLabels, type DisplayPeriod } from "@/lib/raw-period";
import { CandlestickChart } from "@/components/stock/candlestick-chart";

const sources = { tencent: "腾讯", sina: "新浪" };
export function EtfKlineContent({ data, pending, failed, paused, error, period }: {
  data?: EtfKline; pending: boolean; failed: boolean; paused: boolean; error?: string; period: DisplayPeriod;
}) {
  const bars = useMemo(() => data ? aggregateRawPeriod(data.bars, period) : [], [data, period]);
  const available = data?.status === "ready" && bars.length > 0;
  const jumps = useMemo(() => data ? priceJumps(data.bars) : [], [data]);
  return <div className="space-y-3">
    {paused ? <p role="status" className="text-sm text-text-muted"><T s={"当前离线。"} /><T s={available ? "保留上次取得的历史行情。" : "联网后可重试。"} /></p>
      : pending ? <p role="status" className="py-6 text-sm text-text-muted"><T s={"正在读取 ETF 历史行情…"} /></p>
      : failed && <p role="alert" className="text-sm"><T s={error || "ETF K线读取失败，请重试。"} /><T s={available && "下方保留上次成功的图表，行情日期未更新。"} /></p>}
    {data?.status === "empty" && !failed && <p role="status" className="py-4 text-sm text-text-muted"><T s={"所选区间暂无 ETF 日线，来源可能尚未提供该基金的日线记录。"} /></p>}
    {available && <>
      <p className="text-xs text-text-muted"><T s={"{0} · 不复权 · 成交量单位：份 · {1} — {2} · {3} 根{4}"} v={[sources[data.source!], data.data_start, data.data_end, bars.length, periodLabels[period]]} /></p>
      <p className="text-xs text-text-muted"><T s={"展示场内交易价格，非基金净值。"} /><T s={period !== "daily" && "周线／月线由已取得日线聚合，首尾周期可能不完整。"} /></p>
      <p className="text-sm text-text-secondary"><T s={etfKlineSnapshotNote(data)} /></p>
      <CandlestickChart data={bars} pricePrecision={3} priceUnit="元" volumeLabel="成交量（份）" jumps={jumps} />
    </>}
    {data && <details className="text-xs leading-6 text-text-muted">
      <summary className="cursor-pointer"><T s={"K线来源与统计口径"} /></summary>
      <div className="mt-2 space-y-1">
        <p><T s={"请求区间：{0} — {1}；采集时间："} v={[data.requested_start, data.requested_end]} /><T s={new Date(data.fetched_at).toLocaleString("zh-CN", { timeZone: "Asia/Shanghai", hour12: false })} /><T s={"（北京时间）。"} /></p>
        {data.limitations.map((item, index) => <p key={index}><T s={item} /></p>)}
        {data.diagnostics.map((item, index) => <p key={`${item.source}:${index}`}><T s={sources[item.source]} />：<T s={{ success: "可用", empty: "暂无数据", failed: "调用失败" }[item.status]} /><T s={item.error_code ? `（${item.error_code}）` : ""} /></p>)}
      </div>
    </details>}
  </div>;
}

export function EtfKlinePanel({ code }: { code: string }) {
  const { t: tr } = useLocale();
  const [period, setPeriod] = useState<DisplayPeriod>("daily");
  const query = useQuery({
    queryKey: ["etf", code, "kline", 730], retry: false, staleTime: 300_000,
    queryFn: async ({ signal }) => requireEtfKline(await api.getRaw<unknown>(`/etfs/${code}/kline`, { days: "730" },
      { signal: AbortSignal.any([signal, AbortSignal.timeout(22_000)]) }), code),
  });
  return <section aria-label={tr("ETF K线")} className="rounded-xl border border-bg-tertiary bg-bg-secondary p-5 space-y-4">
    <div className="flex flex-wrap items-center justify-between gap-3">
      <h2 className="font-semibold"><T s={"ETF K线"} /></h2>
      <div className="flex items-center gap-3">
        <div className="flex gap-1 rounded-md bg-bg-tertiary p-0.5">{(["daily", "weekly", "monthly"] as const).map(value => <button key={value} type="button" aria-pressed={period === value} onClick={() => setPeriod(value)} className={`rounded px-3 py-1 text-xs ${period === value ? "bg-accent-blue text-white" : "text-text-secondary"}`}><T s={periodLabels[value]} /></button>)}</div>
        <button type="button" disabled={query.isFetching || query.isPaused} onClick={() => void query.refetch()} className="text-sm text-accent-blue disabled:opacity-50"><T s={query.isFetching ? "正在读取…" : "刷新K线"} /></button>
      </div>
    </div>
    <EtfKlineContent data={query.data} pending={query.isPending} failed={query.isError} paused={query.isPaused} error={query.error?.message} period={period} />
  </section>;
}
