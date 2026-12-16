"use client";
import { T } from "@/components/shared/t";
import { useLocale } from "@/components/shared/locale-provider";
import { memo, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Canvas, useFrame } from "@react-three/fiber";
import { BufferAttribute, BufferGeometry, DoubleSide, EdgesGeometry, IcosahedronGeometry, type Group, type Mesh } from "three";
import { CameraControls, Line } from "@react-three/drei";
import { DeepSpace, DragTracker, Html, SceneFX } from "./scene-kit";
import { BAND_LIFT, BAND_TILT, bandBase, CAMERA_DISTANCE, CAMERA_HEIGHT, carouselTarget, FRONT_ANGLE, landmarkFor, landmarks, onBand, WORLD_RADIUS, type Landmark } from "@/lib/three/world";
import { HOLO_IDLE, LandmarkModel } from "./landmark-model";
import { Plexus } from "./plexus";

/**
 * 全站背后的 3D 世界：一座漂浮的岛，每个页面是岛上的一个地标。
 * 点地标（或用箭头）只是把镜头转过去看，不加载页面；按"进入"才真正打开，这样来回挑选不会卡。
 */
export function HubWorld({ focusRoute, currentRoute, onSelect, reducedMotion }: { focusRoute: string; currentRoute: string; onSelect: (route: string) => void; reducedMotion: boolean }) {
  const list = useMemo(() => landmarks(), []);
  const active = list.find(l => l.route === focusRoute) ?? landmarkFor(focusRoute, list);
  // 光带和镜头不动，地标沿光带转：左右拖动拨转，松手停在离正前方最近的地标上
  const [drag] = useState(() => new DragTracker());
  const [spin] = useState(() => new Spin());
  // 给地标一个不变的点击函数：切换时只有状态真的变了的两个地标重新渲染，其余不动
  const latest = useRef(onSelect);
  useEffect(() => { latest.current = onSelect; }, [onSelect]);
  const pick = useCallback((route: string) => { if (!drag.dragged()) latest.current(route); }, [drag]);
  const turn = useCallback(() => spin.offset, [spin]);
  const settle = () => {
    const i = spin.nearest(list.length);
    if (list[i].route !== active.route) onSelect(list[i].route);
    else spin.aim(bandBase(i, list.length));
  };
  return <Canvas shadows dpr={[1, 1.5]} camera={{ position: [0, 14, 22], fov: 45 }} gl={{ antialias: true }}
    onPointerDown={e => drag.start(e.clientX)}
    onPointerMove={e => drag.move(e.clientX)}
    onPointerUp={() => { if (drag.down && drag.dragged()) settle(); drag.stop(); }}
    onPointerLeave={() => { if (drag.down && drag.dragged()) settle(); drag.stop(); }}>
    <fog attach="fog" args={["#050506", 36, 95]} />
    <Sky spin={spin} reducedMotion={reducedMotion} />
    {/* 背景小图案：跟着转盘转，但"凸"字区域（中心球那一竖 + 圆盘模块）按屏幕位置渐隐 */}
    <Plexus reducedMotion={reducedMotion} turn={turn} floorRadius={WORLD_RADIUS + 3} />
    <ambientLight intensity={0.35} />
    <directionalLight position={[10, 18, 8]} intensity={1.1} castShadow />
    <pointLight position={[0, 6, 0]} intensity={8} color="#ffffff" distance={26} />
    <Island reducedMotion={reducedMotion} />
    <SpinDriver spin={spin} drag={drag} aim={bandBase(Math.max(0, list.findIndex(l => l.route === active.route)), list.length)} reducedMotion={reducedMotion} />
    {list.map((l, i) => <LandmarkSpot key={l.route} landmark={l} base={bandBase(i, list.length)} spin={spin} active={l.route === active.route} current={l.route === currentRoute} onPick={pick} />)}
    <CameraRig />
    <Effects />
  </Canvas>;
}

