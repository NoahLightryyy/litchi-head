"use client";
import { LocaleRelay, useLocaleValue } from "@/components/shared/locale-provider";
import { T } from "@/components/shared/t";
import { Html as DreiHtml, Environment, Grid, Lightformer, Sparkles, Stars } from "@react-three/drei";
import { Bloom, EffectComposer, ToneMapping, Vignette } from "@react-three/postprocessing";
import { ToneMappingMode } from "postprocessing";
import { useFrame, useThree } from "@react-three/fiber";
import { useEffect, useMemo, useRef, useState } from "react";
import { AdditiveBlending, BackSide, CanvasTexture, DoubleSide, SRGBColorSpace, type Group } from "three";

/** 场景共用：背景、灯光、光晕后期、悬停时的手型光标、毛玻璃卡片。 */
export function SpaceBackdrop({ reducedMotion = false }: { reducedMotion?: boolean }) {
  return <>
    <ambientLight intensity={0.3} />
    <directionalLight position={[8, 14, 6]} intensity={1} />
    <directionalLight position={[-10, 4, -8]} intensity={0.45} color="#6f8cff" />
    <DeepSpace reducedMotion={reducedMotion} />
    <SceneFX />
  </>;
}

/**
 * 画面质感：一圈看不见的"灯箱"给金属和玻璃材质提供反光（本地生成，不下载贴图），
 * 再加后期——亮过阈值的发光体（选中的地标、信号标记、星云）会晕开一圈光，四角压暗把视线收到中间。
 * 阈值定在 1：普通的颜色不会糊，只有专门调亮的发光材质才有光晕。
 */
export function SceneFX() {
  return <>
    <Environment resolution={128} environmentIntensity={0.35}>
      <Lightformer form="rect" intensity={2} color="#9fb4ff" position={[0, 6, -9]} scale={[14, 4, 1]} />
      <Lightformer form="rect" intensity={1.2} color="#ffcf8a" position={[9, 3, 4]} rotation-y={-Math.PI / 2} scale={[10, 3, 1]} />
      <Lightformer form="ring" intensity={1.5} color="#c49bff" position={[-8, 5, 5]} rotation-y={Math.PI / 2} scale={4} />
    </Environment>
    <EffectComposer multisampling={4}>
      <Bloom mipmapBlur luminanceThreshold={1.05} luminanceSmoothing={0.15} intensity={0.4} radius={0.55} />
      <ToneMapping mode={ToneMappingMode.ACES_FILMIC} />
      <Vignette offset={0.3} darkness={0.62} />
    </EffectComposer>
  </>;
}

/** 用画布画一张径向渐变贴图（星云、远处的光晕用），只画一次。 */
function glowTexture(inner: string, outer: string): CanvasTexture {
  const c = document.createElement("canvas");
  c.width = c.height = 256;
  const g = c.getContext("2d")!;
  const grad = g.createRadialGradient(128, 128, 0, 128, 128, 128);
  grad.addColorStop(0, inner);
  grad.addColorStop(0.45, outer);
  grad.addColorStop(1, "rgba(0,0,0,0)");
  g.fillStyle = grad;
  g.fillRect(0, 0, 256, 256);
  const t = new CanvasTexture(c);
  t.colorSpace = SRGBColorSpace;
  return t;
}

/** 天空球：从头顶的深蓝紫渐变到脚下的近黑，代替纯黑背景。 */
function skyTexture(): CanvasTexture {
  const c = document.createElement("canvas");
  c.width = 4; c.height = 512;
  const g = c.getContext("2d")!;
  const grad = g.createLinearGradient(0, 0, 0, 512);
  grad.addColorStop(0, "#111a3d");
  grad.addColorStop(0.35, "#0c1330");
  grad.addColorStop(0.5, "#0e1333");
  grad.addColorStop(0.62, "#080b1e");
  grad.addColorStop(1, "#020308");
  g.fillStyle = grad;
  g.fillRect(0, 0, 4, 512);
  const t = new CanvasTexture(c);
  t.colorSpace = SRGBColorSpace;
  return t;
}

