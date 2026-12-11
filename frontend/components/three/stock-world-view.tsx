"use client";
import { useState } from "react";
import dynamic from "next/dynamic";
import Link from "next/link";
import { useQuery } from "@tanstack/react-query";
import { useCapitalFlow, useFinancials, useStockQuote } from "@/lib/hooks/use-stock";
import { useRawDaily } from "@/lib/hooks/use-raw-daily";
import { readDebate, readDebateRecords, type DebateTable } from "@/lib/three/scene-data";
import { flowColumns, reportLabel, stations, yuan, type StationId } from "@/lib/three/stock-world";
import { directionColor, directionLabel } from "@/lib/three/world";
import { Glass, SceneMessage } from "./scene-kit";
import type { Load, Pick } from "./stock-scene";

const StockScene = dynamic(() => import("./stock-scene").then(m => m.StockScene), {
  ssr: false, loading: () => <SceneMessage title="正在搭展台…" />,
});

const why = (e: unknown, fallback: string) => (e instanceof Error && e.message ? e.message : fallback);

/** 把 react-query 的状态换成展台用的四态；空数组算"没数据"，不当成 0。 */
function toLoad<T>(q: { isPending: boolean; isError: boolean; error: unknown; data: T | undefined }, empty: (d: T) => boolean, emptyText: string, errorText: string): Load<T> {
  if (q.data !== undefined && !empty(q.data)) return { state: "ok", data: q.data };
  if (q.isError) return { state: "error", message: why(q.error, errorText) };
  if (q.isPending) return { state: "loading" };
  return { state: "empty", message: emptyText };
}

/** 个股 3D 世界：中央报价台 + 四个展台。数字始终在卡片里，3D 只负责一眼看出趋势。 */
export function StockWorldView({ code, reducedMotion }: { code: string; reducedMotion: boolean }) {
  const [focus, setFocus] = useState<StationId | null>(null);
  const [pick, setPick] = useState<Pick | null>(null);
  const quoteQ = useStockQuote(code);
  const barsQ = useRawDaily(code, 120);
  const flowQ = useCapitalFlow(code);
  const finQ = useFinancials(code);
  const debateQ = useQuery({
    queryKey: ["3d", "latest-debate", code],
    queryFn: async (): Promise<DebateTable | null> => {
      const latest = (await readDebateRecords()).filter(r => r.stock_code === code).sort((a, b) => b.created_at.localeCompare(a.created_at))[0];
      return latest ? readDebate(latest.session_id) : null;
    },
    retry: false, staleTime: 300_000,
  });

  const quote = toLoad(quoteQ, () => false, "", "报价暂未取得");
  const bars = toLoad({ ...barsQ, data: barsQ.data?.bars }, d => d.length === 0, "暂无日线", "日线读取失败");
  const flows = toLoad(flowQ, d => d.length === 0, "数据源这次没给资金流数据（不是 0）", "资金流读取失败");
  const reports = toLoad(finQ, d => d.length === 0, "暂无财报数据", "财报读取失败");
  const debate = toLoad<DebateTable>({ ...debateQ, data: debateQ.data ?? undefined, isPending: debateQ.isPending }, () => false, "这只股票还没有做过 AI 辩论", "辩论记录读取失败");
  const station = stations().find(s => s.id === focus);

  return <div className="absolute inset-0">
    <StockScene quote={quote.state === "ok" ? { state: "ok", data: { name: quote.data.name, price: quote.data.price, change_pct: quote.data.change_pct } } : quote}
      bars={bars} flows={flows} reports={reports} debate={debate}
      focus={focus} onFocus={id => { setFocus(id); setPick(null); }} onPick={setPick} reducedMotion={reducedMotion} />

    <Glass className="absolute left-4 top-20 z-10 w-72">
      <p className="text-base font-semibold text-white">{quote.state === "ok" ? quote.data.name : code} <span className="text-xs text-white/50">{code}</span></p>
      {quote.state === "ok" && <p className="mt-1 text-[11px] text-white/45">报价来源 {quote.data.source ?? "—"} · {quote.data.fetched_at ? quote.data.fetched_at.slice(5, 16).replace("T", " ") : "时间未知"} · 单一来源</p>}
      <p className="mt-2 text-xs text-white/60">点地上的展台走过去看；点立柱、楼、资金柱看具体数字。拖动旋转，滚轮缩放。</p>
      <div className="mt-3 grid grid-cols-2 gap-1 text-xs">
        {stations().map(s => <button key={s.id} onClick={() => { setFocus(s.id); setPick(null); }} className={`rounded px-2 py-1 text-left ${focus === s.id ? "bg-white/20 text-white" : "bg-white/5 text-white/75 hover:bg-white/10"}`}>{s.label}</button>)}
      </div>
      {focus && <button onClick={() => { setFocus(null); setPick(null); }} className="mt-2 text-xs text-white/60 underline">回到全景</button>}
    </Glass>

    {station && <Glass className="absolute right-4 top-20 z-10 w-80 max-h-[calc(100%-6rem)] overflow-y-auto">
      <div className="flex items-start justify-between gap-2">
        <div><p className="text-base font-semibold text-white">{pick ? pick.title : station.label}</p>{!pick && <p className="text-xs text-white/55">{station.hint}</p>}</div>
        {pick && <button onClick={() => setPick(null)} aria-label="返回" className="text-white/60 hover:text-white">✕</button>}
      </div>
      {pick
        ? <dl className="mt-3 space-y-1 text-sm">{pick.lines.map(([k, v]) => <div key={k} className="flex justify-between gap-3"><dt className="text-white/55">{k}</dt><dd className="text-right text-white">{v}</dd></div>)}</dl>
        : <StationSummary id={station.id} bars={bars} flows={flows} reports={reports} debate={debate} />}
      <p className="mt-3 text-[11px] text-white/40">3D 只为直观，精确数字以卡片和「打开页面内容」里的表格为准；不构成投资建议。</p>
    </Glass>}
  </div>;
}

