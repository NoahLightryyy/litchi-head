"use client";
import { useEffect, useRef, useState } from "react";
import { useFrame } from "@react-three/fiber";
import { AdditiveBlending, BufferAttribute, BufferGeometry, Group, LineBasicMaterial, LineSegments, Points, PointsMaterial, Vector3, type Camera } from "three";

/** 固定种子的伪随机数：每次打开画面都一样。 */
function seeded(seed: number): () => number {
  let x = seed;
  return () => { x = (x * 1664525 + 1013904223) % 4294967296; return x / 4294967296; };
}

const MIN_EL = -0.4, MAX_EL = 0.5; // 仰角范围：地平线往上到画面上方（"凸"字区域里的会被隐身，见 screenMask）
const MIN_R = 34, MAX_R = 70;
/**
 * 屏幕上的"隐身区"（标准化坐标，-1..1）：一个"凸"字形——上面一竖是中心球和标题（|x| < GAP_X），
 * 下面一大块是圆盘和模块（y < FLOOR_Y）。小图案飘进去或被转进去时渐渐变淡消失，出来再显现。
 */
const SCREEN = { GAP_X: 0.26, FLOOR_Y: 0.3, SOFT: 0.12 };
const clamp01 = (v: number) => Math.min(1, Math.max(0, v));
/**
 * 小图案在屏幕上这个位置该有多亮（0 = 完全隐身，1 = 正常）。
 * discX：圆盘在屏幕上的半宽（随窗口宽高比变化）；宽屏时圆盘两边空出来的地方照常显示。
 */
function screenMask(ndc: Vector3, discX: number): number {
  if (ndc.z > 1) return 0; // 在镜头背后
  const outColumn = clamp01((Math.abs(ndc.x) - SCREEN.GAP_X) / SCREEN.SOFT);
  const aboveDisc = clamp01((ndc.y - SCREEN.FLOOR_Y) / SCREEN.SOFT);
  const besideDisc = clamp01((Math.abs(ndc.x) - discX) / SCREEN.SOFT);
  return outColumn * Math.max(aboveDisc, besideDisc);
}

/** 一个小碎片：几颗点连成的开放折线（偶尔带一个分叉），整体在天空里游走、自转，点各自轻微晃动，亮度慢慢呼吸。 */
type Cluster = {
  az: number; el: number; r: number;
  vAz: number; vEl: number; vR: number;
  spin: Vector3; rot: Vector3;
  nodes: { base: Vector3; wobble: number; phase: number }[];
  links: [number, number][];
  pulse: number; phase: number;
};

/**
 * 背景里会动的小碎片：许多由 3~6 个小圆点连成的短折线（不封闭），大小不一，铺满一圈天空、各自无序游走并跟着转盘转；进入中心球那一竖和圆盘模块那一大块组成的"凸"字形区域时渐隐；
 * 再加一些更小的线条图案（开口的弧、折角、短十字、小三角）。全是白色、很淡，叠加混合。
 * 用一个类管理每帧的计算（React 组件里不直接改 hook 返回的对象）。
 */
class DriftSim {
  readonly group = new Group();
  private clusters: Cluster[] = [];
  private rand = seeded(57);
  private pointPos: Float32Array;
  private pointCol: Float32Array;
  private linePos: Float32Array;
  private lineCol: Float32Array;
  private points: Points;
  private lines: LineSegments;
  private glyphs: { obj: LineSegments; az: number; el: number; r: number; vAz: number; vEl: number; spin: Vector3 }[] = [];
  private t = 0;
  private center = new Vector3();
  private p = new Vector3();
  private ndc = new Vector3();
  private discX = 1;
  /** 圆盘最宽处（世界坐标里 x = ±floorRadius 的点）投到屏幕上的半宽，加一点余量。 */
  private measureDisc(camera: Camera, floorRadius: number) {
    this.discX = Math.abs(this.ndc.set(floorRadius, 0.5, 0).project(camera).x) + 0.05;
  }

