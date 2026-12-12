"use client";
import { T } from "@/components/shared/t";
import { useEffect, useMemo, useRef, useState } from "react";
import { Canvas, useFrame } from "@react-three/fiber";
import { CameraControls, Line } from "@react-three/drei";
import type { Group, Mesh } from "three";
import { changeColor, directionColor } from "@/lib/three/world";
import {
  candleLayout, carouselTarget, financeGrid, flowColumns, frontPosition, movingAverage, reportLabel, stationAngle, stationCamera, stationRadius, stations, yuan,
  type Bar, type Flow, type Report, type Station, type StationId, type Vec3,
} from "@/lib/three/stock-world";
import type { DebateTable } from "@/lib/three/scene-data";
import { biasText, minuteRibbon, trustPodiums, type MinutePoint, type TrustLike } from "@/lib/three/more-scenes";
import { Html, SpaceBackdrop, onCanvas, useHoverCursor, usePointerCursor, StageFloor } from "./scene-kit";

/** 每个展台的数据状态：读取中 / 失败 / 没数据 / 有数据。没数据和失败都要在展台上直接说出来。 */
export type Load<T> = { state: "loading" } | { state: "error"; message: string } | { state: "empty"; message: string } | { state: "ok"; data: T };
export interface Quote { name: string; price: number; change_pct: number; /** 价格小数位：个股 2 位，ETF 3 位 */ digits?: number }
/** 资料馆：各类资料的条数和最近几条标题（书架上一本书＝一条资料）。 */
export interface Shelf { counts: { announcement: number; report: number; mention: number }; latest: { title: string; kind: "announcement" | "report" | "mention" }[] }
/** 公司档案：有没有已保存的 AI 解读；有就显示公司名和一句生态位。 */
export interface Dossier { ready: boolean; name: string; niche: string | null }
/** 政策馆：政策相关资料和报道各有几篇，最近几篇政策标题。 */
export interface Tablet { policy: number; report: number; latest: string[] }
/** 持仓馆：ETF 最近一期季报前十大，占净值比例（%）。 */
export interface Holdings { quarter: string; items: { name: string; weight: number }[] }
/** 点中某根 K 线、某天资金或某栋楼时，在页面卡片里显示的内容。 */
export interface Pick { title: string; lines: [string, string][] }
/** 盘中战场：今天的分钟价格 + 昨收（日期对不上时为 null，不画昨收平面）。 */
/** day：这串分钟点属于哪个交易日；backup：当日接口没数据，用的是腾讯五日记录里最近一个交易日。 */
export interface Battle { points: MinutePoint[]; ref: number | null; asOf: string | null; source: string | null; verified: boolean; day: string | null; backup: boolean }

export interface StockSceneProps {
  quote: Load<Quote>; bars: Load<Bar[]>; flows: Load<Flow[]>; reports: Load<Report[]>; debate: Load<DebateTable>; battle: Load<Battle>; trust: Load<TrustLike[]>;
  /** 资料馆、公司档案；ETF 这类不摆这两个展台的场景可以不给。 */
  archive?: Load<Shelf>; dossier?: Load<Dossier>; tablet?: Load<Tablet>; holdings?: Load<Holdings>;
  focus: StationId | null; onFocus: (id: StationId | null) => void; onPick: (p: Pick | null) => void; reducedMotion: boolean;
  /** 资金水库摆最近多少天的柱子（默认 20）。 */
  flowDays?: number;
  /** 只摆这几个展台；不给就是个股的全部六个。 */
  only?: StationId[];
}

