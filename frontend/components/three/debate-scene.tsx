"use client";
import { T } from "@/components/shared/t";
import { useEffect, useMemo, useRef, useState } from "react";
import { Canvas, useFrame } from "@react-three/fiber";
import { Line, OrbitControls } from "@react-three/drei";
import type { Group, Mesh } from "three";
import { directionColor, directionLabel, excerpt, gaugeArc, pillarHeight, seatPositions } from "@/lib/three/world";
import type { DebateTable } from "@/lib/three/scene-data";
import { Html, SpaceBackdrop, onCanvas, usePointerCursor, StageFloor } from "./scene-kit";

/** 大师圆桌：每位分析师坐一个位置，按顺序轮流亮起"发言"；身上的光代表他的方向，桌子中央是表决结果。 */
export function DebateScene({ table, selected, onSelect, reducedMotion }: { table: DebateTable; selected: number | null; onSelect: (i: number | null) => void; reducedMotion: boolean }) {
  const seats = useMemo(() => seatPositions(table.analyses.length), [table.analyses.length]);
  const [speaker, setSpeaker] = useState(0);
  useEffect(() => {
    if (reducedMotion || selected !== null || table.analyses.length === 0) return;
    const id = setInterval(() => setSpeaker(s => (s + 1) % table.analyses.length), 2600);
    return () => clearInterval(id);
  }, [reducedMotion, selected, table.analyses.length]);
  const talking = selected ?? speaker;
  return <Canvas shadows dpr={[1, 1.5]} camera={{ position: [0, 6.5, 9.5], fov: 45 }} onPointerMissed={e => { if (onCanvas(e)) onSelect(null); }}>
    <SpaceBackdrop reducedMotion={reducedMotion} />
    <spotLight position={[0, 9, 0]} angle={0.7} penumbra={0.6} intensity={60} castShadow />
    <Floor />
    <Table table={table} reducedMotion={reducedMotion} />
    <Gauge score={table.vote.weighted_score} confidence={table.vote.confidence} reducedMotion={reducedMotion} />
    {table.analyses.map((a, i) => <Pillar key={`p${i}`} seat={seats[i]} score={a.success ? a.score : null} color={a.success ? directionColor(a.direction) : "#4a5060"} lit={talking === i} />)}
    {table.analyses[talking] && seats[talking] && <Speech seat={seats[talking]} name={table.analyses[talking].skill_name || table.analyses[talking].agent_name}
      text={table.analyses[talking].success ? excerpt(table.analyses[talking].summary) : "这位分析师没有完成分析"}
      color={table.analyses[talking].success ? directionColor(table.analyses[talking].direction) : "#4a5060"} />}
    {table.analyses.map((a, i) => <Seat key={i} index={i} seat={seats[i]} name={a.skill_name || a.agent_name} direction={a.success ? a.direction : null} failed={!a.success} talking={talking === i} selected={selected === i} onSelect={onSelect} reducedMotion={reducedMotion} />)}
    <OrbitControls enablePan={false} minDistance={6} maxDistance={18} maxPolarAngle={Math.PI / 2.15} target={[0, 0.8, 0]} />
  </Canvas>;
}

function Floor() {
  return <>
    <StageFloor radius={7} color="#10141d" rim="#f6ad55" y={0} receiveShadow />
    <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, 0.01, 0]}><ringGeometry args={[4.6, 4.7, 96]} /><meshBasicMaterial color="#f6ad55" transparent opacity={0.3} /></mesh>
  </>;
}

