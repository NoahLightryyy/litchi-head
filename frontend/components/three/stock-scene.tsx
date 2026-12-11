"use client";
import { useEffect, useMemo, useRef, useState } from "react";
import { Canvas, useFrame } from "@react-three/fiber";
import { CameraControls, Line } from "@react-three/drei";
import type { Mesh } from "three";
import { changeColor, directionColor } from "@/lib/three/world";
import {
  candleLayout, financeGrid, flowColumns, movingAverage, reportLabel, stationCamera, stations, yuan,
  type Bar, type Flow, type Report, type Station, type StationId, type Vec3,
} from "@/lib/three/stock-world";
import type { DebateTable } from "@/lib/three/scene-data";
import { Html, SpaceBackdrop, onCanvas, useHoverCursor, usePointerCursor } from "./scene-kit";

/** 每个展台的数据状态：读取中 / 失败 / 没数据 / 有数据。没数据和失败都要在展台上直接说出来。 */
export type Load<T> = { state: "loading" } | { state: "error"; message: string } | { state: "empty"; message: string } | { state: "ok"; data: T };
export interface Quote { name: string; price: number; change_pct: number }
/** 点中某根 K 线、某天资金或某栋楼时，在页面卡片里显示的内容。 */
export interface Pick { title: string; lines: [string, string][] }

export interface StockSceneProps {
  quote: Load<Quote>; bars: Load<Bar[]>; flows: Load<Flow[]>; reports: Load<Report[]>; debate: Load<DebateTable>;
  focus: StationId | null; onFocus: (id: StationId | null) => void; onPick: (p: Pick | null) => void; reducedMotion: boolean;
}

export function StockScene(props: StockSceneProps) {
  const list = useMemo(() => stations(), []);
  const { focus, onFocus, onPick } = props;
  return <Canvas dpr={[1, 1.5]} camera={{ position: [0, 13, 21], fov: 45 }}
    onPointerMissed={e => { if (!onCanvas(e)) return; onPick(null); onFocus(null); }}>
    <SpaceBackdrop reducedMotion={props.reducedMotion} />
    <Ground />
    <Pedestal quote={props.quote} reducedMotion={props.reducedMotion} />
    {list.map(st => <StationBase key={st.id} station={st} active={focus === st.id} onFocus={onFocus}>
      {st.id === "kline" && <Gate load={props.bars}>{bars => <KlineMountain bars={bars} onPick={onPick} />}</Gate>}
      {st.id === "flow" && <Gate load={props.flows}>{flows => <FlowReservoir flows={flows} onPick={onPick} />}</Gate>}
      {st.id === "finance" && <Gate load={props.reports}>{reports => <FinanceCity reports={reports} onPick={onPick} />}</Gate>}
      {st.id === "debate" && <Gate load={props.debate}>{table => <MiniTable table={table} />}</Gate>}
    </StationBase>)}
    <Rig focus={focus} list={list} reducedMotion={props.reducedMotion} />
  </Canvas>;
}

function Rig({ focus, list, reducedMotion }: { focus: StationId | null; list: Station[]; reducedMotion: boolean }) {
  const ref = useRef<CameraControls>(null);
  useEffect(() => {
    const st = list.find(s => s.id === focus);
    if (!st) { void ref.current?.setLookAt(0, 13, 21, 0, 0, 0, !reducedMotion); return; }
    const [cx, cy, cz] = stationCamera(st.position);
    void ref.current?.setLookAt(cx, cy, cz, st.position[0], 1.6, st.position[2], !reducedMotion);
  }, [focus, list, reducedMotion]);
  return <CameraControls ref={ref} minDistance={4} maxDistance={34} maxPolarAngle={Math.PI / 2.1} />;
}

function Ground() {
  return <>
    <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, -0.05, 0]}><circleGeometry args={[14, 96]} /><meshStandardMaterial color="#0d111a" roughness={0.95} /></mesh>
    <mesh rotation={[-Math.PI / 2, 0, 0]}><ringGeometry args={[7.9, 8.05, 128]} /><meshBasicMaterial color="#f6ad55" transparent opacity={0.18} /></mesh>
  </>;
}

