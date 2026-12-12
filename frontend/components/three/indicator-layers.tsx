"use client";
/** K 线山脉的指标层：均线/布林叠在山上，MACD、KDJ、RSI 三层玻璃板阶梯式排在山后，金叉死叉打标记。 */
import { T } from "@/components/shared/t";
import { useMemo, useState } from "react";
import { Line } from "@react-three/drei";
import type { Value } from "@/lib/chart-indicators";
import { DEATH, GOLDEN, type IndicatorView, type Signal, type SignalLine } from "@/lib/three/indicator-signals";
import { Html, useHoverCursor } from "./scene-kit";
import type { Pick } from "./stock-scene";

type Vec3 = [number, number, number];
export interface Layers { ma: boolean; boll: boolean; macd: boolean; kdj: boolean; rsi: boolean }
export const DEFAULT_LAYERS: Layers = { ma: true, boll: false, macd: true, kdj: true, rsi: true };
export const LAYER_LABELS: [keyof Layers, string][] = [["ma", "均线"], ["boll", "布林"], ["macd", "MACD"], ["kdj", "KDJ"], ["rsi", "RSI"]];

/** 每层玻璃板：离山越远越高，镜头从前上方看过去不互相挡。 */
export const TIERS = { macd: { y: 5.2, z: -1.4 }, kdj: { y: 6.75, z: -2.8 }, rsi: { y: 8.3, z: -4.2 } } as const;
const TIER_H = 1.15;
const COLOR = { white: "#e6edf3", amber: "#f6ad55", blue: "#7aa2f7", purple: "#b392f0", pink: "#f778ba", up: "#e5534b", down: "#2ea043" };

export function signalPick(s: Signal): Pick {
  return { title: `${s.date} · ${s.title}`, lines: [...s.values, ["说明", s.note], ...(s.distorted ? [["⚠ 可能失真", "这个信号在价格跳变（拆分/除权）后 60 根以内，不复权数据的均线和指标还带着跳变前的价格"] as [string, string]] : []), ["提醒", "指标信号不是涨跌概率，会反复出现、也会失灵"]] };
}
export const signalWord = (s: Signal) => ({ golden: "金叉", death: "死叉", overbought: "超买", oversold: "超卖" })[s.kind];
export const signalColor = (s: Signal) => (s.kind === "golden" || s.kind === "oversold" ? GOLDEN : DEATH);

function line(values: Value[], xs: number[], y: (v: number) => number, z: number): Vec3[][] {
  // 断开的值（预热不足）分段画，不把两段硬连起来
  const out: Vec3[][] = [];
  let cur: Vec3[] = [];
  values.forEach((v, i) => {
    if (v == null) { if (cur.length > 1) out.push(cur); cur = []; return; }
    cur.push([xs[i], y(v), z]);
  });
  if (cur.length > 1) out.push(cur);
  return out;
}
function Poly({ values, xs, y, z, color, width = 1.6 }: { values: Value[]; xs: number[]; y: (v: number) => number; z: number; color: string; width?: number }) {
  const parts = useMemo(() => line(values, xs, y, z), [values, xs, y, z]);
  return <>{parts.map((p, i) => <Line key={i} points={p} color={color} lineWidth={width} />)}</>;
}

export function IndicatorLayers({ view, xs, step, priceY, layers, onPick, width = 9 }: { view: IndicatorView; xs: number[]; step: number; priceY: (v: number) => number; layers: Layers; onPick: (p: Pick) => void; width?: number }) {
  const macd = useMemo(() => {
    const m = Math.max(1e-9, ...[...view.dif, ...view.dea, ...view.histogram].map(v => Math.abs(v ?? 0)));
    const zero = TIERS.macd.y + TIER_H / 2;
    return { zero, y: (v: number) => zero + (v / m) * (TIER_H / 2 - 0.05) };
  }, [view]);
  const pctY = (base: number) => (v: number) => base + (Math.max(0, Math.min(100, v)) / 100) * TIER_H;
  const kdjY = useMemo(() => pctY(TIERS.kdj.y), []);
  const rsiY = useMemo(() => pctY(TIERS.rsi.y), []);
  const yFor = (s: Signal): Vec3 => {
    const i = s.index, x = xs[i];
    if (s.line === "ma") return [x, priceY(view.ma5[i] ?? view.ma20[i] ?? 0), 0.35];
    if (s.line === "macd") return [x, macd.y(view.dif[i] ?? 0), TIERS.macd.z];
    if (s.line === "kdj") return [x, kdjY(view.k[i] ?? 50), TIERS.kdj.z];
    return [x, rsiY(view.rsi[i] ?? 50), TIERS.rsi.z];
  };
  const shown: Record<SignalLine, boolean> = { ma: layers.ma, macd: layers.macd, kdj: layers.kdj, rsi: layers.rsi };
  return <group>
    {layers.ma && <>
      <Poly values={view.ma5} xs={xs} y={priceY} z={0.35} color={COLOR.amber} width={2} />
      <Poly values={view.ma10} xs={xs} y={priceY} z={0.35} color={COLOR.pink} width={1.4} />
      <Poly values={view.ma20} xs={xs} y={priceY} z={0.35} color={COLOR.blue} width={2} />
      <Poly values={view.ma60} xs={xs} y={priceY} z={0.35} color={COLOR.white} width={1.2} />
    </>}
    {layers.boll && <>
      <Poly values={view.upper} xs={xs} y={priceY} z={0.4} color={COLOR.purple} width={1.4} />
      <Poly values={view.middle} xs={xs} y={priceY} z={0.4} color={COLOR.purple} width={0.8} />
      <Poly values={view.lower} xs={xs} y={priceY} z={0.4} color={COLOR.purple} width={1.4} />
    </>}
    {layers.macd && <Tier width={width} at={TIERS.macd} title="MACD (12,26,9)" legend={[["DIF", COLOR.white], ["DEA", COLOR.amber], ["柱 DIF−DEA", COLOR.up]]} guides={[macd.zero]}>
      {view.histogram.map((v, i) => v == null ? null : <mesh key={i} position={[xs[i], (macd.zero + macd.y(v)) / 2, TIERS.macd.z]}>
        <boxGeometry args={[step * 0.55, Math.max(Math.abs(macd.y(v) - macd.zero), 0.005), 0.05]} />
        <meshStandardMaterial color={v >= 0 ? COLOR.up : COLOR.down} emissive={v >= 0 ? COLOR.up : COLOR.down} emissiveIntensity={0.3} transparent opacity={0.75} />
      </mesh>)}
      <Poly values={view.dif} xs={xs} y={macd.y} z={TIERS.macd.z + 0.04} color={COLOR.white} />
      <Poly values={view.dea} xs={xs} y={macd.y} z={TIERS.macd.z + 0.04} color={COLOR.amber} />
    </Tier>}
    {layers.kdj && <Tier width={width} at={TIERS.kdj} title="KDJ (9,3,3)" legend={[["K", COLOR.white], ["D", COLOR.amber], ["J", COLOR.purple]]} guides={[kdjY(20), kdjY(80)]} guideText={["20", "80"]}>
      <Poly values={view.k} xs={xs} y={kdjY} z={TIERS.kdj.z + 0.04} color={COLOR.white} />
      <Poly values={view.d} xs={xs} y={kdjY} z={TIERS.kdj.z + 0.04} color={COLOR.amber} />
      <Poly values={view.j} xs={xs} y={kdjY} z={TIERS.kdj.z + 0.03} color={COLOR.purple} width={1.1} />
    </Tier>}
    {layers.rsi && <Tier width={width} at={TIERS.rsi} title="RSI (14)" legend={[["RSI14", COLOR.blue]]} guides={[rsiY(30), rsiY(70)]} guideText={["30 超卖", "70 超买"]}>
      <Poly values={view.rsi} xs={xs} y={rsiY} z={TIERS.rsi.z + 0.04} color={COLOR.blue} />
    </Tier>}
    {view.signals.filter(s => shown[s.line]).map(s => <Marker key={`${s.line}${s.index}${s.kind}`} signal={s} at={yFor(s)} onPick={onPick} />)}
  </group>;
}