/** 六团星云绕着地平线一圈摆开，镜头转到哪一边都能看到彩色的远景。 */
const NEBULA_COLORS: [string, string][] = [
  ["rgba(150,90,255,0.95)", "rgba(80,40,180,0.4)"],
  ["rgba(60,200,255,0.9)", "rgba(20,90,170,0.35)"],
  ["rgba(80,170,230,0.7)", "rgba(30,70,130,0.3)"],
  ["rgba(120,110,255,0.7)", "rgba(50,40,140,0.3)"],
  ["rgba(90,255,200,0.7)", "rgba(20,120,110,0.28)"],
  ["rgba(110,140,255,0.9)", "rgba(40,60,170,0.35)"],
];
const NEBULAE = NEBULA_COLORS.map(([inner, outer], i) => {
  const a = (i / NEBULA_COLORS.length) * Math.PI * 2 + 0.4;
  return { pos: [Math.cos(a) * 105, 8 + (i % 3) * 12, Math.sin(a) * 105] as [number, number, number], size: 75 + (i % 2) * 35, inner, outer, opacity: 0.2 };
});

/**
 * 深空背景：渐变天空 + 远近三层星星（远层慢转，形成视差）+ 几团彩色星云 + 远处一颗带环的行星 + 近处漂浮的星尘。
 * 只是背景：不接收点击，不受雾影响；减少动态效果时全部静止、星星减半。
 */
export function DeepSpace({ reducedMotion = false }: { reducedMotion?: boolean }) {
  const far = useRef<Group>(null);
  const sky = useMemo(() => skyTexture(), []);
  const glows = useMemo(() => NEBULAE.map(n => glowTexture(n.inner, n.outer)), []);
  const planetGlow = useMemo(() => glowTexture("rgba(255,190,120,0.55)", "rgba(255,120,60,0.12)"), []);
  useEffect(() => () => { sky.dispose(); glows.forEach(t => t.dispose()); planetGlow.dispose(); }, [sky, glows, planetGlow]);
  useFrame((_, dt) => { if (far.current && !reducedMotion) far.current.rotation.y += dt * 0.004; });
  const k = reducedMotion ? 0.5 : 1;
  return <group raycast={() => null}>
    <color attach="background" args={["#05070d"]} />
    <mesh raycast={() => null}><sphereGeometry args={[160, 32, 16]} /><meshBasicMaterial map={sky} side={BackSide} fog={false} depthWrite={false} /></mesh>
    <group ref={far}>
      <Stars radius={115} depth={30} count={Math.round(6000 * k)} factor={8} saturation={0.5} fade speed={reducedMotion ? 0 : 0.4} />
      {NEBULAE.map((n, i) => <sprite key={i} position={n.pos} scale={[n.size, n.size, 1]} raycast={() => null}>
        <spriteMaterial map={glows[i]} transparent opacity={n.opacity} blending={AdditiveBlending} depthWrite={false} fog={false} />
      </sprite>)}
      <group position={[-85, 24, -70]}>
        <sprite scale={[40, 40, 1]} raycast={() => null}><spriteMaterial map={planetGlow} transparent opacity={0.5} blending={AdditiveBlending} depthWrite={false} fog={false} /></sprite>
        <mesh raycast={() => null}><sphereGeometry args={[7, 32, 32]} /><meshStandardMaterial color="#c98a5a" emissive="#5a2f1a" emissiveIntensity={0.6} roughness={0.8} fog={false} /></mesh>
        <mesh rotation={[1.2, 0.3, 0]} raycast={() => null}><ringGeometry args={[9, 13, 64]} /><meshBasicMaterial color="#e8c9a0" transparent opacity={0.35} side={DoubleSide} fog={false} depthWrite={false} /></mesh>
      </group>
    </group>
    <Stars radius={60} depth={25} count={Math.round(2000 * k)} factor={4.5} saturation={0.8} fade speed={reducedMotion ? 0 : 0.8} />
    {!reducedMotion && <Sparkles count={50} scale={[60, 24, 60]} size={1.2} speed={0.12} opacity={0.3} color="#9fb7ff" />}
  </group>;
}

/**
 * 场景的地台：深色圆盘 + 一张从中心往外渐隐的细网格 + 边上一圈会发光的细边。
 * 只是装饰，不接收点击（点空白取消选择照常工作）。
 */
