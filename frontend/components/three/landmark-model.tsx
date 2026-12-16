"use client";
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { useFrame } from "@react-three/fiber";
import { RoundedBox } from "@react-three/drei";
import { EdgesGeometry, LineBasicMaterial, LineSegments, Mesh, MeshStandardMaterial, type Group } from "three";
import type { LandmarkShape } from "@/lib/three/world";

/** 岛上细线、刻度、轨道这些装饰统一用的浅灰。 */
export const HOLO_IDLE = "#c9ccd2";

/** 一个地标的四种材质：外壳、点缀部件、棱线、经纬网格。状态变化时原地改参数，不重建。 */
class Skin {
  readonly body = new MeshStandardMaterial({ metalness: 0, transparent: true, depthWrite: false });
  readonly accent = new MeshStandardMaterial({ metalness: 0, transparent: true, depthWrite: false });
  readonly edges = new LineBasicMaterial({ color: "#ffffff", transparent: true, depthWrite: false, toneMapped: false });
  readonly grid = new LineBasicMaterial({ color: "#ffffff", transparent: true, depthWrite: false, toneMapped: false });

  dispose() { for (const m of [this.body, this.accent, this.edges, this.grid]) m.dispose(); }

  paint(color: string, active: boolean, hovered: boolean) {
    const { body, accent, edges, grid } = this;
    if (active) {
      body.color.set(saturate(color, 1.2, 0.78)); body.emissive.set(color); body.emissiveIntensity = 0.08; body.roughness = 0.92; body.opacity = 0.58;
      accent.color.set(saturate(color, 1.15, 0.92)); accent.emissive.set(color); accent.emissiveIntensity = 0.18; accent.roughness = 0.85; accent.opacity = 0.92;
    } else {
      body.color.set("#ffffff"); body.emissive.set("#000000"); body.roughness = 1; body.opacity = hovered ? 0.1 : 0.05;
      accent.color.set("#ffffff"); accent.emissive.set("#000000"); accent.roughness = 1; accent.opacity = hovered ? 0.12 : 0.06;
    }
    accent.depthWrite = active;
    edges.opacity = active || hovered ? 1 : 0.88;
    grid.opacity = active ? 0.5 : hovered ? 0.45 : 0.32;
  }
}

/** 每个地标用几何体拼出来的小模型，不加载外部模型文件，离线也能显示。外观：平时是白色框架，选中时是带颜色的半透明磨砂外壳。 */
export function LandmarkModel({ shape, color, active, hovered }: { shape: LandmarkShape; color: string; active: boolean; hovered: boolean }) {
  const spin = useRef<Group>(null);
  useFrame((_, dt) => {
    if (spin.current) spin.current.rotation.y += dt * (active ? 0.5 : hovered ? 0.35 : 0.1);
  });
  // 没选中：只有白色框架（棱线），外壳几乎透明；选中：亮出自己的颜色——半透明磨砂外壳 + 实一些的点缀部件，棱线仍是白色。
  // 材质只建一次，切换时只改参数；棱线也只算一次——切换模块时不再有重活，转盘和背景才不会掉帧。
  const [skin] = useState(() => new Skin());
  const { body, accent, edges, grid } = skin;
  useLayoutEffect(() => skin.paint(color, active, hovered), [skin, color, active, hovered]);
  useEffect(() => () => skin.dispose(), [skin]);
  // 给每个实体加上棱线（只画折角大于 35° 的边，球和圆环这类光滑面不会多出线）
  useEffect(() => {
    const root = spin.current;
    if (!root) return;
    const added: LineSegments[] = [];
    root.traverse(obj => {
      if (!(obj instanceof Mesh) || obj.userData.edgeLine) return;
      // 球、圆环这类光滑形状没有折角：改画它的经纬网格（更淡），保持"白色框架"的样子
      let geo = new EdgesGeometry(obj.geometry, 35);
      const smooth = geo.getAttribute("position").count === 0;
      if (smooth) { geo.dispose(); geo = new EdgesGeometry(obj.geometry, 1); }
      const line = new LineSegments(geo, smooth ? grid : edges);
      line.userData.edgeLine = true;
      line.raycast = () => null;
      obj.add(line);
      added.push(line);
    });
    return () => added.forEach(line => { line.removeFromParent(); line.geometry.dispose(); });
  }, [shape, edges, grid]);
  const mat = <primitive object={body} attach="material" />;
  const soft = mat;
  const lit = <primitive object={accent} attach="material" />;

  return <group ref={spin} scale={active ? 1.25 : hovered ? 1.12 : 1}>
    {shape === "tower" && <>
      {[0, 1, 2, 3].map(i => <RoundedBox key={i} position={[0, 0.35 + i * 0.55, 0]} args={[1 - i * 0.18, 0.46, 1 - i * 0.18]} radius={0.05} smoothness={3}>{mat}</RoundedBox>)}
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


/** 调整颜色的饱和度（sat）和明度（light），用来做哑光材质的主色和点缀色。 */
function saturate(hex: string, sat: number, light: number): string {
  const v = parseInt(hex.slice(1), 16);
  const rgb = [(v >> 16) & 255, (v >> 8) & 255, v & 255];
  const grey = rgb[0] * 0.3 + rgb[1] * 0.59 + rgb[2] * 0.11;
  const out = rgb.map(c => Math.max(0, Math.min(255, Math.round((grey + (c - grey) * sat) * light))));
  return `#${out.map(c => c.toString(16).padStart(2, "0")).join("")}`;
}
