"use client";
/** K 线馆：全屏只看 K 线。山脉在前，MACD/KDJ/RSI 三层玻璃板阶梯式排在后面，金叉死叉打标记。 */
import { T } from "@/components/shared/t";
import { useMemo, useState } from "react";
import { Canvas } from "@react-three/fiber";
import { OrbitControls } from "@react-three/drei";
import { candleLayout, type Bar } from "@/lib/three/stock-world";
import type { IndicatorView } from "@/lib/three/indicator-signals";
import { IndicatorLayers, type Layers } from "./indicator-layers";
import { Html, SpaceBackdrop, onCanvas, useHoverCursor } from "./scene-kit";
import type { Pick } from "./stock-scene";

const WIDTH = 18, HEIGHT = 3.6, LIFT = 0.9;

export function KlineHallScene({ bars, view, layers, digits, volumeUnit, onPick, reducedMotion }: {
  bars: Bar[]; view: IndicatorView; layers: Layers; digits: number; volumeUnit: "股" | "份"; onPick: (p: Pick | null) => void; reducedMotion: boolean;
}) {
  const { candles, low, high, step } = useMemo(() => candleLayout(bars, { width: WIDTH, height: HEIGHT, volumeHeight: 0.8, limit: bars.length }), [bars]);
  const scale = HEIGHT / ((high - low) || 1);
  const priceY = useMemo(() => (v: number) => LIFT + (v - low) * scale, [low, scale]);
  const xs = useMemo(() => candles.map(c => c.x), [candles]);
  const [hover, setHover] = useState<number | null>(null);
  useHoverCursor(hover !== null);
  const ticks = useMemo(() => { const n = Math.max(1, Math.round(candles.length / 6)); return candles.filter((_, i) => i % n === 0); }, [candles]);
  const vol = (v: number) => volumeUnit === "股" ? `${Math.round(v / 100).toLocaleString()} 手` : `${v.toLocaleString()} 份`;
  const h = hover === null ? null : candles[hover];
  return <Canvas dpr={[1, 1.5]} camera={{ position: [-2.2, 8.5, 21], fov: 45 }} onPointerMissed={e => { if (onCanvas(e)) onPick(null); }}>
    <SpaceBackdrop reducedMotion={reducedMotion} />
    <mesh position={[0, -0.02, -1.6]} rotation={[-Math.PI / 2, 0, 0]}><planeGeometry args={[WIDTH + 2, 6]} /><meshStandardMaterial color="#131926" roughness={0.9} /></mesh>
    {candles.map((c, i) => <group key={c.date} position={[c.x, 0, 0]}
      onPointerOver={e => { e.stopPropagation(); setHover(i); }} onPointerOut={() => setHover(v => (v === i ? null : v))}
      onClick={e => { e.stopPropagation(); onPick({ title: `${c.date}`, lines: [["开盘", c.bar.open.toFixed(digits)], ["最高", c.bar.high.toFixed(digits)], ["最低", c.bar.low.toFixed(digits)], ["收盘", c.bar.close.toFixed(digits)], ["成交量", vol(c.bar.volume)],
        ...(view.ma5[i] != null ? [["MA5 / MA20", `${view.ma5[i]!.toFixed(digits)} / ${view.ma20[i]?.toFixed(digits) ?? "—"}`] as [string, string]] : []),
        ...(view.dif[i] != null ? [["DIF / DEA", `${view.dif[i]!.toFixed(3)} / ${view.dea[i]?.toFixed(3) ?? "—"}`] as [string, string]] : []),
        ...(view.k[i] != null ? [["K / D / J", `${view.k[i]!.toFixed(1)} / ${view.d[i]!.toFixed(1)} / ${view.j[i]!.toFixed(1)}`] as [string, string]] : []),
        ...(view.rsi[i] != null ? [["RSI14", view.rsi[i]!.toFixed(1)] as [string, string]] : [])] }); }}>
      <mesh position={[0, LIFT + c.wickY, 0]}><boxGeometry args={[step * 0.15, c.wickH, step * 0.15]} /><meshStandardMaterial color={c.color} /></mesh>
      <mesh position={[0, LIFT + c.bodyY, 0]}><boxGeometry args={[step * 0.7, c.bodyH, step * 0.7]} /><meshStandardMaterial color={c.color} emissive={c.color} emissiveIntensity={hover === i ? 0.9 : 0.25} /></mesh>
      <mesh position={[0, 0.05 + c.volumeH / 2, 0]}><boxGeometry args={[step * 0.7, c.volumeH, step * 0.7]} /><meshStandardMaterial color={c.color} transparent opacity={0.45} /></mesh>
    </group>)}
    {view.jumps.map(j => <group key={j.date} position={[xs[j.index] - step / 2, 0, 0]}>
      <mesh position={[0, 4.6, -2]}><boxGeometry args={[0.04, 9.2, 4.6]} /><meshBasicMaterial color="#f6ad55" transparent opacity={0.16} depthWrite={false} /></mesh>
      <Html position={[0, LIFT + HEIGHT + 0.35, 0.3]} center distanceFactor={14} zIndexRange={[6, 0]} className="pointer-events-none">
        <div className="whitespace-nowrap rounded bg-[#f6ad55]/90 px-1.5 py-0.5 text-[10px] font-medium text-black"><T s={"{0} 价格跳变"} v={[j.date.slice(2)]} /><T s={" "} /><T s={j.pct > 0 ? "+" : ""} /><T s={"{0}%（可能拆分/除权）"} v={[j.pct.toFixed(1)]} /></div>
      </Html>
    </group>)}
    <IndicatorLayers view={view} xs={xs} step={step} priceY={priceY} layers={layers} onPick={onPick} width={WIDTH} />
    {ticks.map(c => <Html key={c.date} position={[c.x, -0.05, 0.7]} center distanceFactor={16} zIndexRange={[5, 0]} className="pointer-events-none"><div className="whitespace-nowrap text-[10px] text-white/50"><T s={c.date.slice(2)} /></div></Html>)}
    {[high, (high + low) / 2, low].map(p => <Html key={p} position={[-WIDTH / 2 - 0.35, priceY(p), 0]} distanceFactor={16} zIndexRange={[5, 0]} className="pointer-events-none"><div className="-translate-x-full -translate-y-1/2 whitespace-nowrap text-[10px] text-white/55"><T s={p.toFixed(digits)} /></div></Html>)}
    {h && <Html position={[h.x, LIFT + h.wickY + h.wickH / 2 + 0.3, 0]} center distanceFactor={12} zIndexRange={[7, 0]} className="pointer-events-none">
      <div className="whitespace-nowrap rounded bg-black/80 px-2 py-1 text-[11px] text-white"><T s={"{0} 收 {1}"} v={[h.date, h.bar.close.toFixed(digits)]} /></div>
    </Html>}
    <OrbitControls target={[-2.2, 4.4, -1.6]} enablePan screenSpacePanning minDistance={6} maxDistance={32} maxPolarAngle={Math.PI / 1.9} />
  </Canvas>;
}