export function StageFloor({ radius, color = "#0f1420", rim = "#9fb7ff", y = -0.02, receiveShadow = false }: { radius: number; color?: string; rim?: string; y?: number; receiveShadow?: boolean }) {
  return <group position={[0, y, 0]}>
    <mesh rotation={[-Math.PI / 2, 0, 0]} receiveShadow={receiveShadow}><circleGeometry args={[radius, 96]} /><meshStandardMaterial color={color} roughness={0.55} metalness={0.35} /></mesh>
    <Grid position={[0, 0.012, 0]} args={[radius * 2, radius * 2]} cellSize={0.5} cellThickness={0.55} cellColor="#25304a" sectionSize={2.5} sectionThickness={0.9} sectionColor="#3b4d78" fadeDistance={radius * 0.98} fadeStrength={2} fadeFrom={0} />
    <mesh rotation={[Math.PI / 2, 0, 0]} position={[0, 0.01, 0]} raycast={() => null}><torusGeometry args={[radius, 0.03, 6, 160]} /><meshStandardMaterial color={rim} emissive={rim} emissiveIntensity={1.15} toneMapped={false} /></mesh>
  </group>;
}

export function usePointerCursor(): [boolean, (v: boolean) => void] {
  const [hovered, setHovered] = useState(false);
  useEffect(() => {
    if (!hovered) return;
    document.body.style.cursor = "pointer";
    return () => { document.body.style.cursor = ""; };
  }, [hovered]);
  return [hovered, setHovered];
}

export function useReducedMotion(): boolean {
  const [reduced, setReduced] = useState(false);
  useEffect(() => {
    const q = window.matchMedia("(prefers-reduced-motion: reduce)");
    const update = () => setReduced(q.matches);
    update();
    q.addEventListener("change", update);
    return () => q.removeEventListener("change", update);
  }, []);
  return reduced;
}

export function Glass({ children, className = "" }: { children: React.ReactNode; className?: string }) {
  return <div className={`rounded-2xl border border-white/10 bg-black/60 p-4 text-sm text-white/90 shadow-2xl backdrop-blur-md ${className}`}>{children}</div>;
}

export function SceneMessage({ title, children }: { title: string; children?: React.ReactNode }) {
  return <div className="absolute inset-0 z-10 grid place-items-center p-6">
    <Glass className="max-w-md text-center"><p className="mb-2 text-base font-semibold text-white"><T s={title} /></p>{children}</Glass>
  </div>;
}

/** 点在空白处才算"取消选择"：浮动标签也在画布的容器里，点标签不能被当成点空白。 */
export function onCanvas(e: MouseEvent): boolean {
  return e.target instanceof HTMLCanvasElement;
}

/** 一组物体里有任何一个被悬停时，鼠标变成手形。 */
export function useHoverCursor(active: boolean) {
  useEffect(() => {
    if (!active) return;
    document.body.style.cursor = "pointer";
    return () => { document.body.style.cursor = ""; };
  }, [active]);
}

/**
 * drei 的 Html 在画布事件还没连上时就挂载的话，连上后会换到新容器里，
 * 但内容要等下次变化才重画——不变的标签（比如报价、圆桌中央的共识）就一直是空的。
 * 这里在事件连上的那一刻让标签重新挂载一次。
 */
export function Html(props: React.ComponentProps<typeof DreiHtml>) {
  const connected = useThree(s => !!s.events.connected);
  // drei 的 Html 在单独的 React 根里渲染：把语言设置接进去，标签才会跟着切英文
  const locale = useLocaleValue();
  return <DreiHtml key={connected ? "connected" : "pending"} {...props}><LocaleRelay value={locale}>{props.children}</LocaleRelay></DreiHtml>;
}

/** 记录画面上的左右拖动；转盘每帧取走累计的位移。 */
export class DragTracker {
  private x = 0;
  private delta = 0;
  private moved = 0;
  down = false;
  start(x: number) { this.down = true; this.x = x; this.moved = 0; }
  move(x: number) {
    if (!this.down) return;
    const dx = x - this.x;
    this.x = x; this.moved += Math.abs(dx);
    if (this.moved > 4) this.delta += dx;
  }
  stop() { this.down = false; }
  dragged() { return this.moved > 4; }
  take() { const d = this.delta; this.delta = 0; return d; }
}

