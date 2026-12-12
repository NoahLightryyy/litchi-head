"use client";
import { useEffect, useMemo, useRef } from "react";
import { useFrame } from "@react-three/fiber";
import { RoundedBox } from "@react-three/drei";
import { AdditiveBlending, Color, EdgesGeometry, LineBasicMaterial, LineSegments, Mesh, ShaderMaterial, type Group } from "three";
import type { LandmarkShape } from "@/lib/three/world";

/** 黑白为主：外壳平时是柔和的浅灰，选中的那个变成更亮的纯白；颜色只留给点缀部件（见 soften）。 */
export const HOLO_IDLE = "#c9ccd2";
const HOLO_ACTIVE = "#ffffff";

/**
 * 全息材质：正对镜头的面几乎透明，越靠轮廓越亮（菲涅尔边缘光），像投影出来的影像，
 * 不再是实心的塑料块。level 越大轮廓越亮。
 */
function holoMaterial(color: string, level: number): ShaderMaterial {
  return new ShaderMaterial({
    uniforms: { uColor: { value: new Color(color) }, uLevel: { value: level } },
    vertexShader: `varying vec3 vN; varying vec3 vV;
      void main() { vec4 mv = modelViewMatrix * vec4(position, 1.0); vV = normalize(-mv.xyz); vN = normalize(normalMatrix * normal); gl_Position = projectionMatrix * mv; }`,
    fragmentShader: `uniform vec3 uColor; uniform float uLevel; varying vec3 vN; varying vec3 vV;
      void main() { float f = pow(1.0 - abs(dot(normalize(vN), normalize(vV))), 2.2); gl_FragColor = vec4(uColor * (0.6 + f * uLevel), 0.05 + f * 0.55 * uLevel); }`,
    transparent: true,
    depthWrite: false,
    blending: AdditiveBlending,
  });
}

/** 每个地标用几何体拼出来的小模型，不加载外部模型文件，离线也能显示。外观是全息投影：透明外壳 + 清晰的棱线。 */
export function LandmarkModel({ shape, color, active, hovered }: { shape: LandmarkShape; color: string; active: boolean; hovered: boolean }) {
  const spin = useRef<Group>(null);
  useFrame((_, dt) => {
    if (spin.current) spin.current.rotation.y += dt * (active ? 0.5 : hovered ? 0.35 : 0.1);
  });
  const tone = active ? HOLO_ACTIVE : HOLO_IDLE;
  const level = active ? 1.25 : hovered ? 1.0 : 0.7;
  const shell = useMemo(() => holoMaterial(tone, level), [tone, level]);
  // 外壳和棱线保持黑白；只有内核、灯带这些点缀部件带一点自己的颜色（调柔和、降饱和），选中时更饱满
  const accent = useMemo(() => soften(color, active ? 0.15 : 0.4), [color, active]);
  const core = useMemo(() => holoMaterial(accent, active ? 2.0 : hovered ? 1.4 : 1.0), [accent, active, hovered]);
  const edges = useMemo(() => new LineBasicMaterial({ color: tone, transparent: true, opacity: active ? 0.9 : hovered ? 0.6 : 0.3, depthWrite: false }), [tone, active, hovered]);
  useEffect(() => () => { shell.dispose(); core.dispose(); edges.dispose(); }, [shell, core, edges]);
  // 给每个实体加上棱线（只画折角大于 25° 的边，球和圆环这类光滑面不会多出线）
  useEffect(() => {
    const root = spin.current;
    if (!root) return;
    const added: LineSegments[] = [];
    root.traverse(obj => {
      if (!(obj instanceof Mesh) || obj.userData.edgeLine) return;
      const line = new LineSegments(new EdgesGeometry(obj.geometry, 25), edges);
      line.userData.edgeLine = true;
      line.raycast = () => null;
      obj.add(line);
      added.push(line);
    });
    return () => added.forEach(line => { line.removeFromParent(); line.geometry.dispose(); });
  }, [shape, edges]);
  const mat = <primitive object={shell} attach="material" />;
  const soft = mat;
  const lit = <primitive object={core} attach="material" />;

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


/** 把颜色调得高级一些：往中性灰拉一部分（降饱和），再提一点亮度。amount 越大越灰。 */
function soften(hex: string, amount: number): string {
  const v = parseInt(hex.slice(1), 16);
  const rgb = [(v >> 16) & 255, (v >> 8) & 255, v & 255];
  const grey = (rgb[0] * 0.3 + rgb[1] * 0.59 + rgb[2] * 0.11);
  const out = rgb.map(c => Math.min(255, Math.round((c * (1 - amount) + grey * amount) * 1.05 + 8)));
  return `#${out.map(c => c.toString(16).padStart(2, "0")).join("")}`;
}