/** memo：切换模块时岛本身没变化，不用跟着重新渲染（上面有一百多个刻度）。 */
const Island = memo(function Island({ reducedMotion }: { reducedMotion: boolean }) {
  return <group>
    {/* 岛只显示朝向镜头的前半圈（后半圈由 fadeBack 渐隐掉，只看得到背景）：薄薄的半透明边、深色半透明岛面、极坐标细网格、边上一圈细线 */}
    <mesh position={[0, -0.08, 0]}><cylinderGeometry args={[WORLD_RADIUS + 3, WORLD_RADIUS + 3, 0.12, 96, 1, true]} /><meshStandardMaterial color="#1b1c20" transparent opacity={0.5} side={DoubleSide} depthWrite={false} onBeforeCompile={fadeBack} /></mesh>
    <mesh rotation={[-Math.PI / 2, 0, 0]} raycast={() => null}><circleGeometry args={[WORLD_RADIUS + 3, 96]} /><meshStandardMaterial color="#0e0f12" roughness={0.6} metalness={0.3} transparent opacity={0.35} depthWrite={false} onBeforeCompile={fadeBack} /></mesh>
    <PolarGrid radius={WORLD_RADIUS + 3} />
    <mesh position={[0, 0.02, 0]} rotation={[Math.PI / 2, 0, 0]} raycast={() => null}><torusGeometry args={[WORLD_RADIUS + 2.95, 0.025, 6, 200]} /><meshBasicMaterial color="#ffffff" transparent opacity={0.8} toneMapped={false} onBeforeCompile={fadeBack} /></mesh>
    <ScanRing radius={WORLD_RADIUS + 2.2} reducedMotion={reducedMotion} />
    <OrbitBand radius={WORLD_RADIUS} tilt={BAND_TILT} lift={BAND_LIFT} opacity={0.6} />
    <OrbitBand radius={WORLD_RADIUS + 1.6} tilt={BAND_TILT} lift={BAND_LIFT} opacity={0.25} />
    <CoreOrb reducedMotion={reducedMotion} />
    {/* 标题在中心球正下方 */}
    <Html position={[0, 3.5, 0]} center distanceFactor={14} zIndexRange={[5, 0]} className="pointer-events-none select-none">
      <div className="whitespace-nowrap pl-[0.55em] text-center text-[22px] font-light uppercase tracking-[0.55em] text-white/85">litchi·head</div>
    </Html>
  </group>;
});

/** 转盘的角度：所有地标共用一个偏移量，地标的角度＝自己的基准角＋偏移。 */
class Spin {
  offset = 0;
  target = 0;
  aim(base: number) { this.target = carouselTarget(this.offset, base, FRONT_ANGLE); }
  private speed = 0;
  nudge(d: number) { this.target += d; this.offset += d; this.speed = 0; }
  /** 直接到位（减少动态效果时用）。 */
  snap() { this.offset = this.target; this.speed = 0; }
  /** 临界阻尼弹簧：慢慢起步、慢慢停下，不会一下子窜出去。 */
  ease(dt: number) {
    const w = 5.5, x = this.offset - this.target, c = this.speed + w * x, e = Math.exp(-w * dt);
    this.offset = this.target + (x + c * dt) * e;
    this.speed = (this.speed - w * c * dt) * e;
  }
  /** 现在离正前方最近的是第几个地标。 */
  nearest(n: number): number {
    let best = 0, gap = Infinity;
    for (let i = 0; i < n; i++) {
      const a = bandBase(i, n) + this.offset - FRONT_ANGLE;
      const g = Math.abs(Math.atan2(Math.sin(a), Math.cos(a)));
      if (g < gap) { gap = g; best = i; }
    }
    return best;
  }
}

/**
 * 星空跟着转盘一起转（转得比地标慢一些，像远处的背景），拖动挑地标时能看出整个世界在转。
 * group 的 rotation.y = φ 相当于光带角度减 φ，所以取负的偏移量，方向才和地标一致。
 */