/** 中央报价台：水晶颜色跟着涨跌走，越涨越亮。 */
function Pedestal({ quote, reducedMotion }: { quote: Load<Quote>; reducedMotion: boolean }) {
  const crystal = useRef<Mesh>(null);
  useFrame((_, dt) => { if (crystal.current && !reducedMotion) crystal.current.rotation.y += dt * 0.5; });
  const q = quote.state === "ok" ? quote.data : null;
  const color = q ? changeColor(q.change_pct) : "#6b7280";
  return <group>
    <mesh position={[0, 0.4, 0]}><cylinderGeometry args={[1.6, 1.9, 0.8, 48]} /><meshStandardMaterial color="#1b2130" metalness={0.5} roughness={0.4} /></mesh>
    <mesh ref={crystal} position={[0, 2.1, 0]}><octahedronGeometry args={[0.9]} /><meshStandardMaterial color={color} emissive={color} emissiveIntensity={q ? 0.6 + Math.min(Math.abs(q.change_pct), 10) * 0.12 : 0.2} metalness={0.2} roughness={0.15} transparent opacity={0.9} /></mesh>
    <Html position={[0, 3.6, 0]} center distanceFactor={24} zIndexRange={[5, 0]} className="pointer-events-none">
      <div className="whitespace-nowrap rounded-xl bg-black/65 px-4 py-2 text-center backdrop-blur">
        {q ? <>
          <p className="text-sm text-white/80">{q.name}</p>
          <p className="text-2xl font-semibold" style={{ color }}>{q.price.toFixed(2)} <span className="text-base">{q.change_pct > 0 ? "+" : ""}{q.change_pct.toFixed(2)}%</span></p>
        </> : <p className="text-sm text-white/70">{quote.state === "loading" ? "正在读取报价…" : quote.state === "ok" ? "" : quote.message}</p>}
      </div>
    </Html>
  </group>;
}

function StationBase({ station, active, onFocus, children }: { station: Station; active: boolean; onFocus: (id: StationId) => void; children: React.ReactNode }) {
  const [hovered, setHovered] = usePointerCursor();
  const [x, , z] = station.position;
  return <group position={station.position} rotation={[0, Math.atan2(x, z), 0]}>
    <mesh position={[0, 0.05, 0]} onClick={e => { e.stopPropagation(); onFocus(station.id); }}
      onPointerOver={e => { e.stopPropagation(); setHovered(true); }} onPointerOut={() => setHovered(false)}>
      <cylinderGeometry args={[3.4, 3.6, 0.1, 64]} />
      <meshStandardMaterial color={active ? "#1c2436" : hovered ? "#1a2132" : "#131926"} emissive="#7aa2f7" emissiveIntensity={active ? 0.04 : 0} roughness={0.9} />
    </mesh>
    {children}
    <Html position={[0, -0.1, 3.9]} center distanceFactor={14} zIndexRange={[6, 0]}>
      <button onClick={() => onFocus(station.id)} className={`whitespace-nowrap rounded-full px-3 py-1 text-sm backdrop-blur ${active ? "bg-white text-black" : "bg-black/60 text-white/90 hover:bg-black/80"}`}>{station.label}</button>
    </Html>
  </group>;
}

/** 没数据或读取失败时，展台上直接立一块说明牌，而不是空着让人以为是 0。 */
function Gate<T>({ load, children }: { load: Load<T>; children: (data: T) => React.ReactNode }) {
  if (load.state === "ok") return <>{children(load.data)}</>;
  const text = load.state === "loading" ? "读取中…" : load.message;
  return <Html position={[0, 1.2, 0]} center distanceFactor={14} zIndexRange={[5, 0]} className="pointer-events-none">
    <div className={`w-[220px] rounded-lg px-3 py-2 text-center text-xs backdrop-blur ${load.state === "error" ? "bg-[#e5534b]/25 text-[#ffb4ae]" : "bg-black/60 text-white/75"}`}>{text}</div>
  </Html>;
}

/** 悬停提示：每个展台只挂一个，跟着悬停的物体走，避免几十个 Html 拖慢页面。 */
function Tip({ at, text }: { at: Vec3 | null; text: string }) {
  if (!at) return null;
  return <Html position={at} center distanceFactor={10} zIndexRange={[7, 0]} className="pointer-events-none">
    <div className="whitespace-nowrap rounded bg-black/80 px-2 py-1 text-[11px] text-white">{text}</div>
  </Html>;
}

