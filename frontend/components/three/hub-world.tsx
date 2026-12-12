"use client";
import { T } from "@/components/shared/t";
import { useLocale } from "@/components/shared/locale-provider";
import { useEffect, useMemo, useRef, useState } from "react";
import { Canvas, useFrame } from "@react-three/fiber";
import { AdditiveBlending, CanvasTexture, DoubleSide, SRGBColorSpace, type Group, type Mesh, type MeshBasicMaterial, type MeshStandardMaterial } from "three";
import { CameraControls, Grid, Sparkles } from "@react-three/drei";
import { DeepSpace, DragTracker, Html, SceneFX } from "./scene-kit";
import { BAND_LIFT, BAND_TILT, bandBase, CAMERA_DISTANCE, CAMERA_HEIGHT, carouselTarget, FRONT_ANGLE, landmarkFor, landmarks, onBand, WORLD_RADIUS, type Landmark } from "@/lib/three/world";
import { LandmarkModel } from "./landmark-model";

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
    <fog attach="fog" args={["#070a16", 30, 75]} />
    <SkyTurn spin={spin}>
      <DeepSpace reducedMotion={reducedMotion} />
      <SkyExtras reducedMotion={reducedMotion} />
    </SkyTurn>
    <ambientLight intensity={0.35} />
    <directionalLight position={[10, 18, 8]} intensity={1.1} castShadow />
    <pointLight position={[0, 6, 0]} intensity={14} color="#f0c48a" distance={26} />
    {!reducedMotion && <Sparkles count={24} scale={[WORLD_RADIUS * 2.4, 6, WORLD_RADIUS * 2.4]} size={1.4} speed={0.2} opacity={0.5} color="#9fc4ff" />}
    <Island reducedMotion={reducedMotion} />
    <SpinDriver spin={spin} drag={drag} aim={bandBase(Math.max(0, list.findIndex(l => l.route === active.route)), list.length)} reducedMotion={reducedMotion} />
    {list.map((l, i) => <LandmarkSpot key={l.route} landmark={l} base={bandBase(i, list.length)} spin={spin} active={l.route === active.route} current={l.route === currentRoute}
      onSelect={() => { if (!drag.dragged()) onSelect(l.route); }} />)}
    <CameraRig />
    <SceneFX />
  </Canvas>;
}

function Island({ reducedMotion }: { reducedMotion: boolean }) {
  return <group>
    <mesh position={[0, -0.6, 0]} receiveShadow><cylinderGeometry args={[WORLD_RADIUS + 3, WORLD_RADIUS + 1.5, 1.2, 64]} /><meshStandardMaterial color="#141a26" roughness={0.9} /></mesh>
    <mesh position={[0, -2.4, 0]}><coneGeometry args={[WORLD_RADIUS + 1.4, 3.6, 64]} /><meshStandardMaterial color="#0c1018" roughness={1} /></mesh>
    <mesh position={[0, 0.01, 0]} rotation={[-Math.PI / 2, 0, 0]}><ringGeometry args={[WORLD_RADIUS - 0.4, WORLD_RADIUS + 0.4, 96]} /><meshBasicMaterial color="#e8a33d" transparent opacity={0.06} /></mesh>
    {/* 岛面：一张从中心往外渐隐的细网格，边上一圈发光的金边，岛就不再是一块平的黑饼。 */}
    <Grid position={[0, 0.015, 0]} args={[(WORLD_RADIUS + 3) * 2, (WORLD_RADIUS + 3) * 2]} cellSize={0.6} cellThickness={0.6} cellColor="#2a3550" sectionSize={3} sectionThickness={1} sectionColor="#6b5428" fadeDistance={WORLD_RADIUS + 2.6} fadeStrength={2.2} fadeFrom={0} />
    <mesh position={[0, 0.02, 0]} rotation={[Math.PI / 2, 0, 0]} raycast={() => null}><torusGeometry args={[WORLD_RADIUS + 2.95, 0.025, 6, 200]} /><meshBasicMaterial color="#6fa8dc" transparent opacity={0.55} toneMapped={false} /></mesh>
    <ScanRing radius={WORLD_RADIUS + 2.2} reducedMotion={reducedMotion} />
    <OrbitBand radius={WORLD_RADIUS} tilt={BAND_TILT} lift={BAND_LIFT} color="#e8a33d" speed={0.05} beads={36} opacity={0.32} reducedMotion={reducedMotion} />
    <OrbitBand radius={WORLD_RADIUS + 1.6} tilt={BAND_TILT} lift={BAND_LIFT} color="#7aa2ff" speed={0.03} beads={28} opacity={0.14} reducedMotion={reducedMotion} />
    <CoreOrb reducedMotion={reducedMotion} />
    <Html position={[0, 3.1, 0]} center distanceFactor={14} zIndexRange={[5, 0]} className="pointer-events-none select-none">
      <div className="whitespace-nowrap text-center text-lg font-semibold text-[#e8a33d] drop-shadow">🍒 litchi-head</div>
    </Html>
  </group>;
}