function SkyTurn({ spin, children }: { spin: Spin; children: React.ReactNode }) {
  const group = useRef<Group>(null);
  useFrame(() => { if (group.current) group.current.rotation.y = -spin.offset * 0.45; });
  return <group ref={group}>{children}</group>;
}

const Sky = memo(function Sky({ spin, reducedMotion }: { spin: Spin; reducedMotion: boolean }) {
  return <SkyTurn spin={spin}><DeepSpace reducedMotion={reducedMotion} /></SkyTurn>;
});
/** 后期效果和环境光跟选中哪个模块无关，切换时不重新渲染。 */
const Effects = memo(SceneFX);

/** 每帧把转盘往目标角度推一点；拖动时直接跟手。 */
function SpinDriver({ spin, drag, aim, reducedMotion }: { spin: Spin; drag: DragTracker; aim: number; reducedMotion: boolean }) {
  useEffect(() => { spin.aim(aim); if (reducedMotion) spin.snap(); }, [spin, aim, reducedMotion]);
  useFrame((_, dt) => {
    const d = drag.take();
    if (d !== 0) spin.nudge(-d * 0.006);
    if (drag.down) return;
    if (reducedMotion) spin.snap();
    else spin.ease(Math.min(dt, 1 / 30)); // 偶尔有一帧慢了也不跳一大步
  });
  return null;
}

const LandmarkSpot = memo(function LandmarkSpot({ landmark, base, spin, active, current, onPick }: { landmark: Landmark; base: number; spin: Spin; active: boolean; current: boolean; onPick: (route: string) => void }) {
  const onSelect = () => onPick(landmark.route);
  const { t: tr } = useLocale();
  const [hovered, setHovered] = useState(false);
  const group = useRef<Group>(null);
  const pillar = useRef<Mesh>(null);
  const nearRef = useRef(true);
  const [near, setNear] = useState(true);
  // 地标沿光带移动：位置、朝向（正面朝岛外）和下面那根光柱的高度每帧跟着转盘走
  useFrame(() => {
    const g = group.current;
    if (!g) return;
    const [x, y, z] = onBand(base + spin.offset);
    g.position.set(x, y, z);
    g.rotation.y = Math.atan2(x, z);
    if (pillar.current) { pillar.current.scale.y = Math.max(0.01, y); pillar.current.position.y = -y / 2; }
    // 半隐身：转到侧面时缩小消失，后半圈完全隐藏，只有朝向镜头的前半圈看得到
    const facing = Math.cos(base + spin.offset - FRONT_ANGLE);
    const k = Math.min(1, Math.max(0, (facing - 0.02) / 0.3));
    const shown = k * k * (3 - 2 * k);
    g.scale.setScalar(Math.max(0.001, shown));
    g.visible = shown > 0.01;
    const front = facing > 0.2;
    if (front !== nearRef.current) { nearRef.current = front; setNear(front); }
  });
  useEffect(() => {
    if (!hovered) return;
    document.body.style.cursor = "pointer";
    return () => { document.body.style.cursor = ""; };
  }, [hovered]);
  const showName = hovered || active;
  return <group ref={group} position={landmark.position}>
    <mesh position={[0, 0.05, 0]} rotation={[-Math.PI / 2, 0, 0]} raycast={() => null}><ringGeometry args={[1.42, 1.46, 96]} /><meshBasicMaterial color={active ? "#ffffff" : HOLO_IDLE} transparent opacity={active ? 0.95 : 0.45} side={DoubleSide} depthWrite={false} toneMapped={false} /></mesh>
    <mesh ref={pillar} position={[0, -landmark.position[1] / 2, 0]} scale={[1, Math.max(0.01, landmark.position[1]), 1]} raycast={() => null}><cylinderGeometry args={[0.008, 0.008, 1, 4, 1, true]} /><meshBasicMaterial color={active ? "#ffffff" : HOLO_IDLE} transparent opacity={active ? 0.8 : 0.4} depthWrite={false} toneMapped={false} /></mesh>
    <group
      onClick={e => { e.stopPropagation(); onSelect(); }}
      onPointerOver={e => { e.stopPropagation(); setHovered(true); }}
      onPointerOut={() => setHovered(false)}
    >
      <LandmarkModel shape={landmark.shape} color={landmark.color} active={active} hovered={hovered} />
      <mesh visible={false} position={[0, 1.3, 0]}><boxGeometry args={[2.4, 3, 2.4]} /></mesh>
    </group>
    {/* 名字是一行细的 HUD 字：平时淡淡的，选中或鼠标停留时变亮并显示一句说明；转到后面去的地标不显示名字 */}
    <Html position={[0, -0.15, 1.9]} center distanceFactor={12} zIndexRange={[5, 0]}>
      <button
        onClick={onSelect}
        onMouseEnter={() => setHovered(true)}
        onMouseLeave={() => setHovered(false)}
        aria-current={current ? "page" : undefined}
        aria-label={tr(landmark.label)}
        className={`flex flex-col items-center gap-1 whitespace-nowrap text-center transition duration-500 ${near ? "opacity-100" : "pointer-events-none opacity-0"}`}
      >
        <span className="h-px w-6" style={{ background: showName ? "#ffffff" : "rgba(201,204,210,0.45)" }} />
        <span className={`text-[12px] font-medium uppercase tracking-[0.28em] ${showName ? "text-white" : "text-white/45"}`}><T s={landmark.label} /></span>
        <span className={`text-[10px] tracking-wide text-white/55 transition-opacity duration-500 ${showName ? "opacity-100" : "opacity-0"}`}><T s={landmark.hint} /></span>
      </button>
    </Html>
  </group>;
});