function KlineMountain({ bars, onPick }: { bars: Bar[]; onPick: (p: Pick) => void }) {
  const { candles, low, high, step } = useMemo(() => candleLayout(bars), [bars]);
  const [hover, setHover] = useState<number | null>(null);
  useHoverCursor(hover !== null);
  const scale = 3.6 / ((high - low) || 1);
  const lift = 0.9; // 成交量在下，K 线抬高一点
  const ma = useMemo(() => {
    const closes = candles.map(c => c.bar.close);
    return ([[5, "#f6ad55"], [20, "#7aa2f7"]] as const).map(([n, color]) => ({
      n, color,
      points: movingAverage(closes, n).map((v, i) => (v == null ? null : [candles[i].x, lift + (v - low) * scale, 0.35] as Vec3)).filter((p): p is Vec3 => p !== null),
    }));
  }, [candles, low, scale]);
  const h = hover === null ? null : candles[hover];
  return <group>
    {candles.map((c, i) => <group key={c.date} position={[c.x, 0, 0]}
      onPointerOver={e => { e.stopPropagation(); setHover(i); }} onPointerOut={() => setHover(v => (v === i ? null : v))}
      onClick={e => { e.stopPropagation(); onPick({ title: `${c.date} 日线`, lines: [["开盘", c.bar.open.toFixed(2)], ["最高", c.bar.high.toFixed(2)], ["最低", c.bar.low.toFixed(2)], ["收盘", c.bar.close.toFixed(2)], ["成交量", `${(c.bar.volume / 100).toLocaleString()} 手`]] }); }}>
      <mesh position={[0, lift + c.wickY, 0]}><boxGeometry args={[step * 0.15, c.wickH, step * 0.15]} /><meshStandardMaterial color={c.color} /></mesh>
      <mesh position={[0, lift + c.bodyY, 0]}><boxGeometry args={[step * 0.7, c.bodyH, step * 0.7]} /><meshStandardMaterial color={c.color} emissive={c.color} emissiveIntensity={hover === i ? 0.9 : 0.25} /></mesh>
      <mesh position={[0, 0.1 + c.volumeH / 2, 0]}><boxGeometry args={[step * 0.7, c.volumeH, step * 0.7]} /><meshStandardMaterial color={c.color} transparent opacity={0.45} /></mesh>
    </group>)}
    {ma.map(m => m.points.length > 1 && <Line key={m.n} points={m.points} color={m.color} lineWidth={2} />)}
    <Html position={[-4.9, lift + 3.9, 0]} distanceFactor={14} zIndexRange={[5, 0]} className="pointer-events-none">
      <div className="whitespace-nowrap text-[11px] text-white/70">最高 {high.toFixed(2)} · 最低 {low.toFixed(2)} · <span style={{ color: "#f6ad55" }}>MA5</span> <span style={{ color: "#7aa2f7" }}>MA20</span></div>
    </Html>
    <Tip at={h ? [h.x, lift + h.wickY + h.wickH / 2 + 0.35, 0] : null} text={h ? `${h.date.slice(5)} 收 ${h.bar.close.toFixed(2)}` : ""} />
  </group>;
}

function FlowReservoir({ flows, onPick }: { flows: Flow[]; onPick: (p: Pick) => void }) {
  const { columns, total, level } = useMemo(() => flowColumns(flows), [flows]);
  const [hover, setHover] = useState<number | null>(null);
  useHoverCursor(hover !== null);
  const base = 2.4; // 玻璃台面高度：往上是流入，往下是流出
  const water = 0.25 + (level + 1) * 0.55; // 水位 0.25..1.35，越满越多钱净流入
  const waterColor = total >= 0 ? "#e5534b" : "#2ea043";
  const h = hover === null ? null : columns[hover];
  return <group>
    <mesh position={[0, 0.8, 0]}><boxGeometry args={[7.4, 1.5, 1.6]} /><meshStandardMaterial color="#9ec5ff" transparent opacity={0.1} /></mesh>
    <mesh position={[0, 0.05 + water / 2, 0]}><boxGeometry args={[7.3, water, 1.5]} /><meshStandardMaterial color={waterColor} emissive={waterColor} emissiveIntensity={0.35} transparent opacity={0.55} /></mesh>
    <mesh position={[0, base, 0]}><boxGeometry args={[7.6, 0.04, 1.8]} /><meshStandardMaterial color="#cfe0ff" transparent opacity={0.25} /></mesh>
    {columns.map((c, i) => <mesh key={c.date} position={[c.x, base + c.h / 2, 0]}
      onPointerOver={e => { e.stopPropagation(); setHover(i); }} onPointerOut={() => setHover(v => (v === i ? null : v))}
      onClick={e => { e.stopPropagation(); onPick({ title: `${c.date} 主力资金`, lines: [["主力净流入", yuan(c.value)], ...detail(flows, c.date)] }); }}>
      <boxGeometry args={[0.24, Math.max(Math.abs(c.h), 0.02), 0.24]} />
      <meshStandardMaterial color={c.color} emissive={c.color} emissiveIntensity={hover === i ? 1 : 0.35} />
    </mesh>)}
    <Html position={[0, 0.8, 0.9]} center distanceFactor={14} zIndexRange={[5, 0]} className="pointer-events-none">
      <div className="whitespace-nowrap rounded bg-black/55 px-2 py-0.5 text-[11px] text-white/85">近 {columns.length} 天主力合计 <span style={{ color: waterColor }}>{yuan(total)}</span></div>
    </Html>
    <Tip at={h ? [h.x, base + Math.max(h.h, 0) + 0.35, 0] : null} text={h ? `${h.date.slice(5)} ${yuan(h.value)}` : ""} />
  </group>;
}
function detail(flows: Flow[], date: string): [string, string][] {
  const f = flows.find(x => x.date === date);
  return f ? [["大单净流入", yuan(f.institutional_net_inflow)], ["小单净流入", yuan(f.retail_net_inflow)]] : [];
}

