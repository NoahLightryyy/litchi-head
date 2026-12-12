"use client";
import { useEffect, useState } from "react";
import { useFrame } from "@react-three/fiber";
import { AdditiveBlending, BufferAttribute, BufferGeometry, Group, LineBasicMaterial, LineSegments, Points, PointsMaterial, Vector3 } from "three";

/** 固定种子的伪随机数：每次打开画面都一样。 */
function seeded(seed: number): () => number {
  let x = seed;
  return () => { x = (x * 1664525 + 1013904223) % 4294967296; return x / 4294967296; };
}

const MIN_EL = -0.75, MAX_EL = 0.55; // 漂移的仰角范围：岛下方（透过岛面看得到）到画面上方
const MIN_R = 34, MAX_R = 70;
/**
 * 方位角的活动范围：镜头看的是 -z 方向（方位角 -π/2）。正后方中心球所在的一竖条（±GAP）留空，
 * 小图案只在它左右两侧、到 ±SPAN 为止的范围里活动，碰到边就弹回去。
 */
const AZ0 = -Math.PI / 2, GAP = 0.17, SPAN = 1.05;
/** 在左右两侧随机挑一个方位角。 */
function sideAz(rand: () => number): number {
  const side = rand() < 0.5 ? -1 : 1;
  return AZ0 + side * (GAP + rand() * (SPAN - GAP));
}
/** 把方位角限制在两侧区域里：进了中间留白带或超出范围就弹回，返回修正后的速度方向。 */
function keepSide(az: number, v: number): [number, number] {
  const d = Math.atan2(Math.sin(az - AZ0), Math.cos(az - AZ0));
  const s = d < 0 ? -1 : 1;
  if (Math.abs(d) < GAP) return [AZ0 + s * GAP, s * Math.abs(v)];
  if (Math.abs(d) > SPAN) return [AZ0 + s * SPAN, -s * Math.abs(v)];
  return [az, v];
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
 * 背景里会动的小碎片：许多由 3~6 个小圆点连成的短折线（不封闭），大小不一，在中心球左右两侧的背景里各自无序游走（球后方一竖条留空）；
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
        az: sideAz(rand), el: MIN_EL + rand() * (MAX_EL - MIN_EL), r: MIN_R + rand() * (MAX_R - MIN_R),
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
    for (let i = 0; i < 30; i++) {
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
      const obj = new LineSegments(g, glyphMat);
      obj.raycast = () => null;
      this.glyphs.push({ obj, az: sideAz(rand), el: MIN_EL + rand() * (MAX_EL - MIN_EL), r: MIN_R + rand() * (MAX_R - MIN_R) * 0.8, vAz: (rand() - 0.5) * 0.02, vEl: (rand() - 0.5) * 0.008, spin: new Vector3(rand() - 0.5, rand() - 0.5, rand() - 0.5) });
      this.group.add(obj);
    }
    this.step(0);
  }

  private place(az: number, el: number, r: number, out: Vector3) {
    return out.set(Math.cos(az) * Math.cos(el) * r, Math.sin(el) * r, Math.sin(az) * Math.cos(el) * r);
  }

  step(dt: number) {
    this.t += dt;
    const rand = this.rand;
    let pi = 0, li = 0;
    for (const c of this.clusters) {
      // 无序游走：速度每帧随机扰动一点，并慢慢回到小速度
      c.vAz = (c.vAz + (rand() - 0.5) * 0.004 * dt) * (1 - 0.05 * dt);
      c.vEl = (c.vEl + (rand() - 0.5) * 0.003 * dt) * (1 - 0.05 * dt);
      c.vR = (c.vR + (rand() - 0.5) * 0.4 * dt) * (1 - 0.05 * dt);
      c.az += c.vAz * dt;
      [c.az, c.vAz] = keepSide(c.az, c.vAz);
      c.el += c.vEl * dt;
      c.r += c.vR * dt;
      if (c.el < MIN_EL || c.el > MAX_EL) { c.vEl = -c.vEl; c.el = Math.min(MAX_EL, Math.max(MIN_EL, c.el)); }
      if (c.r < MIN_R || c.r > MAX_R) { c.vR = -c.vR; c.r = Math.min(MAX_R, Math.max(MIN_R, c.r)); }
      c.rot.addScaledVector(c.spin, dt);
      this.place(c.az, c.el, c.r, this.center);
      const glow = 0.45 + 0.25 * Math.sin(this.t * c.pulse + c.phase);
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
      [g.az, g.vAz] = keepSide(g.az, g.vAz);
      g.el += g.vEl * dt;
      if (g.el < MIN_EL || g.el > MAX_EL) g.vEl = -g.vEl;
      this.place(g.az, g.el, g.r, g.obj.position);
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

/** 整体的运动速度倍数（漂移、自转、晃动、明暗呼吸一起加快）。 */
const SPEED = 2.2;
const AXIS_X = new Vector3(1, 0, 0);
const AXIS_Y = new Vector3(0, 1, 0);

export function Plexus({ count = 42, reducedMotion }: { count?: number; reducedMotion: boolean }) {
  const [sim] = useState(() => new DriftSim(count));
  useEffect(() => () => sim.dispose(), [sim]);
  useFrame((_, dt) => { if (!reducedMotion) sim.step(Math.min(dt, 0.1) * SPEED); });
  return <primitive object={sim.group} />;
}
