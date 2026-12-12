"use client";
import { T } from "@/components/shared/t";
import { useMemo, useRef, useState } from "react";
import { Canvas, useFrame } from "@react-three/fiber";
import { OrbitControls } from "@react-three/drei";
import { CatmullRomCurve3, Vector3, type Mesh } from "three";
import { chainLayout, type ChainGraphEdge, type ChainGraphNode, type Vec3 } from "@/lib/three/more-scenes";
import { Html, SpaceBackdrop, onCanvas, useHoverCursor } from "./scene-kit";

export type ChainPick = { kind: "node"; id: string } | { kind: "edge"; index: number } | null;

const VERIFIED = "#7aa2f7";
const DRAFT = "#b49cf0";

/**
 * 产业链 3D：上游在左、下游在右，每个环节一块发光平台，相关环节之间连一条光管，光点顺着"上游→下游"流动。
 * 已核验地图是实心蓝色；AI 草图是半透明紫色线框，提醒"待核验推断"。
 */
export function ChainScene({ nodes, edges, verified, pick, onPick, reducedMotion }: { nodes: ChainGraphNode[]; edges: ChainGraphEdge[]; verified: boolean; pick: ChainPick; onPick: (p: ChainPick) => void; reducedMotion: boolean }) {
  const pos = useMemo(() => chainLayout(nodes, edges), [nodes, edges]);
  const color = verified ? VERIFIED : DRAFT;
  const related = useMemo(() => {
    if (!pick) return null;
    if (pick.kind === "edge") { const e = edges[pick.index]; return e ? new Set([e.source, e.target]) : null; }
    return new Set([pick.id, ...edges.filter(e => e.source === pick.id || e.target === pick.id).flatMap(e => [e.source, e.target])]);
  }, [pick, edges]);
  const span = Math.max(6, ...[...pos.values()].map(p => Math.abs(p[0]) * 2 + 4));
  return <Canvas dpr={[1, 1.5]} camera={{ position: [2.5, 5, Math.max(15, span * 1.15)], fov: 45 }} onPointerMissed={e => { if (onCanvas(e)) onPick(null); }}>
    <SpaceBackdrop reducedMotion={reducedMotion} />
    <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, -0.02, 0]}><planeGeometry args={[span + 4, 8]} /><meshStandardMaterial color="#10141f" roughness={0.95} transparent opacity={0.85} /></mesh>
    <Html position={[-span / 2 - 0.5, 0.1, 3.2]} center distanceFactor={14} zIndexRange={[3, 0]} className="pointer-events-none"><div className="whitespace-nowrap text-xs text-white/50"><T s={"← 上游"} /></div></Html>
    <Html position={[span / 2 + 0.5, 0.1, 3.2]} center distanceFactor={14} zIndexRange={[3, 0]} className="pointer-events-none"><div className="whitespace-nowrap text-xs text-white/50"><T s={"下游 →"} /></div></Html>
    {edges.map((e, i) => {
      const a = pos.get(e.source), b = pos.get(e.target);
      if (!a || !b) return null;
      const on = pick?.kind === "edge" ? pick.index === i : !!related && related.has(e.source) && related.has(e.target);
      return <Link3D key={`${e.source}-${e.target}-${i}`} from={a} to={b} color={color} dashed={!verified} active={on} dim={!!related && !on} onClick={() => onPick({ kind: "edge", index: i })} reducedMotion={reducedMotion} />;
    })}
    {nodes.map(n => {
      const p = pos.get(n.id);
      return p && <Station key={n.id} node={n} at={p} color={color} solid={verified} selected={pick?.kind === "node" && pick.id === n.id} dim={!!related && !related.has(n.id)} onClick={() => onPick({ kind: "node", id: n.id })} reducedMotion={reducedMotion} />;
    })}
    <OrbitControls enablePan={false} minDistance={5} maxDistance={40} maxPolarAngle={Math.PI / 2.05} target={[0, 2.2, 0]} />
  </Canvas>;
}

