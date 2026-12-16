"use client";
import { T } from "@/components/shared/t";
import { MachineText } from "@/components/shared/machine-text";
import { useLocale } from "@/components/shared/locale-provider";
import { useEffect, useMemo, useState } from "react";
import dynamic from "next/dynamic";
import Link from "next/link";
import { fmt, readSectorStocks, readSectors, type SectorLite, type SectorStock } from "@/lib/three/scene-data";
import { changeColor, DOWN, UP } from "@/lib/three/world";
import { Glass, SceneMessage, useReducedMotion } from "@/components/three/scene-kit";

const GalaxyScene = dynamic(() => import("@/components/three/galaxy-scene").then(m => m.GalaxyScene), {
  ssr: false, loading: () => <SceneMessage title="正在点亮行业星系…" />,
});

type Category = "industry" | "concept";

export default function GalaxyPage() {
  const { t: tr } = useLocale();
  const [data, setData] = useState<{ sectors: SectorLite[]; asOf: string | null; source: string | null } | null>(null);
  const [error, setError] = useState("");
  const [tick, setTick] = useState(0);
  const [category, setCategory] = useState<Category>("industry");
  const [focusId, setFocusId] = useState<string | null>(null);
  const [stocks, setStocks] = useState<{ id: string; list: SectorStock[]; history: string | null; error: string } | null>(null);
  const [selected, setSelected] = useState<string | null>(null);
  const reducedMotion = useReducedMotion();

  useEffect(() => {
    let alive = true;
    readSectors().then(d => { if (alive) { setData(d); setError(""); } }).catch(e => { if (alive) setError(e instanceof Error ? e.message : "读取失败"); });
    return () => { alive = false; };
  }, [tick]);
  useEffect(() => {
    if (!focusId) return;
    let alive = true;
    readSectorStocks(focusId)
      .then(({ list, history }) => { if (alive) setStocks({ id: focusId, list, history, error: "" }); })
      .catch(e => { if (alive) setStocks({ id: focusId, list: [], history: null, error: e instanceof Error ? e.message : "读取失败" }); });
    return () => { alive = false; };
  }, [focusId]);

  const shown = useMemo(() => (data?.sectors ?? []).filter(s => s.category === category), [data, category]);
  const focus = shown.find(s => s.id === focusId) ?? null;
  const members = stocks?.id === focusId ? stocks : null;
  const pick = members?.list.find(s => s.code === selected) ?? null;
  const up = shown.filter(s => (s.change_pct ?? 0) > 0).length;
  const down = shown.filter(s => (s.change_pct ?? 0) < 0).length;

  function focusOn(id: string | null) { setSelected(null); setFocusId(id); }

  return <div className="relative h-full w-full">
    <div className="absolute inset-0">
      <GalaxyScene sectors={shown} focusId={focusId} stocks={members?.list ?? []} selectedStock={selected} onFocus={focusOn} onSelectStock={setSelected} reducedMotion={reducedMotion} />
    </div>
    {!data && !error && <SceneMessage title={tr("正在读取行业行情…")} />}
    {error && <SceneMessage title={tr("行业行情读取失败")}><p className="mb-3 text-white/70"><T s={error} /></p><button onClick={() => setTick(t => t + 1)} className="rounded-full bg-white/15 px-4 py-1.5 hover:bg-white/25"><T s={"重试"} /></button></SceneMessage>}
    {data && shown.length === 0 && <SceneMessage title={tr("暂时没有这一类板块的数据")} />}

    {data && <Glass className="absolute left-4 top-20 z-10 w-72">
      <p className="text-base font-semibold text-white"><T s={"行业星系"} /></p>
      <div className="mt-2 flex gap-1 text-xs">
        {(["industry", "concept"] as const).map(c => <button key={c} onClick={() => { setCategory(c); focusOn(null); }} className={`rounded-full px-3 py-1 ${category === c ? "bg-white/25 text-white" : "bg-white/5 text-white/60 hover:bg-white/10"}`}><T s={c === "industry" ? "行业" : "概念"} /></button>)}
      </div>
      <p className="mt-2 text-xs text-white/70"><T s={"共 {0} 个，"} v={[shown.length]} /><span style={{ color: UP }}><T s={"上涨 {0}"} v={[up]} /></span> · <span style={{ color: DOWN }}><T s={"下跌 {0}"} v={[down]} /></span><T s={"；星系里只画资金流最大的 60 个。"} /></p>
      <p className="mt-2 text-xs text-white/50"><T s={"星球越大＝资金流（净流入或流出）越大，越靠中心；"} /><span style={{ color: UP }}><T s={"红涨"} /></span><span style={{ color: DOWN }}><T s={"绿跌"} /></span><T s={"，越亮涨跌越大。点星球看成分股。"} /></p>
      <p className="mt-2 text-[11px] text-white/40"><T s={"来源"} /><T s={" "} /><T s={data.source ?? "—"} /> · <T s={data.asOf?.slice(5, 16).replace("T", " ") ?? "—"} /><T s={"，快照可能有延迟。"} /></p>
    </Glass>}

    {focus && <Glass className="absolute right-4 top-20 z-10 w-80 max-h-[calc(100%-6rem)] overflow-y-auto">
      <div className="flex items-start justify-between gap-2">
        <div><p className="text-base font-semibold text-white"><MachineText text={focus.name} /></p>
          <p className="text-xs"><span style={{ color: changeColor(focus.change_pct) }}><T s={fmt(focus.change_pct, 2, "%")} /></span> <span className="text-white/50"><T s={"· 资金流 {0}"} v={[fmt(focus.fund_flow, 1, " 亿")]} /></span></p></div>
        <button onClick={() => focusOn(null)} aria-label={tr("关闭")} className="text-white/60 hover:text-white">✕</button>
      </div>
      {!members && <p className="mt-3 text-xs text-white/60"><T s={"正在读取成分股…"} /></p>}
      {members?.error && <p className="mt-3 text-xs text-[#f6ad55]"><T s={"成分股读取失败：{0}"} v={[members.error]} /></p>}
      {members?.history && <p role="status" className="mt-3 rounded-lg border border-[#f6ad55]/40 bg-[#f6ad55]/10 px-2 py-1.5 text-xs text-[#f6ad55]"><T s={members.history} /></p>}
      {members && !members.error && members.list.length === 0 && <p className="mt-3 text-xs text-white/60"><T s={"这个板块暂时没有成分股数据。"} /></p>}
      {pick && <div className="mt-3 rounded-lg bg-white/10 p-3">
        <p className="font-medium text-white"><MachineText text={pick.name} /> <span className="text-xs text-white/50"><T s={pick.code} /></span></p>
        <p className="text-xs"><T s={"价格 {0} ·"} v={[fmt(pick.price, 2)]} /><T s={" "} /><span style={{ color: changeColor(pick.change_pct) }}><T s={fmt(pick.change_pct, 2, "%")} /></span><T s={" "} /><T s={"· 资金流 {0}"} v={[fmt(pick.fund_flow, 2, " 亿")]} /></p>
        <Link href={`/stock/${pick.code}`} className="mt-2 inline-block rounded-full bg-white/80 px-3 py-1 text-xs font-medium text-black"><T s={"打开个股详情 →"} /></Link>
      </div>}
      {members && members.list.length > 0 && <>
        <p className="mt-3 text-xs text-white/50"><T s={"卫星是资金流最大的 {0} 只（共 {1} 只）："} v={[Math.min(24, members.list.length), members.list.length]} /></p>
        <ul className="mt-1 space-y-0.5 text-xs">
          {[...members.list].sort((a, b) => Math.abs(b.fund_flow ?? 0) - Math.abs(a.fund_flow ?? 0)).slice(0, 24).map(s => <li key={s.code}>
            <button onClick={() => setSelected(s.code)} className={`flex w-full justify-between rounded px-2 py-0.5 text-left hover:bg-white/10 ${selected === s.code ? "bg-white/15" : ""}`}>
              <span><MachineText text={s.name} /></span><span style={{ color: changeColor(s.change_pct) }}><T s={fmt(s.change_pct, 2, "%")} /></span>
            </button>
          </li>)}
        </ul>
        <Link href={`/3d/chain?sector=${encodeURIComponent(focus.id)}&name=${encodeURIComponent(focus.name)}`} className="mt-3 inline-block rounded-full bg-[#7aa2f7]/80 px-3 py-1 text-xs font-medium text-white hover:bg-[#7aa2f7]"><T s={"产业链 3D →"} /></Link>
        <Link href={`/3d/sector?id=${encodeURIComponent(focus.id)}`} className="ml-2 mt-3 inline-block rounded-full bg-white/10 px-3 py-1 text-xs text-white/85 hover:bg-white/20"><T s={"板块城 3D"} /></Link>
      </>}
    </Glass>}
  </div>;
}
