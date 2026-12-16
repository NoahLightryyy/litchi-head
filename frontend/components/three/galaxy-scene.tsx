"use client";
import { T } from "@/components/shared/t";
import { MachineText } from "@/components/shared/machine-text";
import { useEffect, useMemo, useRef } from "react";
import { Canvas, useFrame } from "@react-three/fiber";
import { CameraControls } from "@react-three/drei";
import { AdditiveBlending, BackSide, type Group } from "three";
import { changeColor, changeIntensity, GALAXY_Y_PER_PCT, galaxyLayout, satelliteOrbits, type Planet } from "@/lib/three/world";
import type { SectorLite, SectorStock } from "@/lib/three/scene-data";
import { Html, SpaceBackdrop, onCanvas, usePointerCursor } from "./scene-kit";

/** 行业星系：每个行业一颗星球（越大＝资金流越大，红涨绿跌；涨得越多越高、跌得越多越低），点开后成分股变成绕它转的卫星。 */
export function GalaxyScene({ sectors, focusId, stocks, selectedStock, onFocus, onSelectStock, reducedMotion }: {
  sectors: SectorLite[]; focusId: string | null; stocks: SectorStock[]; selectedStock: string | null;
  onFocus: (id: string | null) => void; onSelectStock: (code: string | null) => void; reducedMotion: boolean;
}) {
  const planets = useMemo(() => galaxyLayout(sectors), [sectors]);
  const focus = planets.find(p => p.id === focusId) ?? null;
  return <Canvas dpr={[1, 1.5]} camera={{ position: [0, 12, 34], fov: 45 }} onPointerMissed={e => { if (!onCanvas(e)) return; if (selectedStock) onSelectStock(null); else onFocus(null); }}>
    <SpaceBackdrop reducedMotion={reducedMotion} />
    <pointLight position={[0, 0, 0]} intensity={80} color="#ffd27a" distance={40} />
    {/* 中心的太阳：调到超出正常亮度，后期里会晕出一圈日冕；外面再套一层淡淡的光壳。 */}
    <mesh><sphereGeometry args={[1.2, 48, 48]} /><meshStandardMaterial color="#ffd27a" emissive="#ffb84a" emissiveIntensity={1.8} toneMapped={false} /></mesh>
    <mesh raycast={() => null}><sphereGeometry args={[1.75, 32, 32]} /><meshBasicMaterial color="#ffb84a" transparent opacity={0.12} blending={AdditiveBlending} side={BackSide} depthWrite={false} /></mesh>
    <Html position={[0, 1.9, 0]} center distanceFactor={18} zIndexRange={[5, 0]} className="pointer-events-none">
      <div className="whitespace-nowrap text-xs text-[#ffd27a]"><T s={"A 股行业"} /></div>
    </Html>
    <ZeroPlane radius={Math.max(8, ...planets.map(p => Math.hypot(p.position[0], p.position[2]))) + 2} />
    {planets.map(p => Math.abs(p.position[1]) > 0.05 && <mesh key={`stalk-${p.id}`} position={[p.position[0], p.position[1] / 2, p.position[2]]} raycast={() => null}>
      <cylinderGeometry args={[0.025, 0.025, Math.abs(p.position[1]), 6]} /><meshBasicMaterial color={p.color} transparent opacity={focusId && p.id !== focusId ? 0.08 : 0.35} />
    </mesh>)}
    {planets.map(p => <PlanetBody key={p.id} planet={p} focused={p.id === focusId} dimmed={!!focusId && p.id !== focusId} onFocus={onFocus} reducedMotion={reducedMotion} />)}
    {focus && <Satellites planet={focus} stocks={stocks} selected={selectedStock} onSelect={onSelectStock} reducedMotion={reducedMotion} />}
    <Rig focus={focus} reducedMotion={reducedMotion} />
  </Canvas>;
}