/** 转盘的角度：所有地标共用一个偏移量，地标的角度＝自己的基准角＋偏移。 */
class Spin {
  offset = 0;
  target = 0;
  aim(base: number) { this.target = carouselTarget(this.offset, base, FRONT_ANGLE); }
  nudge(d: number) { this.target += d; this.offset += d; }
  /** 往目标角度靠近 k（0..1，1 表示直接到位）。 */
  approach(k: number) { this.offset += (this.target - this.offset) * k; }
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

/** 首页天空里多加的几样：一颗冰蓝色行星和它的小卫星、一条小行星带、一个远处的旋涡星系、一颗慢慢划过的彗星。 */
function SkyExtras({ reducedMotion }: { reducedMotion: boolean }) {
  const moon = useRef<Group>(null);
  const comet = useRef<Group>(null);
  const belt = useMemo(() => Array.from({ length: 90 }, (_, i) => {
    const a = (i / 90) * Math.PI * 2 + Math.sin(i * 12.9898) * 0.05;
    const r = 78 + Math.sin(i * 78.233) * 4;
    return { p: [Math.cos(a) * r, 18 + Math.sin(i * 3.7) * 2.5, Math.sin(a) * r] as [number, number, number], s: 0.25 + ((i * 37) % 10) / 14 };
  }), []);
  const galaxy = useMemo(() => spiralTexture(), []);
  useEffect(() => () => galaxy.dispose(), [galaxy]);
  useFrame(({ clock }) => {
    if (reducedMotion) return;
    const t = clock.elapsedTime;
    if (moon.current) moon.current.rotation.y = t * 0.25;
    if (comet.current) {
      const u = (t * 0.02) % 1; // 约 50 秒划过一次
      comet.current.position.set(-110 + u * 220, 55 - u * 20, -95);
    }
  });
  return <group raycast={() => null}>
    <group position={[78, 30, -60]}>
      <mesh raycast={() => null}><sphereGeometry args={[5, 32, 32]} /><meshStandardMaterial color="#7fb4ff" emissive="#1d3c7a" emissiveIntensity={0.7} roughness={0.6} fog={false} /></mesh>
      <group ref={moon}><mesh position={[9, 1, 0]} raycast={() => null}><sphereGeometry args={[1.1, 16, 16]} /><meshStandardMaterial color="#cfd6e6" emissive="#3a4152" emissiveIntensity={0.5} fog={false} /></mesh></group>
    </group>
    {belt.map((b, i) => <mesh key={i} position={b.p} raycast={() => null}><dodecahedronGeometry args={[b.s, 0]} /><meshStandardMaterial color="#8a7f73" emissive="#2b241d" roughness={1} fog={false} /></mesh>)}
    <sprite position={[20, 70, -120]} scale={[60, 60, 1]} raycast={() => null}><spriteMaterial map={galaxy} transparent opacity={0.55} blending={AdditiveBlending} depthWrite={false} fog={false} /></sprite>
    {!reducedMotion && <group ref={comet}>
      <mesh raycast={() => null}><sphereGeometry args={[0.6, 12, 12]} /><meshBasicMaterial color="#ffffff" toneMapped={false} fog={false} /></mesh>
      <mesh position={[-6, 0.55, 0]} rotation={[0, 0, Math.PI / 2 + 0.09]} raycast={() => null}><coneGeometry args={[0.55, 12, 12, 1, true]} /><meshBasicMaterial color="#9fd0ff" transparent opacity={0.25} blending={AdditiveBlending} depthWrite={false} toneMapped={false} fog={false} /></mesh>
    </group>}
  </group>;
}

/** 旋涡星系贴图：几条从中心甩出去的亮点旋臂。 */
function spiralTexture(): CanvasTexture {
  const c = document.createElement("canvas");
  c.width = c.height = 256;
  const g = c.getContext("2d")!;
  const core = g.createRadialGradient(128, 128, 0, 128, 128, 60);
  core.addColorStop(0, "rgba(255,240,220,0.9)"); core.addColorStop(1, "rgba(160,120,255,0)");
  g.fillStyle = core; g.fillRect(0, 0, 256, 256);
  for (let arm = 0; arm < 3; arm++) {
    for (let i = 0; i < 260; i++) {
      const r = 6 + i * 0.42;
      const a = arm * (Math.PI * 2 / 3) + r * 0.055 + Math.sin(i * 91.7) * 0.18;
      g.fillStyle = `rgba(${190 + (i % 60)},${170 + (i % 40)},255,${0.55 - i / 600})`;
      g.beginPath(); g.arc(128 + Math.cos(a) * r, 128 + Math.sin(a) * r, 1.2 + (i % 3) * 0.4, 0, Math.PI * 2); g.fill();
    }
  }
  const t = new CanvasTexture(c);
  t.colorSpace = SRGBColorSpace;
  return t;
}

/** 每帧把转盘往目标角度推一点；拖动时直接跟手。 */
function SpinDriver({ spin, drag, aim, reducedMotion }: { spin: Spin; drag: DragTracker; aim: number; reducedMotion: boolean }) {
  useEffect(() => { spin.aim(aim); if (reducedMotion) spin.approach(1); }, [spin, aim, reducedMotion]);
  useFrame((_, dt) => {
    const d = drag.take();
    if (d !== 0) spin.nudge(-d * 0.006);
    if (drag.down) return;
    const k = reducedMotion ? 1 : 1 - Math.exp(-dt * 3.2);
    spin.approach(k);
  });
  return null;
}

function LandmarkSpot({ landmark, base, spin, active, current, onSelect }: { landmark: Landmark; base: number; spin: Spin; active: boolean; current: boolean; onSelect: () => void }) {
  const { t: tr } = useLocale();
  const [hovered, setHovered] = useState(false);
  const group = useRef<Group>(null);
  const pillar = useRef<Mesh>(null);
  // 地标沿光带移动：位置、朝向（正面朝岛外）和下面那根光柱的高度每帧跟着转盘走
  useFrame(() => {
    const g = group.current;
    if (!g) return;
    const [x, y, z] = onBand(base + spin.offset);
    g.position.set(x, y, z);
    g.rotation.y = Math.atan2(x, z);
    if (pillar.current) { pillar.current.scale.y = Math.max(0.01, y); pillar.current.position.y = -y / 2; }
  });
  useEffect(() => {
    if (!hovered) return;
    document.body.style.cursor = "pointer";
    return () => { document.body.style.cursor = ""; };
  }, [hovered]);
  const showName = hovered || active;
  return <group ref={group} position={landmark.position}>
    <mesh position={[0, 0.05, 0]} rotation={[-Math.PI / 2, 0, 0]}><circleGeometry args={[1.5, 40]} /><meshStandardMaterial color={active ? landmark.color : "#5b6b86"} transparent opacity={active ? 0.16 : 0.1} side={DoubleSide} /></mesh>
    <mesh ref={pillar} position={[0, -landmark.position[1] / 2, 0]} scale={[1, Math.max(0.01, landmark.position[1]), 1]} raycast={() => null}><cylinderGeometry args={[0.5, 1.2, 1, 24, 1, true]} /><meshBasicMaterial color={active ? landmark.color : "#5b6b86"} transparent opacity={active ? 0.07 : 0.02} depthWrite={false} side={DoubleSide} /></mesh>
    <group
      onClick={e => { e.stopPropagation(); onSelect(); }}
      onPointerOver={e => { e.stopPropagation(); setHovered(true); }}
      onPointerOut={() => setHovered(false)}
    >
      <LandmarkModel shape={landmark.shape} color={landmark.color} active={active} hovered={hovered} />
      <mesh visible={false} position={[0, 1.3, 0]}><boxGeometry args={[2.4, 3, 2.4]} /></mesh>
      <NameRing label={landmark.label} color={landmark.color} bright={showName} />
    </group>
    <Html position={[0, -0.3, 2.3]} center distanceFactor={12} zIndexRange={[5, 0]}>
      <button
        onClick={onSelect}
        onMouseEnter={() => setHovered(true)}
        onMouseLeave={() => setHovered(false)}
        aria-current={current ? "page" : undefined}
        aria-label={tr(landmark.label)}
        className={`whitespace-nowrap rounded-full border px-3 py-1 text-center text-sm backdrop-blur transition duration-300 ${showName ? "opacity-100" : "pointer-events-none opacity-0"} ${active ? "border-white/70 bg-white/20 text-white" : "border-white/20 bg-black/50 text-white/90"}`}
      >
        <span className="text-[11px] text-white/75"><T s={landmark.hint} /></span>
      </button>
    </Html>
  </group>;
}

/** 把名字画成一条发光的文字带（重复两遍，绕一圈），贴到一圈没有顶和底的圆筒上。 */
function nameBandTexture(label: string, color: string): CanvasTexture {
  // 贴图的宽高比要和圆筒展开后的宽高比一致（周长 ≈ 10.05 : 高 RING_H），否则字会被横向拉扁
  const c = document.createElement("canvas");
  c.width = 2048; c.height = Math.round(2048 * RING_H / (2 * Math.PI * RING_RADIUS));
  const g = c.getContext("2d")!;
  g.clearRect(0, 0, c.width, c.height);
  const font = (px: number) => `600 ${px}px -apple-system, 'PingFang SC', 'Microsoft YaHei', 'Noto Sans SC', sans-serif`;
  let size = Math.round(c.height * 0.62);
  g.font = font(size);
  // 英文名字长：一段名字最多占半圈的 85%，放不下就把字缩小
  const room = c.width / 2 * 0.85;
  const w = g.measureText(label).width;
  if (w > room) { size = Math.floor(size * room / w); g.font = font(size); }
  const mid = c.height / 2 + 2;
  g.textAlign = "center";
  g.textBaseline = "middle";
  g.shadowColor = color;
  g.shadowBlur = 8;
  g.fillStyle = "#ffffff";
  for (const x of [c.width / 4, c.width * 3 / 4]) g.fillText(label, x, mid);
  g.shadowBlur = 0;
  g.fillStyle = color;
  for (const x of [0, c.width / 2, c.width]) { g.beginPath(); g.arc(x, mid, 9, 0, Math.PI * 2); g.fill(); } // 两段名字之间的光点
  const t = new CanvasTexture(c);
  t.colorSpace = SRGBColorSpace;
  t.anisotropy = 8;
  return t;
}

const RING_RADIUS = 1.6;
const RING_H = 0.56;
const RING_Y = 0.38;
/**
 * 名字光环带：贴在模块底座上，不转动。文字中心（带子上 π/2 处）朝岛的外侧，
 * 也就是镜头看这个地标时所在的方向；选中或鼠标停留时更亮。
 */
function NameRing({ label: raw, color, bright }: { label: string; color: string; bright: boolean }) {
  const { t } = useLocale();
  const label = t(raw); // 名字是画在贴图上的，要先翻译再画
  const tex = useMemo(() => nameBandTexture(label, color), [label, color]);
  useEffect(() => () => tex.dispose(), [tex]);
  // 外层地标已经转成正面朝岛外（本地 +z），文字中心朝 +z 即可
  const rim = RING_H / 2 + 0.04;
  return <group position={[0, RING_Y, 0]}>
    <mesh rotation={[0, -Math.PI / 2, 0]}>
      <cylinderGeometry args={[RING_RADIUS, RING_RADIUS, RING_H, 96, 1, true]} />
      <meshBasicMaterial map={tex} transparent opacity={bright ? 0.95 : 0.38} depthWrite={false} toneMapped={false} />
    </mesh>
    <mesh rotation={[Math.PI / 2, 0, 0]} position={[0, -rim, 0]}><torusGeometry args={[RING_RADIUS, 0.014, 6, 96]} /><meshBasicMaterial color={color} transparent opacity={bright ? 0.7 : 0.18} toneMapped={false} /></mesh>
    <mesh rotation={[Math.PI / 2, 0, 0]} position={[0, rim, 0]}><torusGeometry args={[RING_RADIUS, 0.014, 6, 96]} /><meshBasicMaterial color={color} transparent opacity={bright ? 0.7 : 0.18} toneMapped={false} /></mesh>
  </group>;
}

/** 镜头固定在正前方看光带最低点：不能左右绕圈（左右拖动交给转盘），可以上下俯仰和缩放。 */
function CameraRig() {
  const ref = useRef<CameraControls>(null);
  useEffect(() => {
    const [tx, ty, tz] = onBand(FRONT_ANGLE);
    void ref.current?.setLookAt(tx, ty + CAMERA_HEIGHT - 0.4, tz + CAMERA_DISTANCE, tx, ty + 1.2, tz, false);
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
        <planeGeometry args={[major ? 0.5 : 0.22, 0.025]} /><meshBasicMaterial color="#8ab4e8" transparent opacity={major ? 0.5 : 0.22} depthWrite={false} />
      </mesh>;
    })}
  </group>;
}