function Table({ table, reducedMotion }: { table: DebateTable; reducedMotion: boolean }) {
  const holo = useRef<Mesh>(null);
  useFrame((_, dt) => { if (holo.current && !reducedMotion) holo.current.rotation.y += dt * 0.6; });
  const color = table.vote.consensus?.includes("多") || table.vote.consensus === "Bullish" ? directionColor("Bullish")
    : table.vote.consensus?.includes("空") || table.vote.consensus === "Bearish" ? directionColor("Bearish") : directionColor("Neutral");
  return <group>
    <mesh position={[0, 0.75, 0]} castShadow receiveShadow><cylinderGeometry args={[2.2, 2.2, 0.14, 64]} /><meshStandardMaterial color="#2a2f3a" metalness={0.6} roughness={0.35} /></mesh>
    <mesh position={[0, 0.38, 0]}><cylinderGeometry args={[0.25, 0.45, 0.75, 24]} /><meshStandardMaterial color="#1c212b" /></mesh>
    <mesh ref={holo} position={[0, 1.55, 0]}><octahedronGeometry args={[0.38]} /><meshStandardMaterial color={color} emissive={color} emissiveIntensity={0.96} wireframe /></mesh>
    <Html position={[0, 2.35, 0]} center distanceFactor={9} zIndexRange={[5, 0]} className="pointer-events-none">
      <div className="whitespace-nowrap rounded-lg bg-black/60 px-3 py-1.5 text-center backdrop-blur">
        <p className="text-sm font-semibold" style={{ color }}><T s={table.vote.consensus ?? "暂无共识"} /></p>
        <p className="text-[11px] text-white/70"><T s={"加权"} /><T s={" "} /><T s={table.vote.weighted_score?.toFixed(1) ?? "—"} /><T s={" "} /><T s={"· 置信度"} /><T s={" "} /><T s={table.vote.confidence == null ? "—" : `${Math.round(table.vote.confidence * 100)}%`} /></p>
      </div>
    </Html>
  </group>;
}

function Seat({ index, seat, name, direction, failed, talking, selected, onSelect, reducedMotion }: {
  index: number; seat: { position: [number, number, number]; facing: number }; name: string; direction: string | null; failed: boolean;
  talking: boolean; selected: boolean; onSelect: (i: number) => void; reducedMotion: boolean;
}) {
  const body = useRef<Group>(null);
  const [hovered, setHovered] = usePointerCursor();
  const color = failed ? "#4a5060" : directionColor(direction);
  useFrame(({ clock }) => {
    if (!body.current) return;
    body.current.position.y = talking && !reducedMotion ? Math.abs(Math.sin(clock.elapsedTime * 4)) * 0.08 : 0;
  });
  const glow = talking ? 1.8 : hovered ? 1.1 : 0.35;
  return <group position={seat.position} rotation={[0, seat.facing, 0]}>
    <mesh position={[0, 0.3, 0]}><boxGeometry args={[0.8, 0.6, 0.8]} /><meshStandardMaterial color="#1f2430" /></mesh>
    <group ref={body}
      onClick={e => { e.stopPropagation(); onSelect(index); }}
      onPointerOver={e => { e.stopPropagation(); setHovered(true); }}
      onPointerOut={() => setHovered(false)}
    >
      <mesh position={[0, 1.05, 0]} castShadow><capsuleGeometry args={[0.28, 0.6, 6, 16]} /><meshStandardMaterial color={color} emissive={color} emissiveIntensity={glow * 0.6} roughness={0.4} /></mesh>
      <mesh position={[0, 1.75, 0]} castShadow><sphereGeometry args={[0.24, 24, 24]} /><meshStandardMaterial color="#e2d3c0" emissive={color} emissiveIntensity={glow * 0.25} /></mesh>
      {talking && <mesh position={[0, 0.02, 0]} rotation={[-Math.PI / 2, 0, 0]}><ringGeometry args={[0.55, 0.7, 40]} /><meshBasicMaterial color={color} transparent opacity={0.8} /></mesh>}
    </group>
    <Html position={[0, 2.35, 0]} center distanceFactor={9} zIndexRange={[6, 0]}>
      <button onClick={() => onSelect(index)} className={`whitespace-nowrap rounded-full px-2 py-0.5 text-xs backdrop-blur ${selected ? "bg-white text-black" : talking ? "bg-white/25 text-white" : "bg-black/55 text-white/85"}`}>
        <T s={talking && !selected ? "🎙 " : ""} /><T s={name} /> · <span style={{ color: selected ? undefined : color }}><T s={failed ? "未完成" : directionLabel(direction)} /></span>
      </button>
    </Html>
  </group>;
}