function Tier({ width, at, title, legend, guides, guideText, children }: { width: number; at: { y: number; z: number }; title: string; legend: [string, string][]; guides: number[]; guideText?: string[]; children: React.ReactNode }) {
  return <group>
    <mesh position={[0, at.y + TIER_H / 2, at.z - 0.03]}><planeGeometry args={[width + 0.6, TIER_H + 0.2]} /><meshStandardMaterial color="#9ec5ff" transparent opacity={0.07} side={2} depthWrite={false} /></mesh>
    {guides.map((g, i) => <group key={i}>
      <Line points={[[-width / 2 - 0.25, g, at.z], [width / 2 + 0.25, g, at.z]]} color="#cfe0ff" lineWidth={0.8} transparent opacity={0.35} dashed dashSize={0.12} gapSize={0.1} />
      {guideText?.[i] && <Html position={[width / 2 + 0.45, g, at.z]} distanceFactor={14} zIndexRange={[5, 0]} className="pointer-events-none"><div className="-translate-y-1/2 whitespace-nowrap text-[9px] text-white/45"><T s={guideText[i]} /></div></Html>}
    </group>)}
    <Html position={[-width / 2 - 0.3, at.y + TIER_H + 0.12, at.z]} distanceFactor={14} zIndexRange={[5, 0]} className="pointer-events-none">
      <div className="-translate-y-full whitespace-nowrap text-[10px] text-white/70"><T s={title} /> {legend.map(([t, c]) => <span key={t} className="ml-1.5" style={{ color: c }}><T s={t} /></span>)}</div>
    </Html>
    {children}
  </group>;
}

function Marker({ signal, at, onPick }: { signal: Signal; at: Vec3; onPick: (p: Pick) => void }) {
  const [hover, setHover] = useState(false);
  useHoverCursor(hover);
  const up = signal.kind === "golden" || signal.kind === "oversold";
  const color = signalColor(signal);
  // 金叉/超卖：箭头在点下方朝上；死叉/超买：在点上方朝下
  const y = at[1] + (up ? -0.22 : 0.22);
  return <group position={[at[0], y, at[2] + 0.08]}
    onPointerOver={e => { e.stopPropagation(); setHover(true); }} onPointerOut={() => setHover(false)}
    onClick={e => { e.stopPropagation(); onPick(signalPick(signal)); }}>
    <mesh rotation={[up ? 0 : Math.PI, 0, 0]}><coneGeometry args={[0.09, 0.22, 12]} /><meshStandardMaterial color={color} emissive={color} emissiveIntensity={hover ? 0.72 : 0.6} /></mesh>
    <mesh><sphereGeometry args={[0.2, 8, 8]} /><meshBasicMaterial transparent opacity={0} depthWrite={false} /></mesh>
    <Html position={[0, up ? -0.22 : 0.22, 0]} center distanceFactor={14} zIndexRange={[6, 0]} className="pointer-events-none">
      <div className={`whitespace-nowrap rounded px-1 text-[9px] font-medium ${hover ? "bg-black/85" : "bg-black/50"} ${signal.distorted ? "opacity-50" : ""}`} style={{ color }}><T s={hover ? `${signal.date.slice(5)} ${signal.title}${signal.distorted ? "（可能失真）" : ""}` : `${signalWord(signal)}${signal.distorted ? "?" : ""}`} /></div>
    </Html>
  </group>;
}