function PlanetBody({ planet, focused, dimmed, onFocus, reducedMotion }: { planet: Planet; focused: boolean; dimmed: boolean; onFocus: (id: string) => void; reducedMotion: boolean }) {
  const body = useRef<Group>(null);
  const [hovered, setHovered] = usePointerCursor();
  useFrame((_, dt) => { if (body.current && !reducedMotion) body.current.rotation.y += dt * 0.3; });
  const glow = changeIntensity(planet.change_pct) * (focused ? 1.6 : hovered ? 1.3 : 1);
  return <group position={planet.position}>
    <group ref={body}>
      <mesh
        onClick={e => { e.stopPropagation(); onFocus(planet.id); }}
        onPointerOver={e => { e.stopPropagation(); setHovered(true); }}
        onPointerOut={() => setHovered(false)}
        scale={hovered && !focused ? 1.15 : 1}
      >
        <sphereGeometry args={[planet.size, 32, 32]} />
        <meshPhysicalMaterial color={planet.color} emissive={planet.color} emissiveIntensity={glow} roughness={0.45} clearcoat={0.6} clearcoatRoughness={0.3} transparent opacity={dimmed ? 0.25 : 1} />
      </mesh>
      {/* 大气层：一圈从背面画的薄光壳，星球边缘就有一道柔和的轮廓光。 */}
      {!dimmed && <mesh raycast={() => null} scale={hovered && !focused ? 1.15 : 1}><sphereGeometry args={[planet.size * 1.22, 32, 32]} /><meshBasicMaterial color={planet.color} transparent opacity={focused ? 0.22 : 0.13} blending={AdditiveBlending} side={BackSide} depthWrite={false} /></mesh>}
      {focused && <mesh rotation={[Math.PI / 2, 0, 0]}><torusGeometry args={[planet.size + 0.25, 0.03, 8, 64]} /><meshStandardMaterial color="#ffffff" emissive="#ffffff" emissiveIntensity={1.2} toneMapped={false} /></mesh>}
    </group>
    <Html position={[0, planet.size + 0.45, 0]} center distanceFactor={16} zIndexRange={[5, 0]}>
      <button onClick={() => onFocus(planet.id)} tabIndex={dimmed && !hovered ? -1 : 0} className={`whitespace-nowrap rounded-full px-2 py-0.5 text-xs backdrop-blur transition-opacity ${dimmed && !hovered ? "pointer-events-none opacity-0" : "opacity-100"} ${focused ? "bg-white/25 text-white" : "bg-black/50 text-white/85"}`}>
        <MachineText text={planet.name} /> <span style={{ color: planet.color }}><T s={planet.change_pct == null ? "—" : `${planet.change_pct > 0 ? "+" : ""}${planet.change_pct.toFixed(2)}%`} /></span>
      </button>
    </Html>
  </group>;
}

function Satellites({ planet, stocks, selected, onSelect, reducedMotion }: { planet: Planet; stocks: SectorStock[]; selected: string | null; onSelect: (code: string) => void; reducedMotion: boolean }) {
  const shown = useMemo(() => [...stocks].sort((a, b) => Math.abs(b.fund_flow ?? 0) - Math.abs(a.fund_flow ?? 0)).slice(0, 24), [stocks]);
  const orbits = useMemo(() => satelliteOrbits(shown.length, planet.size), [shown.length, planet.size]);
  const spin = useRef<Group>(null);
  useFrame((_, dt) => { if (spin.current && !reducedMotion && !selected) spin.current.rotation.y += dt * 0.15; });
  return <group position={planet.position} ref={spin}>
    {shown.map((s, i) => <Satellite key={s.code} stock={s} orbit={orbits[i]} selected={selected === s.code} onSelect={onSelect} />)}
  </group>;
}

