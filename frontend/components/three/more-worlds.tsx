"use client";
import { useMemo, useRef, useState } from "react";
import { Canvas, useFrame } from "@react-three/fiber";
import { OrbitControls } from "@react-three/drei";
import type { Group, Mesh } from "three";
import { corridor, radarSpots, sectorCity, tideColumns, type FlowSector, type RetroLike } from "@/lib/three/more-scenes";
import { DOWN, UP } from "@/lib/three/world";
import { Html, SpaceBackdrop, onCanvas, useHoverCursor } from "./scene-kit";

/** 一根可悬停、可点的发光柱，名字挂在顶上。几个场景共用。 */
function Column({ at, h, color, label, sub, selected, onClick, width = 0.45 }: { at: [number, number]; h: number; color: string; label: string; sub?: string; selected: boolean; onClick: () => void; width?: number }) {
  const [hovered, setHovered] = useState(false);
  useHoverCursor(hovered);
  const lit = selected || hovered;
  const top = h >= 0 ? h : 0, bottom = h < 0 ? h : 0;
  return <group position={[at[0], 0, at[1]]} onClick={e => { e.stopPropagation(); onClick(); }}
    onPointerOver={e => { e.stopPropagation(); setHovered(true); }} onPointerOut={() => setHovered(false)}>
    <mesh position={[0, h / 2, 0]}><boxGeometry args={[width, Math.max(Math.abs(h), 0.02), width]} /><meshStandardMaterial color={color} emissive={color} emissiveIntensity={lit ? 0.9 : 0.35} transparent opacity={h < 0 ? 0.8 : 1} /></mesh>
    <Html position={[0, h >= 0 ? top + 0.45 : bottom - 0.45, 0]} center distanceFactor={13} zIndexRange={[5, 0]}>
      <button onClick={onClick} className={`whitespace-nowrap rounded-full px-2 py-0.5 text-[11px] leading-tight backdrop-blur ${selected ? "bg-white text-black" : "bg-black/55 text-white/85"} ${lit || selected ? "" : "opacity-80"}`}>
        {label}{sub && <span style={{ color: selected ? undefined : color }}> {sub}</span>}
      </button>
    </Html>
  </group>;
}

/* ── 搜索与发现：雷达 ── */
export interface RadarItem { code: string; name: string; value: number }
/** 雷达：一道扫描光束绕圈转，涨幅榜上的股票从盘面上升起，越涨越高、名次越靠前越靠中心。 */
export function RadarScene({ items, selected, onSelect, reducedMotion }: { items: RadarItem[]; selected: string | null; onSelect: (code: string | null) => void; reducedMotion: boolean }) {
  const spots = useMemo(() => radarSpots(items.map(i => i.value)), [items]);
  return <Canvas dpr={[1, 1.5]} camera={{ position: [0, 10, 14], fov: 45 }} onPointerMissed={e => { if (onCanvas(e)) onSelect(null); }}>
    <SpaceBackdrop reducedMotion={reducedMotion} />
    <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, -0.02, 0]}><circleGeometry args={[9, 96]} /><meshStandardMaterial color="#0b1a16" roughness={0.9} /></mesh>
    {[2.5, 5, 7.5].map(r => <mesh key={r} rotation={[-Math.PI / 2, 0, 0]}><ringGeometry args={[r - 0.03, r + 0.03, 128]} /><meshBasicMaterial color="#4fd1c5" transparent opacity={0.25} /></mesh>)}
    <Sweep reducedMotion={reducedMotion} />
    {items.map((it, i) => <Column key={it.code} at={[spots[i].x, spots[i].z]} h={spots[i].h} color={it.value > 0 ? UP : it.value < 0 ? DOWN : "#8b949e"} label={it.name} sub={`${it.value > 0 ? "+" : ""}${it.value.toFixed(2)}%`} selected={selected === it.code} onClick={() => onSelect(it.code)} width={0.35} />)}
    <OrbitControls enablePan={false} minDistance={6} maxDistance={26} maxPolarAngle={Math.PI / 2.1} />
  </Canvas>;
}
function Sweep({ reducedMotion }: { reducedMotion: boolean }) {
  const beam = useRef<Group>(null);
  useFrame((_, dt) => { if (beam.current && !reducedMotion) beam.current.rotation.y -= dt * 0.8; });
  return <group ref={beam}>
    <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, 0.01, 0]} raycast={() => null}><circleGeometry args={[9, 32, 0, Math.PI / 7]} /><meshBasicMaterial color="#4fd1c5" transparent opacity={0.18} depthWrite={false} /></mesh>
  </group>;
}