/** 镜头固定在正前方看光带最低点：不能左右绕圈（左右拖动交给转盘），可以上下俯仰和缩放。 */
function CameraRig() {
  const ref = useRef<CameraControls>(null);
  useEffect(() => {
    const [tx, ty, tz] = onBand(FRONT_ANGLE);
    void ref.current?.setLookAt(tx, ty + CAMERA_HEIGHT + 0.6, tz + CAMERA_DISTANCE + 3, tx, ty + 2.4, tz - 1.5, false);
  }, []);
  return <CameraControls ref={ref} minDistance={5} maxDistance={40} maxPolarAngle={Math.PI / 2.1}
    minAzimuthAngle={0} maxAzimuthAngle={0} truckSpeed={0} />;
}

/** 科幻感的细节：贴地的一圈虚线刻度环，缓慢转动，像雷达扫描。很淡，不发光。 */
function ScanRing({ radius, reducedMotion }: { radius: number; reducedMotion: boolean }) {
  const ring = useRef<Group>(null);
  useFrame((_, dt) => { if (ring.current && !reducedMotion) ring.current.rotation.y -= dt * 0.03; });
  const ticks = 120;
  return <group ref={ring} position={[0, 0.03, 0]} raycast={() => null}>
    {Array.from({ length: ticks }, (_, i) => {
      const a = (i / ticks) * Math.PI * 2;
      const major = i % 10 === 0;
      return <mesh key={i} position={[Math.cos(a) * radius, 0, Math.sin(a) * radius]} rotation={[-Math.PI / 2, 0, -a]} raycast={() => null}>
        <planeGeometry args={[major ? 0.5 : 0.22, 0.025]} /><meshBasicMaterial color="#ffffff" transparent opacity={major ? 0.75 : 0.38} depthWrite={false} toneMapped={false} onBeforeCompile={fadeBack} />
      </mesh>;
    })}
  </group>;
}