export function StockScene(props: StockSceneProps) {
  const only = props.only?.join(",");
  const list = useMemo(() => stations(only ? (only.split(",") as StationId[]) : undefined), [only]);
  const { focus, onFocus, onPick } = props;
  const radius = stationRadius(list.length);
  // 左右拖动画面＝拨动展台转圈（相机不绕圈，圆线最低端永远朝着观众）
  const [drag] = useState(() => new DragTracker());
  return <Canvas dpr={[1, 1.5]} camera={{ position: [0, 16, 25], fov: 45 }}
    onPointerDown={e => drag.start(e.clientX)}
    onPointerMove={e => drag.move(e.clientX)}
    onPointerUp={() => drag.stop()}
    onPointerLeave={() => drag.stop()}
    onPointerMissed={e => { if (!onCanvas(e) || drag.dragged()) return; onPick(null); onFocus(null); }}>
    <SpaceBackdrop reducedMotion={props.reducedMotion} />
    <Ground radius={radius} />
    <Pedestal quote={props.quote} reducedMotion={props.reducedMotion} />
    <Carousel focus={focus} list={list} drag={drag} reducedMotion={props.reducedMotion}>
    {list.map(st => <StationBase key={st.id} station={st} active={focus === st.id} onFocus={onFocus}>
      {st.id === "kline" && <Gate load={props.bars}>{bars => <KlineMountain bars={bars} onPick={onPick} />}</Gate>}
      {st.id === "flow" && <Gate load={props.flows}>{flows => <FlowReservoir flows={flows} days={props.flowDays ?? 20} onPick={onPick} />}</Gate>}
      {st.id === "finance" && <Gate load={props.reports}>{reports => <FinanceCity reports={reports} onPick={onPick} />}</Gate>}
      {st.id === "debate" && <Gate load={props.debate}>{table => <MiniTable table={table} />}</Gate>}
      {st.id === "battle" && <Gate load={props.battle}>{b => <Battlefield battle={b} onPick={onPick} reducedMotion={props.reducedMotion} />}</Gate>}
      {st.id === "trust" && <Gate load={props.trust}>{t => <TrustArena reports={t} onPick={onPick} />}</Gate>}
      {st.id === "archive" && props.archive && <Gate load={props.archive}>{shelf => <Archive shelf={shelf} />}</Gate>}
      {st.id === "policy" && props.tablet && <Gate load={props.tablet}>{t => <PolicySteles tablet={t} reducedMotion={props.reducedMotion} />}</Gate>}
      {st.id === "holdings" && props.holdings && <Gate load={props.holdings}>{h => <HoldingPillars holdings={h} />}</Gate>}
      {st.id === "company" && props.dossier && <Gate load={props.dossier}>{d => <DossierChain dossier={d} reducedMotion={props.reducedMotion} />}</Gate>}
    </StationBase>)}
    </Carousel>
    <Rig focus={focus} radius={radius} reducedMotion={props.reducedMotion} />
  </Canvas>;
}

/** 记录画面上的左右拖动；转盘每帧取走累计的位移。 */
class DragTracker {
  private x = 0;
  private delta = 0;
  private moved = 0;
  down = false;
  start(x: number) { this.down = true; this.x = x; this.moved = 0; }
  move(x: number) {
    if (!this.down) return;
    const dx = x - this.x;
    this.x = x; this.moved += Math.abs(dx);
    if (this.moved > 4) this.delta += dx;
  }
  stop() { this.down = false; }
  dragged() { return this.moved > 4; }
  take() { const d = this.delta; this.delta = 0; return d; }
}

class CarouselState {
  target = 0;
  aim(current: number, angle: number) { this.target = carouselTarget(current, angle); }
  nudge(d: number) { this.target += d; }
}

/** 展台转盘：选中的展台转到正前方；没选中时慢慢自转，左右拖动可以拨动。圆线本身不动。 */
function Carousel({ focus, list, drag, reducedMotion, children }: { focus: StationId | null; list: Station[]; drag: DragTracker; reducedMotion: boolean; children: React.ReactNode }) {
  const group = useRef<Group>(null);
  const [state] = useState(() => new CarouselState());
  useEffect(() => {
    const st = list.find(s => s.id === focus);
    if (st) state.aim(group.current?.rotation.y ?? state.target, stationAngle(st.position));
  }, [focus, list, state]);
  useFrame((_, dt) => {
    if (!group.current) return;
    const d = drag.take();
    if (d !== 0) { if (focus === null) state.nudge(d * 0.006); } // 选中某个展台时不让拖走
    else if (focus === null && !reducedMotion && !drag.down) state.nudge(dt * 0.06);
    const k = reducedMotion ? 1 : 1 - Math.exp(-dt * 4);
    group.current.rotation.y += (state.target - group.current.rotation.y) * k;
  });
  return <group ref={group}>{children}</group>;
}