function Satellite({ stock, orbit, selected, onSelect }: { stock: SectorStock; orbit: { radius: number; angle: number; tilt: number }; selected: boolean; onSelect: (code: string) => void }) {
  const [hovered, setHovered] = usePointerCursor();
  const color = changeColor(stock.change_pct);
  const pos: [number, number, number] = [Math.cos(orbit.angle) * orbit.radius, Math.sin(orbit.angle) * orbit.tilt * orbit.radius * 0.5, Math.sin(orbit.angle) * orbit.radius];
  return <group position={pos}>
    <mesh
      onClick={e => { e.stopPropagation(); onSelect(stock.code); }}
      onPointerOver={e => { e.stopPropagation(); setHovered(true); }}
      onPointerOut={() => setHovered(false)}
      scale={selected ? 1.6 : hovered ? 1.3 : 1}
    >
      <sphereGeometry args={[0.13, 16, 16]} />
      <meshStandardMaterial color={color} emissive={color} emissiveIntensity={changeIntensity(stock.change_pct) * 0.9} />
    </mesh>
    <Html position={[0, 0.3, 0]} center distanceFactor={9} zIndexRange={[6, 0]} className="pointer-events-none">
      <div className={`whitespace-nowrap rounded bg-black/70 px-2 py-0.5 text-[11px] text-white transition-opacity ${hovered || selected ? "opacity-100" : "opacity-0"}`}><MachineText text={stock.name} /> <span style={{ color }}><T s={stock.change_pct == null ? "—" : `${stock.change_pct > 0 ? "+" : ""}${stock.change_pct.toFixed(2)}%`} /></span></div>
    </Html>
  </group>;
}

function Rig({ focus, reducedMotion }: { focus: Planet | null; reducedMotion: boolean }) {
  const ref = useRef<CameraControls>(null);
  useEffect(() => {
    if (focus) {
      const [x, y, z] = focus.position;
      const len = Math.hypot(x, z) || 1;
      const d = focus.size * 3 + 7; // 卫星轨道最外圈约为星球半径 + 2.3，留出余量
      void ref.current?.setLookAt(x + (x / len) * d, y + 4, z + (z / len) * d, x, y, z, !reducedMotion);
    } else {
      void ref.current?.setLookAt(0, 12, 34, 0, 0, 0, !reducedMotion);
    }
  }, [focus, reducedMotion]);
  return <CameraControls ref={ref} minDistance={3} maxDistance={70} />;
}

/** 0% 平面：在它上方是涨、下方是跌；旁边一根刻度尺标出 ±5% / ±10% 的高度。 */
function ZeroPlane({ radius }: { radius: number }) {
  const ticks = [10, 5, 0, -5, -10];
  return <group>
    <mesh rotation={[-Math.PI / 2, 0, 0]} raycast={() => null}><ringGeometry args={[1.6, radius, 96]} /><meshBasicMaterial color="#9fb4ff" transparent opacity={0.05} side={2} depthWrite={false} /></mesh>
    <mesh rotation={[-Math.PI / 2, 0, 0]} raycast={() => null}><ringGeometry args={[radius - 0.06, radius, 128]} /><meshBasicMaterial color="#9fb4ff" transparent opacity={0.35} side={2} /></mesh>
    <mesh position={[radius, 0, 0]} raycast={() => null}><cylinderGeometry args={[0.03, 0.03, 20 * GALAXY_Y_PER_PCT, 6]} /><meshBasicMaterial color="#9fb4ff" transparent opacity={0.4} /></mesh>
    {ticks.map(t => <Html key={t} position={[radius + 0.3, t * GALAXY_Y_PER_PCT, 0]} distanceFactor={22} zIndexRange={[3, 0]} className="pointer-events-none">
      <div className="whitespace-nowrap text-[11px]" style={{ color: t > 0 ? "#e5534b" : t < 0 ? "#2ea043" : "#9fb4ff" }}><T s={t > 0 ? `+${t}%` : t === 0 ? "0%（平盘）" : `${t}%`} /></div>
    </Html>)}
  </group>;
}
