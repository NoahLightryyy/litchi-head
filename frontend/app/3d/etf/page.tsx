"use client";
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
import { PolicyCard } from "@/components/three/policy-cards";
import { Glass, SceneMessage, useReducedMotion } from "@/components/three/scene-kit";
import type { Load, Pick } from "@/components/three/stock-scene";

const StockScene = dynamic(() => import("@/components/three/stock-scene").then(m => m.StockScene), {
  ssr: false, loading: () => <SceneMessage title="正在搭展台…" />,
});
const ONLY: StationId[] = ["kline", "debate"];
const NONE = { state: "empty", message: "ETF 不适用" } as const;
const why = (e: unknown, f: string) => (e instanceof Error && e.message ? e.message : f);
const time = (v: string) => new Date(v).toLocaleString("zh-CN", { timeZone: "Asia/Shanghai", hour12: false });

export default function EtfWorldPage() { return <Suspense fallback={<SceneMessage title="正在读取 ETF…" />}><EtfWorld /></Suspense>; }

/** ETF · 3D：中央报价台 + K 线山脉 + 大师圆桌。价格是场内交易价，不是基金净值。 */
function EtfWorld() {
  const reducedMotion = useReducedMotion();
  const code = useSearchParams().get("code") ?? "";
  const valid = /^\d{6}$/.test(code);
  const [policyQ, setPolicyQ] = useState("");
  const [focus, setFocus] = useState<StationId | null>(null);
  const [pick, setPick] = useState<Pick | null>(null);
  const [related, setRelated] = useState(false);
  const detail = useQuery({ queryKey: ["etf", code], enabled: valid, retry: false, staleTime: 30000, queryFn: async ({ signal }) => parseEtfDetail(await api.getRaw<unknown>(`/etfs/${code}`, undefined, { signal }), code) });
  const kline = useQuery({ queryKey: ["etf", code, "kline", 730], enabled: valid, retry: false, staleTime: 300_000, queryFn: async ({ signal }) => requireEtfKline(await api.getRaw<unknown>(`/etfs/${code}/kline`, { days: "730" }, { signal: AbortSignal.any([signal, AbortSignal.timeout(22_000)]) }), code) });
  const debateQ = useQuery({ queryKey: ["3d", "latest-debate", code], enabled: valid, retry: false, staleTime: 300_000,
    queryFn: async (): Promise<DebateTable | null> => { const r = (await readDebateRecords()).filter(x => x.stock_code === code).sort((a, b) => b.created_at.localeCompare(a.created_at))[0]; return r ? readDebate(r.session_id) : null; } });
  if (!valid) return <SceneMessage title="ETF 代码格式无效"><Link href="/3d/search" className="rounded-full bg-white/15 px-4 py-1.5 text-white hover:bg-white/25">去搜索</Link></SceneMessage>;

  const d = detail.data, q = d?.quote;
  const quote: Load<{ name: string; price: number; change_pct: number; digits: number }> = q && d ? { state: "ok", data: { name: d.identity.name, price: q.price, change_pct: q.change_pct, digits: 3 } }
    : detail.isError ? { state: "error", message: why(detail.error, "ETF 读取失败") } : detail.isPending ? { state: "loading" } : { state: "empty", message: "暂无可核验报价" };
  const bars: Load<NonNullable<typeof kline.data>["bars"]> = kline.data?.status === "ready" && kline.data.bars.length ? { state: "ok", data: kline.data.bars }
    : kline.isError ? { state: "error", message: why(kline.error, "ETF K线读取失败") } : kline.isPending ? { state: "loading" } : { state: "empty", message: "所选区间暂无 ETF 日线" };
  const debate: Load<DebateTable> = debateQ.data ? { state: "ok", data: debateQ.data } : debateQ.isError ? { state: "error", message: "辩论记录读取失败" } : debateQ.isPending ? { state: "loading" } : { state: "empty", message: "这只 ETF 还没有做过 AI 辩论" };
  const station = stations(ONLY).find(s => s.id === focus);
  const k = kline.data;

  return <div className="relative h-full w-full">
    <div className="absolute inset-0"><StockScene only={ONLY} quote={quote} bars={bars} flows={NONE} reports={NONE} debate={debate} battle={NONE} trust={NONE}
      focus={focus} onFocus={id => { setFocus(id); setPick(null); }} onPick={setPick} reducedMotion={reducedMotion} /></div>
    <Glass className="absolute left-4 top-20 z-10 w-80 max-h-[calc(100%-7rem)] overflow-y-auto">
      <p className="text-xs text-[#9fb4ff]">场内 ETF</p>
      <p className="text-base font-semibold text-white">{d?.identity.name ?? code} <span className="text-xs text-white/50">{code}{d ? ` · ${d.identity.exchange === "SH" ? "上海" : "深圳"}` : ""}</span></p>
      {q && <dl className="mt-2 grid grid-cols-2 gap-x-3 gap-y-1 text-xs">{([["前收", q.previous_close], ["今开", q.open], ["最高", q.high], ["最低", q.low]] as [string, number | null][]).map(([l, v]) => <div key={l} className="flex justify-between"><dt className="text-white/55">{l}</dt><dd className="text-white">{v == null ? "—" : v.toFixed(3)}</dd></div>)}</dl>}
      {q && <p className="mt-1 text-[11px] text-white/45">报价 {time(q.quoted_at)} · {q.source_name} · 场内交易价格，非基金净值</p>}
      {detail.isError && <p className="mt-1 text-xs text-[#ffb4ae]">{why(detail.error, "ETF 读取失败")}</p>}
      {d?.limitations.map(t => <p key={t} className="mt-1 text-[11px] text-white/45">{t}</p>)}
      <div className="mt-3 grid grid-cols-2 gap-1 text-xs">{stations(ONLY).map(s => <button key={s.id} onClick={() => { setFocus(s.id); setPick(null); }} className={`rounded px-2 py-1 text-left ${focus === s.id ? "bg-white/20 text-white" : "bg-white/5 text-white/75 hover:bg-white/10"}`}>{s.label}</button>)}</div>
      <button onClick={() => setRelated(r => !r)} className="mt-2 rounded-full bg-[#f6c945]/20 px-3 py-1 text-xs text-[#f6c945] hover:bg-[#f6c945]/30">{related ? "收起政策馆" : "📜 政策馆：相关政策、AI 解读、核验证据与历史持仓"}</button>
    </Glass>
    {related && <Glass className="absolute bottom-24 left-4 z-20 w-[30rem] max-w-[calc(100%-2rem)] max-h-[50%] overflow-y-auto"><p className="text-base font-semibold text-white">政策馆</p><PolicyCard subject={{ kind: "etf", code: code, name: d?.identity.name ?? code }} q={policyQ} onQuery={setPolicyQ} /></Glass>}
    {station && <Glass className="absolute right-4 top-20 z-10 w-80 max-h-[calc(100%-7rem)] overflow-y-auto">
      <div className="flex items-start justify-between gap-2"><p className="text-base font-semibold text-white">{pick ? pick.title : station.label}</p>{pick && <button onClick={() => setPick(null)} aria-label="返回" className="text-white/60 hover:text-white">✕</button>}</div>
      {pick ? <dl className="mt-3 space-y-1 text-sm">{pick.lines.map(([a, b]) => <div key={a} className="flex justify-between gap-3"><dt className="text-white/55">{a}</dt><dd className="text-right text-white">{b}</dd></div>)}</dl>
        : station.id === "kline" ? (k && bars.state === "ok"
          ? <><p className="mt-2 text-xs text-white/70">{k.source === "tencent" ? "腾讯" : "新浪"} · 不复权 · {k.data_start} — {k.data_end} · 最近 60 根日线；成交量单位：份。点立柱看当天开高低收。</p>
            <Link href={`/3d/kline?code=${code}&kind=etf`} className="mt-3 inline-block rounded-full bg-[#7aa2f7]/80 px-3 py-1 text-xs font-medium text-white hover:bg-[#7aa2f7]">进入 K 线馆：翻全部历史、看指标和金叉死叉 →</Link></>
          : <p className="mt-2 text-sm text-white/70">{bars.state === "loading" ? "读取中…" : bars.state === "ok" ? "" : bars.message}</p>)
        : debate.state === "ok" ? <>
          <dl className="mt-3 space-y-1 text-sm">{([["共识", debate.data.vote.consensus ?? "—"], ["加权分", debate.data.vote.weighted_score == null ? "—" : debate.data.vote.weighted_score.toFixed(1)], ["置信度", debate.data.vote.confidence == null ? "—" : `${Math.round(debate.data.vote.confidence * 100)}%`]] as [string, string][]).map(([a, b]) => <div key={a} className="flex justify-between"><dt className="text-white/55">{a}</dt><dd className="text-white">{b}</dd></div>)}</dl>
          <ul className="mt-2 space-y-0.5 text-xs">{debate.data.analyses.map((a, i) => <li key={i} className="flex justify-between"><span className="text-white/75">{a.skill_name || a.agent_name}</span><span style={{ color: directionColor(a.success ? a.direction : null) }}>{a.success ? directionLabel(a.direction) : "未完成"}</span></li>)}</ul>
          <Link href={`/3d/debate?session=${encodeURIComponent(debate.data.session_id)}`} className="mt-2 inline-block rounded-full bg-white/15 px-3 py-1 text-xs text-white hover:bg-white/25">走进大师圆桌 →</Link>
          <p className="mt-2 text-[11px] text-white/45">过去的一次辩论记录，不是实时建议。</p>
        </> : <p className="mt-2 text-sm text-white/70">{debate.state === "loading" ? "读取中…" : debate.message}</p>}
      <p className="mt-3 text-[11px] text-white/40">3D 只为直观，不构成投资建议。</p>
    </Glass>}
  </div>;
}
