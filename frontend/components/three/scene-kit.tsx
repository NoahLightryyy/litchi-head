"use client";
import { LocaleRelay, useLocaleValue } from "@/components/shared/locale-provider";
import { T } from "@/components/shared/t";
import { Html as DreiHtml, Environment, Grid, Lightformer } from "@react-three/drei";
import { Bloom, EffectComposer, ToneMapping, Vignette } from "@react-three/postprocessing";
import { ToneMappingMode } from "postprocessing";
import { useFrame, useThree } from "@react-three/fiber";
import { useEffect, useMemo, useRef, useState } from "react";
import { BackSide, BufferAttribute, BufferGeometry, CanvasTexture, SRGBColorSpace, type Group } from "three";

/** 场景共用：背景、灯光、光晕后期、悬停时的手型光标、毛玻璃卡片。 */
export function SpaceBackdrop({ reducedMotion = false }: { reducedMotion?: boolean }) {
  return <>
    <ambientLight intensity={0.3} />
    <directionalLight position={[8, 14, 6]} intensity={1} />
    <directionalLight position={[-10, 4, -8]} intensity={0.45} color="#d8dade" />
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
      <Lightformer form="rect" intensity={2} color="#f0f1f4" position={[0, 6, -9]} scale={[14, 4, 1]} />
      <Lightformer form="rect" intensity={1.2} color="#e8e6e2" position={[9, 3, 4]} rotation-y={-Math.PI / 2} scale={[10, 3, 1]} />
      <Lightformer form="ring" intensity={1.5} color="#e4e4e8" position={[-8, 5, 5]} rotation-y={Math.PI / 2} scale={4} />
    </Environment>
    <EffectComposer multisampling={4}>
      <Bloom mipmapBlur luminanceThreshold={1.05} luminanceSmoothing={0.15} intensity={0.4} radius={0.55} />
      <ToneMapping mode={ToneMappingMode.ACES_FILMIC} />
      <Vignette offset={0.3} darkness={0.62} />
    </EffectComposer>
  </>;
}


/** 固定种子的伪随机数：每次画出来的银河都一样。 */
function seeded(seed: number): () => number {
  let x = seed;
  return () => { x = (x * 1664525 + 1013904223) % 4294967296; return x / 4294967296; };
}

/** 恒星颜色：黑白风格下几乎都是白色，只留一丝极淡的冷暖差别，看着更真实。 */
const STAR_COLORS = ["226,230,240", "236,238,244", "246,246,248", "250,248,244", "248,242,234", "244,236,226"];
const STAR_WEIGHTS = [0.14, 0.22, 0.3, 0.18, 0.11, 0.05];
function starColor(rand: () => number): string {
  let r = rand();
  for (let i = 0; i < STAR_COLORS.length; i++) { r -= STAR_WEIGHTS[i]; if (r <= 0) return STAR_COLORS[i]; }
  return STAR_COLORS[2];
}

/** 一条银河：沿天空的正弦带，phase/tilt 决定走向，strength 决定亮度，core 是银心所在的位置（0..1）。 */
type Band = { phase: number; center: number; amp: number; width: number; strength: number; core: number };
const BANDS: Band[] = [
  { phase: 0.6, center: 0.42, amp: 0.07, width: 110, strength: 1, core: 0.62 },
  { phase: 2.4, center: 0.36, amp: 0.1, width: 70, strength: 0.4, core: 0.2 },
  { phase: 4.1, center: 0.46, amp: 0.04, width: 55, strength: 0.25, core: 0.85 },
];

/**
 * 天空球贴图（等距柱状投影，贴在一个大球的内侧），黑白、按真实星空照片的样子画：
 * 近黑的底色；三条深浅、走向不同的银河（中性灰的光雾 + 丝状暗尘带）；
 * 几个远处的小星系（椭圆的光斑 + 亮核）和几片很淡的星云；大量针尖大小、偏暗的星星。用固定种子生成。
 */
