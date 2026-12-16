"use client";
import { T } from "@/components/shared/t";
import { MachineText } from "@/components/shared/machine-text";
import { useMemo, useRef, useState } from "react";
import { Canvas, useFrame } from "@react-three/fiber";
import { OrbitControls } from "@react-three/drei";
import type { Group } from "three";
import { changeColor, changeIntensity, orbitSlots } from "@/lib/three/world";
import { Html, SpaceBackdrop, onCanvas, useHoverCursor } from "./scene-kit";

export interface WatchStar { code: string; name: string; change_pct: number | null }

/** 自选轨道：中间一颗星，每只自选股是一颗绕着转的行星，红涨绿跌、涨跌越大越亮；点行星停下来看详情。 */
export function WatchScene({ stocks, selected, onSelect, reducedMotion }: { stocks: WatchStar[]; selected: string | null; onSelect: (code: string | null) => void; reducedMotion: boolean }) {
  const slots = useMemo(() => orbitSlots(stocks.length), [stocks.length]);
  const rings = useMemo(() => [...new Set(slots.map(s => s.radius))], [slots]);
  return <Canvas dpr={[1, 1.5]} camera={{ position: [0, 10, 14], fov: 45 }} onPointerMissed={e => { if (onCanvas(e)) onSelect(null); }}>
    <SpaceBackdrop reducedMotion={reducedMotion} />
    <pointLight position={[0, 0.5, 0]} intensity={40} color="#faf089" distance={25} />
    <mesh><sphereGeometry args={[0.9, 32, 32]} /><meshStandardMaterial color="#faf089" emissive="#f6c945" emissiveIntensity={0.84} /></mesh>
    {rings.map(r => <mesh key={r} rotation={[-Math.PI / 2, 0, 0]}><ringGeometry args={[r - 0.02, r + 0.02, 128]} /><meshBasicMaterial color="#faf089" transparent opacity={0.18} /></mesh>)}
    {stocks.map((s, i) => <Planet key={s.code} stock={s} slot={slots[i]} paused={selected !== null || reducedMotion} selected={selected === s.code} onSelect={onSelect} />)}
    <OrbitControls enablePan={false} minDistance={6} maxDistance={30} maxPolarAngle={Math.PI / 2.1} />
  </Canvas>;
}

function Planet({ stock, slot, paused, selected, onSelect }: { stock: WatchStar; slot: { radius: number; phase: number; speed: number }; paused: boolean; selected: boolean; onSelect: (code: string) => void }) {
  const g = useRef<Group>(null);
  const angle = useRef(slot.phase);
  const [hovered, setHovered] = useState(false);
  useHoverCursor(hovered);
  useFrame((_, dt) => {
    if (!paused && !hovered) angle.current += dt * slot.speed;
    g.current?.position.set(Math.cos(angle.current) * slot.radius, 0, Math.sin(angle.current) * slot.radius);
  });
  const color = changeColor(stock.change_pct);
  const glow = 0.3 + changeIntensity(stock.change_pct) * 1.2;
  return <group ref={g} position={[Math.cos(slot.phase) * slot.radius, 0, Math.sin(slot.phase) * slot.radius]}
    onClick={e => { e.stopPropagation(); onSelect(stock.code); }}
    onPointerOver={e => { e.stopPropagation(); setHovered(true); }} onPointerOut={() => setHovered(false)}>
    <mesh><sphereGeometry args={[selected ? 0.55 : 0.42, 32, 32]} /><meshStandardMaterial color={color} emissive={color} emissiveIntensity={selected || hovered ? glow + 0.6 : glow} roughness={0.4} /></mesh>
    <Html position={[0, 0.85, 0]} center distanceFactor={11} zIndexRange={[5, 0]}>
      <button onClick={() => onSelect(stock.code)} className={`whitespace-nowrap rounded-full px-2 py-0.5 text-[11px] backdrop-blur ${selected ? "bg-white text-black" : "bg-black/55 text-white/85"}`}>
        <MachineText text={stock.name} /> <span style={{ color: selected ? undefined : color }}><T s={stock.change_pct == null ? "—" : `${stock.change_pct > 0 ? "+" : ""}${stock.change_pct.toFixed(2)}%`} /></span>
      </button>
    </Html>
  </group>;
}
