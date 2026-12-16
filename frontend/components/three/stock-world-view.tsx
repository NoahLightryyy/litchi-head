"use client";
import { T } from "@/components/shared/t";
import { useLocale } from "@/components/shared/locale-provider";
import { useState } from "react";
import dynamic from "next/dynamic";
import Link from "next/link";
import { useQuery } from "@tanstack/react-query";
import { useCapitalFlow, useFinancials, useIntradayBattlefield, useStockQuote } from "@/lib/hooks/use-stock";
import { useTrustLeaderboard } from "@/lib/hooks/use-debate";
import { intradayReferenceClose } from "@/lib/intraday-percent";
import { IntradayUnavailableError, latestMinuteSession } from "@/lib/intraday-recovery";
import { useFiveDayDisplay } from "@/lib/hooks/use-five-day-display";
import { biasText, RELIABLE, WATCHING, type TrustLike } from "@/lib/three/more-scenes";
import { useRawDaily } from "@/lib/hooks/use-raw-daily";
import { readDebate, readDebateRecords, type DebateTable } from "@/lib/three/scene-data";
import { flowColumns, reportLabel, stations, yuan, type StationId } from "@/lib/three/stock-world";
import { directionColor, directionLabel } from "@/lib/three/world";
import { Glass, SceneMessage } from "./scene-kit";
import type { Battle, Dossier, Load, Pick, Shelf, Tablet } from "./stock-scene";
import { PolicyCard, useRelatedResearch } from "./policy-cards";
import { CompanyCard, DebateRunner, FinanceStatements, NewsCard, useCompanyResearch, useNewsDisplay, WatchToggle } from "./stock-research-cards";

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
  const { t: tr } = useLocale();
  const [focus, setFocus] = useState<StationId | null>(null);
  const [pick, setPick] = useState<Pick | null>(null);
  const [flowDays, setFlowDays] = useState(20);
  const [newsDays, setNewsDays] = useState(30);
  const [policyQ, setPolicyQ] = useState("");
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
  const debate = toLoad<DebateTable>({ ...debateQ, data: debateQ.data ?? undefined, isPending: debateQ.isPending }, () => false, "这只股票还没有完成过 AI 辩论，点右边按钮开一场", "辩论记录读取失败");
  const battleQ = useIntradayBattlefield(code);
  const trustQ = useTrustLeaderboard();
  // 当日分时接口没数据（休市日、盘前、接口故障）时，和二维页一样改用腾讯五日记录里最近一个交易日的分时。
  const intradayMissing = battleQ.error instanceof IntradayUnavailableError;
  const backupQ = useFiveDayDisplay(code, intradayMissing);
  const session = intradayMissing ? latestMinuteSession(backupQ.data, code) : null;
  const battleData: Battle | undefined = battleQ.data ? {
    points: battleQ.data.price_points, ref: intradayReferenceClose(code, quoteQ.data, battleQ.data.price_points), asOf: battleQ.data.as_of,
    source: battleQ.data.canonical_source_id, verified: battleQ.data.verification_status !== "single_source", day: battleQ.data.as_of?.slice(0, 10) ?? null, backup: false,
  } : session ? {
    points: session.points.map(p => ({ timestamp: p.timestamp, close: p.close, cumulative_volume: null })),
    ref: intradayReferenceClose(code, quoteQ.data, session.points), asOf: session.asOf, source: "tencent", verified: false, day: session.day, backup: !session.isToday,
  } : undefined;
  const battle = toLoad<Battle>({
    ...battleQ, data: battleData,
    isPending: battleQ.isPending || (intradayMissing && backupQ.isPending),
    isError: battleQ.isError && !session,
    error: intradayMissing ? new Error("当日和最近交易日的分时都暂未取得") : battleQ.error,
  }, d => d.points.length === 0, "还没有分时数据", "分时读取失败");
  const trust = toLoad<TrustLike[]>(trustQ, d => d.length === 0, "暂无信任度数据（每位分析师至少要有 5 次辩论记录）", "信任度读取失败");
  // 资料馆、公司档案：和卡片共用同一份查询，场景里的书架和光链直接反映卡片里的内容
  const newsQ = useNewsDisplay(code, newsDays);
  const archive = toLoad<Shelf>({ ...newsQ, data: newsQ.data ? {
    counts: { announcement: newsQ.data.items.filter(n => n.kind === "announcement").length, report: newsQ.data.items.filter(n => n.kind === "report").length, mention: newsQ.data.items.filter(n => n.kind === "mention").length },
    latest: newsQ.data.items.slice(0, 3).map(n => ({ title: n.title, kind: n.kind })),
  } : undefined }, d => d.counts.announcement + d.counts.report + d.counts.mention === 0, `近 ${newsDays} 天没检索到新闻或公告`, "资料检索失败");
  const { saved: companyQ } = useCompanyResearch(code);
  const dossier = toLoad<Dossier>({ ...companyQ, data: companyQ.isSuccess ? {
    ready: !!companyQ.data, name: companyQ.data?.company_name ?? (quote.state === "ok" ? quote.data.name : code), niche: companyQ.data?.interpretation.niche.text ?? null,
  } : undefined }, () => false, "", "公司档案读取失败");
  const stockName = quote.state === "ok" ? quote.data.name : code;
  const { query: relatedQ } = useRelatedResearch({ kind: "stock", code, name: stockName }, policyQ);
  const tablet = toLoad<Tablet>({ ...relatedQ, data: relatedQ.data ? {
    policy: relatedQ.data.data.filter(d => d.category === "policy").length, report: relatedQ.data.data.filter(d => d.category === "report").length,
    latest: relatedQ.data.data.filter(d => d.category === "policy").slice(0, 3).map(d => d.title),
  } : undefined }, () => false, "", "政策资料检索失败");
  const station = stations().find(s => s.id === focus);
  const wide = focus === "archive" || focus === "company" || focus === "debate" || focus === "policy";

  return <div className="absolute inset-0">
    <StockScene quote={quote.state === "ok" ? { state: "ok", data: { name: quote.data.name, price: quote.data.price, change_pct: quote.data.change_pct } } : quote}
      bars={bars} flows={flows} reports={reports} debate={debate} battle={battle} trust={trust} archive={archive} dossier={dossier} tablet={tablet}
      flowDays={flowDays} focus={focus} onFocus={id => { setFocus(id); setPick(null); }} onPick={setPick} reducedMotion={reducedMotion} />

    <Glass className="absolute left-4 top-20 z-10 w-72">
      <p className="text-base font-semibold text-white"><T s={quote.state === "ok" ? quote.data.name : code} /> <span className="text-xs text-white/50"><T s={code} /></span></p>
      {quote.state === "ok" && <p className="mt-1 text-[11px] text-white/45"><T s={"报价来源"} /><T s={" "} /><T s={quote.data.source ?? "—"} /> · <T s={quote.data.fetched_at ? quote.data.fetched_at.slice(5, 16).replace("T", " ") : "时间未知"} /><T s={" "} /><T s={"· 单一来源"} /></p>}
      <p className="mt-2 text-xs text-white/60"><T s={"点地上的展台走过去看；点立柱、楼、资金柱看具体数字。拖动旋转，滚轮缩放。"} /></p>
      <div className="mt-3 grid grid-cols-2 gap-1 text-xs">
        {stations().map(s => <button key={s.id} onClick={() => { setFocus(s.id); setPick(null); }} className={`rounded px-2 py-1 text-left ${focus === s.id ? "bg-white/20 text-white" : "bg-white/5 text-white/75 hover:bg-white/10"}`}><T s={s.label} /></button>)}
      </div>
      {quote.state === "ok" && <WatchToggle code={code} name={quote.data.name} />}
      {focus && <button onClick={() => { setFocus(null); setPick(null); }} className="mt-2 text-xs text-white/60 underline"><T s={"回到全景"} /></button>}
    </Glass>

    {station && <Glass className={`absolute right-4 top-20 z-10 max-h-[calc(100%-6rem)] overflow-y-auto ${wide ? "w-[26rem] max-w-[calc(100vw-2rem)]" : "w-80"}`}>
      <div className="flex items-start justify-between gap-2">
        <div><p className="text-base font-semibold text-white"><T s={pick ? pick.title : station.label} /></p>{!pick && <p className="text-xs text-white/55"><T s={station.hint} /></p>}</div>
        {pick && <button onClick={() => setPick(null)} aria-label={tr("返回")} className="text-white/60 hover:text-white">✕</button>}
      </div>
      {pick
        ? <dl className="mt-3 space-y-1 text-sm">{pick.lines.map(([k, v]) => <div key={k} className="flex justify-between gap-3"><dt className="text-white/55"><T s={k} /></dt><dd className="text-right text-white"><T s={v} /></dd></div>)}</dl>
        : station.id === "archive" ? <NewsCard code={code} days={newsDays} onDays={setNewsDays} />
        : station.id === "company" ? <CompanyCard code={code} />
        : station.id === "policy" ? <PolicyCard subject={{ kind: "stock", code, name: stockName }} q={policyQ} onQuery={setPolicyQ} />
        : station.id === "finance" ? <>
          <StationSummary id={station.id} flowDays={flowDays} onFlowDays={setFlowDays} bars={bars} flows={flows} reports={reports} debate={debate} battle={battle} trust={trust} />
          <FinanceStatements code={code} price={quote.state === "ok" ? quote.data.price : null} eps={finQ.data ? finQ.data.map(r => ({ report_date: r.report_date, eps: r.eps ?? null })) : null} /></>
        : station.id === "debate" ? <>
          <DebateRunner code={code} name={quote.state === "ok" ? quote.data.name : code} />
          <StationSummary id={station.id} flowDays={flowDays} onFlowDays={setFlowDays} bars={bars} flows={flows} reports={reports} debate={debate} battle={battle} trust={trust} /></>
        : <StationSummary id={station.id} flowDays={flowDays} onFlowDays={setFlowDays} bars={bars} flows={flows} reports={reports} debate={debate} battle={battle} trust={trust} />}
      {!pick && station.id === "kline" && <Link href={`/3d/kline?code=${code}`} className="mt-3 inline-block rounded-full bg-[#7aa2f7]/80 px-3 py-1 text-xs font-medium text-white hover:bg-[#7aa2f7]"><T s={"进入 K 线馆：翻全部历史、看指标和金叉死叉 →"} /></Link>}
      <p className="mt-3 text-[11px] text-white/40"><T s={"3D 只为直观，精确数字以卡片和「打开页面内容」里的表格为准；不构成投资建议。"} /></p>
    </Glass>}
  </div>;
}