/** 一个多面体的所有棱，转成 drei Line 需要的线段点列（每两个点一段），用来画能控制粗细的线框。 */
function edgeSegments(radius: number, detail: number): [number, number, number][] {
  const geo = new EdgesGeometry(new IcosahedronGeometry(radius, detail), 1);
  const pos = geo.getAttribute("position");
  const out: [number, number, number][] = [];
  for (let i = 0; i < pos.count; i++) out.push([pos.getX(i), pos.getY(i), pos.getZ(i)]);
  geo.dispose();
  return out;
}

/**
 * 中央的核心：一颗明亮的白色水晶内核（带切面，微微自发光，会呼吸），外面两层细线框反向转，
 * 三道细环带着标记点绕行，同时在横、竖两个方向轮流拉长压扁（正圆和椭圆之间变化），
 * 还有一道水平扫描环沿球面上下移动。黑白，一直在动。
 */
const GIMBALS: { radius: number; tilt: [number, number, number]; speed: number; pulse: number; phase: number }[] = [
  { radius: 1.6, tilt: [Math.PI / 2.4, 0, 0], speed: 0.7, pulse: 0.9, phase: 0 },
  { radius: 1.85, tilt: [Math.PI / 1.8, 0.5, 0.2], speed: -0.5, pulse: 0.7, phase: 2.1 },
  { radius: 2.1, tilt: [Math.PI / 2.1, -0.7, 0.4], speed: 0.35, pulse: 0.55, phase: 4.2 },
];
function CoreOrb({ reducedMotion }: { reducedMotion: boolean }) {
  const core = useRef<Mesh>(null);
  const inner = useRef<Group>(null);
  const outer = useRef<Group>(null);
  const scan = useRef<Mesh>(null);
  const spins = useRef<(Group | null)[]>([]);
  const shapes = useRef<(Group | null)[]>([]);
  const innerEdges = useMemo(() => edgeSegments(0.8, 0), []);
  const outerEdges = useMemo(() => edgeSegments(1.25, 1), []);
  useFrame(({ clock }, dt) => {
    if (reducedMotion) return;
    const t = clock.elapsedTime;
    if (core.current) { core.current.scale.setScalar(0.75 + Math.sin(t * 2.6) * 0.4); core.current.rotation.y += dt * 0.5; core.current.rotation.x += dt * 0.2; }
    if (inner.current) { inner.current.rotation.y += dt * 0.45; inner.current.rotation.x += dt * 0.2; }
    if (outer.current) { outer.current.rotation.y -= dt * 0.25; outer.current.rotation.z += dt * 0.1; outer.current.scale.setScalar(1 + Math.sin(t * 1.4 + 1.2) * 0.06); }
    if (scan.current) {
      const y = Math.sin(t * 0.9) * 1.05;
      scan.current.position.y = y;
      scan.current.scale.setScalar(Math.sqrt(Math.max(0.02, 1 - (y / 1.25) ** 2)) * 1.25);
    }
    GIMBALS.forEach((g, i) => {
      const spin = spins.current[i], shape = shapes.current[i];
      if (spin) spin.rotation.z += dt * g.speed;
      // 环在横、竖两个方向轮流拉长压扁：正圆 ↔ 椭圆
      if (shape) { const k = Math.sin(t * g.pulse + g.phase); shape.scale.set(1 + k * 0.28, 1 - k * 0.22, 1); }
    });
  });
  return <group position={[0, 6, 0]} scale={1.35}>
    <mesh ref={core}><icosahedronGeometry args={[0.42, 0]} /><meshStandardMaterial color="#ffffff" emissive="#ffffff" emissiveIntensity={0.85} roughness={0.3} metalness={0} flatShading toneMapped={false} /></mesh>
    <group ref={inner}><Line points={innerEdges} segments lineWidth={1.1} color="#ffffff" transparent opacity={0.95} toneMapped={false} /></group>
    <group ref={outer}><Line points={outerEdges} segments lineWidth={0.8} color="#ffffff" transparent opacity={0.55} toneMapped={false} /></group>
    <mesh ref={scan} rotation={[Math.PI / 2, 0, 0]}><torusGeometry args={[1, 0.008, 6, 128]} /><meshBasicMaterial color="#ffffff" transparent opacity={0.95} depthWrite={false} toneMapped={false} /></mesh>
    {GIMBALS.map((g, i) => <group key={i} rotation={g.tilt}><group ref={el => { shapes.current[i] = el; }}><group ref={el => { spins.current[i] = el; }}>
      <mesh><torusGeometry args={[g.radius, 0.009, 6, 180]} /><meshBasicMaterial color="#ffffff" transparent opacity={0.85} depthWrite={false} toneMapped={false} /></mesh>
      <mesh position={[g.radius, 0, 0]}><sphereGeometry args={[0.07, 16, 16]} /><meshBasicMaterial color="#ffffff" /></mesh>
      <mesh position={[-g.radius, 0, 0]}><sphereGeometry args={[0.04, 10, 10]} /><meshBasicMaterial color="#ffffff" transparent opacity={0.7} /></mesh>
    </group></group></group>)}
  </group>;
}

