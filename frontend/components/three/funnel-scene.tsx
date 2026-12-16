"use client";
import { T } from "@/components/shared/t";
import { MachineText } from "@/components/shared/machine-text";
import { useMemo, useRef } from "react";
import { Canvas, useFrame } from "@react-three/fiber";
import { OrbitControls } from "@react-three/drei";
import { AdditiveBlending, type Group, type Points } from "three";
import { candidateSpots, funnelLayers, type FunnelLayer } from "@/lib/three/world";
import type { FunnelCandidate } from "@/lib/three/scene-data";
import { Html, SpaceBackdrop, onCanvas, usePointerCursor } from "./scene-kit";

/** 立体漏斗：每一道筛选条件是一层光环，粒子数量代表剩下的股票数（按比例缩放），底部是最后的研究候选。 */
export function FunnelScene({ steps, candidates, selected, onSelect, activeStep, reducedMotion }: {
  steps: { label: string; remaining: number }[]; candidates: FunnelCandidate[];
  selected: string | null; onSelect: (code: string | null) => void; activeStep: number | null; reducedMotion: boolean;
}) {
  const layers = useMemo(() => funnelLayers(steps), [steps]);
  const bottom = layers.at(-1)?.y ?? -5;
  const spots = useMemo(() => candidateSpots(candidates.map(c => c.score.total), bottom), [candidates, bottom]);
  return <Canvas dpr={[1, 1.5]} camera={{ position: [0, 2, 21], fov: 45 }} onPointerMissed={e => { if (onCanvas(e)) onSelect(null); }}>
    <SpaceBackdrop reducedMotion={reducedMotion} />
    <pointLight position={[0, bottom - 1, 0]} intensity={40} color="#4fd1c5" distance={12} />
    {layers.map((layer, i) => <LayerRing key={i} layer={layer} index={i} total={layers.length} highlighted={activeStep === i} reducedMotion={reducedMotion} />)}
    <Shell layers={layers} />
    {candidates.map((c, i) => <CandidateOrb key={c.code} candidate={c} position={spots[i]} rank={i + 1} selected={selected === c.code} onSelect={onSelect} reducedMotion={reducedMotion} />)}
    <OrbitControls enablePan={false} minDistance={8} maxDistance={32} autoRotate={!reducedMotion && !selected} autoRotateSpeed={0.4} target={[0, -1.5, 0]} />
  </Canvas>;
}

/** 漏斗外壳：连接各层光环的半透明侧面。 */
function Shell({ layers }: { layers: FunnelLayer[] }) {
  if (layers.length < 2) return null;
  return <>{layers.slice(1).map((l, i) => {
    const prev = layers[i];
    const h = prev.y - l.y;
    return <mesh key={i} position={[0, (prev.y + l.y) / 2, 0]}>
      <cylinderGeometry args={[prev.radius, l.radius, h, 48, 1, true]} />
      <meshStandardMaterial color="#4fd1c5" transparent opacity={0.06} side={2} depthWrite={false} />
    </mesh>;
  })}</>;
}

function LayerRing({ layer, index, total, highlighted, reducedMotion }: { layer: FunnelLayer; index: number; total: number; highlighted: boolean; reducedMotion: boolean }) {
  const points = useRef<Points>(null);
  const positions = useMemo(() => {
    const arr = new Float32Array(layer.particles * 3);
    let seed = index * 9973 + 17;
    const rand = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };
    for (let i = 0; i < layer.particles; i++) {
      const r = Math.sqrt(rand()) * layer.radius * 0.95;
      const a = rand() * Math.PI * 2;
      arr[i * 3] = Math.cos(a) * r;
      arr[i * 3 + 1] = (rand() - 0.5) * 0.35;
      arr[i * 3 + 2] = Math.sin(a) * r;
    }
    return arr;
  }, [layer.particles, layer.radius, index]);
  useFrame((_, dt) => {
    if (points.current && !reducedMotion) points.current.rotation.y += dt * (0.05 + index * 0.02);
  });
  const hue = `hsl(${175 - (index / Math.max(1, total - 1)) * 140}, 70%, 60%)`;
  return <group position={[0, layer.y, 0]}>
    <mesh rotation={[Math.PI / 2, 0, 0]}>
      <torusGeometry args={[layer.radius, highlighted ? 0.07 : 0.03, 8, 96]} />
      <meshBasicMaterial color={highlighted ? "#ffffff" : hue} transparent opacity={highlighted ? 1 : 0.7} />
    </mesh>
    <points ref={points}>
      <bufferGeometry><bufferAttribute attach="attributes-position" args={[positions, 3]} /></bufferGeometry>
      <pointsMaterial color={hue} size={highlighted ? 0.12 : 0.07} sizeAttenuation transparent opacity={0.85} blending={AdditiveBlending} depthWrite={false} />
    </points>
    <Html position={[layer.radius + 0.4, 0, 0]} distanceFactor={14} zIndexRange={[5, 0]} className="pointer-events-none">
      <div className={`whitespace-nowrap rounded-md px-2 py-0.5 text-xs backdrop-blur ${highlighted ? "bg-white/25 text-white" : "bg-black/40 text-white/75"}`}>
        <b className="mr-1 text-white">{layer.remaining}</b><T s={"只 · {0}"} v={[layer.label]} /></div>
    </Html>
  </group>;
}

function CandidateOrb({ candidate, position, rank, selected, onSelect, reducedMotion }: {
  candidate: FunnelCandidate; position: [number, number, number]; rank: number; selected: boolean; onSelect: (code: string) => void; reducedMotion: boolean;
}) {
  const group = useRef<Group>(null);
  const [hovered, setHovered] = usePointerCursor();
  useFrame(({ clock }) => {
    if (group.current && !reducedMotion) group.current.position.y = position[1] + Math.sin(clock.elapsedTime * 1.4 + rank) * 0.12;
  });
  const size = 0.22 + (candidate.score.total / 100) * 0.25;
  const glow = selected ? 2.2 : hovered ? 1.5 : 0.9;
  return <group ref={group} position={position}>
    <mesh
      onClick={e => { e.stopPropagation(); onSelect(candidate.code); }}
      onPointerOver={e => { e.stopPropagation(); setHovered(true); }}
      onPointerOut={() => setHovered(false)}
      scale={selected ? 1.4 : hovered ? 1.2 : 1}
    >
      <sphereGeometry args={[size, 32, 32]} />
      <meshStandardMaterial color="#fbd38d" emissive="#f6ad55" emissiveIntensity={glow} roughness={0.3} />
    </mesh>
    <Html position={[0, size + 0.35, 0]} center distanceFactor={12} zIndexRange={[6, 0]}>
      <button onClick={() => onSelect(candidate.code)} className={`whitespace-nowrap rounded-full px-2 py-0.5 text-xs backdrop-blur ${selected ? "bg-[#f6ad55] text-black" : "bg-black/55 text-white"}`}>
        {rank}. <MachineText text={candidate.name} /> <span className="opacity-70">{candidate.score.total}</span>
      </button>
    </Html>
  </group>;
}