function StationSummary({ id, flowDays, onFlowDays, bars, flows, reports, debate, battle, trust }: { flowDays: number; onFlowDays: (n: number) => void; battle: Load<Battle>; trust: Load<TrustLike[]>; id: StationId; bars: Load<{ date: string; close: number }[]>; flows: Load<{ date: string; main_net_inflow: number; retail_net_inflow: number; institutional_net_inflow: number }[]>; reports: Load<{ report_date: string; roe: number; gross_margin: number | null; net_profit_margin: number; revenue_growth: number; net_profit_growth: number; debt_ratio: number }[]>; debate: Load<DebateTable> }) {
  const load = id === "kline" ? bars : id === "flow" ? flows : id === "finance" ? reports : id === "battle" ? battle : id === "trust" ? trust : debate;
  if (load.state !== "ok") return <p className={`mt-3 text-sm ${load.state === "error" ? "text-[#ffb4ae]" : "text-white/70"}`}><T s={load.state === "loading" ? "读取中…" : load.message} /></p>;
  const rows: [string, string][] = [];
  let foot = "";
  if (id === "kline" && bars.state === "ok") {
    const list = bars.data, last = list[list.length - 1], first = list[Math.max(0, list.length - 60)];
    rows.push(["最新收盘", `${last.close.toFixed(2)}（${last.date}）`], ["近 60 天涨跌", `${(((last.close - first.close) / first.close) * 100).toFixed(2)}%`]);
    foot = "腾讯原始日线（未复权），单一来源。";
  }
  if (id === "flow" && flows.state === "ok") {
    const { columns, total } = flowColumns(flows.data, { limit: flowDays });
    const available = flowColumns(flows.data, { limit: Infinity }).columns.length;
    const options = [20, 60, 120].filter((n, i) => i === 0 || available > [20, 60, 120][i - 1]);
    return <>
      <div className="mt-3 flex items-center gap-1 text-xs">
        <span className="mr-1 text-white/55"><T s={"看最近"} /></span>
        {options.map(n => <button key={n} onClick={() => onFlowDays(n)} className={`rounded px-2 py-0.5 ${flowDays === n ? "bg-white/25 text-white" : "bg-white/5 text-white/70 hover:bg-white/10"}`}><T s={"{0} 天"} v={[Math.min(n, available)]} /></button>)}
      </div>
      <dl className="mt-2 space-y-1 text-sm">
        <div className="flex justify-between"><dt className="text-white/55"><T s={columns[0]?.date ?? "—"} /><T s={" "} /><T s={"起 · {0} 天"} v={[columns.length]} /></dt><dd style={{ color: total > 0 ? "#e5534b" : total < 0 ? "#2ea043" : undefined }}><T s={"合计 {0}"} v={[yuan(total)]} /></dd></div>
      </dl>
      <ul className="mt-2 max-h-56 space-y-0.5 overflow-y-auto pr-1 text-xs">
        {[...columns].reverse().map(c => <li key={c.date} className="flex justify-between gap-2"><span className="text-white/70"><T s={c.date} /></span><span style={{ color: c.color }}><T s={yuan(c.value)} /></span></li>)}
      </ul>
      <p className="mt-2 text-[11px] text-white/45"><T s={"每天的主力净流入，最新在上；数据源最多给 {0} 天。"} v={[available]} /><T s={available <= 1 ? "只有一天通常是刚上市的新股，还没有更早的记录。" : ""} /><T s={"单位换算：1 亿 = 1e8 元。"} /></p>
    </>;
  }
  if (id === "finance" && reports.state === "ok") {
    const r = [...reports.data].sort((a, b) => b.report_date.localeCompare(a.report_date))[0];
    rows.push(["最新报告期", reportLabel(r.report_date)], ["ROE（年内累计）", `${r.roe.toFixed(2)}%`], ["毛利率", r.gross_margin == null ? "—" : `${r.gross_margin.toFixed(2)}%`], ["净利率", `${r.net_profit_margin.toFixed(2)}%`], ["营收同比", `${r.revenue_growth.toFixed(2)}%`], ["净利同比", `${r.net_profit_growth.toFixed(2)}%`], ["资产负债率", `${r.debt_ratio.toFixed(2)}%`]);
    foot = "ROE 是年内累计值，不同季度不能直接比，所以没放进城市里。";
  }
  if (id === "battle" && battle.state === "ok") {
    const b = battle.data, last = b.points[b.points.length - 1], closes = b.points.map(p => p.close);
    rows.push(...(b.backup && b.day ? [["交易日", `${b.day}（最近交易日，今天休市或还没开盘）`] as [string, string]] : []), ["最新", `${last.close.toFixed(2)}（${last.timestamp.slice(11, 16)}）`], [b.backup ? "当日最高 / 最低" : "今日最高 / 最低", `${Math.max(...closes).toFixed(2)} / ${Math.min(...closes).toFixed(2)}`],
      ["昨收", b.ref ? b.ref.toFixed(2) : "日期未对上，不显示"], ["涨跌幅", b.ref ? `${((last.close / b.ref - 1) * 100).toFixed(2)}%` : "—"], ["分钟点数", `${b.points.length}`]);
    foot = `来源 ${b.source ?? "—"} · ${b.verified ? "多源核对" : "单一来源"} · 截至 ${b.asOf ? b.asOf.slice(5, 16).replace("T", " ") : "时间未知"}。光点从开盘跑到最新${b.points.some(p => p.cumulative_volume == null) ? "。备用记录只有价格，没有成交量，所以不画量柱。" : "，点量柱看那几分钟成交。"}`;
  }
  if (id === "trust" && trust.state === "ok") {
    const reliable = trust.data.filter(r => r.is_reliable).length;
    return <>
      <p className="mt-3 text-xs text-white/60"><span style={{ color: RELIABLE }}>■</span><T s={" "} /><T s={"可靠 {0} 位 ·"} v={[reliable]} /><T s={" "} /><span style={{ color: WATCHING }}>■</span><T s={" "} /><T s={"待观察"} /><T s={" "} />{trust.data.length - reliable}<T s={" "} /><T s={"位"} /></p>
      <ul className="mt-2 space-y-0.5 text-xs">{[...trust.data].sort((a, b) => b.win_rate - a.win_rate).map(r => <li key={r.agent_name} className="flex justify-between gap-2"><span className="text-white/80"><T s={r.agent_name} /></span><span className="text-white"><T s={(r.win_rate * 100).toFixed(0)} />% · <T s={biasText(r.confidence_bias)} /></span></li>)}</ul>
      <p className="mt-2 text-[11px] text-white/45"><T s={"这是每位分析师在全部股票上的整体战绩，不只这一只；样本少时参考价值有限。"} /></p>
    </>;
  }
  if (id === "debate" && debate.state === "ok") {
    const t = debate.data;
    rows.push(["共识", t.vote.consensus ?? "—"], ["加权分", t.vote.weighted_score == null ? "—" : t.vote.weighted_score.toFixed(1)], ["置信度", t.vote.confidence == null ? "—" : `${Math.round(t.vote.confidence * 100)}%`]);
    return <>
      <dl className="mt-3 space-y-1 text-sm">{rows.map(([k, v]) => <div key={k} className="flex justify-between"><dt className="text-white/55"><T s={k} /></dt><dd className="text-white"><T s={v} /></dd></div>)}</dl>
      <ul className="mt-2 space-y-0.5 text-xs">{t.analyses.map((a, i) => <li key={i} className="flex justify-between"><span className="text-white/75"><T s={a.skill_name || a.agent_name} /></span><span style={{ color: directionColor(a.success ? a.direction : null) }}><T s={a.success ? directionLabel(a.direction) : "未完成"} /></span></li>)}</ul>
      <p className="mt-2 text-[11px] text-white/45"><T s={"这是过去的一次辩论记录，不是实时建议。"} /></p>
      <Link href={`/3d/debate?session=${encodeURIComponent(t.session_id)}`} className="mt-2 inline-block rounded-full bg-white/15 px-3 py-1 text-xs text-white hover:bg-white/25"><T s={"走进大师圆桌：短中长期判断、入场计划、资金试算 →"} /></Link>
    </>;
  }
  return <>
    <dl className="mt-3 space-y-1 text-sm">{rows.map(([k, v]) => <div key={k} className="flex justify-between gap-3"><dt className="text-white/55"><T s={k} /></dt><dd className="text-right text-white"><T s={v} /></dd></div>)}</dl>
    {foot && <p className="mt-2 text-[11px] text-white/45"><T s={foot} /></p>}
  </>;
}