/** 相机固定在正前方：不能绕圈（左右拖动交给转盘），可以上下俯仰和缩放。 */
function Rig({ focus, radius, reducedMotion }: { focus: StationId | null; radius: number; reducedMotion: boolean }) {
  const ref = useRef<CameraControls>(null);
  useEffect(() => {
    if (!focus) { void ref.current?.setLookAt(0, 16, 25, 0, 0, 0, !reducedMotion); return; }
    const front = frontPosition(radius);
    const [cx, cy, cz] = stationCamera(front);
    void ref.current?.setLookAt(cx, cy, cz, front[0], 1.6, front[2], !reducedMotion);
  }, [focus, radius, reducedMotion]);
  return <CameraControls ref={ref} minDistance={4} maxDistance={38} maxPolarAngle={Math.PI / 2.1}
    minAzimuthAngle={0} maxAzimuthAngle={0} truckSpeed={0} />;
}

function Ground({ radius }: { radius: number }) {
  return <>
    <StageFloor radius={Math.max(15.5, radius + 5)} color="#0d111a" y={-0.05} />
    <mesh rotation={[-Math.PI / 2, 0, 0]}><ringGeometry args={[radius - 0.07, radius + 0.07, 128]} /><meshBasicMaterial color="#f6ad55" transparent opacity={0.18} /></mesh>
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
          <p className="text-sm text-white/80"><T s={q.name} /></p>
          <p className="text-2xl font-semibold" style={{ color }}><T s={q.price.toFixed(q.digits ?? 2)} /> <span className="text-base"><T s={q.change_pct > 0 ? "+" : ""} /><T s={q.change_pct.toFixed(2)} />%</span></p>
        </> : <p className="text-sm text-white/70"><T s={quote.state === "loading" ? "正在读取报价…" : quote.state === "ok" ? "" : quote.message} /></p>}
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
      <button onClick={() => onFocus(station.id)} className={`whitespace-nowrap rounded-full px-3 py-1 text-sm backdrop-blur ${active ? "bg-white text-black" : "bg-black/60 text-white/90 hover:bg-black/80"}`}><T s={station.label} /></button>
    </Html>
  </group>;
}

/** 没数据或读取失败时，展台上直接立一块说明牌，而不是空着让人以为是 0。 */
function Gate<T>({ load, children }: { load: Load<T>; children: (data: T) => React.ReactNode }) {
  if (load.state === "ok") return <>{children(load.data)}</>;
  const text = load.state === "loading" ? "读取中…" : load.message;
  return <Html position={[0, 1.2, 0]} center distanceFactor={14} zIndexRange={[5, 0]} className="pointer-events-none">
    <div className={`w-[220px] rounded-lg px-3 py-2 text-center text-xs backdrop-blur ${load.state === "error" ? "bg-[#e5534b]/25 text-[#ffb4ae]" : "bg-black/60 text-white/75"}`}><T s={text} /></div>
  </Html>;
}

/** 悬停提示：每个展台只挂一个，跟着悬停的物体走，避免几十个 Html 拖慢页面。 */
function Tip({ at, text }: { at: Vec3 | null; text: string }) {
  if (!at) return null;
  return <Html position={at} center distanceFactor={10} zIndexRange={[7, 0]} className="pointer-events-none">
    <div className="whitespace-nowrap rounded bg-black/80 px-2 py-1 text-[11px] text-white"><T s={text} /></div>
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
      <div className="whitespace-nowrap text-[11px] text-white/70"><T s={"最高 {0} · 最低 {1} ·"} v={[high.toFixed(2), low.toFixed(2)]} /><T s={" "} /><span style={{ color: "#f6ad55" }}>MA5</span> <span style={{ color: "#7aa2f7" }}>MA20</span></div>
    </Html>
    <Tip at={h ? [h.x, lift + h.wickY + h.wickH / 2 + 0.35, 0] : null} text={h ? `${h.date.slice(5)} 收 ${h.bar.close.toFixed(2)}` : ""} />
  </group>;
}

