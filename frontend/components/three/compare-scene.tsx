"use client";
import { T } from "@/components/shared/t";
import { MachineText } from "@/components/shared/machine-text";
import { useMemo, useState } from "react";
import { Canvas } from "@react-three/fiber";
import { OrbitControls } from "@react-three/drei";
import { compareBars, SECTOR_COLORS, type CompareRow } from "@/lib/three/more-scenes";
import { Html, SpaceBackdrop, onCanvas, useHoverCursor, StageFloor } from "./scene-kit";

export interface Metric { key: string; label: string; unit: string }
export interface CompareHit { code: string; key: string; value: number | null; flag: "ok" | "zero" | "missing" }

const FLOOR = 1.9; // 玻璃台面高度：往上是正值，往下是负值

/**
 * 对比竞技场：每个指标一排、每家公司一条跑道（颜色＝公司，不是涨跌）。
 * 同一排里按绝对值最大的那家归一，所以只能横向比同一个指标，不同指标之间的高低没有意义。
 * 0 画成空心圈（上游可能缺值，待核验），拿不到的画灰色小球。
 */
export function CompareScene({ rows, metrics, onPick, reducedMotion }: { rows: CompareRow[]; metrics: Metric[]; onPick: (hit: CompareHit | null) => void; reducedMotion: boolean }) {
  const bars = useMemo(() => compareBars(rows, metrics.map(m => m.key), { spacingX: 1.25, spacingZ: 1.4, maxH: 1.6 }), [rows, metrics]);
  const [hover, setHover] = useState<number | null>(null);
  useHoverCursor(hover !== null);
  const width = metrics.length * 1.25 + 0.6, depth = rows.length * 1.4 + 0.6;
  const colorOf = (code: string) => SECTOR_COLORS[Math.max(0, rows.findIndex(r => r.code === code)) % SECTOR_COLORS.length];
  const h = hover === null ? null : bars[hover];
  const fmt = (b: (typeof bars)[number]) => b.flag === "missing" ? "未知" : b.flag === "zero" ? "0（待核验）" : b.value!.toFixed(2);
  // 左边有搜索面板挡着：宽屏时把镜头往左挪，让竞技场落在右边空出来的地方
  const [shift] = useState(() => (typeof window !== "undefined" && window.innerWidth >= 700 ? -1.8 : 0));
  return <Canvas dpr={[1, 1.5]} camera={{ position: [shift, 7.5, 12.5], fov: 45 }} onPointerMissed={e => { if (onCanvas(e)) onPick(null); }}>
    <SpaceBackdrop reducedMotion={reducedMotion} />
    <mesh position={[0, FLOOR, 0]}><boxGeometry args={[width, 0.04, depth]} /><meshStandardMaterial color="#cfe0ff" transparent opacity={0.16} /></mesh>
    <StageFloor radius={Math.max(width, depth) * 0.75} color="#121725" rim="#f687b3" y={0.02} />
    {bars.map((b, i) => {
      const color = colorOf(b.code);
      const events = {
        onPointerOver: (e: { stopPropagation: () => void }) => { e.stopPropagation(); setHover(i); },
        onPointerOut: () => setHover(v => (v === i ? null : v)),
        onClick: (e: { stopPropagation: () => void }) => { e.stopPropagation(); onPick({ code: b.code, key: b.key, value: b.value, flag: b.flag }); },
      };
      if (b.flag === "zero") return <mesh key={i} position={[b.x, FLOOR + 0.08, b.z]} rotation={[-Math.PI / 2, 0, 0]} {...events}><torusGeometry args={[0.2, 0.04, 8, 24]} /><meshBasicMaterial color={color} /></mesh>;
      if (b.flag === "missing") return <mesh key={i} position={[b.x, FLOOR + 0.12, b.z]} {...events}><sphereGeometry args={[0.1, 12, 12]} /><meshStandardMaterial color="#5a6170" /></mesh>;
      return <mesh key={i} position={[b.x, FLOOR + b.h / 2, b.z]} {...events}>
        <boxGeometry args={[0.5, Math.max(Math.abs(b.h), 0.02), 0.5]} />
        <meshStandardMaterial color={color} emissive={color} emissiveIntensity={hover === i ? 0.9 : 0.3} transparent opacity={b.h < 0 ? 0.75 : 1} />
      </mesh>;
    })}
    {metrics.map((m, ki) => <Html key={m.key} position={[(ki - (metrics.length - 1) / 2) * 1.25, FLOOR - 0.15, depth / 2 + 0.35]} center distanceFactor={12} zIndexRange={[4, 0]} className="pointer-events-none">
      <div className="w-[76px] text-center text-[11px] leading-tight text-white/75"><T s={m.label} /></div>
    </Html>)}
    {rows.map((r, ri) => <Html key={r.code} position={[-width / 2 - 0.9, FLOOR, (ri - (rows.length - 1) / 2) * 1.4]} center distanceFactor={12} zIndexRange={[4, 0]} className="pointer-events-none">
      <div className="whitespace-nowrap rounded-full bg-black/55 px-2 py-0.5 text-[11px]" style={{ color: colorOf(r.code) }}><MachineText text={r.name} /></div>
    </Html>)}
    {h && <Html position={[h.x, FLOOR + Math.max(h.h, 0) + 0.4, h.z]} center distanceFactor={10} zIndexRange={[7, 0]} className="pointer-events-none">
      <div className="whitespace-nowrap rounded bg-black/80 px-2 py-1 text-[11px] text-white"><T s={rows.find(r => r.code === h.code)?.name} /> · <T s={metrics.find(m => m.key === h.key)?.label} /> <T s={fmt(h)} /></div>
    </Html>}
    <OrbitControls enablePan={false} minDistance={5} maxDistance={24} maxPolarAngle={Math.PI / 2.1} target={[shift, FLOOR, 0]} />
  </Canvas>;
}
