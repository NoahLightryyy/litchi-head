import test from "node:test";
import assert from "node:assert/strict";
import { carouselTarget, stationAngle, stations } from "../lib/three/stock-world.ts";

const near = (a: number, b: number) => assert.ok(Math.abs(a - b) < 1e-6, `${a} ≈ ${b}`);

test("点哪个展台，转盘就把它转到正前方", () => {
  for (const st of stations()) {
    const target = carouselTarget(0, stationAngle(st.position));
    const after = stationAngle(st.position) + target;
    near(Math.cos(after), 1); // 转完后在正前方（角度 0）
  }
});

test("转盘走最近的那条路，不绕一整圈", () => {
  const a = Math.PI * 0.9;
  for (const current of [0, 10 * Math.PI, -7.3]) {
    const t = carouselTarget(current, a);
    assert.ok(Math.abs(t - current) <= Math.PI + 1e-9, `从 ${current} 到 ${t} 不该超过半圈`);
    near(Math.cos(t + a), 1);
  }
});
