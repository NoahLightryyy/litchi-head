"use client";
import { useRef } from "react";
import { useFrame } from "@react-three/fiber";
import type { Group } from "three";
import type { LandmarkShape } from "@/lib/three/world";

/** 每个地标用几何体拼出来的小模型，不加载外部模型文件，离线也能显示。 */
export function LandmarkModel({ shape, color, active, hovered }: { shape: LandmarkShape; color: string; active: boolean; hovered: boolean }) {
  const spin = useRef<Group>(null);
  useFrame((_, dt) => {
    if (spin.current) spin.current.rotation.y += dt * (active ? 0.9 : hovered ? 0.6 : 0.15);
  });
  const glow = active ? 1.4 : hovered ? 0.9 : 0.35;
  const mat = <meshStandardMaterial color={color} emissive={color} emissiveIntensity={glow} roughness={0.35} metalness={0.4} />;
  const soft = <meshStandardMaterial color={color} emissive={color} emissiveIntensity={glow * 0.5} transparent opacity={0.55} roughness={0.2} />;

  return <group ref={spin} scale={active ? 1.25 : hovered ? 1.12 : 1}>
    {shape === "tower" && <>
      {[0, 1, 2, 3].map(i => <mesh key={i} position={[0, 0.35 + i * 0.55, 0]} castShadow><boxGeometry args={[1 - i * 0.18, 0.5, 1 - i * 0.18]} />{mat}</mesh>)}
      <mesh position={[0, 2.75, 0]}><coneGeometry args={[0.2, 0.6, 8]} />{mat}</mesh>
    </>}
    {shape === "globe" && <>
      <mesh position={[0, 1.2, 0]}><sphereGeometry args={[0.85, 32, 32]} />{soft}</mesh>
      <mesh position={[0, 1.2, 0]} rotation={[Math.PI / 2.4, 0, 0]}><torusGeometry args={[1.15, 0.05, 8, 64]} />{mat}</mesh>
    </>}
    {shape === "galaxy" && <>
      <mesh position={[0, 1.3, 0]}><sphereGeometry args={[0.45, 24, 24]} />{mat}</mesh>
      {[0.9, 1.3, 1.7].map((r, i) => <mesh key={r} position={[0, 1.3, 0]} rotation={[Math.PI / 2 + i * 0.25, i * 0.4, 0]}><torusGeometry args={[r, 0.025, 6, 64]} />{soft}</mesh>)}
      {[0, 1, 2, 3, 4].map(i => <mesh key={i} position={[Math.cos(i * 1.3) * (0.9 + i * 0.2), 1.3 + Math.sin(i) * 0.2, Math.sin(i * 1.3) * (0.9 + i * 0.2)]}><sphereGeometry args={[0.1 + (i % 2) * 0.06, 12, 12]} />{mat}</mesh>)}
    </>}
    {shape === "funnel" && <>
      <mesh position={[0, 1.4, 0]} rotation={[Math.PI, 0, 0]}><coneGeometry args={[1.1, 2, 32, 1, true]} />{soft}</mesh>
      {[0, 1, 2].map(i => <mesh key={i} position={[0, 2.2 - i * 0.55, 0]} rotation={[Math.PI / 2, 0, 0]}><torusGeometry args={[1 - i * 0.3, 0.04, 6, 48]} />{mat}</mesh>)}
      <mesh position={[0, 0.25, 0]}><sphereGeometry args={[0.18, 16, 16]} />{mat}</mesh>
    </>}
    {shape === "table" && <>
      <mesh position={[0, 0.7, 0]}><cylinderGeometry args={[1, 1, 0.12, 32]} />{mat}</mesh>
      <mesh position={[0, 0.35, 0]}><cylinderGeometry args={[0.12, 0.2, 0.7, 12]} />{mat}</mesh>
      {[0, 1, 2, 3, 4].map(i => { const a = (i / 5) * Math.PI * 2; return <group key={i} position={[Math.cos(a) * 1.35, 0, Math.sin(a) * 1.35]}>
        <mesh position={[0, 0.55, 0]}><capsuleGeometry args={[0.16, 0.4, 4, 8]} />{soft}</mesh>
        <mesh position={[0, 1.05, 0]}><sphereGeometry args={[0.15, 12, 12]} />{mat}</mesh>
      </group>; })}
      <mesh position={[0, 1.2, 0]}><octahedronGeometry args={[0.25]} />{mat}</mesh>
    </>}
    {shape === "star" && <mesh position={[0, 1.3, 0]}><icosahedronGeometry args={[0.8, 0]} />{mat}</mesh>}
    {shape === "vault" && <>
      <mesh position={[0, 0.8, 0]}><boxGeometry args={[1.4, 1.4, 1.4]} />{mat}</mesh>
      <mesh position={[0, 0.8, 0.72]} rotation={[Math.PI / 2, 0, 0]}><cylinderGeometry args={[0.4, 0.4, 0.06, 24]} />{soft}</mesh>
    </>}
    {shape === "book" && [0, 1, 2].map(i => <mesh key={i} position={[0, 0.2 + i * 0.32, 0]} rotation={[0, i * 0.35, 0]}><boxGeometry args={[1.3, 0.28, 0.95]} />{i === 1 ? soft : mat}</mesh>)}
    {shape === "coin" && [0, 1, 2, 3].map(i => <mesh key={i} position={[(i % 2) * 0.15, 0.15 + i * 0.22, 0]}><cylinderGeometry args={[0.7, 0.7, 0.18, 32]} />{mat}</mesh>)}
    {shape === "scroll" && <>
      <mesh position={[0, 1, 0]} rotation={[0, 0, Math.PI / 2]}><cylinderGeometry args={[0.25, 0.25, 1.6, 24]} />{mat}</mesh>
      <mesh position={[0, 0.55, 0.3]} rotation={[-0.5, 0, 0]}><boxGeometry args={[1.4, 0.9, 0.03]} />{soft}</mesh>
    </>}
    {shape === "pulse" && [0, 1, 2, 3, 4].map(i => <mesh key={i} position={[-0.8 + i * 0.4, 0.2 + [0.3, 0.9, 0.2, 1.4, 0.5][i] / 2, 0]}><boxGeometry args={[0.25, 0.3 + [0.3, 0.9, 0.2, 1.4, 0.5][i], 0.25]} />{mat}</mesh>)}
    {shape === "gear" && <>
      <mesh position={[0, 1.1, 0]}><torusGeometry args={[0.7, 0.22, 12, 32]} />{mat}</mesh>
      {Array.from({ length: 8 }, (_, i) => { const a = (i / 8) * Math.PI * 2; return <mesh key={i} position={[Math.cos(a) * 0.98, 1.1 + Math.sin(a) * 0.98, 0]} rotation={[0, 0, a]}><boxGeometry args={[0.3, 0.22, 0.4]} />{mat}</mesh>; })}
    </>}
  </group>;
}