/** 每位大师面前桌上的分数柱：越高分数越高，颜色是方向；正在发言的那根更亮。 */
function Pillar({ seat, score, color, lit }: { seat: { position: [number, number, number] }; score: number | null | undefined; color: string; lit: boolean }) {
  const h = pillarHeight(score);
  const [x, , z] = seat.position;
  const k = 1.75 / 3.4; // 从座位往桌子中心收，落在桌面边缘
  return <group position={[x * k, 0.82, z * k]}>
    <mesh position={[0, h / 2, 0]}><cylinderGeometry args={[0.09, 0.09, h, 16]} /><meshStandardMaterial color={color} emissive={color} emissiveIntensity={lit ? 0.84 : 0.45} transparent opacity={0.9} /></mesh>
    <Html position={[0, h + 0.18, 0]} center distanceFactor={8} zIndexRange={[5, 0]} className="pointer-events-none">
      <div className="whitespace-nowrap text-[10px] font-semibold" style={{ color }}>{score == null ? "—" : Math.round(score)}</div>
    </Html>
  </group>;
}

/** 桌子中央的仪表：外圈＝加权分（满 100），内圈＝置信度（满 100%）。 */
function Gauge({ score, confidence, reducedMotion }: { score: number | null | undefined; confidence: number | null | undefined; reducedMotion: boolean }) {
  const g = useRef<Group>(null);
  useFrame((_, dt) => { if (g.current && !reducedMotion) g.current.rotation.z += dt * 0.15; });
  const outer = gaugeArc(score);
  const inner = gaugeArc(confidence == null ? null : confidence * 100);
  return <group position={[0, 0.9, 0]} rotation={[-Math.PI / 2, 0, 0]}>
    <mesh><torusGeometry args={[1.05, 0.015, 8, 96]} /><meshBasicMaterial color="#ffffff" transparent opacity={0.12} /></mesh>
    <mesh><torusGeometry args={[0.8, 0.015, 8, 96]} /><meshBasicMaterial color="#ffffff" transparent opacity={0.12} /></mesh>
    <group ref={g}>
      {outer > 0 && <mesh><torusGeometry args={[1.05, 0.05, 10, 96, outer]} /><meshStandardMaterial color="#f6ad55" emissive="#f6ad55" emissiveIntensity={0.66} /></mesh>}
    </group>
    {inner > 0 && <mesh><torusGeometry args={[0.8, 0.04, 10, 96, inner]} /><meshStandardMaterial color="#7aa2f7" emissive="#7aa2f7" emissiveIntensity={0.66} /></mesh>}
  </group>;
}

/** 发言气泡和一道从发言人射向桌心的光。 */
function Speech({ seat, name, text, color }: { seat: { position: [number, number, number] }; name: string; text: string; color: string }) {
  const [x, , z] = seat.position;
  return <>
    <Line points={[[x, 1.4, z], [0, 1.55, 0]]} color={color} lineWidth={2} transparent opacity={0.7} />
    <Html position={[x * 1.08, 3.05, z * 1.08]} center distanceFactor={9} zIndexRange={[8, 0]} className="pointer-events-none">
      <div className="w-[240px] rounded-xl border px-3 py-2 text-xs leading-relaxed text-white backdrop-blur" style={{ borderColor: color, background: "rgba(0,0,0,0.72)" }}>
        <p className="mb-0.5 font-semibold" style={{ color }}><T s={name} /></p>
        <p className="text-white/90"><T s={text || "（没有留下论点摘要）"} /></p>
      </div>
    </Html>
  </>;
}
