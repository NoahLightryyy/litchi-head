"use client";
import { T } from "@/components/shared/t";
import { MachineText } from "@/components/shared/machine-text";
import { useMemo, useRef, useState } from "react";
import { Canvas, useFrame } from "@react-three/fiber";
import { OrbitControls } from "@react-three/drei";
import type { Mesh } from "three";
import { changeColor, sectorBeacons, towerHeight, type Beacon } from "@/lib/three/world";
import { Html, SpaceBackdrop, StageFloor, onCanvas, useHoverCursor } from "./scene-kit";

export interface IndexLite { code: string; name: string; price: number; change_pct: number }
export interface SectorPoint { id: string; name: string; change_pct: number | null }

/** 市场总览：中间三座指数塔（高矮和颜色看涨跌），右边一弧涨幅榜信标，左边一弧跌幅榜信标。 */
export function MarketScene({ indices, sectors, onPickSector, reducedMotion }: { indices: IndexLite[]; sectors: SectorPoint[]; onPickSector: (id: string | null) => void; reducedMotion: boolean }) {
  const beacons = useMemo(() => sectorBeacons(sectors), [sectors]);
  return <Canvas dpr={[1, 1.5]} camera={{ position: [0, 11, 22], fov: 45 }} onPointerMissed={e => { if (onCanvas(e)) onPickSector(null); }}>
    <SpaceBackdrop reducedMotion={reducedMotion} />
    <pointLight position={[0, 8, 4]} intensity={40} color="#ffd9a0" distance={30} />
    <StageFloor radius={12} />
    <mesh rotation={[-Math.PI / 2, 0, 0]}><ringGeometry args={[8.9, 9.05, 128]} /><meshBasicMaterial color="#9fb7ff" transparent opacity={0.15} /></mesh>
    {indices.map((ix, i) => <Tower key={ix.code} index={ix} x={(i - (indices.length - 1) / 2) * 2.6} reducedMotion={reducedMotion} />)}
    {[...beacons.up, ...beacons.down].map(b => <BeaconPost key={b.id} beacon={b} onPick={onPickSector} />)}
    {beacons.up.length > 0 && <SideLabel x={10.8} text="涨幅榜" color={beacons.up[0].color} />}
    {beacons.down.length > 0 && <SideLabel x={-10.8} text="跌幅榜" color={beacons.down[0].color} />}
    <OrbitControls enablePan={false} minDistance={8} maxDistance={30} maxPolarAngle={Math.PI / 2.1} autoRotate={!reducedMotion} autoRotateSpeed={0.25} target={[0, 1.5, 0]} />
  </Canvas>;
}

function Tower({ index, x, reducedMotion }: { index: IndexLite; x: number; reducedMotion: boolean }) {
  const top = useRef<Mesh>(null);
  useFrame((_, dt) => { if (top.current && !reducedMotion) top.current.rotation.y += dt * 0.8; });
  const h = towerHeight(index.change_pct);
  const color = changeColor(index.change_pct);
  return <group position={[x, 0, 0]}>
    <mesh position={[0, 0.15, 0]}><cylinderGeometry args={[0.95, 1.05, 0.3, 32]} /><meshStandardMaterial color="#1d2433" metalness={0.5} roughness={0.4} /></mesh>
    <mesh position={[0, 0.3 + h / 2, 0]}><boxGeometry args={[1, h, 1]} /><meshStandardMaterial color={color} emissive={color} emissiveIntensity={0.35} transparent opacity={0.85} metalness={0.3} roughness={0.25} /></mesh>
    {[0.25, 0.5, 0.75].map(f => <mesh key={f} position={[0, 0.3 + h * f, 0]}><boxGeometry args={[1.04, 0.02, 1.04]} /><meshStandardMaterial color="#ffffff" emissive="#ffffff" emissiveIntensity={0.78} transparent opacity={0.55} toneMapped={false} /></mesh>)}
    <mesh ref={top} position={[0, 0.3 + h + 0.45, 0]}><octahedronGeometry args={[0.32]} /><meshStandardMaterial color={color} emissive={color} emissiveIntensity={1.56} toneMapped={false} /></mesh>
    <Html position={[0, 0.3 + h + 1.25, 0]} center distanceFactor={14} zIndexRange={[5, 0]} className="pointer-events-none">
      <div className="whitespace-nowrap rounded-lg bg-black/60 px-3 py-1.5 text-center backdrop-blur">
        <p className="text-xs text-white/75"><MachineText text={index.name} /></p>
        <p className="text-lg font-semibold" style={{ color }}><T s={index.price.toFixed(2)} /></p>
        <p className="text-xs" style={{ color }}><T s={index.change_pct > 0 ? "+" : ""} /><T s={index.change_pct.toFixed(2)} />%</p>
      </div>
    </Html>
  </group>;
}

function BeaconPost({ beacon, onPick }: { beacon: Beacon; onPick: (id: string) => void }) {
  const [hovered, setHovered] = useState(false);
  useHoverCursor(hovered);
  return <group position={beacon.position}
    onClick={e => { e.stopPropagation(); onPick(beacon.id); }}
    onPointerOver={e => { e.stopPropagation(); setHovered(true); }} onPointerOut={() => setHovered(false)}>
    <mesh position={[0, beacon.height / 2, 0]}><cylinderGeometry args={[0.22, 0.3, beacon.height, 16]} /><meshStandardMaterial color={beacon.color} emissive={beacon.color} emissiveIntensity={hovered ? 0.78 : 0.5} /></mesh>
    <mesh position={[0, beacon.height + 0.2, 0]}><sphereGeometry args={[0.2, 16, 16]} /><meshStandardMaterial color={beacon.color} emissive={beacon.color} emissiveIntensity={hovered ? 1.92 : 1.32} toneMapped={false} /></mesh>
    <Html position={[0, beacon.height + 0.65, 0]} center distanceFactor={13} zIndexRange={[5, 0]}>
      <button onClick={() => onPick(beacon.id)} className={`whitespace-nowrap rounded-full px-2 py-0.5 text-[11px] backdrop-blur ${hovered ? "bg-white/25 text-white" : "bg-black/55 text-white/85"}`}>
        <MachineText text={beacon.name} /> <span style={{ color: beacon.color }}><T s={beacon.change_pct > 0 ? "+" : ""} /><T s={beacon.change_pct.toFixed(2)} />%</span>
      </button>
    </Html>
  </group>;
}

function SideLabel({ x, text, color }: { x: number; text: string; color: string }) {
  return <Html position={[x, 0.2, 0]} center distanceFactor={14} zIndexRange={[5, 0]} className="pointer-events-none">
    <div className="whitespace-nowrap text-sm font-semibold" style={{ color }}><T s={text} /></div>
  </Html>;
}
