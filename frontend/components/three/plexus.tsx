"use client";
import { useEffect, useState } from "react";
import { useFrame } from "@react-three/fiber";
import { AdditiveBlending, BufferAttribute, BufferGeometry, LineBasicMaterial, LineSegments, PointsMaterial, Points, Group, Vector3 } from "three";

/** 固定种子的伪随机数：每次打开画面都一样。 */
function seeded(seed: number): () => number {
  let x = seed;
  return () => { x = (x * 1664525 + 1013904223) % 4294967296; return x / 4294967296; };
}

/** 背景网络的一个点：在一层球壳上（方位角、仰角、半径）缓慢漂移。 */
type Node = { az: number; el: number; r: number; vAz: number; vEl: number };

const LINK = 13; // 两点距离小于它就连线，越近线越亮
const MIN_EL = 0.02, MAX_EL = 0.32; // 只在画面里看得到的那段天空（地平线往上一点）里漂

/**
 * 背景里会动的"星座网络"：一群小圆点在远处慢慢漂，靠近的点之间连上细线，
 * 连起来就成了一段段不断变化的折线；再加十几个缓慢转动的小几何图案。全是白色、很淡，叠加混合。
 * 用一个类管理每帧的计算（React 组件里不直接改 hook 返回的对象）。
 */
class PlexusSim {
  readonly group = new Group();
  private nodes: Node[];
  private pointPos: Float32Array;
  private linePos: Float32Array;
  private lineCol: Float32Array;
  private points: Points;
  private lines: LineSegments;
  private glyphs: { obj: LineSegments; az: number; el: number; r: number; vAz: number; spin: Vector3 }[] = [];
  private tmpA = new Vector3();
  private tmpB = new Vector3();

  constructor(count: number) {
    const rand = seeded(41);
    this.nodes = Array.from({ length: count }, () => ({
      az: rand() * Math.PI * 2,
      el: MIN_EL + rand() * (MAX_EL - MIN_EL),
      r: 38 + rand() * 20,
      vAz: (rand() - 0.5) * 0.012,
      vEl: (rand() - 0.5) * 0.006,
    }));
    this.pointPos = new Float32Array(count * 3);
    const pg = new BufferGeometry();
    pg.setAttribute("position", new BufferAttribute(this.pointPos, 3));
    this.points = new Points(pg, new PointsMaterial({ color: "#ffffff", size: 2.2, sizeAttenuation: false, transparent: true, opacity: 0.55, depthWrite: false, fog: false }));
    const maxSeg = count * 6;
    this.linePos = new Float32Array(maxSeg * 6);
    this.lineCol = new Float32Array(maxSeg * 6);
    const lg = new BufferGeometry();
    lg.setAttribute("position", new BufferAttribute(this.linePos, 3));
    lg.setAttribute("color", new BufferAttribute(this.lineCol, 3));
    this.lines = new LineSegments(lg, new LineBasicMaterial({ vertexColors: true, transparent: true, blending: AdditiveBlending, depthWrite: false, fog: false }));
    this.points.raycast = () => null;
    this.lines.raycast = () => null;
    this.group.add(this.lines, this.points);

    // 小图案：三角、方块、六边形、十字、小圆，都是线框
    const shapes = [3, 4, 6, 0, 24];
    const glyphMat = new LineBasicMaterial({ color: "#ffffff", transparent: true, opacity: 0.32, blending: AdditiveBlending, depthWrite: false, fog: false });
    for (let i = 0; i < 16; i++) {
      const sides = shapes[i % shapes.length];
      const size = 0.7 + rand() * 0.9;
      const pts: number[] = [];
      if (sides === 0) pts.push(-size, 0, 0, size, 0, 0, 0, -size, 0, 0, size, 0);
      else for (let k = 0; k < sides; k++) {
        const a0 = (k / sides) * Math.PI * 2, a1 = ((k + 1) / sides) * Math.PI * 2;
        pts.push(Math.cos(a0) * size, Math.sin(a0) * size, 0, Math.cos(a1) * size, Math.sin(a1) * size, 0);
      }
      const g = new BufferGeometry();
      g.setAttribute("position", new BufferAttribute(new Float32Array(pts), 3));
      const obj = new LineSegments(g, glyphMat);
      obj.raycast = () => null;
      this.glyphs.push({ obj, az: rand() * Math.PI * 2, el: MIN_EL + rand() * (MAX_EL - MIN_EL), r: 34 + rand() * 18, vAz: (rand() - 0.5) * 0.01, spin: new Vector3(rand() - 0.5, rand() - 0.5, rand() - 0.5).multiplyScalar(0.6) });
      this.group.add(obj);
    }
    this.step(0);
  }

  private place(az: number, el: number, r: number, out: Vector3) {
    return out.set(Math.cos(az) * Math.cos(el) * r, Math.sin(el) * r, Math.sin(az) * Math.cos(el) * r);
  }

  step(dt: number) {
    const n = this.nodes.length;
    for (let i = 0; i < n; i++) {
      const p = this.nodes[i];
      p.az += p.vAz * dt;
      p.el += p.vEl * dt;
      if (p.el < MIN_EL || p.el > MAX_EL) { p.vEl = -p.vEl; p.el = Math.min(MAX_EL, Math.max(MIN_EL, p.el)); }
      this.place(p.az, p.el, p.r, this.tmpA);
      this.pointPos.set([this.tmpA.x, this.tmpA.y, this.tmpA.z], i * 3);
    }
    let seg = 0;
    const max = this.linePos.length / 6;
    for (let i = 0; i < n && seg < max; i++) {
      for (let j = i + 1; j < n && seg < max; j++) {
        const ax = this.pointPos[i * 3], ay = this.pointPos[i * 3 + 1], az = this.pointPos[i * 3 + 2];
        const bx = this.pointPos[j * 3], by = this.pointPos[j * 3 + 1], bz = this.pointPos[j * 3 + 2];
        const d = Math.hypot(ax - bx, ay - by, az - bz);
        if (d > LINK) continue;
        const k = (1 - d / LINK) * 0.45;
        this.linePos.set([ax, ay, az, bx, by, bz], seg * 6);
        this.lineCol.set([k, k, k, k, k, k], seg * 6);
        seg++;
      }
    }
    const lg = this.lines.geometry;
    lg.setDrawRange(0, seg * 2);
    lg.getAttribute("position").needsUpdate = true;
    lg.getAttribute("color").needsUpdate = true;
    this.points.geometry.getAttribute("position").needsUpdate = true;
    for (const g of this.glyphs) {
      g.az += g.vAz * dt;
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

export function Plexus({ count = 110, reducedMotion }: { count?: number; reducedMotion: boolean }) {
  const [sim] = useState(() => new PlexusSim(count));
  useEffect(() => () => sim.dispose(), [sim]);
  useFrame((_, dt) => { if (!reducedMotion) sim.step(Math.min(dt, 0.1)); });
  return <primitive object={sim.group} />;
}
