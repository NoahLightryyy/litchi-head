"use client";
import { T } from "@/components/shared/t";
import { useLocale } from "@/components/shared/locale-provider";
import { useEffect, useMemo, useRef, useState } from "react";
import { Canvas, useFrame } from "@react-three/fiber";
import { CanvasTexture, DoubleSide, SRGBColorSpace, type Group, type Mesh, type MeshBasicMaterial, type MeshStandardMaterial } from "three";
import { CameraControls, Grid, Sparkles } from "@react-three/drei";
import { DeepSpace, Html, SceneFX } from "./scene-kit";
import { BAND_LIFT, BAND_TILT, CAMERA_DISTANCE, CAMERA_HEIGHT, cameraFor, landmarkFor, landmarks, onBand, WORLD_RADIUS, type Landmark } from "@/lib/three/world";
import { LandmarkModel } from "./landmark-model";

/**
 * 全站背后的 3D 世界：一座漂浮的岛，每个页面是岛上的一个地标。
 * 点地标（或用箭头）只是把镜头转过去看，不加载页面；按"进入"才真正打开，这样来回挑选不会卡。
 */
export function HubWorld({ focusRoute, currentRoute, onSelect, reducedMotion }: { focusRoute: string; currentRoute: string; onSelect: (route: string) => void; reducedMotion: boolean }) {
  const list = useMemo(() => landmarks(), []);
  const active = list.find(l => l.route === focusRoute) ?? landmarkFor(focusRoute, list);
  return <Canvas shadows dpr={[1, 1.5]} camera={{ position: [0, 14, 22], fov: 45 }} gl={{ antialias: true }}>
    <fog attach="fog" args={["#070a16", 30, 75]} />
    <DeepSpace reducedMotion={reducedMotion} />
    <ambientLight intensity={0.35} />
    <directionalLight position={[10, 18, 8]} intensity={1.1} castShadow />
    <pointLight position={[0, 6, 0]} intensity={30} color="#e8a33d" distance={30} />
    {!reducedMotion && <Sparkles count={60} scale={[WORLD_RADIUS * 2.4, 6, WORLD_RADIUS * 2.4]} size={2} speed={0.3} color="#e8a33d" />}
    <Island reducedMotion={reducedMotion} />
    {list.map(l => <LandmarkSpot key={l.route} landmark={l} active={l.route === active.route} current={l.route === currentRoute} onSelect={() => onSelect(l.route)} />)}
    <CameraRig target={active} reducedMotion={reducedMotion} />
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
    <mesh position={[0, 0.02, 0]} rotation={[Math.PI / 2, 0, 0]} raycast={() => null}><torusGeometry args={[WORLD_RADIUS + 2.95, 0.06, 8, 160]} /><meshStandardMaterial color="#e8a33d" emissive="#e8a33d" emissiveIntensity={2.4} toneMapped={false} /></mesh>
    <OrbitBand radius={WORLD_RADIUS} tilt={BAND_TILT} lift={BAND_LIFT} color="#e8a33d" speed={0.05} beads={36} opacity={0.55} reducedMotion={reducedMotion} />
    <OrbitBand radius={WORLD_RADIUS + 1.6} tilt={BAND_TILT} lift={BAND_LIFT} color="#7aa2ff" speed={0.03} beads={28} opacity={0.22} reducedMotion={reducedMotion} />
    <CoreOrb reducedMotion={reducedMotion} />
    <Html position={[0, 3.1, 0]} center distanceFactor={14} zIndexRange={[5, 0]} className="pointer-events-none select-none">
      <div className="whitespace-nowrap text-center text-lg font-semibold text-[#e8a33d] drop-shadow">🍒 litchi-head</div>
    </Html>
  </group>;
}

