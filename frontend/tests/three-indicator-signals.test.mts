import test from "node:test";
import assert from "node:assert/strict";
import * as s from "../lib/three/indicator-signals.ts";

test("交叉：上穿记金叉、下穿记死叉，相等那根等分出上下才记", () => {
  assert.deepEqual(s.crossings([1, 2, 3, 2, 1], [2, 2, 2, 2, 2]), [{ index: 2, kind: "golden" }, { index: 4, kind: "death" }]);
  assert.deepEqual(s.crossings([3, 2, 3], [2, 2, 2]), [], "碰一下又回去不算");
  assert.deepEqual(s.crossings([null, 1, 3], [2, 2, 2]), [{ index: 2, kind: "golden" }]);
  assert.deepEqual(s.crossings([1, null, 3], [2, 2, 2]), [], "中间断开不算交叉");
});

test("RSI 进出超买超卖", () => {
  assert.deepEqual(s.rsiZones([60, 72, 75, 50, 28]), [{ index: 1, kind: "overbought" }, { index: 4, kind: "oversold" }]);
});

test("指标视图：用全量算、只留最后一段，信号下标相对这一段", () => {
  const rows = Array.from({ length: 200 }, (_, i) => {
    const close = 10 + Math.sin(i / 8) * 2;
    return { date: `d${String(i).padStart(3, "0")}`, open: close, high: close + 0.2, low: close - 0.2, close, volume: 1 };
  });
  const v = s.indicatorView(rows, { limit: 60 });
  assert.equal(v.dates.length, 60);
  assert.equal(v.dates[0], "d140");
  assert.ok(v.ma60.every(x => x !== null), "全量预热后最后 60 根的 MA60 都有值");
  assert.ok(v.signals.length > 0);
  assert.ok(v.signals.every(x => x.index >= 0 && x.index < 60 && x.date === v.dates[x.index]));
  assert.ok(v.signals.some(x => x.line === "macd" && x.kind === "golden"));
  assert.ok(v.signals.some(x => x.line === "kdj"));
});

test("指标视图：往前翻到中间一段，只留这一段的信号", () => {
  const rows = Array.from({ length: 200 }, (_, i) => {
    const close = 10 + Math.sin(i / 8) * 2;
    return { date: `d${String(i).padStart(3, "0")}`, open: close, high: close + 0.2, low: close - 0.2, close, volume: 1 };
  });
  const v = s.indicatorView(rows, { limit: 50, end: 120 });
  assert.equal(v.dates[0], "d070"); assert.equal(v.dates.at(-1), "d119");
  assert.ok(v.signals.every(x => x.date >= "d070" && x.date <= "d119" && v.dates[x.index] === x.date));
});

test("价格跳变：超过 35% 记为跳变，之后 60 根内的信号标可能失真", () => {
  const rows = Array.from({ length: 200 }, (_, i) => {
    const close = (10 + Math.sin(i / 6) * 2) / (i >= 100 ? 3 : 1);
    return { date: `d${String(i).padStart(3, "0")}`, open: close, high: close * 1.01, low: close * 0.99, close, volume: 1 };
  });
  assert.deepEqual(s.priceJumps(rows).map(j => j.date), ["d100"]);
  const v = s.indicatorView(rows, { limit: 120 });
  assert.equal(v.jumps.length, 1); assert.equal(v.jumps[0].index, 20); assert.ok(v.distorted);
  assert.ok(v.signals.some(x => x.distorted) && v.signals.some(x => !x.distorted));
  assert.ok(v.signals.every(x => x.distorted === (x.date >= "d100" && x.date < "d160")));
  assert.equal(s.indicatorView(rows, { limit: 30 }).distorted, false, "跳变的余波过去后不再提示");
});