function skyTexture(): CanvasTexture {
  const W = 4096, H = 2048;
  const c = document.createElement("canvas");
  c.width = W; c.height = H;
  const g = c.getContext("2d")!;
  const base = g.createLinearGradient(0, 0, 0, H);
  // 头顶深、往地平线渐亮（像太空里的晨昏线），下方再收暗：有纵深、不压抑
  base.addColorStop(0, "#07090f");
  base.addColorStop(0.28, "#0d111b");
  base.addColorStop(0.44, "#1a2030");
  base.addColorStop(0.5, "#252c3d");
  base.addColorStop(0.56, "#161b28");
  base.addColorStop(1, "#06070b");
  g.fillStyle = base;
  g.fillRect(0, 0, W, H);
  const rand = seeded(23);
  const gauss = () => rand() + rand() + rand() - 1.5;
  const bandY = (b: Band, u: number) => H * (b.center + b.amp * Math.sin(u * Math.PI * 2 + b.phase));
  const blob = (x: number, y: number, r: number, rgb: string, a: number) => {
    const grad = g.createRadialGradient(x, y, 0, x, y, r);
    grad.addColorStop(0, `rgba(${rgb},${a})`);
    grad.addColorStop(1, `rgba(${rgb},0)`);
    g.fillStyle = grad;
    g.fillRect(x - r, y - r, r * 2, r * 2);
  };
  g.globalCompositeOperation = "lighter";
  // 银河光雾 + 银河里极暗极密的星尘
  for (const b of BANDS) {
    for (let i = 0; i < 700 * b.strength; i++) {
      const u = rand();
      const core = Math.exp(-(((u - b.core) * 3.2) ** 2));
      const rgb = core > 0.6 ? "236,222,200" : core > 0.25 ? "205,208,216" : "176,190,214";
      blob(u * W, bandY(b, u) + gauss() * b.width, 40 + rand() * 100, rgb, (0.009 + core * 0.022) * (0.5 + b.strength * 0.5));
    }
    for (let i = 0; i < 36000 * b.strength; i++) {
      const u = rand();
      g.fillStyle = `rgba(${starColor(rand)},${0.03 + rand() * 0.09})`;
      g.fillRect(u * W, bandY(b, u) + gauss() * b.width * 0.85, 1, 1);
    }
  }
  // 几片很淡的星云
  for (let k = 0; k < 6; k++) {
    const cx = rand() * W, cy = H * (0.1 + rand() * 0.6);
    for (let i = 0; i < 18; i++) blob(cx + gauss() * 160, cy + gauss() * 90, 40 + rand() * 90, k % 2 ? "180,196,222" : "214,200,206", 0.007);
  }
  // 远处的小星系：拉扁、转一个角度的光斑，中间一个亮核，有正面的也有侧着的
  for (let k = 0; k < 9; k++) {
    const x = rand() * W, y = H * (0.08 + rand() * 0.65);
    const size = 10 + rand() * 26, flat = 0.18 + rand() * 0.6, angle = rand() * Math.PI;
    g.save();
    g.translate(x, y); g.rotate(angle); g.scale(1, flat);
    blob(0, 0, size * 2.2, "200,200,206", 0.05);
    blob(0, 0, size, "225,222,216", 0.12);
    blob(0, 0, size * 0.25, "245,242,236", 0.5);
    g.restore();
  }
  // 全天的星：亮度按幂次分布——绝大多数很暗，越亮越少
  for (let i = 0; i < 15000; i++) {
    const x = rand() * W, y = rand() * H * 0.82;
    const m = rand() ** 5;
    g.fillStyle = `rgba(${starColor(rand)},${0.05 + m * 0.5})`;
    g.fillRect(x, y, m > 0.6 ? 1.5 : 1, m > 0.6 ? 1.5 : 1);
  }
  // 少数较亮的星：很小的柔光
  for (let i = 0; i < 90; i++) blob(rand() * W, rand() * H * 0.8, 2 + rand() * 1.4, starColor(rand), 0.22 + rand() * 0.15);
  // 丝状暗尘带：沿每条银河中线一串串小的暗斑
  g.globalCompositeOperation = "source-over";
  for (const b of BANDS) {
    for (let i = 0; i < 2000 * b.strength; i++) {
      const u = rand();
      const wiggle = Math.sin(u * 40 + b.phase) * 14 + Math.sin(u * 97) * 6;
      blob(u * W, bandY(b, u) + wiggle + gauss() * 14 + 6, 5 + rand() * 14, "8,10,16", 0.14);
    }
  }
  const t = new CanvasTexture(c);
  t.colorSpace = SRGBColorSpace;
  t.anisotropy = 8;
  return t;
}