function LandmarkSpot({ landmark, active, current, onSelect }: { landmark: Landmark; active: boolean; current: boolean; onSelect: () => void }) {
  const { t: tr } = useLocale();
  const [hovered, setHovered] = useState(false);
  useEffect(() => {
    if (!hovered) return;
    document.body.style.cursor = "pointer";
    return () => { document.body.style.cursor = ""; };
  }, [hovered]);
  const showName = hovered || active;
  return <group position={landmark.position}>
    <mesh position={[0, 0.05, 0]} rotation={[-Math.PI / 2, 0, 0]}><circleGeometry args={[1.5, 40]} /><meshStandardMaterial color={landmark.color} transparent opacity={active ? 0.45 : 0.22} side={DoubleSide} /></mesh>
    <mesh position={[0, -landmark.position[1] / 2, 0]} raycast={() => null}><cylinderGeometry args={[0.5, 1.2, landmark.position[1], 24, 1, true]} /><meshBasicMaterial color={landmark.color} transparent opacity={active ? 0.12 : 0.05} depthWrite={false} side={DoubleSide} /></mesh>
    <group
      onClick={e => { e.stopPropagation(); onSelect(); }}
      onPointerOver={e => { e.stopPropagation(); setHovered(true); }}
      onPointerOut={() => setHovered(false)}
    >
      <LandmarkModel shape={landmark.shape} color={landmark.color} active={active} hovered={hovered} />
      <mesh visible={false} position={[0, 1.3, 0]}><boxGeometry args={[2.4, 3, 2.4]} /></mesh>
      <NameRing label={landmark.label} color={landmark.color} landmark={landmark.position} bright={showName} />
    </group>
    <Html position={[Math.sin(Math.atan2(landmark.position[0], landmark.position[2])) * 2.3, -0.3, Math.cos(Math.atan2(landmark.position[0], landmark.position[2])) * 2.3]} center distanceFactor={12} zIndexRange={[5, 0]}>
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
  const c = document.createElement("canvas");
  c.width = 1024; c.height = 96;
  const g = c.getContext("2d")!;
  g.clearRect(0, 0, c.width, c.height);
  g.font = "600 54px -apple-system, 'PingFang SC', 'Microsoft YaHei', 'Noto Sans SC', sans-serif";
  g.textAlign = "center";
  g.textBaseline = "middle";
  g.shadowColor = color;
  g.shadowBlur = 18;
  g.fillStyle = "#ffffff";
  for (const x of [256, 768]) g.fillText(label, x, 50);
  g.shadowBlur = 0;
  g.fillStyle = color;
  for (const x of [0, 512, 1024]) { g.beginPath(); g.arc(x, 50, 6, 0, Math.PI * 2); g.fill(); } // 两段名字之间的光点
  const t = new CanvasTexture(c);
  t.colorSpace = SRGBColorSpace;
  t.anisotropy = 4;
  return t;
}

const RING_RADIUS = 1.6;
const RING_Y = 0.32;
/**
 * 名字光环带：贴在模块底座上，不转动。文字中心（带子上 π/2 处）朝岛的外侧，
 * 也就是镜头看这个地标时所在的方向；选中或鼠标停留时更亮。
 */
function NameRing({ label, color, landmark, bright }: { label: string; color: string; landmark: [number, number, number]; bright: boolean }) {
  const tex = useMemo(() => nameBandTexture(label, color), [label, color]);
  useEffect(() => () => tex.dispose(), [tex]);
  const outward = Math.atan2(landmark[0], landmark[2]);
  return <group position={[0, RING_Y, 0]}>
    <mesh rotation={[0, outward - Math.PI / 2, 0]}>
      <cylinderGeometry args={[RING_RADIUS, RING_RADIUS, 0.34, 96, 1, true]} />
      <meshBasicMaterial map={tex} transparent opacity={bright ? 1 : 0.7} depthWrite={false} toneMapped={false} />
    </mesh>
    <mesh rotation={[Math.PI / 2, 0, 0]} position={[0, -0.2, 0]}><torusGeometry args={[RING_RADIUS, 0.014, 6, 96]} /><meshBasicMaterial color={color} transparent opacity={bright ? 0.95 : 0.45} toneMapped={false} /></mesh>
    <mesh rotation={[Math.PI / 2, 0, 0]} position={[0, 0.2, 0]}><torusGeometry args={[RING_RADIUS, 0.014, 6, 96]} /><meshBasicMaterial color={color} transparent opacity={bright ? 0.95 : 0.45} toneMapped={false} /></mesh>
  </group>;
}

