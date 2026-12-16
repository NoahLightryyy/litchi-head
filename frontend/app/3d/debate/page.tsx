"use client";
import { T } from "@/components/shared/t";
import { MachineText } from "@/components/shared/machine-text";
import { useLocale } from "@/components/shared/locale-provider";
import { Suspense, useEffect, useState } from "react";
import { useSearchParams } from "next/navigation";
import dynamic from "next/dynamic";
import Link from "next/link";
import { fmt, readDebate, readDebateRecords, type DebateRecord, type DebateTable } from "@/lib/three/scene-data";
import { directionColor, directionLabel } from "@/lib/three/world";
import { Glass, SceneMessage, useReducedMotion } from "@/components/three/scene-kit";
import { DebateDetail } from "@/components/three/debate-detail-3d";

const DebateScene = dynamic(() => import("@/components/three/debate-scene").then(m => m.DebateScene), {
  ssr: false, loading: () => <SceneMessage title="正在摆好圆桌…" />,
});

export default function DebatePage() {
  const { t: tr } = useLocale();
  return <Suspense fallback={<SceneMessage title={tr("正在读取辩论记录…")} />}><DebateRoom /></Suspense>;
}

function DebateRoom() {
  const { t: tr } = useLocale();
  const wanted = useSearchParams().get("session");
  const [records, setRecords] = useState<DebateRecord[] | null>(null);
  const [listError, setListError] = useState("");
  const [sessionId, setSessionId] = useState<string | null>(null);
  const [table, setTable] = useState<{ id: string; data: DebateTable | null; error: string } | null>(null);
  const [selected, setSelected] = useState<number | null>(null);
  const [tick, setTick] = useState(0);
  const reducedMotion = useReducedMotion();

  useEffect(() => {
    let alive = true;
    readDebateRecords()
      .then(list => { if (alive) { setRecords(list); setListError(""); setSessionId(id => id ?? (list.some(r => r.session_id === wanted) ? wanted : list[0]?.session_id) ?? null); } })
      .catch(e => { if (alive) setListError(e instanceof Error ? e.message : "读取失败"); });
    return () => { alive = false; };
  }, [tick, wanted]);
  useEffect(() => {
    if (!sessionId) return;
    let alive = true;
    readDebate(sessionId)
      .then(data => { if (alive) setTable({ id: sessionId, data, error: "" }); })
      .catch(e => { if (alive) setTable({ id: sessionId, data: null, error: e instanceof Error ? e.message : "读取失败" }); });
    return () => { alive = false; };
  }, [sessionId]);

  const current = table?.id === sessionId ? table : null;
  const pick = current?.data && selected !== null ? current.data.analyses[selected] : null;

  return <div className="relative h-full w-full">
    {current?.data && <div className="absolute inset-0">
      <DebateScene table={current.data} selected={selected} onSelect={setSelected} reducedMotion={reducedMotion} />
    </div>}
    {!records && !listError && <SceneMessage title={tr("正在读取辩论记录…")} />}
    {listError && <SceneMessage title={tr("辩论记录读取失败")}><p className="mb-3 text-white/70"><T s={listError} /></p><button onClick={() => setTick(t => t + 1)} className="rounded-full bg-white/15 px-4 py-1.5 hover:bg-white/25"><T s={"重试"} /></button></SceneMessage>}
    {records && records.length === 0 && <SceneMessage title={tr("还没有辩论记录")}><p className="text-white/70"><T s={"在个股页面发起一次 AI 分析后，这里就能看到圆桌。"} /></p></SceneMessage>}
    {sessionId && !current && <SceneMessage title={tr("正在请大师们入座…")} />}
    {current?.error && <SceneMessage title={tr("这场辩论打不开")}><p className="text-white/70"><T s={current.error} /></p></SceneMessage>}

    {records && records.length > 0 && <Glass className="absolute left-4 top-20 z-10 w-72 max-h-[calc(100%-6rem)] overflow-y-auto">
      <p className="text-base font-semibold text-white"><T s={"大师圆桌"} /></p>
      <p className="mt-1 text-xs text-white/50"><T s={"选一场辩论。身上的颜色是方向："} /><span style={{ color: directionColor("Bullish") }}><T s={"看多"} /></span> · <span style={{ color: directionColor("Bearish") }}><T s={"看空"} /></span> · <span style={{ color: directionColor("Neutral") }}><T s={"中性"} /></span><T s={"。点人物看他的论点。"} /></p>
      <ul className="mt-3 space-y-1 text-xs">
        {records.slice(0, 40).map(r => <li key={r.session_id}>
          <button onClick={() => { setSelected(null); setSessionId(r.session_id); }} className={`w-full rounded px-2 py-1 text-left hover:bg-white/10 ${r.session_id === sessionId ? "bg-white/15" : ""}`}>
            <span className="text-white"><MachineText text={r.stock_name} /></span> <span className="text-white/45"><T s={r.stock_code} /><T s={r.instrument_type === "etf" ? " · ETF" : ""} /></span>
            <span className="float-right text-white/60"><T s={r.consensus ?? "—"} /></span>
            <span className="block text-white/40"><T s={r.created_at.slice(0, 16).replace("T", " ")} /></span>
          </button>
        </li>)}
      </ul>
    </Glass>}

    {current?.data && <Glass className={`absolute right-4 top-20 z-10 max-h-[calc(100%-6rem)] overflow-y-auto ${pick ? "w-80" : "w-[28rem] max-w-[calc(100vw-2rem)]"}`}>
      {!pick ? <>
        <p className="text-base font-semibold text-white"><MachineText text={current.data.stock_name} /> <span className="text-xs text-white/50"><T s={current.data.stock_code} /></span></p>
        <p className="mt-1 text-xs text-white/70"><T s={"共识"} /><T s={" "} /><T s={current.data.vote.consensus ?? "—"} /><T s={" "} /><T s={"· 加权分 {0} · 置信度"} v={[fmt(current.data.vote.weighted_score)]} /><T s={" "} /><T s={current.data.vote.confidence == null ? "—" : `${Math.round(current.data.vote.confidence * 100)}%`} /></p>
        <ul className="mt-3 space-y-1 text-xs">
          {current.data.analyses.map((a, i) => <li key={i}><button onClick={() => setSelected(i)} className="flex w-full justify-between rounded px-2 py-1 text-left hover:bg-white/10">
            <span><T s={a.skill_name || a.agent_name} /></span><span style={{ color: directionColor(a.success ? a.direction : null) }}><T s={a.success ? `${directionLabel(a.direction)} · ${fmt(a.score, 0)}` : "未完成"} /></span>
          </button></li>)}
        </ul>
        <DebateDetail sessionId={current.data.session_id} code={current.data.stock_code} instrumentType={current.data.instrument_type === "etf" ? "etf" : "stock"} />
        <p className="mt-3 text-[11px] text-white/45"><T s={"这是过去某次辩论的记录，不是实时建议；不构成投资建议。"} /></p>
        {current.data.instrument_type !== "etf" && <Link href={`/stock/${current.data.stock_code}`} className="mt-2 inline-block text-xs text-white/70 underline"><T s={"打开个股详情"} /></Link>}
      </> : <>
        <div className="flex items-start justify-between gap-2">
          <div><p className="text-base font-semibold text-white"><T s={pick.skill_name || pick.agent_name} /></p>
            <p className="text-xs" style={{ color: directionColor(pick.success ? pick.direction : null) }}><T s={pick.success ? `${directionLabel(pick.direction)} · ${pick.rating ?? "—"}` : "这位分析师没有完成"} /></p></div>
          <button onClick={() => setSelected(null)} aria-label={tr("返回")} className="text-white/60 hover:text-white">✕</button>
        </div>
        <p className="mt-2 text-xs text-white/70"><T s={"评分 {0} · 置信度"} v={[fmt(pick.score, 0)]} /><T s={" "} /><T s={pick.confidence == null ? "—" : `${Math.round(pick.confidence * 100)}%`} /></p>
        {pick.summary && <p className="mt-3 whitespace-pre-line text-sm leading-relaxed text-white/90"><MachineText text={pick.summary} /></p>}
        {pick.risk_warning && <p className="mt-3 rounded bg-[#f6ad55]/10 p-2 text-xs text-[#f6ad55]">⚠️ <T s={pick.risk_warning} /></p>}
      </>}
    </Glass>}
  </div>;
}
