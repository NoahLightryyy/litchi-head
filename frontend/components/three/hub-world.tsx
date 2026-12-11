"use client";
import { useEffect, useMemo, useRef, useState } from "react";
import { Canvas } from "@react-three/fiber";
import { CameraControls, Sparkles, Stars } from "@react-three/drei";
import { Html } from "./scene-kit";
import { cameraFor, landmarkFor, landmarks, WORLD_RADIUS, type Landmark } from "@/lib/three/world";
import { LandmarkModel } from "./landmark-model";

/** 全站背后的 3D 世界：一座漂浮的岛，每个页面是岛上的一个地标。点地标就进入那个页面，相机会飞过去。 */
export function HubWorld({ pathname, onNavigate, reducedMotion }: { pathname: string; onNavigate: (route: string) => void; reducedMotion: boolean }) {
  const list = useMemo(() => landmarks(), []);
  const active = landmarkFor(pathname, list);
  return <Canvas shadows dpr={[1, 1.5]} camera={{ position: [0, 14, 22], fov: 45 }} gl={{ antialias: true }}>
    <color attach="background" args={["#05070d"]} />
    <fog attach="fog" args={["#05070d", 25, 60]} />
    <ambientLight intensity={0.35} />
    <directionalLight position={[10, 18, 8]} intensity={1.1} castShadow />
    <pointLight position={[0, 6, 0]} intensity={30} color="#e8a33d" distance={30} />
    <Stars radius={80} depth={40} count={reducedMotion ? 800 : 2500} factor={4} fade speed={reducedMotion ? 0 : 0.6} />
    {!reducedMotion && <Sparkles count={60} scale={[WORLD_RADIUS * 2.4, 6, WORLD_RADIUS * 2.4]} size={2} speed={0.3} color="#e8a33d" />}
    <Island />
    {list.map(l => <LandmarkSpot key={l.route} landmark={l} active={l.route === active.route} onSelect={() => onNavigate(l.route)} />)}
    <CameraRig target={active} reducedMotion={reducedMotion} />
  </Canvas>;
}

function Island() {
  return <group>
    <mesh position={[0, -0.6, 0]} receiveShadow><cylinderGeometry args={[WORLD_RADIUS + 3, WORLD_RADIUS + 1.5, 1.2, 64]} /><meshStandardMaterial color="#141a26" roughness={0.9} /></mesh>
    <mesh position={[0, -2.4, 0]}><coneGeometry args={[WORLD_RADIUS + 1.4, 3.6, 64]} /><meshStandardMaterial color="#0c1018" roughness={1} /></mesh>
    <mesh position={[0, 0.01, 0]} rotation={[-Math.PI / 2, 0, 0]}><ringGeometry args={[WORLD_RADIUS - 0.4, WORLD_RADIUS + 0.4, 96]} /><meshBasicMaterial color="#e8a33d" transparent opacity={0.18} /></mesh>
    <mesh position={[0, 0.6, 0]}><icosahedronGeometry args={[0.9, 1]} /><meshStandardMaterial color="#e8a33d" emissive="#e8a33d" emissiveIntensity={0.8} wireframe /></mesh>
    <Html position={[0, 2, 0]} center distanceFactor={14} zIndexRange={[5, 0]} className="pointer-events-none select-none">
      <div className="whitespace-nowrap text-center text-lg font-semibold text-[#e8a33d] drop-shadow">🍒 litchi-head</div>
    </Html>
  </group>;
}

function LandmarkSpot({ landmark, active, onSelect }: { landmark: Landmark; active: boolean; onSelect: () => void }) {
  const [hovered, setHovered] = useState(false);
  useEffect(() => {
    if (!hovered) return;
    document.body.style.cursor = "pointer";
    return () => { document.body.style.cursor = ""; };
  }, [hovered]);
  return <group position={landmark.position}>
    <mesh position={[0, 0.05, 0]} rotation={[-Math.PI / 2, 0, 0]}><circleGeometry args={[1.5, 40]} /><meshStandardMaterial color={landmark.color} transparent opacity={active ? 0.35 : 0.12} /></mesh>
    <group
      onClick={e => { e.stopPropagation(); onSelect(); }}
      onPointerOver={e => { e.stopPropagation(); setHovered(true); }}
      onPointerOut={() => setHovered(false)}
    >
      <LandmarkModel shape={landmark.shape} color={landmark.color} active={active} hovered={hovered} />
      <mesh visible={false} position={[0, 1.3, 0]}><boxGeometry args={[2.4, 3, 2.4]} /></mesh>
    </group>
    <Html position={[0, 3.4, 0]} center distanceFactor={12} zIndexRange={[5, 0]}>
      <button
        onClick={onSelect}
        aria-current={active ? "page" : undefined}
        className={`whitespace-nowrap rounded-full border px-3 py-1 text-sm backdrop-blur transition ${active ? "border-white/70 bg-white/20 text-white" : "border-white/20 bg-black/40 text-white/80 hover:bg-white/15"}`}
      >
        {landmark.label}
        {(hovered || active) && <span className="block text-[11px] text-white/60">{landmark.hint}</span>}
      </button>
    </Html>
  </group>;
}

function CameraRig({ target, reducedMotion }: { target: Landmark; reducedMotion: boolean }) {
  const ref = useRef<CameraControls>(null);
  useEffect(() => {
    const [cx, cy, cz] = cameraFor(target.position);
    const [tx, , tz] = target.position;
    void ref.current?.setLookAt(cx, cy, cz, tx, 1.2, tz, !reducedMotion);
  }, [target, reducedMotion]);
  return <CameraControls ref={ref} minDistance={5} maxDistance={40} maxPolarAngle={Math.PI / 2.1} />;
}