/**
 * 换地标时镜头沿着岛的圆环转过去（走最短的那一边），而不是直线穿过去。
 * 只在转的过程中接管镜头，到了以后照样可以拖动旋转、滚轮缩放。
 */
function CameraRig({ target, reducedMotion }: { target: Landmark; reducedMotion: boolean }) {
  const ref = useRef<CameraControls>(null);
  const angle = useRef<number | null>(null);
  const goal = useRef(0);
  useEffect(() => {
    const [tx, , tz] = target.position;
    const a = bandAngle(target);
    if (angle.current === null || reducedMotion) {
      angle.current = a;
      const [cx, cy, cz] = cameraFor(target.position);
      void ref.current?.setLookAt(cx, cy + target.position[1] - 0.4, cz, tx, target.position[1] + 1.2, tz, false);
    }
    // 目标角度换算到离当前角度最近的那一圈，保证走短的一边
    const cur = angle.current;
    goal.current = cur + Math.atan2(Math.sin(a - cur), Math.cos(a - cur));
  }, [target, reducedMotion]);
  useFrame((_, dt) => {
    const cur = angle.current;
    if (cur === null || !ref.current) return;
    const diff = goal.current - cur;
    if (Math.abs(diff) < 0.0005) return;
    const next = Math.abs(diff) < 0.002 ? goal.current : cur + diff * Math.min(1, dt * 3.2);
    angle.current = next;
    const [tx, ty, tz] = onBand(next);
    const len = Math.hypot(tx, tz) || 1;
    void ref.current.setLookAt(tx + (tx / len) * CAMERA_DISTANCE, ty + CAMERA_HEIGHT - 0.4, tz + (tz / len) * CAMERA_DISTANCE, tx, ty + 1.2, tz, false);
  });
  return <CameraControls ref={ref} minDistance={5} maxDistance={40} maxPolarAngle={Math.PI / 2.1} />;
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
    if (core.current) { core.current.scale.setScalar(breathe); (core.current.material as MeshStandardMaterial).emissiveIntensity = 0.9 + Math.sin(t * 1.6) * 0.5; }
    if (halo.current) { halo.current.scale.setScalar(1.15 + Math.sin(t * 1.6) * 0.2); (halo.current.material as MeshBasicMaterial).opacity = 0.12 + (Math.sin(t * 1.6) + 1) * 0.05; }
    beads.current.forEach((b, i) => { if (b) b.rotation.z += dt * BANDS[i].speed; });
  });
  return <group position={[0, 1.4, 0]}>
    <mesh ref={halo}><sphereGeometry args={[1.05, 32, 32]} /><meshBasicMaterial color="#e8a33d" transparent opacity={0.15} depthWrite={false} /></mesh>
    <mesh ref={core}><sphereGeometry args={[0.62, 48, 48]} /><meshStandardMaterial color="#ffcf7a" emissive="#e8a33d" emissiveIntensity={1} roughness={0.3} /></mesh>
    <group ref={shell}><mesh><icosahedronGeometry args={[1.05, 1]} /><meshStandardMaterial color="#e8a33d" emissive="#e8a33d" emissiveIntensity={0.7} wireframe /></mesh></group>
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

/** 地标在光带上的角度（landmarks() 按 -π/2 起均匀分布）。 */
function bandAngle(target: Landmark): number {
  const list = landmarks();
  const i = Math.max(0, list.findIndex(l => l.route === target.route));
  return (i / list.length) * Math.PI * 2 - Math.PI / 2;
}