/** 三条带子：各自倾斜，带子上的光珠沿着带子流动，速度和方向不同。 */
const BANDS: { radius: number; tilt: [number, number, number]; speed: number; color: string }[] = [
  { radius: 1.55, tilt: [Math.PI / 2.4, 0, 0], speed: 0.9, color: "#e8a33d" },
  { radius: 1.8, tilt: [Math.PI / 2, 0.6, 0.3], speed: -0.6, color: "#7aa2ff" },
  { radius: 2.05, tilt: [Math.PI / 1.7, -0.5, 0], speed: 0.45, color: "#4fd1c5" },
];

/** 岛中央的核心球：外层线框慢慢转，内核呼吸般放大缩小，周围三条带子在滚动。 */
function CoreOrb({ reducedMotion }: { reducedMotion: boolean }) {
  const shell = useRef<Group>(null);
  const core = useRef<Mesh>(null);
  const halo = useRef<Mesh>(null);
  const beads = useRef<(Group | null)[]>([]);
  useFrame(({ clock }, dt) => {
    if (reducedMotion) return;
    const t = clock.elapsedTime;
    const breathe = 1 + Math.sin(t * 1.6) * 0.14;
    if (shell.current) { shell.current.rotation.y += dt * 0.5; shell.current.rotation.x += dt * 0.18; shell.current.scale.setScalar(1 + Math.sin(t * 1.6 + 0.6) * 0.08); }
    if (core.current) { core.current.scale.setScalar(breathe); (core.current.material as MeshStandardMaterial).emissiveIntensity = 0.55 + Math.sin(t * 1.6) * 0.2; }
    if (halo.current) { halo.current.scale.setScalar(1.15 + Math.sin(t * 1.6) * 0.2); (halo.current.material as MeshBasicMaterial).opacity = 0.05 + (Math.sin(t * 1.6) + 1) * 0.025; }
    beads.current.forEach((b, i) => { if (b) b.rotation.z += dt * BANDS[i].speed; });
  });
  return <group position={[0, 1.4, 0]}>
    <mesh ref={halo}><sphereGeometry args={[1.05, 32, 32]} /><meshBasicMaterial color="#e8a33d" transparent opacity={0.08} depthWrite={false} /></mesh>
    <mesh ref={core}><sphereGeometry args={[0.62, 48, 48]} /><meshStandardMaterial color="#ffcf7a" emissive="#e8a33d" emissiveIntensity={1} roughness={0.3} /></mesh>
    <group ref={shell}><mesh><icosahedronGeometry args={[1.05, 1]} /><meshStandardMaterial color="#c9a46a" emissive="#e8a33d" emissiveIntensity={0.25} wireframe transparent opacity={0.6} /></mesh></group>
    {BANDS.map((band, i) => <group key={i} rotation={band.tilt}>
      <mesh><torusGeometry args={[band.radius, 0.018, 8, 128]} /><meshBasicMaterial color={band.color} transparent opacity={0.45} /></mesh>
      <group ref={el => { beads.current[i] = el; }}>
        {Array.from({ length: 14 }, (_, k) => {
          const a = (k / 14) * Math.PI * 2;
          const size = k % 7 === 0 ? 0.075 : 0.04; // 每条带子上有两颗大一点的"领头"光珠
          return <mesh key={k} position={[Math.cos(a) * band.radius, Math.sin(a) * band.radius, 0]}><sphereGeometry args={[size, 10, 10]} /><meshBasicMaterial color={band.color} /></mesh>;
        })}
      </group>
    </group>)}
  </group>;
}

