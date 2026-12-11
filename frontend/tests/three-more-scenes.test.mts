import test from "node:test";
import assert from "node:assert/strict";
import * as m from "../lib/three/more-scenes.ts";

const pt = (t: string, close: number, cum: number) => ({ timestamp: t, close, cumulative_volume: cum });

test("分时光带：昨收进上下界，颜色按昨收分涨跌，量由累计量相减", () => {
  const r = m.minuteRibbon([pt("09:31", 10, 100), pt("09:32", 11, 300), pt("09:33", 9, 350)], 10, { buckets: 3 });
  assert.equal(r.low, 9); assert.equal(r.high, 11);
  assert.equal(r.refY, 1.5);
  assert.deepEqual(r.colors, ["#8b949e", "#e5534b", "#2ea043"]);
  assert.deepEqual(r.volumes.map(v => v.volume), [100, 200, 50]);
  assert.equal(r.volumes[1].h, 0.8, "最大量柱满高");
  assert.equal(m.minuteRibbon([], 10).points.length, 0);
  assert.equal(m.minuteRibbon([pt("a", 5, 1)], null).refY, null, "没有昨收就不画平面，颜色一律灰");
});

test("信任擂台：胜率最高居中，颜色只分可靠/待观察", () => {
  const base = { brier_score: 0.2, confidence_bias: 0, trend_direction: "stable" as const, total_predictions: 10 };
  const p = m.trustPodiums([{ ...base, agent_name: "a", win_rate: 0.4, is_reliable: false }, { ...base, agent_name: "b", win_rate: 0.7, is_reliable: true }, { ...base, agent_name: "c", win_rate: 0.5, is_reliable: true }]);
  assert.equal(p[0].report.agent_name, "b"); assert.equal(p[0].x, 0);
  assert.ok(p[1].x < 0 && p[2].x > 0);
  assert.equal(p[0].h, 2.4);
  assert.equal(p[2].color, m.WATCHING);
  assert.equal(m.biasText(0.05), "校准良好"); assert.equal(m.biasText(0.3), "过度自信"); assert.equal(m.biasText(-0.3), "偏保守");
});

test("持仓金库：按行业分组，高度按占比，成本缺失不算盈亏", () => {
  const h = (id: string, sector: string, value: number, cost: number | null) => ({ id, name: id, sector, value, cost });
  const v = m.vaultLayout([h("a", "白酒", 300, 200), h("b", "", 100, null), h("c", "白酒", 600, 700)]);
  assert.equal(v.total, 1000);
  assert.deepEqual(v.items.map(i => i.holding.id), ["c", "a", "b"]);
  assert.deepEqual(v.sectors.map(s => s.name), ["白酒", "未分类"]);
  assert.equal(v.items[0].h, 3.25);
  assert.equal(v.items[0].gain, -100); assert.equal(v.items[2].gain, null);
  assert.equal(m.vaultLayout([]).items.length, 0);
});

test("对比竞技场：按最大绝对值归一，0 和缺值单独标记", () => {
  const b = m.compareBars([{ code: "1", name: "A", values: { roe: 20, pe: 0 } }, { code: "2", name: "B", values: { roe: -10, pe: null } }], ["roe", "pe"]);
  const get = (code: string, key: string) => b.find(x => x.code === code && x.key === key)!;
  assert.equal(get("1", "roe").h, 1.8); assert.equal(get("2", "roe").h, -0.9);
  assert.equal(get("1", "pe").flag, "zero"); assert.equal(get("2", "pe").flag, "missing");
  assert.equal(get("2", "pe").h, 0);
});

test("产业链分层：上游在左，下游在右，同层上下排开，环不死循环", () => {
  const nodes = ["materials", "equipment", "wafer", "packaging"].map(id => ({ id }));
  const p = m.chainLayout(nodes, [{ source: "materials", target: "wafer" }, { source: "equipment", target: "wafer" }, { source: "wafer", target: "packaging" }]);
  assert.equal(p.get("materials")![0], p.get("equipment")![0]);
  assert.ok(p.get("wafer")![0] > p.get("materials")![0] && p.get("packaging")![0] > p.get("wafer")![0]);
  assert.notEqual(p.get("materials")![1], p.get("equipment")![1]);
  const loop = m.chainLayout([{ id: "a" }, { id: "b" }], [{ source: "a", target: "b" }, { source: "b", target: "a" }]);
  assert.equal(loop.size, 2);
  assert.equal(m.chainLayout([{ id: "x" }], []).get("x")![0], 0);
});