/* ── 行业研究：资金潮汐 ── */
/** 资金潮汐（fund_flow 单位是亿元，接口原样）：右边是今天净流入最多的板块（红色往上涨潮），左边是净流出最多的（绿色往下退潮）。高度＝资金量，不是涨跌幅。 */
export function TideScene<T extends FlowSector>({ sectors, selected, onSelect, reducedMotion }: { sectors: T[]; selected: string | null; onSelect: (id: string | null) => void; reducedMotion: boolean }) {
  const cols = useMemo(() => tideColumns(sectors), [sectors]);
  return <Canvas dpr={[1, 1.5]} camera={{ position: [0, 6, 16], fov: 45 }} onPointerMissed={e => { if (onCanvas(e)) onSelect(null); }}>
    <SpaceBackdrop reducedMotion={reducedMotion} />
    <Water reducedMotion={reducedMotion} />
    <Html position={[6.5, 4.8, 0]} center distanceFactor={16} zIndexRange={[3, 0]} className="pointer-events-none"><div className="whitespace-nowrap text-xs" style={{ color: UP }}>净流入最多 ↑</div></Html>
    <Html position={[-6.5, -4.8, 0]} center distanceFactor={16} zIndexRange={[3, 0]} className="pointer-events-none"><div className="whitespace-nowrap text-xs" style={{ color: DOWN }}>净流出最多 ↓</div></Html>
    {cols.map(c => <Column key={c.sector.id} at={[c.x, c.z]} h={c.h} color={c.side === 1 ? UP : DOWN} label={c.sector.name} sub={`${c.sector.fund_flow!.toFixed(2)}亿`} selected={selected === c.sector.id} onClick={() => onSelect(c.sector.id)} />)}
    <OrbitControls enablePan={false} minDistance={6} maxDistance={28} target={[0, 0, 0]} />
  </Canvas>;
}

/** 潮汐水面：轻轻起伏。useFrame 只能在 Canvas 里面用，所以单独一个组件。 */
function Water({ reducedMotion }: { reducedMotion: boolean }) {
  const water = useRef<Mesh>(null);
  useFrame(({ clock }) => { if (water.current && !reducedMotion) water.current.position.y = Math.sin(clock.elapsedTime * 0.8) * 0.05; });
  return <mesh ref={water} rotation={[-Math.PI / 2, 0, 0]}><circleGeometry args={[8.5, 96]} /><meshStandardMaterial color="#173052" transparent opacity={0.55} metalness={0.3} roughness={0.2} side={2} /></mesh>;
}