function FinanceCity({ reports, onPick }: { reports: Report[]; onPick: (p: Pick) => void }) {
  const { buildings, dates } = useMemo(() => financeGrid(reports, { height: 1.8, spacingX: 0.75, spacingZ: 1 }), [reports]);
  const [hover, setHover] = useState<number | null>(null);
  useHoverCursor(hover !== null);
  const ground = 1.1; // 地面抬高，负增长的楼往下长也看得见
  const h = hover === null ? null : buildings[hover];
  const streets = [...new Map(buildings.map(b => [b.street, b.z])).entries()];
  return <group>
    <mesh position={[0, ground, 0]}><boxGeometry args={[dates.length * 0.75 + 0.6, 0.04, 5.4]} /><meshStandardMaterial color="#cfe0ff" transparent opacity={0.18} /></mesh>
    {buildings.map((b, i) => b.value !== null && <mesh key={`${b.key}${b.date}`} position={[b.x, ground + b.h / 2, b.z]}
      onPointerOver={e => { e.stopPropagation(); setHover(i); }} onPointerOut={() => setHover(v => (v === i ? null : v))}
      onClick={e => { e.stopPropagation(); onPick({ title: `${b.street} · ${reportLabel(b.date)}`, lines: [[b.street, `${b.value!.toFixed(2)}%`], ["报告期", b.date], ...(b.key === "debt_ratio" ? [["说明", "负债率越低越稳健"] as [string, string]] : [])] }); }}>
      <boxGeometry args={[0.45, Math.max(Math.abs(b.h), 0.02), 0.45]} />
      <meshStandardMaterial color={b.color} emissive={b.color} emissiveIntensity={hover === i ? 0.9 : b.latest ? 0.45 : 0.15} transparent opacity={b.latest ? 1 : 0.8} />
    </mesh>)}
    {streets.map(([name, z]) => <Html key={name} position={[-(dates.length * 0.375) - 0.6, ground, z]} center distanceFactor={14} zIndexRange={[5, 0]} className="pointer-events-none">
      <div className="whitespace-nowrap text-right text-[11px] text-white/75">{name}</div>
    </Html>)}
    <Html position={[0, 0.2, 2.9]} center distanceFactor={14} zIndexRange={[5, 0]} className="pointer-events-none">
      <div className="whitespace-nowrap text-[11px] text-white/60">{dates.length ? `${reportLabel(dates[0])} → ${reportLabel(dates[dates.length - 1])}（最右一排最亮＝最新）` : ""}</div>
    </Html>
    <Tip at={h ? [h.x, ground + Math.max(h.h, 0) + 0.35, h.z] : null} text={h && h.value !== null ? `${h.street} ${reportLabel(h.date)} ${h.value.toFixed(2)}%` : ""} />
  </group>;
}

/** 大师圆桌缩小版：座位颜色是各位分析师的方向，点展台进去看详情。 */
function MiniTable({ table }: { table: DebateTable }) {
  const n = table.analyses.length;
  return <group>
    <mesh position={[0, 0.7, 0]}><cylinderGeometry args={[1.6, 1.6, 0.12, 48]} /><meshStandardMaterial color="#2a2f3a" metalness={0.6} roughness={0.35} /></mesh>
    <mesh position={[0, 0.35, 0]}><cylinderGeometry args={[0.2, 0.35, 0.7, 16]} /><meshStandardMaterial color="#1c212b" /></mesh>
    {table.analyses.map((a, i) => {
      const ang = (i / Math.max(n, 1)) * Math.PI * 2;
      const c = a.success ? directionColor(a.direction) : "#4a5060";
      return <mesh key={i} position={[Math.sin(ang) * 2.3, 0.9, Math.cos(ang) * 2.3]}><capsuleGeometry args={[0.22, 0.5, 4, 12]} /><meshStandardMaterial color={c} emissive={c} emissiveIntensity={0.5} /></mesh>;
    })}
  </group>;
}