function FlowReservoir({ flows, days, onPick }: { flows: Flow[]; days: number; onPick: (p: Pick) => void }) {
  const { columns, total, level } = useMemo(() => flowColumns(flows, { limit: days }), [flows, days]);
  const bar = Math.min(0.24, (7 / Math.max(1, columns.length)) * 0.8); // 天数多时柱子变细，不挤在一起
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
      <boxGeometry args={[bar, Math.max(Math.abs(c.h), 0.02), 0.24]} />
      <meshStandardMaterial color={c.color} emissive={c.color} emissiveIntensity={hover === i ? 1 : 0.35} />
    </mesh>)}
    <Html position={[0, 0.8, 0.9]} center distanceFactor={14} zIndexRange={[5, 0]} className="pointer-events-none">
      <div className="whitespace-nowrap rounded bg-black/55 px-2 py-0.5 text-[11px] text-white/85"><T s={"近 {0} 天主力合计"} v={[columns.length]} /><T s={" "} /><span style={{ color: waterColor }}><T s={yuan(total)} /></span></div>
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
      <div className="whitespace-nowrap text-right text-[11px] text-white/75"><T s={name} /></div>
    </Html>)}
    <Html position={[0, 0.2, 2.9]} center distanceFactor={14} zIndexRange={[5, 0]} className="pointer-events-none">
      <div className="whitespace-nowrap text-[11px] text-white/60"><T s={dates.length ? `${reportLabel(dates[0])} → ${reportLabel(dates[dates.length - 1])}（最右一排最亮＝最新）` : ""} /></div>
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