/** 围着中心、穿过各个地标的倾斜轨道：一根很细的线。只是装饰，不接收点击。 */
function OrbitBand({ radius, tilt, lift, opacity }: { radius: number; tilt: [number, number, number]; lift: number; opacity: number }) {
  return <group position={[0, lift, 0]} rotation={tilt} raycast={() => null}>
    <mesh rotation={[Math.PI / 2, 0, 0]} raycast={() => null}><torusGeometry args={[radius, 0.012, 6, 256]} /><meshBasicMaterial color="#ffffff" transparent opacity={opacity} depthWrite={false} toneMapped={false} onBeforeCompile={fadeBack} /></mesh>
  </group>;
}

/**
 * 半隐身的渐隐：给材质的着色器补一句，按世界坐标 z（朝镜头为正）把透明度慢慢降到 0——
 * 后半圈完全看不见，靠近分界线的地方逐渐虚化，不是一刀切开的直线。
 */
function fadeBack(shader: { vertexShader: string; fragmentShader: string }) {
  shader.vertexShader = "varying float vFadeZ;\n" + shader.vertexShader.replace("#include <project_vertex>", "#include <project_vertex>\n  vFadeZ = (modelMatrix * vec4(transformed, 1.0)).z;");
  shader.fragmentShader = "varying float vFadeZ;\n" + shader.fragmentShader.replace("#include <fog_fragment>", "#include <fog_fragment>\n  gl_FragColor.a *= smoothstep(-1.0, 6.0, vFadeZ);");
}

/** 岛面上的极坐标网格：几圈同心圆 + 一圈放射线，细而淡；同样只显示前半圈（往后渐隐）。 */
function PolarGrid({ radius }: { radius: number }) {
  const geo = useMemo(() => {
    const pts: number[] = [];
    const seg = 128;
    for (let r = 2.4; r < radius; r += 2.4) {
      for (let k = 0; k < seg; k++) {
        const a0 = (k / seg) * Math.PI * 2, a1 = ((k + 1) / seg) * Math.PI * 2;
        pts.push(Math.cos(a0) * r, 0, Math.sin(a0) * r, Math.cos(a1) * r, 0, Math.sin(a1) * r);
      }
    }
    for (let k = 0; k < 36; k++) {
      const a = (k / 36) * Math.PI * 2;
      pts.push(Math.cos(a) * 1.2, 0, Math.sin(a) * 1.2, Math.cos(a) * radius, 0, Math.sin(a) * radius);
    }
    const g = new BufferGeometry();
    g.setAttribute("position", new BufferAttribute(new Float32Array(pts), 3));
    return g;
  }, [radius]);
  useEffect(() => () => geo.dispose(), [geo]);
  return <lineSegments geometry={geo} position={[0, 0.015, 0]} raycast={() => null}>
    <lineBasicMaterial color="#6a6d76" transparent opacity={0.7} depthWrite={false} toneMapped={false} onBeforeCompile={fadeBack} />
  </lineSegments>;
}