  constructor(count: number) {
    const rand = this.rand;
    let nodeTotal = 0, linkTotal = 0;
    for (let c = 0; c < count; c++) {
      const n = 3 + Math.floor(rand() * 4);
      const size = 1.2 + rand() * 3.2;
      const nodes: Cluster["nodes"] = [];
      // 折线：从原点出发，每一步换个方向走一小段
      const cur = new Vector3();
      for (let i = 0; i < n; i++) {
        if (i > 0) cur.add(new Vector3(rand() - 0.5, rand() - 0.5, (rand() - 0.5) * 0.4).normalize().multiplyScalar(size * (0.5 + rand() * 0.6)));
        nodes.push({ base: cur.clone(), wobble: 0.08 + rand() * 0.2, phase: rand() * Math.PI * 2 });
      }
      const links: [number, number][] = [];
      for (let i = 0; i < n - 1; i++) links.push([i, i + 1]);
      if (n >= 4 && rand() < 0.4) links.push([Math.floor(rand() * (n - 2)), n - 1 - Math.floor(rand() * 1)]); // 偶尔一个分叉
      this.clusters.push({
        az: rand() * Math.PI * 2, el: MIN_EL + rand() * (MAX_EL - MIN_EL), r: MIN_R + rand() * (MAX_R - MIN_R),
        vAz: (rand() - 0.5) * 0.02, vEl: (rand() - 0.5) * 0.01, vR: (rand() - 0.5) * 0.6,
        spin: new Vector3(rand() - 0.5, rand() - 0.5, rand() - 0.5).multiplyScalar(0.25), rot: new Vector3(rand() * 6, rand() * 6, rand() * 6),
        nodes, links, pulse: 0.2 + rand() * 0.5, phase: rand() * Math.PI * 2,
      });
      nodeTotal += n; linkTotal += links.length;
    }
    this.pointPos = new Float32Array(nodeTotal * 3);
    this.pointCol = new Float32Array(nodeTotal * 3);
    this.linePos = new Float32Array(linkTotal * 6);
    this.lineCol = new Float32Array(linkTotal * 6);
    const pg = new BufferGeometry();
    pg.setAttribute("position", new BufferAttribute(this.pointPos, 3));
    pg.setAttribute("color", new BufferAttribute(this.pointCol, 3));
    this.points = new Points(pg, new PointsMaterial({ size: 2.4, sizeAttenuation: false, vertexColors: true, transparent: true, blending: AdditiveBlending, depthWrite: false, fog: false }));
    const lg = new BufferGeometry();
    lg.setAttribute("position", new BufferAttribute(this.linePos, 3));
    lg.setAttribute("color", new BufferAttribute(this.lineCol, 3));
    this.lines = new LineSegments(lg, new LineBasicMaterial({ vertexColors: true, transparent: true, blending: AdditiveBlending, depthWrite: false, fog: false }));
    this.points.raycast = () => null;
    this.lines.raycast = () => null;
    this.group.add(this.lines, this.points);

    // 更小的线条图案：开口的弧、折角、短十字、小三角
    const glyphMat = new LineBasicMaterial({ color: "#ffffff", transparent: true, opacity: 0.5, blending: AdditiveBlending, depthWrite: false, fog: false });
    for (let i = 0; i < 50; i++) {
      const s = 0.25 + rand() * 0.45;
      const pts: number[] = [];
      const kind = i % 4;
      if (kind === 0) { // 开口的弧
        const span = Math.PI * (0.6 + rand() * 0.9);
        for (let k = 0; k < 10; k++) { const a0 = (k / 10) * span, a1 = ((k + 1) / 10) * span; pts.push(Math.cos(a0) * s, Math.sin(a0) * s, 0, Math.cos(a1) * s, Math.sin(a1) * s, 0); }
      } else if (kind === 1) { // 折角
        pts.push(-s, 0, 0, 0, 0, 0, 0, 0, 0, 0, s * 0.8, 0);
      } else if (kind === 2) { // 短十字
        pts.push(-s * 0.6, 0, 0, s * 0.6, 0, 0, 0, -s * 0.6, 0, 0, s * 0.6, 0);
      } else { // 小三角
        for (let k = 0; k < 3; k++) { const a0 = (k / 3) * Math.PI * 2 + Math.PI / 2, a1 = ((k + 1) / 3) * Math.PI * 2 + Math.PI / 2; pts.push(Math.cos(a0) * s, Math.sin(a0) * s, 0, Math.cos(a1) * s, Math.sin(a1) * s, 0); }
      }
      const g = new BufferGeometry();
      g.setAttribute("position", new BufferAttribute(new Float32Array(pts), 3));
      const obj = new LineSegments(g, glyphMat.clone());
      obj.raycast = () => null;
      this.glyphs.push({ obj, az: rand() * Math.PI * 2, el: MIN_EL + rand() * (MAX_EL - MIN_EL), r: MIN_R + rand() * (MAX_R - MIN_R) * 0.8, vAz: (rand() - 0.5) * 0.02, vEl: (rand() - 0.5) * 0.008, spin: new Vector3(rand() - 0.5, rand() - 0.5, rand() - 0.5) });
      this.group.add(obj);
    }
    glyphMat.dispose();
    this.step(0, 0);
  }

  private place(az: number, el: number, r: number, out: Vector3) {
    return out.set(Math.cos(az) * Math.cos(el) * r, Math.sin(el) * r, Math.sin(az) * Math.cos(el) * r);
  }