/**
 * 一层 3D 的星点（给转动时的视差用）：每颗都是固定 1 像素左右的小点，不随距离放大，
 * 颜色按色温、亮度大多很暗——不会出现卡通式的大圆点。
 */
function starPoints(count: number, inner: number, outer: number, seed: number): BufferGeometry {
  const rand = seeded(seed);
  const pos = new Float32Array(count * 3), col = new Float32Array(count * 3);
  for (let i = 0; i < count; i++) {
    const u = rand() * 2 - 1, a = rand() * Math.PI * 2, r = inner + rand() * (outer - inner);
    const q = Math.sqrt(1 - u * u);
    pos.set([Math.cos(a) * q * r, u * r, Math.sin(a) * q * r], i * 3);
    const [cr, cg, cb] = starColor(rand).split(",").map(Number);
    const m = 0.12 + rand() ** 4 * 0.4;
    col.set([cr / 255 * m, cg / 255 * m, cb / 255 * m], i * 3);
  }
  const geo = new BufferGeometry();
  geo.setAttribute("position", new BufferAttribute(pos, 3));
  geo.setAttribute("color", new BufferAttribute(col, 3));
  return geo;
}

/**
 * 深空背景：真实质感的星空球（中性灰的银河、暗尘带、针尖般的星）+ 两层细小的 3D 星点（远层慢转，形成视差）。
 * 刻意不放行星、彗星这类抢眼的东西：画面安静、有纵深，让人看着平静。
 * 只是背景：不接收点击，不受雾影响；减少动态效果时全部静止、星点减半。
 */
export function DeepSpace({ reducedMotion = false }: { reducedMotion?: boolean }) {
  const far = useRef<Group>(null);
  const k = reducedMotion ? 0.5 : 1;
  const sky = useMemo(() => skyTexture(), []);
  const farStars = useMemo(() => starPoints(Math.round(1600 * k), 100, 130, 3), [k]);
  const nearStars = useMemo(() => starPoints(Math.round(350 * k), 50, 75, 5), [k]);
  useEffect(() => () => { sky.dispose(); farStars.dispose(); nearStars.dispose(); }, [sky, farStars, nearStars]);
  useFrame((_, dt) => { if (far.current && !reducedMotion) far.current.rotation.y += dt * 0.003; });
  return <group raycast={() => null}>
    <color attach="background" args={["#0b0e16"]} />
    <group ref={far}>
      <mesh rotation={[0.2, 0, 0.08]} renderOrder={-1} raycast={() => null}><sphereGeometry args={[160, 64, 32]} /><meshBasicMaterial map={sky} side={BackSide} fog={false} depthWrite={false} /></mesh>
      <points geometry={farStars} raycast={() => null}><pointsMaterial size={1.3} sizeAttenuation={false} vertexColors transparent depthWrite={false} fog={false} /></points>
    </group>
    <points geometry={nearStars} raycast={() => null}><pointsMaterial size={1.5} sizeAttenuation={false} vertexColors transparent depthWrite={false} fog={false} /></points>
  </group>;
}

/**
 * 场景的地台：深色圆盘 + 一张从中心往外渐隐的细网格 + 边上一圈会发光的细边。
 * 只是装饰，不接收点击（点空白取消选择照常工作）。
 */
export function StageFloor({ radius, color = "#121316", rim = "#c9ccd2", y = -0.02, receiveShadow = false }: { radius: number; color?: string; rim?: string; y?: number; receiveShadow?: boolean }) {
  return <group position={[0, y, 0]}>
    <mesh rotation={[-Math.PI / 2, 0, 0]} receiveShadow={receiveShadow}><circleGeometry args={[radius, 96]} /><meshStandardMaterial color={color} roughness={0.55} metalness={0.35} /></mesh>
    <Grid position={[0, 0.012, 0]} args={[radius * 2, radius * 2]} cellSize={0.5} cellThickness={0.55} cellColor="#26272c" sectionSize={2.5} sectionThickness={0.9} sectionColor="#3e4047" fadeDistance={radius * 0.98} fadeStrength={2} fadeFrom={0} />
    <mesh rotation={[Math.PI / 2, 0, 0]} position={[0, 0.01, 0]} raycast={() => null}><torusGeometry args={[radius, 0.018, 6, 200]} /><meshBasicMaterial color={rim} transparent opacity={0.4} /></mesh>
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