function StationSummary({ id, bars, flows, reports, debate }: { id: StationId; bars: Load<{ date: string; close: number }[]>; flows: Load<{ date: string; main_net_inflow: number; retail_net_inflow: number; institutional_net_inflow: number }[]>; reports: Load<{ report_date: string; roe: number; gross_margin: number | null; net_profit_margin: number; revenue_growth: number; net_profit_growth: number; debt_ratio: number }[]>; debate: Load<DebateTable> }) {
  const load = id === "kline" ? bars : id === "flow" ? flows : id === "finance" ? reports : debate;
  if (load.state !== "ok") return <p className={`mt-3 text-sm ${load.state === "error" ? "text-[#ffb4ae]" : "text-white/70"}`}>{load.state === "loading" ? "读取中…" : load.message}</p>;
  const rows: [string, string][] = [];
  let foot = "";
  if (id === "kline" && bars.state === "ok") {
    const list = bars.data, last = list[list.length - 1], first = list[Math.max(0, list.length - 60)];
    rows.push(["最新收盘", `${last.close.toFixed(2)}（${last.date}）`], ["近 60 天涨跌", `${(((last.close - first.close) / first.close) * 100).toFixed(2)}%`]);
    foot = "腾讯原始日线（未复权），单一来源。";
  }
  if (id === "flow" && flows.state === "ok") {
    const { columns, total } = flowColumns(flows.data);
    rows.push(["天数", `${columns.length} 天`], ["主力合计", yuan(total)], ["最近一天", `${columns.at(-1)?.date ?? "—"} ${yuan(columns.at(-1)?.value)}`]);
    foot = "单位换算：1 亿 = 1e8 元。";
  }
  if (id === "finance" && reports.state === "ok") {
    const r = [...reports.data].sort((a, b) => b.report_date.localeCompare(a.report_date))[0];
    rows.push(["最新报告期", reportLabel(r.report_date)], ["ROE（年内累计）", `${r.roe.toFixed(2)}%`], ["毛利率", r.gross_margin == null ? "—" : `${r.gross_margin.toFixed(2)}%`], ["净利率", `${r.net_profit_margin.toFixed(2)}%`], ["营收同比", `${r.revenue_growth.toFixed(2)}%`], ["净利同比", `${r.net_profit_growth.toFixed(2)}%`], ["资产负债率", `${r.debt_ratio.toFixed(2)}%`]);
    foot = "ROE 是年内累计值，不同季度不能直接比，所以没放进城市里。";
  }
  if (id === "debate" && debate.state === "ok") {
    const t = debate.data;
    rows.push(["共识", t.vote.consensus ?? "—"], ["加权分", t.vote.weighted_score == null ? "—" : t.vote.weighted_score.toFixed(1)], ["置信度", t.vote.confidence == null ? "—" : `${Math.round(t.vote.confidence * 100)}%`]);
    return <>
      <dl className="mt-3 space-y-1 text-sm">{rows.map(([k, v]) => <div key={k} className="flex justify-between"><dt className="text-white/55">{k}</dt><dd className="text-white">{v}</dd></div>)}</dl>
      <ul className="mt-2 space-y-0.5 text-xs">{t.analyses.map((a, i) => <li key={i} className="flex justify-between"><span className="text-white/75">{a.skill_name || a.agent_name}</span><span style={{ color: directionColor(a.success ? a.direction : null) }}>{a.success ? directionLabel(a.direction) : "未完成"}</span></li>)}</ul>
      <p className="mt-2 text-[11px] text-white/45">这是过去的一次辩论记录，不是实时建议。</p>
      <Link href={`/3d/debate?session=${encodeURIComponent(t.session_id)}`} className="mt-2 inline-block rounded-full bg-white/15 px-3 py-1 text-xs text-white hover:bg-white/25">走进大师圆桌 →</Link>
    </>;
  }
  return <>
    <dl className="mt-3 space-y-1 text-sm">{rows.map(([k, v]) => <div key={k} className="flex justify-between gap-3"><dt className="text-white/55">{k}</dt><dd className="text-right text-white">{v}</dd></div>)}</dl>
    {foot && <p className="mt-2 text-[11px] text-white/45">{foot}</p>}
  </>;
}
