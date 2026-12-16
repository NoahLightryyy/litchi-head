"use client";
import { T } from "@/components/shared/t";
import { useLocale } from "@/components/shared/locale-provider";
import { Suspense, useState } from "react";
import dynamic from "next/dynamic";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { useQuery } from "@tanstack/react-query";
import { api } from "@/lib/api/client";
import { parseEtfDetail } from "@/lib/etf-display";
import { requireEtfKline } from "@/lib/etf-kline";
import { readDebate, readDebateRecords, type DebateTable } from "@/lib/three/scene-data";
import { stations, type StationId } from "@/lib/three/stock-world";
import { directionColor, directionLabel } from "@/lib/three/world";
import { PolicyCard, useRelatedResearch } from "@/components/three/policy-cards";
import { DebateRunner, HoldingsCard, NewsCard, useEtfHoldings, useNewsDisplay } from "@/components/three/stock-research-cards";
import { useFiveDayDisplay } from "@/lib/hooks/use-five-day-display";
import { latestMinuteSession } from "@/lib/intraday-recovery";
import { useTrustLeaderboard } from "@/lib/hooks/use-debate";
import { biasText, type TrustLike } from "@/lib/three/more-scenes";
import { Glass, SceneMessage, useReducedMotion } from "@/components/three/scene-kit";
import type { Battle, Holdings, Load, Pick, Shelf, Tablet } from "@/components/three/stock-scene";

const StockScene = dynamic(() => import("@/components/three/stock-scene").then(m => m.StockScene), {
  ssr: false, loading: () => <SceneMessage title="正在搭展台…" />,
});
const ONLY: StationId[] = ["kline", "battle", "holdings", "debate", "trust", "archive", "policy"];
const NONE = { state: "empty", message: "ETF 不适用" } as const;
const why = (e: unknown, f: string) => (e instanceof Error && e.message ? e.message : f);
const time = (v: string) => new Date(v).toLocaleString("zh-CN", { timeZone: "Asia/Shanghai", hour12: false });

export default function EtfWorldPage() {
  const { t: tr } = useLocale(); return <Suspense fallback={<SceneMessage title={tr("正在读取 ETF…")} />}><EtfWorld /></Suspense>; }

