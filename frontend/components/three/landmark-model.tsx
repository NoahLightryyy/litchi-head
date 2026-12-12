"use client";
import { useRef } from "react";
import { useFrame } from "@react-three/fiber";
import { RoundedBox } from "@react-three/drei";
import type { Group } from "three";
import type { LandmarkShape } from "@/lib/three/world";

/** 每个地标用几何体拼出来的小模型，不加载外部模型文件，离线也能显示。 */
export function LandmarkModel({ shape, color, active, hovered }: { shape: LandmarkShape; color: string; active: boolean; hovered: boolean }) {
  const spin = useRef<Group>(null);
  useFrame((_, dt) => {
    if (spin.current) spin.current.rotation.y += dt * (active ? 0.9 : hovered ? 0.6 : 0.15);
  });
  // 科幻但克制：平时是偏冷的钢灰金属，只带一点自己的颜色；鼠标停留或选中时才亮出本色。
  // 发光部件的强度压低，只有选中的那个在后期里稍微晕开，避免满屏光污染。
  const tone = active || hovered ? color : muted(color);
  const body = active ? 0.16 : hovered ? 0.08 : 0.02;
  const glow = active ? 1.5 : hovered ? 0.9 : 0.35;
  const mat = <meshPhysicalMaterial color={tone} emissive={color} emissiveIntensity={body} roughness={0.32} metalness={0.75} clearcoat={1} clearcoatRoughness={0.2} />;
  const soft = <meshPhysicalMaterial color={tone} emissive={color} emissiveIntensity={body * 1.5} transparent opacity={0.4} roughness={0.1} metalness={0.2} transmission={0} clearcoat={1} depthWrite={false} />;
  const lit = <meshStandardMaterial color={tone} emissive={color} emissiveIntensity={glow} toneMapped={active} />;

  return <group ref={spin} scale={active ? 1.25 : hovered ? 1.12 : 1}>
    {shape === "tower" && <>
      {[0, 1, 2, 3].map(i => <RoundedBox key={i} position={[0, 0.35 + i * 0.55, 0]} args={[1 - i * 0.18, 0.46, 1 - i * 0.18]} radius={0.05} smoothness={3} castShadow>{mat}</RoundedBox>)}
      {[0, 1, 2].map(i => <mesh key={`b${i}`} position={[0, 0.625 + i * 0.55, 0]}><boxGeometry args={[0.94 - i * 0.18, 0.05, 0.94 - i * 0.18]} />{lit}</mesh>)}
      <mesh position={[0, 2.75, 0]}><coneGeometry args={[0.2, 0.6, 8]} />{lit}</mesh>
    </>}
    {shape === "globe" && <>
      <mesh position={[0, 1.2, 0]}><sphereGeometry args={[0.85, 32, 32]} />{soft}</mesh>
      <mesh position={[0, 1.2, 0]} rotation={[Math.PI / 2.4, 0, 0]}><torusGeometry args={[1.15, 0.05, 8, 64]} />{lit}</mesh>
      <mesh position={[0, 1.2, 0]}><sphereGeometry args={[0.35, 24, 24]} />{lit}</mesh>
    </>}
    {shape === "galaxy" && <>
      <mesh position={[0, 1.3, 0]}><sphereGeometry args={[0.45, 24, 24]} />{lit}</mesh>
      {[0.9, 1.3, 1.7].map((r, i) => <mesh key={r} position={[0, 1.3, 0]} rotation={[Math.PI / 2 + i * 0.25, i * 0.4, 0]}><torusGeometry args={[r, 0.025, 6, 64]} />{soft}</mesh>)}
      {[0, 1, 2, 3, 4].map(i => <mesh key={i} position={[Math.cos(i * 1.3) * (0.9 + i * 0.2), 1.3 + Math.sin(i) * 0.2, Math.sin(i * 1.3) * (0.9 + i * 0.2)]}><sphereGeometry args={[0.1 + (i % 2) * 0.06, 12, 12]} />{mat}</mesh>)}
    </>}
    {shape === "funnel" && <>
      <mesh position={[0, 1.4, 0]} rotation={[Math.PI, 0, 0]}><coneGeometry args={[1.1, 2, 32, 1, true]} />{soft}</mesh>
      {[0, 1, 2].map(i => <mesh key={i} position={[0, 2.2 - i * 0.55, 0]} rotation={[Math.PI / 2, 0, 0]}><torusGeometry args={[1 - i * 0.3, 0.04, 6, 48]} />{lit}</mesh>)}
      <mesh position={[0, 0.25, 0]}><sphereGeometry args={[0.18, 16, 16]} />{lit}</mesh>
    </>}
    {shape === "table" && <>
      <mesh position={[0, 0.7, 0]}><cylinderGeometry args={[1, 1, 0.12, 32]} />{mat}</mesh>
      <mesh position={[0, 0.35, 0]}><cylinderGeometry args={[0.12, 0.2, 0.7, 12]} />{mat}</mesh>
      {[0, 1, 2, 3, 4].map(i => { const a = (i / 5) * Math.PI * 2; return <group key={i} position={[Math.cos(a) * 1.35, 0, Math.sin(a) * 1.35]}>
        <mesh position={[0, 0.55, 0]}><capsuleGeometry args={[0.16, 0.4, 4, 8]} />{soft}</mesh>
        <mesh position={[0, 1.05, 0]}><sphereGeometry args={[0.15, 12, 12]} />{mat}</mesh>
      </group>; })}
      <mesh position={[0, 1.2, 0]}><octahedronGeometry args={[0.25]} />{lit}</mesh>
    </>}
    {shape === "star" && <>
      <mesh position={[0, 1.3, 0]}><icosahedronGeometry args={[0.8, 0]} />{soft}</mesh>
      <mesh position={[0, 1.3, 0]}><icosahedronGeometry args={[0.4, 0]} />{lit}</mesh>
    </>}
    {shape === "vault" && <>
      <RoundedBox position={[0, 0.8, 0]} args={[1.4, 1.4, 1.4]} radius={0.1} smoothness={3}>{mat}</RoundedBox>
      <mesh position={[0, 0.8, 0.72]} rotation={[Math.PI / 2, 0, 0]}><cylinderGeometry args={[0.4, 0.4, 0.06, 24]} />{lit}</mesh>
    </>}
    {shape === "book" && [0, 1, 2].map(i => <mesh key={i} position={[0, 0.2 + i * 0.32, 0]} rotation={[0, i * 0.35, 0]}><boxGeometry args={[1.3, 0.28, 0.95]} />{i === 1 ? lit : mat}</mesh>)}
    {shape === "coin" && [0, 1, 2, 3].map(i => <mesh key={i} position={[(i % 2) * 0.15, 0.15 + i * 0.22, 0]}><cylinderGeometry args={[0.7, 0.7, 0.18, 32]} />{i === 3 ? lit : mat}</mesh>)}
    {shape === "scroll" && <>
      <mesh position={[0, 1, 0]} rotation={[0, 0, Math.PI / 2]}><cylinderGeometry args={[0.25, 0.25, 1.6, 24]} />{lit}</mesh>
      <mesh position={[0, 0.55, 0.3]} rotation={[-0.5, 0, 0]}><boxGeometry args={[1.4, 0.9, 0.03]} />{soft}</mesh>
    </>}
    {shape === "pulse" && [0, 1, 2, 3, 4].map(i => { const h = 0.3 + [0.3, 0.9, 0.2, 1.4, 0.5][i]; return <group key={i} position={[-0.8 + i * 0.4, 0, 0]}>
      <RoundedBox position={[0, 0.2 + (h - 0.3) / 2, 0]} args={[0.25, h - 0.06, 0.25]} radius={0.04} smoothness={2}>{mat}</RoundedBox>
      <mesh position={[0, 0.05 + h, 0]}><boxGeometry args={[0.27, 0.06, 0.27]} />{lit}</mesh>
    </group>; })}
    {shape === "gear" && <>
      <mesh position={[0, 1.1, 0]}><torusGeometry args={[0.7, 0.22, 12, 32]} />{mat}</mesh>
      <mesh position={[0, 1.1, 0]}><sphereGeometry args={[0.22, 16, 16]} />{lit}</mesh>
      {Array.from({ length: 8 }, (_, i) => { const a = (i / 8) * Math.PI * 2; return <mesh key={i} position={[Math.cos(a) * 0.98, 1.1 + Math.sin(a) * 0.98, 0]} rotation={[0, 0, a]}><boxGeometry args={[0.3, 0.22, 0.4]} />{mat}</mesh>; })}
    </>}
  </group>;
}

/** 把颜色往冷钢灰（#8796b0）拉七成：平时各地标只留一点自己的色调，不再五颜六色。 */
function muted(hex: string): string {
  const to = [0x87, 0x96, 0xb0];
  const v = parseInt(hex.slice(1), 16);
  const from = [(v >> 16) & 255, (v >> 8) & 255, v & 255];
  const mix = from.map((c, i) => Math.round(c * 0.3 + to[i] * 0.7));
  return `#${mix.map(c => c.toString(16).padStart(2, "0")).join("")}`;
}