function Station({ node, at, color, solid, selected, dim, onClick, reducedMotion }: { node: ChainGraphNode; at: Vec3; color: string; solid: boolean; selected: boolean; dim: boolean; onClick: () => void; reducedMotion: boolean }) {
  const gem = useRef<Mesh>(null);
  const [hovered, setHovered] = useState(false);
  useHoverCursor(hovered);
  useFrame((_, dt) => { if (gem.current && !reducedMotion) gem.current.rotation.y += dt * (selected ? 1.2 : 0.4); });
  const lit = selected || hovered;
  const isCompany = !!node.stockCode;
  return <group position={at} onClick={e => { e.stopPropagation(); onClick(); }}
    onPointerOver={e => { e.stopPropagation(); setHovered(true); }} onPointerOut={() => setHovered(false)}>
    <mesh position={[0, -at[1] / 2, 0]} raycast={() => null}><cylinderGeometry args={[0.02, 0.02, at[1], 6]} /><meshBasicMaterial color={color} transparent opacity={dim ? 0.05 : 0.25} /></mesh>
    <mesh ref={gem}>
      {isCompany ? <boxGeometry args={[0.7, 0.7, 0.7]} /> : <icosahedronGeometry args={[0.55, 0]} />}
      <meshStandardMaterial color={color} emissive={color} emissiveIntensity={lit ? 0.6 : solid ? 0.45 : 0.25} wireframe={!solid} transparent opacity={dim ? 0.2 : solid ? 0.95 : 0.85} />
    </mesh>
    <Html position={[0, -0.95, 0]} center distanceFactor={12} zIndexRange={[5, 0]}>
      <button onClick={onClick} className={`w-[150px] rounded-lg px-2 py-1 text-center text-[11px] leading-tight backdrop-blur transition ${dim ? "opacity-30" : ""} ${selected ? "bg-white text-black" : "bg-black/60 text-white/90"}`}>
        <span className="block font-semibold"><T s={node.label} /></span>{node.sub && <span className={`block ${selected ? "text-black/60" : "text-white/55"}`}><T s={node.sub} /></span>}
      </button>
    </Html>
  </group>;
}

/** 两个环节之间的光管：中间往上拱一点，光点从上游流向下游。草图用虚线感（更稀的光点、更淡的管子）。 */
function Link3D({ from, to, color, dashed, active, dim, onClick, reducedMotion }: { from: Vec3; to: Vec3; color: string; dashed: boolean; active: boolean; dim: boolean; onClick: () => void; reducedMotion: boolean }) {
  const curve = useMemo(() => {
    const a = new Vector3(...from), b = new Vector3(...to);
    const mid = a.clone().add(b).multiplyScalar(0.5); mid.y += 0.9; mid.z += 0.4;
    return new CatmullRomCurve3([a, mid, b]);
  }, [from, to]);
  const beads = useRef<(Mesh | null)[]>([]);
  const count = dashed ? 3 : 5;
  const [hovered, setHovered] = useState(false);
  useHoverCursor(hovered);
  useFrame(({ clock }) => {
    beads.current.forEach((m, k) => {
      if (!m) return;
      const t = reducedMotion ? (k + 0.5) / count : ((clock.elapsedTime * 0.25) + k / count) % 1;
      m.position.copy(curve.getPoint(t));
    });
  });
  const lit = active || hovered;
  return <group>
    <mesh onClick={e => { e.stopPropagation(); onClick(); }} onPointerOver={e => { e.stopPropagation(); setHovered(true); }} onPointerOut={() => setHovered(false)}>
      <tubeGeometry args={[curve, 40, lit ? 0.07 : 0.045, 8, false]} />
      <meshBasicMaterial color={color} transparent opacity={dim ? 0.08 : lit ? 0.9 : dashed ? 0.35 : 0.55} toneMapped={false} />
    </mesh>
    {Array.from({ length: count }, (_, k) => <mesh key={k} ref={el => { beads.current[k] = el; }} raycast={() => null}>
      <sphereGeometry args={[0.08, 10, 10]} /><meshBasicMaterial color="#ffffff" transparent opacity={dim ? 0.1 : 0.9} toneMapped={false} />
    </mesh>)}
  </group>;
}
