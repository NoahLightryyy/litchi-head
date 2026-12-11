"use client";
import { useMemo, useRef, useState } from "react";
import { Canvas, useFrame } from "@react-three/fiber";
import { OrbitControls } from "@react-three/drei";
import type { Group, Mesh, MeshStandardMaterial } from "three";
import { generatorSpots, sourceColor, sourceLabel } from "@/lib/three/world";
import type { SourceStat } from "@/lib/three/scene-data";
import { Html, SpaceBackdrop, onCanvas, useHoverCursor } from "./scene-kit";

/** 数据发电站：每个数据源一台发电机。正常的转叶片发光，没数据的暗黄慢转，失败的变红停转并闪烁。 */
export function DataScene({ overall, sources, selected, onSelect, reducedMotion }: { overall: string; sources: SourceStat[]; selected: string | null; onSelect: (name: string | null) => void; reducedMotion: boolean }) {
  const spots = useMemo(() => generatorSpots(sources.length), [sources.length]);
  return <Canvas dpr={[1, 1.5]} camera={{ position: [0, 13, 21], fov: 45 }} onPointerMissed={e => { if (onCanvas(e)) onSelect(null); }}>
    <SpaceBackdrop reducedMotion={reducedMotion} />
    <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, -0.02, 0]}><circleGeometry args={[10, 96]} /><meshStandardMaterial color="#0f1420" roughness={0.95} /></mesh>
    <Core overall={overall} reducedMotion={reducedMotion} />
    {sources.map((s, i) => <Generator key={s.name} source={s} position={spots[i]} selected={selected === s.name} onSelect={onSelect} reducedMotion={reducedMotion} />)}
    <OrbitControls enablePan={false} minDistance={6} maxDistance={26} maxPolarAngle={Math.PI / 2.1} autoRotate={!reducedMotion && selected === null} autoRotateSpeed={0.3} />
  </Canvas>;
}

function Core({ overall, reducedMotion }: { overall: string; reducedMotion: boolean }) {
  const m = useRef<Mesh>(null);
  useFrame(({ clock }) => { if (m.current && !reducedMotion) m.current.scale.setScalar(1 + Math.sin(clock.elapsedTime * 2) * 0.06); });
  const color = overall === "ok" ? "#4fd1c5" : "#f6ad55";
  return <group>
    <mesh ref={m} position={[0, 1.4, 0]}><sphereGeometry args={[0.8, 32, 32]} /><meshStandardMaterial color={color} emissive={color} emissiveIntensity={0.9} transparent opacity={0.85} /></mesh>
    <Html position={[0, 2.7, 0]} center distanceFactor={13} zIndexRange={[5, 0]} className="pointer-events-none">
      <div className="whitespace-nowrap rounded-lg bg-black/60 px-3 py-1 text-sm font-semibold" style={{ color }}>{overall === "ok" ? "全部正常" : "部分受限"}</div>
    </Html>
  </group>;
}

function Generator({ source, position, selected, onSelect, reducedMotion }: { source: SourceStat; position: [number, number, number]; selected: boolean; onSelect: (name: string) => void; reducedMotion: boolean }) {
  const blades = useRef<Group>(null);
  const body = useRef<Mesh>(null);
  const [hovered, setHovered] = useState(false);
  useHoverCursor(hovered);
  const color = sourceColor(source.status);
  const h = 0.8 + Math.min(Math.log10(source.total_calls + 1), 3) * 0.5; // 调用越多越高（对数）
  useFrame(({ clock }, dt) => {
    if (reducedMotion) return;
    if (blades.current) blades.current.rotation.z += dt * (source.status === "healthy" ? 4 : source.status === "empty" ? 0.8 : 0);
    if (body.current && source.status === "failed") (body.current.material as MeshStandardMaterial).emissiveIntensity = 0.4 + (Math.sin(clock.elapsedTime * 5) + 1) * 0.4;
  });
  return <group position={position}
    onClick={e => { e.stopPropagation(); onSelect(source.name); }}
    onPointerOver={e => { e.stopPropagation(); setHovered(true); }} onPointerOut={() => setHovered(false)}>
    <mesh ref={body} position={[0, h / 2, 0]}><cylinderGeometry args={[0.35, 0.45, h, 20]} /><meshStandardMaterial color={color} emissive={color} emissiveIntensity={selected || hovered ? 1 : 0.4} metalness={0.4} roughness={0.35} /></mesh>
    <group ref={blades} position={[0, h + 0.1, 0.3]}>
      {[0, 1, 2].map(k => <mesh key={k} rotation={[0, 0, (k * Math.PI * 2) / 3]} position={[0, 0, 0]}><boxGeometry args={[0.08, 0.9, 0.04]} /><meshStandardMaterial color="#dfe6f3" emissive={color} emissiveIntensity={0.3} /></mesh>)}
    </group>
    <Html position={[0, -0.25, 0.8]} center distanceFactor={12} zIndexRange={[5, 0]}>
      <button onClick={() => onSelect(source.name)} className={`whitespace-nowrap rounded-full px-2 py-0.5 text-[11px] backdrop-blur ${selected ? "bg-white text-black" : "bg-black/55 text-white/85"}`}>
        <span style={{ color: selected ? undefined : color }}>●</span> {sourceLabel(source.name)}
      </button>
    </Html>
  </group>;
}
