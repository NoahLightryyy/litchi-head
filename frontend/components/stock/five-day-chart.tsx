"use client";
import { T } from "@/components/shared/t";
import { useStockQuote } from "@/lib/hooks/use-stock";
import { useFiveDayDisplay } from "@/lib/hooks/use-five-day-display";
import type { SemanticZoom } from "@/lib/chart-zoom";
import { IntradayLineChart } from "./intraday-line-chart";

export function FiveDayChart({code, zoom}: {code: string; zoom: SemanticZoom}) {
  const query = useFiveDayDisplay(code);
  const data = query.data;
  const quote = useStockQuote(code);
  return <div className="space-y-3">
    <div className="flex flex-wrap justify-between gap-2 text-xs text-text-muted"><span><T s={"五日分时 · 腾讯 · 未复权核验"} /></span>
      <button className="text-accent-blue" disabled={query.isFetching} onClick={() => void query.refetch()}><T s={"刷新五日分时"} /></button></div>
    {query.isPending && <p role="status" className="h-72 flex items-center justify-center"><T s={"正在获取五日分钟走势…"} /></p>}
    {query.isError && !data && <p role="alert" className="p-6 border border-accent-red/30 rounded"><T s={"五日分钟数据暂不可用，可点击刷新重试，或切换日 K。"} /></p>}
    {data?.status === "empty" && <p role="status" className="p-6"><T s={"来源没有返回五日分钟记录。"} /></p>}
    {query.isError && data && <p role="status" className="text-xs text-accent-gold"><T s={"刷新未成功，保留上次五日分时；请留意下方交易日期。"} /></p>}
    {data?.status === "partial" && <>
      <p className="text-xs text-text-muted"><T s={data.days[0]} /> — <T s={data.days.at(-1)} /><T s={" "} /><T s={"· 实际 {0} 个交易日 · {1} 个分钟点"} v={[data.days.length, data.points.length]} /></p>
      {(data.days.length < 5 || data.incomplete_days.length > 0 || data.missing_days.length > 0) &&
        <p role="status" className="text-xs text-accent-gold"><T s={"来源记录不完整："} /><T s={data.days.length < 5 ? `仅返回 ${data.days.length} 日；` : ""} /><T s={data.incomplete_days.length ? `分钟不完整 ${data.incomplete_days.join("、")}；` : ""} /><T s={data.missing_days.length ? `缺交易日 ${data.missing_days.join("、")}` : ""} /><T s={"只画已返回的点。"} /></p>}
      <IntradayLineChart points={data.points} multiDay zoom={zoom} reference={quote.data} />
      <p className="text-xs text-text-muted"><T s={"日期标记分隔交易日；休市时间压缩，跨日连线仅连接端点，不代表夜间成交。来源与行情时间见图表标签。"} /></p>
    </>}
  </div>;
}