/** ETF · 3D：中央报价台 + K 线山脉、盘中战场、大师圆桌、信任擂台、资料馆、政策馆。价格是场内交易价，不是基金净值。资金流和财报对 ETF 不适用，不摆展台。 */
function EtfWorld() {
  const { t: tr } = useLocale();
  const reducedMotion = useReducedMotion();
  const code = useSearchParams().get("code") ?? "";
  const valid = /^\d{6}$/.test(code);
  const [policyQ, setPolicyQ] = useState("");
  const [focus, setFocus] = useState<StationId | null>(null);
  const [pick, setPick] = useState<Pick | null>(null);
  const [newsDays, setNewsDays] = useState(30);
  const detail = useQuery({ queryKey: ["etf", code], enabled: valid, retry: false, staleTime: 30000, queryFn: async ({ signal }) => parseEtfDetail(await api.getRaw<unknown>(`/etfs/${code}`, undefined, { signal }), code) });
  const kline = useQuery({ queryKey: ["etf", code, "kline", 730], enabled: valid, retry: false, staleTime: 300_000, queryFn: async ({ signal }) => requireEtfKline(await api.getRaw<unknown>(`/etfs/${code}/kline`, { days: "730" }, { signal: AbortSignal.any([signal, AbortSignal.timeout(22_000)]) }), code) });
  const debateQ = useQuery({ queryKey: ["3d", "latest-debate", code], enabled: valid, retry: false, staleTime: 300_000,
    queryFn: async (): Promise<DebateTable | null> => { const r = (await readDebateRecords()).filter(x => x.stock_code === code).sort((a, b) => b.created_at.localeCompare(a.created_at))[0]; return r ? readDebate(r.session_id) : null; } });
  const fiveQ = useFiveDayDisplay(code, valid);
  const trustQ = useTrustLeaderboard();
  const newsQ = useNewsDisplay(code, newsDays);
  const etfName = detail.data?.identity.name ?? code;
  const { query: relatedQ } = useRelatedResearch({ kind: "etf", code, name: etfName }, policyQ);
  const holdingsQ = useEtfHoldings(code, valid);
  if (!valid) return <SceneMessage title={tr("ETF 代码格式无效")}><Link href="/3d/search" className="rounded-full bg-white/15 px-4 py-1.5 text-white hover:bg-white/25"><T s={"去搜索"} /></Link></SceneMessage>;

  const d = detail.data, q = d?.quote;
  const quote: Load<{ name: string; price: number; change_pct: number; digits: number }> = q && d ? { state: "ok", data: { name: d.identity.name, price: q.price, change_pct: q.change_pct, digits: 3 } }
    : detail.isError ? { state: "error", message: why(detail.error, "ETF 读取失败") } : detail.isPending ? { state: "loading" } : { state: "empty", message: "暂无可核验报价" };
  const bars: Load<NonNullable<typeof kline.data>["bars"]> = kline.data?.status === "ready" && kline.data.bars.length ? { state: "ok", data: kline.data.bars }
    : kline.isError ? { state: "error", message: why(kline.error, "ETF K线读取失败") } : kline.isPending ? { state: "loading" } : { state: "empty", message: "所选区间暂无 ETF 日线" };
  const debate: Load<DebateTable> = debateQ.data ? { state: "ok", data: debateQ.data } : debateQ.isError ? { state: "error", message: "辩论记录读取失败" } : debateQ.isPending ? { state: "loading" } : { state: "empty", message: "这只 ETF 还没有完成过 AI 辩论，点右边按钮开一场" };
  // 盘中：腾讯五日分钟记录里最近一个交易日（休市日就是上一个交易日）；只有当天才拿前收画基准面
  const session = latestMinuteSession(fiveQ.data, code);
  const battle: Load<Battle> = session ? { state: "ok", data: { points: session.points.map(p => ({ timestamp: p.timestamp, close: p.close, cumulative_volume: null })),
    ref: session.isToday && q ? q.previous_close : null, asOf: session.asOf, source: "tencent", verified: false, day: session.day, backup: !session.isToday } }
    : fiveQ.isError ? { state: "error", message: why(fiveQ.error, "分时读取失败") } : fiveQ.isPending ? { state: "loading" } : { state: "empty", message: "最近交易日的分时暂未取得" };
  const trust: Load<TrustLike[]> = trustQ.data?.length ? { state: "ok", data: trustQ.data } : trustQ.isError ? { state: "error", message: "信任度读取失败" } : trustQ.isPending ? { state: "loading" } : { state: "empty", message: "暂无信任度数据（每位分析师至少要有 5 次辩论记录）" };
  const items = newsQ.data?.items ?? [];
  const archive: Load<Shelf> = items.length ? { state: "ok", data: { counts: { announcement: items.filter(n => n.kind === "announcement").length, report: items.filter(n => n.kind === "report").length, mention: items.filter(n => n.kind === "mention").length }, latest: items.slice(0, 3).map(n => ({ title: n.title, kind: n.kind })) } }
    : newsQ.isError ? { state: "error", message: "资料检索失败" } : newsQ.isPending ? { state: "loading" } : { state: "empty", message: `近 ${newsDays} 天没检索到新闻或公告` };
  const docs = relatedQ.data?.data ?? [];
  const tablet: Load<Tablet> = relatedQ.data ? { state: "ok", data: { policy: docs.filter(x => x.category === "policy").length, report: docs.filter(x => x.category === "report").length, latest: docs.filter(x => x.category === "policy").slice(0, 3).map(x => x.title) } }
    : relatedQ.isError ? { state: "error", message: "政策资料检索失败" } : { state: "loading" };
  const hd = holdingsQ.data;
  const holdings: Load<Holdings> = holdingsQ.isPending ? { state: "loading" } : holdingsQ.isError ? { state: "error", message: "持仓读取失败" }
    : hd === "not-deployed" || !hd ? { state: "empty", message: "后端还没有持仓接口" }
    : hd.status === "available" ? { state: "ok", data: { quarter: hd.quarter ?? "", items: hd.holdings.map(h => ({ name: h.name, weight: h.nav_weight_pct })) } }
    : { state: hd.status === "empty" ? "empty" : "error", message: hd.status === "empty" ? "没有披露股票持仓" : "持仓暂未取得" };
  const station = stations(ONLY).find(s => s.id === focus);
  const wide = focus === "debate" || focus === "archive" || focus === "policy" || focus === "holdings";
  const k = kline.data;

  return <div className="relative h-full w-full">
    <div className="absolute inset-0"><StockScene only={ONLY} quote={quote} bars={bars} flows={NONE} reports={NONE} debate={debate} battle={battle} trust={trust} archive={archive} tablet={tablet} holdings={holdings}
      focus={focus} onFocus={id => { setFocus(id); setPick(null); }} onPick={setPick} reducedMotion={reducedMotion} /></div>
    <Glass className="absolute left-4 top-20 z-10 w-80 max-h-[calc(100%-7rem)] overflow-y-auto">
      <p className="text-xs text-[#9fb4ff]"><T s={"场内 ETF"} /></p>
      <p className="text-base font-semibold text-white"><T s={d?.identity.name ?? code} /> <span className="text-xs text-white/50"><T s={code} /><T s={d ? ` · ${d.identity.exchange === "SH" ? "上海" : "深圳"}` : ""} /></span></p>
      {q && <dl className="mt-2 grid grid-cols-2 gap-x-3 gap-y-1 text-xs">{([["前收", q.previous_close], ["今开", q.open], ["最高", q.high], ["最低", q.low]] as [string, number | null][]).map(([l, v]) => <div key={l} className="flex justify-between"><dt className="text-white/55"><T s={l} /></dt><dd className="text-white"><T s={v == null ? "—" : v.toFixed(3)} /></dd></div>)}</dl>}
      {q && <p className="mt-1 text-[11px] text-white/45"><T s={"报价 {0} · {1} · 场内交易价格，非基金净值"} v={[time(q.quoted_at), q.source_name]} /></p>}
      {detail.isError && <p className="mt-1 text-xs text-[#ffb4ae]"><T s={why(detail.error, "ETF 读取失败")} /></p>}
      {d?.limitations.map(t => <p key={t} className="mt-1 text-[11px] text-white/45"><T s={t} /></p>)}
      <div className="mt-3 grid grid-cols-2 gap-1 text-xs">{stations(ONLY).map(s => <button key={s.id} onClick={() => { setFocus(s.id); setPick(null); }} className={`rounded px-2 py-1 text-left ${focus === s.id ? "bg-white/20 text-white" : "bg-white/5 text-white/75 hover:bg-white/10"}`}><T s={s.label} /></button>)}</div>
      <p className="mt-2 text-[11px] text-white/45"><T s={"ETF 没有财报，资金流数据源也不覆盖 ETF，所以不摆这两个展台。最近一期季报的前十大持仓在「持仓馆」。"} /></p>
    </Glass>
    {station && <Glass className={`absolute right-4 top-20 z-10 max-h-[calc(100%-7rem)] overflow-y-auto ${wide && !pick ? "w-[28rem] max-w-[calc(100vw-2rem)]" : "w-80"}`}>
      <div className="flex items-start justify-between gap-2"><p className="text-base font-semibold text-white"><T s={pick ? pick.title : station.label} /></p>{pick && <button onClick={() => setPick(null)} aria-label={tr("返回")} className="text-white/60 hover:text-white">✕</button>}</div>
      {pick ? <dl className="mt-3 space-y-1 text-sm">{pick.lines.map(([a, b]) => <div key={a} className="flex justify-between gap-3"><dt className="text-white/55"><T s={a} /></dt><dd className="text-right text-white"><T s={b} /></dd></div>)}</dl>
        : station.id === "kline" ? (k && bars.state === "ok"
          ? <><p className="mt-2 text-xs text-white/70"><T s={k.source === "tencent" ? "腾讯" : "新浪"} /><T s={" "} /><T s={"· 不复权 · {0} — {1} · 最近 60 根日线；成交量单位：份。点立柱看当天开高低收。"} v={[k.data_start, k.data_end]} /></p>
            <Link href={`/3d/kline?code=${code}&kind=etf`} className="mt-3 inline-block rounded-full bg-[#7aa2f7]/80 px-3 py-1 text-xs font-medium text-white hover:bg-[#7aa2f7]"><T s={"进入 K 线馆：翻全部历史、看指标和金叉死叉 →"} /></Link></>
          : <p className="mt-2 text-sm text-white/70"><T s={bars.state === "loading" ? "读取中…" : bars.state === "ok" ? "" : bars.message} /></p>)
        : station.id === "battle" ? (battle.state === "ok" ? <>
          <dl className="mt-3 space-y-1 text-sm">{([["交易日", `${battle.data.day ?? "—"}${battle.data.backup ? "（最近交易日）" : ""}`], ["最新", battle.data.points.at(-1)!.close.toFixed(3)],
            ["最高", Math.max(...battle.data.points.map(p => p.close)).toFixed(3)], ["最低", Math.min(...battle.data.points.map(p => p.close)).toFixed(3)], ["前收", battle.data.ref == null ? "非当天，不画基准面" : battle.data.ref.toFixed(3)]] as [string, string][]).map(([a, b]) => <div key={a} className="flex justify-between"><dt className="text-white/55"><T s={a} /></dt><dd className="text-white"><T s={b} /></dd></div>)}</dl>
          <p className="mt-2 text-[11px] text-white/45"><T s={"腾讯五日分钟记录 · 单一来源 · 场内价格，非净值；没有分钟成交量，所以不画量柱。截至"} /><T s={" "} /><T s={time(battle.data.asOf ?? "")} /></p>
        </> : <p className="mt-2 text-sm text-white/70"><T s={battle.state === "loading" ? "读取中…" : battle.message} /></p>)
        : station.id === "trust" ? (trust.state === "ok" ? <>
          <ul className="mt-3 space-y-0.5 text-xs">{[...trust.data].sort((a, b) => b.win_rate - a.win_rate).map(r => <li key={r.agent_name} className="flex justify-between gap-2"><span className="text-white/80"><T s={r.agent_name} /></span><span className="text-white"><T s={(r.win_rate * 100).toFixed(0)} />% · <T s={biasText(r.confidence_bias)} /></span></li>)}</ul>
          <p className="mt-2 text-[11px] text-white/45"><T s={"每位分析师在全部股票和 ETF 上的整体战绩，样本少时参考价值有限。"} /></p>
        </> : <p className="mt-2 text-sm text-white/70"><T s={trust.state === "loading" ? "读取中…" : trust.message} /></p>)
        : station.id === "holdings" ? <HoldingsCard code={code} />
        : station.id === "archive" ? <NewsCard code={code} days={newsDays} onDays={setNewsDays} />
        : station.id === "policy" ? <PolicyCard subject={{ kind: "etf", code, name: etfName }} q={policyQ} onQuery={setPolicyQ} />
        : debate.state === "ok" ? <>
          <DebateRunner code={code} name={etfName} kind="etf" />
          <dl className="mt-3 space-y-1 text-sm">{([["共识", debate.data.vote.consensus ?? "—"], ["加权分", debate.data.vote.weighted_score == null ? "—" : debate.data.vote.weighted_score.toFixed(1)], ["置信度", debate.data.vote.confidence == null ? "—" : `${Math.round(debate.data.vote.confidence * 100)}%`]] as [string, string][]).map(([a, b]) => <div key={a} className="flex justify-between"><dt className="text-white/55"><T s={a} /></dt><dd className="text-white"><T s={b} /></dd></div>)}</dl>
          <ul className="mt-2 space-y-0.5 text-xs">{debate.data.analyses.map((a, i) => <li key={i} className="flex justify-between"><span className="text-white/75"><T s={a.skill_name || a.agent_name} /></span><span style={{ color: directionColor(a.success ? a.direction : null) }}><T s={a.success ? directionLabel(a.direction) : "未完成"} /></span></li>)}</ul>
          <Link href={`/3d/debate?session=${encodeURIComponent(debate.data.session_id)}`} className="mt-2 inline-block rounded-full bg-white/15 px-3 py-1 text-xs text-white hover:bg-white/25"><T s={"走进大师圆桌 →"} /></Link>
          <p className="mt-2 text-[11px] text-white/45"><T s={"过去的一次辩论记录，不是实时建议。"} /></p>
        </> : <><DebateRunner code={code} name={etfName} kind="etf" /><p className="mt-2 text-sm text-white/70"><T s={debate.state === "loading" ? "读取中…" : debate.message} /></p></>}
      <p className="mt-3 text-[11px] text-white/40"><T s={"3D 只为直观，不构成投资建议。"} /></p>
    </Glass>}
  </div>;
}