/** 围着中心、穿过各个地标的倾斜光带：一圈细环 + 沿着环流动的光珠。只是装饰，不接收点击。 */
function OrbitBand({ radius, tilt, lift, color, speed, beads, opacity, reducedMotion }: { radius: number; tilt: [number, number, number]; lift: number; color: string; speed: number; beads: number; opacity: number; reducedMotion: boolean }) {
  const flow = useRef<Group>(null);
  useFrame((_, dt) => { if (flow.current && !reducedMotion) flow.current.rotation.z += dt * speed; });
  return <group position={[0, lift, 0]} rotation={tilt} raycast={() => null}>
    <group rotation={[Math.PI / 2, 0, 0]}>
      <mesh raycast={() => null}><torusGeometry args={[radius, 0.03, 8, 200]} /><meshBasicMaterial color={color} transparent opacity={opacity} toneMapped={false} /></mesh>
      <mesh raycast={() => null}><torusGeometry args={[radius, 0.16, 8, 200]} /><meshBasicMaterial color={color} transparent opacity={opacity * 0.15} depthWrite={false} toneMapped={false} /></mesh>
      <group ref={flow}>
        {Array.from({ length: beads }, (_, k) => {
          const a = (k / beads) * Math.PI * 2;
          return <mesh key={k} position={[Math.cos(a) * radius, Math.sin(a) * radius, 0]} raycast={() => null}><sphereGeometry args={[k % 6 === 0 ? 0.09 : 0.045, 8, 8]} /><meshBasicMaterial color={color} toneMapped={false} /></mesh>;
        })}
      </group>
    </group>
  </group>;
}

