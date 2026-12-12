"use client";
import { T } from "@/components/shared/t";
import { MachineText } from "@/components/shared/machine-text";
import { useMemo, useRef, useState } from "react";
import { Canvas, useFrame } from "@react-three/fiber";
import { OrbitControls } from "@react-three/drei";
import type { Mesh } from "three";
import type { Holding } from "@/lib/portfolio";
import { vaultLayout } from "@/lib/three/more-scenes";
import { DOWN, FLAT, UP } from "@/lib/three/world";
import { Html, SpaceBackdrop, onCanvas, useHoverCursor, StageFloor } from "./scene-kit";

/**
 * 持仓金库：每笔持仓是一摞金条，越高占比越大；同一自填行业挨在一起、同一颜色。
 * 顶上那片小灯：红＝金额高于成本，绿＝低于成本，灰＝没填成本（不算盈亏）。
 */
export function VaultScene({ holdings, selected, onSelect, reducedMotion }: { holdings: Holding[]; selected: string | null; onSelect: (id: string | null) => void; reducedMotion: boolean }) {
  const v = useMemo(() => vaultLayout(holdings), [holdings]);
  return <Canvas dpr={[1, 1.5]} camera={{ position: [0, 9, 14], fov: 45 }} onPointerMissed={e => { if (onCanvas(e)) onSelect(null); }}>
    <SpaceBackdrop reducedMotion={reducedMotion} />
    <StageFloor radius={7.5} color="#141822" rim="#fc8181" />
    <mesh rotation={[-Math.PI / 2, 0, 0]}><ringGeometry args={[4.5, 4.7, 128]} /><meshBasicMaterial color="#f6c945" transparent opacity={0.15} /></mesh>
    <Door reducedMotion={reducedMotion} />
    {v.items.map(it => <Stack key={it.holding.id} item={it} selected={selected === it.holding.id} onSelect={onSelect} />)}
    {v.sectors.map(s => <Html key={s.name} position={[Math.sin(s.angle) * 6.6, 0.2, Math.cos(s.angle) * 6.6]} center distanceFactor={13} zIndexRange={[4, 0]} className="pointer-events-none">
      <div className="whitespace-nowrap rounded-full bg-black/55 px-2 py-0.5 text-[11px]" style={{ color: s.color }}><MachineText text={s.name} /> <T s={(s.share * 100).toFixed(1)} />%</div>
    </Html>)}
    <OrbitControls enablePan={false} minDistance={6} maxDistance={24} maxPolarAngle={Math.PI / 2.1} autoRotate={!reducedMotion && selected === null} autoRotateSpeed={0.4} />
  </Canvas>;
}

/** 中间的金库大门：一个慢慢转的圆形门轮。 */
function Door({ reducedMotion }: { reducedMotion: boolean }) {
  const wheel = useRef<Mesh>(null);
  useFrame((_, dt) => { if (wheel.current && !reducedMotion) wheel.current.rotation.z += dt * 0.3; });
  return <group position={[0, 1.3, 0]}>
    <mesh><cylinderGeometry args={[1.3, 1.3, 0.3, 48]} /><meshStandardMaterial color="#3a3f4b" metalness={0.85} roughness={0.25} /></mesh>
    <mesh ref={wheel} rotation={[Math.PI / 2, 0, 0]} position={[0, 0.2, 0]}><torusGeometry args={[0.7, 0.06, 8, 6]} /><meshStandardMaterial color="#f6c945" emissive="#f6c945" emissiveIntensity={0.4} metalness={0.9} roughness={0.2} /></mesh>
  </group>;
}

function Stack({ item, selected, onSelect }: { item: ReturnType<typeof vaultLayout>["items"][number]; selected: boolean; onSelect: (id: string) => void }) {
  const [hovered, setHovered] = useState(false);
  useHoverCursor(hovered);
  const bars = Math.max(1, Math.round(item.h / 0.25));
  const cap = item.gain == null ? FLAT : item.gain > 0 ? UP : item.gain < 0 ? DOWN : FLAT;
  const lit = selected || hovered;
  return <group position={[item.x, 0, item.z]} rotation={[0, item.angle, 0]}
    onClick={e => { e.stopPropagation(); onSelect(item.holding.id); }}
    onPointerOver={e => { e.stopPropagation(); setHovered(true); }} onPointerOut={() => setHovered(false)}>
    {Array.from({ length: bars }, (_, k) => <mesh key={k} position={[0, 0.125 + k * 0.25, 0]} rotation={[0, k % 2 ? 0.25 : -0.25, 0]}>
      <boxGeometry args={[0.9, 0.22, 0.45]} /><meshStandardMaterial color={item.color} emissive={item.color} emissiveIntensity={lit ? 0.5 : 0.12} metalness={0.8} roughness={0.25} />
    </mesh>)}
    <mesh position={[0, bars * 0.25 + 0.06, 0]}><cylinderGeometry args={[0.18, 0.18, 0.06, 20]} /><meshBasicMaterial color={cap} toneMapped={false} /></mesh>
    <Html position={[0, bars * 0.25 + 0.5, 0]} center distanceFactor={12} zIndexRange={[5, 0]}>
      <button onClick={() => onSelect(item.holding.id)} className={`whitespace-nowrap rounded-full px-2 py-0.5 text-[11px] backdrop-blur ${selected ? "bg-white text-black" : "bg-black/55 text-white/85"}`}>
        <MachineText text={item.holding.name} /> <T s={(item.share * 100).toFixed(1)} />%
      </button>
    </Html>
  </group>;
}