/** 盘中战场：分时光带悬在昨收平面上方是涨、下方是跌；底下是每 5 分钟左右一根的成交量柱；一颗光点沿着光带从开盘跑到最新。 */
function Battlefield({ battle, onPick, reducedMotion }: { battle: Battle; onPick: (p: Pick) => void; reducedMotion: boolean }) {
  const r = useMemo(() => minuteRibbon(battle.points, battle.ref, { width: 6.4, height: 2.6, buckets: 48, volumeHeight: 0.7 }), [battle]);
  const [hover, setHover] = useState<number | null>(null);
  useHoverCursor(hover !== null);
  const runner = useRef<Mesh>(null);
  const lift = 1.1;
  useFrame(({ clock }) => {
    if (!runner.current || !r.points.length) return;
    const i = reducedMotion ? r.points.length - 1 : Math.floor(((clock.elapsedTime * 0.12) % 1) * r.points.length);
    const [x, y] = r.points[Math.min(i, r.points.length - 1)];
    runner.current.position.set(x, lift + y, 0.05);
  });
  if (!r.points.length) return null;
  const last = battle.points[battle.points.length - 1];
  const pts = r.points.map(([x, y]) => [x, lift + y, 0] as Vec3);
  const v = hover === null ? null : r.volumes[hover];
  const pct = battle.ref ? ((last.close / battle.ref - 1) * 100) : null;
  return <group>
    {r.refY !== null && <mesh position={[0, lift + r.refY, 0]} rotation={[-Math.PI / 2, 0, 0]}><planeGeometry args={[6.8, 1.6]} /><meshBasicMaterial color="#cfe0ff" transparent opacity={0.12} side={2} depthWrite={false} /></mesh>}
    <Line points={pts} vertexColors={r.colors.map(c => hexRgb(c))} lineWidth={3} />
    <mesh ref={runner}><sphereGeometry args={[0.09, 16, 16]} /><meshBasicMaterial color="#ffffff" toneMapped={false} /></mesh>
    {r.volumes.map((b, i) => <mesh key={i} position={[b.x, 0.12 + b.h / 2, 0.5]}
      onPointerOver={e => { e.stopPropagation(); setHover(i); }} onPointerOut={() => setHover(h => (h === i ? null : h))}
      onClick={e => { e.stopPropagation(); onPick({ title: `${hm(b.from)}–${hm(b.to)} 成交`, lines: [["成交量", `${Math.round(b.volume / 100).toLocaleString()} 手`], ["时段", `${hm(b.from)} 到 ${hm(b.to)}`]] }); }}>
      <boxGeometry args={[0.1, Math.max(b.h, 0.01), 0.1]} /><meshStandardMaterial color={b.color} emissive={b.color} emissiveIntensity={hover === i ? 0.9 : 0.3} transparent opacity={0.75} />
    </mesh>)}
    <Html position={[0, lift + 3.1, 0]} center distanceFactor={14} zIndexRange={[5, 0]} className="pointer-events-none">
      <div className="whitespace-nowrap rounded bg-black/55 px-2 py-0.5 text-[11px] text-white/85">{battle.backup && battle.day && <span className="text-[#f5c542]"><T s={"{0} 最近交易日 ·"} v={[battle.day.slice(5)]} /><T s={" "} /></span>}<T s={"最新 {0}"} v={[last.close.toFixed(2)]} />{pct !== null && <span style={{ color: pct > 0 ? "#e5534b" : pct < 0 ? "#2ea043" : "#8b949e" }}> <T s={pct > 0 ? "+" : ""} /><T s={pct.toFixed(2)} />%</span>}<T s={" "} /><T s={"· 高 {0} 低 {1}"} v={[r.high.toFixed(2), r.low.toFixed(2)]} /><T s={battle.ref ? ` · 昨收 ${battle.ref.toFixed(2)}` : " · 昨收日期未对上，不画平面"} /></div>
    </Html>
    <Tip at={v ? [v.x, 0.3 + v.h, 0.5] : null} text={v ? `${hm(v.from)} ${Math.round(v.volume / 100).toLocaleString()} 手` : ""} />
  </group>;
}
const hm = (t: string) => (t.length >= 16 ? t.slice(11, 16) : t);
function hexRgb(hex: string): [number, number, number] {
  const n = parseInt(hex.slice(1), 16);
  return [((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255];
}

/** 信任擂台：胜率越高领奖台越高、越靠中间；青色＝可靠（已参与权重），琥珀＝样本不够还在观察。 */
function TrustArena({ reports, onPick }: { reports: TrustLike[]; onPick: (p: Pick) => void }) {
  const podiums = useMemo(() => trustPodiums(reports, { spacing: Math.min(1.3, 6 / Math.max(1, reports.length)) }), [reports]);
  const [hover, setHover] = useState<number | null>(null);
  useHoverCursor(hover !== null);
  return <group>
    {podiums.map((p, i) => <group key={p.report.agent_name} position={[p.x, 0, 0]}
      onPointerOver={e => { e.stopPropagation(); setHover(i); }} onPointerOut={() => setHover(h => (h === i ? null : h))}
      onClick={e => { e.stopPropagation(); onPick({ title: `${p.report.agent_name} 的战绩`, lines: [["名次", `第 ${p.rank}`], ["胜率", `${(p.report.win_rate * 100).toFixed(0)}%`], ["Brier 校准", `${p.report.brier_score.toFixed(3)}（越低越准）`], ["置信度偏差", `${biasText(p.report.confidence_bias)}（${(p.report.confidence_bias * 100).toFixed(0)}%）`], ["趋势", p.report.trend_direction === "improving" ? "↑ 提升" : p.report.trend_direction === "declining" ? "↓ 下降" : "→ 稳定"], ["样本", `${p.report.total_predictions} 次`], ["状态", p.report.is_reliable ? "可靠，已参与权重调整" : "待观察，权重待激活"]] }); }}>
      <mesh position={[0, 0.1 + p.h / 2, 0]}><boxGeometry args={[0.8, p.h, 0.8]} /><meshStandardMaterial color={p.color} emissive={p.color} emissiveIntensity={hover === i ? 0.8 : 0.3} metalness={0.3} roughness={0.4} /></mesh>
      <Html position={[0, p.h + 0.45, 0]} center distanceFactor={14} zIndexRange={[5, 0]} className="pointer-events-none">
        <div className="whitespace-nowrap text-center text-[11px] leading-tight text-white"><p className="text-white/80"><T s={p.report.agent_name} /></p><p style={{ color: p.color }}><T s={(p.report.win_rate * 100).toFixed(0)} />%</p></div>
      </Html>
    </group>)}
  </group>;
}

/** 持仓馆：前十大股票排成半圈光柱，高度按占净值比例（最高 3.2），头顶写名称和比例。 */
function HoldingPillars({ holdings }: { holdings: Holdings }) {
  const top = Math.max(...holdings.items.map(i => i.weight), 1);
  return <group>
    {holdings.items.map((item, i) => {
      const a = Math.PI * (0.15 + 0.7 * (holdings.items.length === 1 ? 0.5 : i / (holdings.items.length - 1)));
      const x = -Math.cos(a) * 2.4, z = -Math.sin(a) * 1.4 + 0.6;
      const h = 0.2 + (item.weight / top) * 3;
      const color = i < 3 ? "#f6c945" : "#7aa2f7";
      return <group key={item.name} position={[x, 0, z]}>
        <mesh position={[0, h / 2, 0]}><cylinderGeometry args={[0.18, 0.22, h, 20]} />
          <meshStandardMaterial color={color} emissive={color} emissiveIntensity={i < 3 ? 1.2 : 0.45} toneMapped={i >= 3} metalness={0.4} roughness={0.3} /></mesh>
        <Html position={[0, h + 0.35, 0]} center distanceFactor={13} zIndexRange={[5, 0]} className="pointer-events-none">
          <div className="whitespace-nowrap rounded bg-black/60 px-1.5 py-0.5 text-center text-[10px] leading-tight text-white"><p><T s={item.name} /></p><p style={{ color }}><T s={item.weight.toFixed(2)} />%</p></div>
        </Html>
      </group>;
    })}
    <Html position={[0, 4.1, 0]} center distanceFactor={14} zIndexRange={[5, 0]} className="pointer-events-none">
      <div className="whitespace-nowrap rounded bg-black/60 px-2 py-0.5 text-[11px] text-white/80"><T s={"{0} 季报前十大"} v={[holdings.quarter]} /></div>
    </Html>
  </group>;
}

/** 资料馆：三排书架（公告金色、新闻蓝色、提及紫色），一本书一条资料，最多摆 24 本；书架上方飘着最近的标题。 */
const SHELF_COLORS = { announcement: "#f6c945", report: "#7aa2f7", mention: "#b49cf0" } as const;
const SHELF_LABELS = { announcement: "公告", report: "新闻", mention: "提及" } as const;
function Archive({ shelf }: { shelf: Shelf }) {
  const kinds = ["announcement", "report", "mention"] as const;
  return <group>
    {kinds.map((k, col) => {
      const x = (col - 1) * 2.1;
      const n = shelf.counts[k];
      const books = Math.min(n, 24);
      return <group key={k} position={[x, 0, 0]}>
        {/* 书架骨架：两块侧板 + 四层隔板 */}
        {[-0.85, 0.85].map(sx => <mesh key={sx} position={[sx, 1.3, 0]}><boxGeometry args={[0.06, 2.6, 0.6]} /><meshStandardMaterial color="#2a3248" metalness={0.6} roughness={0.35} /></mesh>)}
        {[0.12, 0.75, 1.38, 2.01, 2.6].map(y => <mesh key={y} position={[0, y, 0]}><boxGeometry args={[1.76, 0.05, 0.6]} /><meshStandardMaterial color="#2a3248" metalness={0.6} roughness={0.35} /></mesh>)}
        {Array.from({ length: books }, (_, i) => {
          const row = Math.floor(i / 6), slot = i % 6;
          const h = 0.42 + ((i * 37) % 9) * 0.017;
          return <mesh key={i} position={[-0.68 + slot * 0.27, 0.15 + row * 0.63 + h / 2, 0.02]} rotation={[0, 0, ((i * 13) % 5 - 2) * 0.02]}>
            <boxGeometry args={[0.2, h, 0.42]} />
            <meshStandardMaterial color={SHELF_COLORS[k]} emissive={SHELF_COLORS[k]} emissiveIntensity={i < 2 ? 1.6 : 0.35} toneMapped={i >= 2} roughness={0.5} />
          </mesh>;
        })}
        <Html position={[0, 3, 0]} center distanceFactor={13} zIndexRange={[5, 0]} className="pointer-events-none">
          <div className="whitespace-nowrap rounded bg-black/60 px-2 py-0.5 text-[11px]" style={{ color: SHELF_COLORS[k] }}><T s={"{0} {1} 条"} v={[SHELF_LABELS[k], n]} /><T s={n > 24 ? "（摆了 24 本）" : ""} /></div>
        </Html>
      </group>;
    })}
    {shelf.latest.length > 0 && <Html position={[0, 3.75, 0]} center distanceFactor={14} zIndexRange={[5, 0]} className="pointer-events-none">
      <div className="w-[260px] space-y-0.5 rounded-lg bg-black/60 px-2.5 py-1.5 text-[11px] text-white/85 backdrop-blur">
        {shelf.latest.map((n, i) => <p key={i} className="truncate"><span style={{ color: SHELF_COLORS[n.kind] }}>■ </span><T s={n.title} /></p>)}
      </div>
    </Html>}
  </group>;
}

/** 公司档案：上游 → 本公司 → 下游三颗光球连成一条链，光点沿链流动；还没生成解读时是暗的线框。 */
function DossierChain({ dossier, reducedMotion }: { dossier: Dossier; reducedMotion: boolean }) {
  const runner = useRef<Mesh>(null);
  const core = useRef<Mesh>(null);
  const lit = dossier.ready;
  useFrame(({ clock }, dt) => {
    if (reducedMotion) return;
    if (core.current) core.current.rotation.y += dt * 0.6;
    if (runner.current && lit) { const t = (clock.elapsedTime * 0.35) % 1; runner.current.position.set(-2.4 + t * 4.8, 1.6, 0); }
  });
  const nodes: [number, string, number][] = [[-2.4, "上游", 0.32], [0, dossier.name, 0.6], [2.4, "下游", 0.32]];
  return <group>
    <Line points={[[-2.4, 1.6, 0], [2.4, 1.6, 0]]} color={lit ? "#7aa2f7" : "#3a4560"} lineWidth={2} dashed={!lit} dashSize={0.2} gapSize={0.15} />
    {nodes.map(([x, label, r], i) => <group key={i} position={[x, 1.6, 0]}>
      <mesh ref={i === 1 ? core : undefined}>
        {i === 1 ? <octahedronGeometry args={[r]} /> : <sphereGeometry args={[r, 24, 24]} />}
        <meshStandardMaterial color={lit ? "#9fb7ff" : "#3a4560"} emissive={lit ? "#7aa2f7" : "#000000"} emissiveIntensity={lit ? (i === 1 ? 2.2 : 1.2) : 0} wireframe={!lit} toneMapped={!lit} />
      </mesh>
      <mesh position={[0, -0.8, 0]}><cylinderGeometry args={[0.03, 0.03, 1.6, 6]} /><meshBasicMaterial color="#7aa2f7" transparent opacity={lit ? 0.35 : 0.12} /></mesh>
      <Html position={[0, r + 0.45, 0]} center distanceFactor={13} zIndexRange={[5, 0]} className="pointer-events-none">
        <div className={`whitespace-nowrap rounded bg-black/60 px-2 py-0.5 text-[11px] ${lit ? "text-white/90" : "text-white/50"}`}><T s={label} /></div>
      </Html>
    </group>)}
    {lit && <mesh ref={runner} position={[-2.4, 1.6, 0]}><sphereGeometry args={[0.08, 12, 12]} /><meshBasicMaterial color="#ffffff" toneMapped={false} /></mesh>}
    <Html position={[0, 3.25, 0]} center distanceFactor={14} zIndexRange={[5, 0]} className="pointer-events-none">
      <div className="w-[240px] rounded-lg bg-black/60 px-2.5 py-1.5 text-center text-[11px] text-white/80 backdrop-blur">
        {lit ? <span className="line-clamp-2"><T s={dossier.niche ?? "已有 AI 解读，点展台查看"} /></span> : "还没有公司解读：点展台，在右边卡片里一键生成"}
      </div>
    </Html>
  </group>;
}

/** 政策馆：一块金色政策石碑（高度随政策资料篇数）+ 一块蓝色报道石碑，碑前悬着最近的政策标题，顶上一枚缓缓转的国徽式金环。 */
function PolicySteles({ tablet, reducedMotion }: { tablet: Tablet; reducedMotion: boolean }) {
  const ring = useRef<Mesh>(null);
  useFrame((_, dt) => { if (!reducedMotion && ring.current) ring.current.rotation.y += dt * 0.5; });
  const h = (n: number) => 0.6 + Math.min(n, 20) * 0.11;
  const slabs: [number, number, string, string][] = [[-0.9, tablet.policy, "#f6c945", "政策"], [0.9, tablet.report, "#7aa2f7", "报道"]];
  return <group>
    {slabs.map(([x, n, color, label]) => <group key={label} position={[x, 0, 0]}>
      <mesh position={[0, 0.08, 0]}><boxGeometry args={[1.3, 0.16, 0.7]} /><meshStandardMaterial color="#2a3248" metalness={0.6} roughness={0.35} /></mesh>
      <mesh position={[0, 0.16 + h(n) / 2, 0]}><boxGeometry args={[1, h(n), 0.22]} /><meshPhysicalMaterial color={color} metalness={0.3} roughness={0.3} clearcoat={1} emissive={color} emissiveIntensity={n ? 0.35 : 0.05} /></mesh>
      {Array.from({ length: Math.min(n, 8) }, (_, i) => <mesh key={i} position={[0, 0.4 + i * 0.22, 0.12]}><boxGeometry args={[0.7, 0.03, 0.01]} /><meshBasicMaterial color="#ffffff" toneMapped={false} transparent opacity={0.85} /></mesh>)}
      <Html position={[0, 0.16 + h(n) + 0.3, 0]} center distanceFactor={13} zIndexRange={[5, 0]} className="pointer-events-none">
        <div className="whitespace-nowrap rounded bg-black/60 px-2 py-0.5 text-[11px]" style={{ color }}><T s={"{0} {1} 篇"} v={[label, n]} /></div>
      </Html>
    </group>)}
    <mesh ref={ring} position={[0, 3.3, 0]}><torusGeometry args={[0.35, 0.05, 12, 48]} /><meshStandardMaterial color="#f6c945" emissive="#f6c945" emissiveIntensity={2.2} toneMapped={false} /></mesh>
    {tablet.latest.length > 0 && <Html position={[0, 4.0, 0]} center distanceFactor={14} zIndexRange={[5, 0]} className="pointer-events-none">
      <div className="w-[260px] space-y-0.5 rounded-lg bg-black/60 px-2.5 py-1.5 text-[11px] text-white/85 backdrop-blur">
        {tablet.latest.map((t, i) => <p key={i} className="truncate"><span className="text-[#f6c945]">📜 </span><T s={t} /></p>)}
      </div>
    </Html>}
  </group>;
}