/* ── 研究与复盘：时间长廊 ── */
/** 时间长廊：每次 AI 研究是一块石碑，从左（旧）到右（新）排开；高度＝当时的加权分，颜色＝后来的结果（青＝说对了，橙＝说错了，灰＝还没到验证时间）。 */
export function CorridorScene<T extends RetroLike>({ records, selected, onSelect, label, reducedMotion }: { records: T[]; selected: string | null; onSelect: (id: string | null) => void; label: (r: T) => string; reducedMotion: boolean }) {
  const slabs = useMemo(() => corridor(records), [records]);
  const span = Math.max(8, slabs.length * 1.15);
  return <Canvas dpr={[1, 1.5]} camera={{ position: [0, 4.5, Math.min(22, span * 0.55 + 5)], fov: 45 }} onPointerMissed={e => { if (onCanvas(e)) onSelect(null); }}>
    <SpaceBackdrop reducedMotion={reducedMotion} />
    <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, -0.02, -2]}><planeGeometry args={[span + 6, 12]} /><meshStandardMaterial color="#121620" roughness={0.95} /></mesh>
    <Html position={[-span / 2 - 1, 0.1, 1.5]} center distanceFactor={14} zIndexRange={[3, 0]} className="pointer-events-none"><div className="whitespace-nowrap text-xs text-white/50">← 更早</div></Html>
    <Html position={[span / 2 + 1, 0.1, 1.5]} center distanceFactor={14} zIndexRange={[3, 0]} className="pointer-events-none"><div className="whitespace-nowrap text-xs text-white/50">最近 →</div></Html>
    {slabs.map(s => <Slab key={s.record.record_id} x={s.x} z={s.z} h={s.h} color={s.color} text={label(s.record)} selected={selected === s.record.record_id} onClick={() => onSelect(s.record.record_id)} />)}
    <OrbitControls enablePan minDistance={4} maxDistance={40} maxPolarAngle={Math.PI / 2.1} target={[0, 1, -1]} />
  </Canvas>;
}
function Slab({ x, z, h, color, text, selected, onClick }: { x: number; z: number; h: number; color: string; text: string; selected: boolean; onClick: () => void }) {
  const [hovered, setHovered] = useState(false);
  useHoverCursor(hovered);
  const lit = selected || hovered;
  return <group position={[x, 0, z]} onClick={e => { e.stopPropagation(); onClick(); }}
    onPointerOver={e => { e.stopPropagation(); setHovered(true); }} onPointerOut={() => setHovered(false)}>
    <mesh position={[0, h / 2, 0]}><boxGeometry args={[0.8, h, 0.18]} /><meshStandardMaterial color="#2a3142" emissive={color} emissiveIntensity={lit ? 0.6 : 0.18} metalness={0.4} roughness={0.5} /></mesh>
    <mesh position={[0, h + 0.05, 0]}><boxGeometry args={[0.84, 0.08, 0.22]} /><meshBasicMaterial color={color} toneMapped={false} /></mesh>
    {(lit || selected) && <Html position={[0, h + 0.45, 0]} center distanceFactor={12} zIndexRange={[6, 0]} className="pointer-events-none">
      <div className="whitespace-nowrap rounded bg-black/80 px-2 py-1 text-[11px] text-white">{text}</div>
    </Html>}
  </group>;
}

/* ── 设置：控制室 ── */
/** 控制室：中间一台慢慢转的控制台，两颗数据水晶分别代表本机自选和持仓的条数。纯装饰，操作都在旁边的玻璃面板里。 */
export function ConsoleScene({ watchCount, holdingCount, reducedMotion }: { watchCount: number; holdingCount: number; reducedMotion: boolean }) {
  return <Canvas dpr={[1, 1.5]} camera={{ position: [0, 5, 10], fov: 45 }}>
    <SpaceBackdrop reducedMotion={reducedMotion} />
    <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, -0.02, 0]}><circleGeometry args={[6, 64]} /><meshStandardMaterial color="#141924" roughness={0.9} /></mesh>
    <mesh position={[0, 0.5, 0]}><cylinderGeometry args={[1.4, 1.8, 1, 32]} /><meshStandardMaterial color="#232a3a" metalness={0.6} roughness={0.35} /></mesh>
    <CrystalRing watchCount={watchCount} holdingCount={holdingCount} reducedMotion={reducedMotion} />
    <OrbitControls enablePan={false} minDistance={5} maxDistance={18} maxPolarAngle={Math.PI / 2.1} autoRotate={!reducedMotion} autoRotateSpeed={0.3} />
  </Canvas>;
}
function CrystalRing({ watchCount, holdingCount, reducedMotion }: { watchCount: number; holdingCount: number; reducedMotion: boolean }) {
  const ring = useRef<Group>(null);
  useFrame((_, dt) => { if (ring.current && !reducedMotion) ring.current.rotation.y += dt * 0.25; });
  return <group ref={ring} position={[0, 1.6, 0]}>
    <mesh rotation={[Math.PI / 2, 0, 0]}><torusGeometry args={[2.2, 0.05, 8, 96]} /><meshBasicMaterial color="#7aa2f7" toneMapped={false} /></mesh>
    <Crystal at={[2.2, 0, 0]} color="#faf089" label={`自选 ${watchCount} 条`} />
    <Crystal at={[-2.2, 0, 0]} color="#f6c945" label={`持仓 ${holdingCount} 条`} />
  </group>;
}
function Crystal({ at, color, label }: { at: [number, number, number]; color: string; label: string }) {
  return <group position={at}>
    <mesh><octahedronGeometry args={[0.4]} /><meshStandardMaterial color={color} emissive={color} emissiveIntensity={0.7} /></mesh>
    <Html position={[0, 0.75, 0]} center distanceFactor={10} zIndexRange={[4, 0]} className="pointer-events-none"><div className="whitespace-nowrap rounded-full bg-black/60 px-2 py-0.5 text-[11px] text-white">{label}</div></Html>
  </group>;
}