  /** turn：这一帧转盘带着天空转过的角度（弧度），小图案跟着一起转。 */
  step(dt: number, turn: number, camera?: Camera, floorRadius = 12) {
    if (camera) this.measureDisc(camera, floorRadius);
    this.t += dt;
    const rand = this.rand;
    let pi = 0, li = 0;
    for (const c of this.clusters) {
      // 无序游走：速度每帧随机扰动一点，并慢慢回到小速度
      c.vAz = (c.vAz + (rand() - 0.5) * 0.004 * dt) * (1 - 0.05 * dt);
      c.vEl = (c.vEl + (rand() - 0.5) * 0.003 * dt) * (1 - 0.05 * dt);
      c.vR = (c.vR + (rand() - 0.5) * 0.4 * dt) * (1 - 0.05 * dt);
      c.az += c.vAz * dt;
      c.el += c.vEl * dt;
      c.r += c.vR * dt;
      c.az += turn;
      if (c.el < MIN_EL || c.el > MAX_EL) { c.vEl = -c.vEl; c.el = Math.min(MAX_EL, Math.max(MIN_EL, c.el)); }
      if (c.r < MIN_R || c.r > MAX_R) { c.vR = -c.vR; c.r = Math.min(MAX_R, Math.max(MIN_R, c.r)); }
      c.rot.addScaledVector(c.spin, dt);
      this.place(c.az, c.el, c.r, this.center);
      const mask = camera ? screenMask(this.ndc.copy(this.center).project(camera), this.discX) : 1;
      const glow = (0.45 + 0.25 * Math.sin(this.t * c.pulse + c.phase)) * mask;
      const start = pi;
      for (const node of c.nodes) {
        const w = Math.sin(this.t * 0.8 + node.phase) * node.wobble;
        this.p.copy(node.base).addScalar(w).applyAxisAngle(AXIS_X, c.rot.x).applyAxisAngle(AXIS_Y, c.rot.y).add(this.center);
        this.pointPos.set([this.p.x, this.p.y, this.p.z], pi * 3);
        const b = glow * 1.6;
        this.pointCol.set([b, b, b], pi * 3);
        pi++;
      }
      for (const [a, b] of c.links) {
        this.linePos.set(this.pointPos.subarray((start + a) * 3, (start + a) * 3 + 3), li * 6);
        this.linePos.set(this.pointPos.subarray((start + b) * 3, (start + b) * 3 + 3), li * 6 + 3);
        this.lineCol.set([glow, glow, glow, glow, glow, glow], li * 6);
        li++;
      }
    }
    for (const attr of [this.points.geometry.getAttribute("position"), this.points.geometry.getAttribute("color"), this.lines.geometry.getAttribute("position"), this.lines.geometry.getAttribute("color")]) attr.needsUpdate = true;
    for (const g of this.glyphs) {
      g.az += g.vAz * dt;
      g.el += g.vEl * dt;
      g.az += turn;
      if (g.el < MIN_EL || g.el > MAX_EL) g.vEl = -g.vEl;
      this.place(g.az, g.el, g.r, g.obj.position);
      (g.obj.material as LineBasicMaterial).opacity = 0.5 * (camera ? screenMask(this.ndc.copy(g.obj.position).project(camera), this.discX) : 1);
      g.obj.rotation.x += g.spin.x * dt;
      g.obj.rotation.y += g.spin.y * dt;
      g.obj.rotation.z += g.spin.z * dt;
    }
  }

  dispose() {
    this.group.traverse(o => {
      if (o instanceof LineSegments || o instanceof Points) {
        o.geometry.dispose();
        (o.material as LineBasicMaterial).dispose();
      }
    });
  }
}

/** 天空跟转盘转的系数（和 hub-world 的 SkyTurn 一致）。 */
const SKY_TURN = 0.45;
/** 整体的运动速度倍数（漂移、自转、晃动、明暗呼吸一起加快）。 */
const SPEED = 2.2;
const AXIS_X = new Vector3(1, 0, 0);
const AXIS_Y = new Vector3(0, 1, 0);

/** turn：返回转盘当前转角的函数；小图案按它跟天空一样转（系数和天空一致）。 */
export function Plexus({ count = 85, reducedMotion, turn, floorRadius }: { count?: number; reducedMotion: boolean; turn?: () => number; floorRadius?: number }) {
  const [sim] = useState(() => new DriftSim(count));
  useEffect(() => () => sim.dispose(), [sim]);
  const last = useRef<number | null>(null);
  useFrame(({ camera }, dt) => {
    const now = turn?.() ?? 0;
    const d = last.current === null ? 0 : (now - last.current) * SKY_TURN;
    last.current = now;
    sim.step(reducedMotion ? 0 : Math.min(dt, 0.1) * SPEED, d, camera, floorRadius);
  });
  return <primitive object={sim.group} />;
}