/* ── 板块详情：板块城 ── */
/** 板块城：中间一颗板块水晶（红涨绿跌），成分股是围着它的楼，涨的往上长、跌的往下沉。 */
export function SectorCityScene<T extends { code: string; name: string; change_pct: number | null }>({ name, changePct, stocks, selected, onSelect, reducedMotion }: { name: string; changePct: number | null; stocks: T[]; selected: string | null; onSelect: (code: string | null) => void; reducedMotion: boolean }) {
  const city = useMemo(() => sectorCity(stocks), [stocks]);
  const color = changePct == null ? "#8b949e" : changePct > 0 ? UP : changePct < 0 ? DOWN : "#8b949e";
  return <Canvas dpr={[1, 1.5]} camera={{ position: [0, 7, 15], fov: 45 }} onPointerMissed={e => { if (onCanvas(e)) onSelect(null); }}>
    <SpaceBackdrop reducedMotion={reducedMotion} />
    <mesh rotation={[-Math.PI / 2, 0, 0]}><circleGeometry args={[8.6, 96]} /><meshStandardMaterial color="#cfe0ff" transparent opacity={0.07} side={2} depthWrite={false} /></mesh>
    {[4.2, 7].map(r => <mesh key={r} rotation={[-Math.PI / 2, 0, 0]}><ringGeometry args={[r - 0.03, r + 0.03, 128]} /><meshBasicMaterial color="#9fb4ff" transparent opacity={0.25} /></mesh>)}
    <SectorCore color={color} reducedMotion={reducedMotion} />
    <Html position={[0, 3.1, 0]} center distanceFactor={14} zIndexRange={[4, 0]} className="pointer-events-none">
      <div className="whitespace-nowrap rounded-xl bg-black/60 px-3 py-1 text-center text-sm text-white">{name}{changePct != null && <span style={{ color }}> {changePct > 0 ? "+" : ""}{changePct.toFixed(2)}%</span>}</div>
    </Html>
    {city.map(c => <Column key={c.stock.code} at={[c.x, c.z]} h={c.h} color={c.h > 0 ? UP : c.h < 0 ? DOWN : "#8b949e"} label={c.stock.name} sub={`${c.stock.change_pct! > 0 ? "+" : ""}${c.stock.change_pct!.toFixed(2)}%`} selected={selected === c.stock.code} onClick={() => onSelect(c.stock.code)} width={0.4} />)}
    <OrbitControls enablePan={false} minDistance={6} maxDistance={28} maxPolarAngle={Math.PI / 1.7} autoRotate={!reducedMotion && selected === null} autoRotateSpeed={0.35} />
  </Canvas>;
}
function SectorCore({ color, reducedMotion }: { color: string; reducedMotion: boolean }) {
  const gem = useRef<Mesh>(null);
  useFrame((_, dt) => { if (gem.current && !reducedMotion) gem.current.rotation.y += dt * 0.5; });
  return <mesh ref={gem} position={[0, 1.4, 0]}><octahedronGeometry args={[0.9]} /><meshStandardMaterial color={color} emissive={color} emissiveIntensity={0.7} transparent opacity={0.9} /></mesh>;
}
