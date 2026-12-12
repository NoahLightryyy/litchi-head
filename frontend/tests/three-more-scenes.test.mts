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

test("分时光带：备用记录没有成交量时照样画价格线，但一根量柱也不编", () => {
  const r = m.minuteRibbon([{ timestamp: "09:31", close: 10, cumulative_volume: null }, { timestamp: "09:32", close: 11, cumulative_volume: null }], 10);
  assert.equal(r.points.length, 2);
  assert.equal(r.volumes.length, 0);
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

test("雷达：第一名最里圈且最高，负值按最矮", () => {
  const s = m.radarSpots([20, 10, -3]);
  assert.ok(Math.hypot(s[0].x, s[0].z) < Math.hypot(s[2].x, s[2].z));
  assert.equal(s[0].h, 3.5); assert.equal(s[2].h, 0.3);
});

test("资金潮汐：流入右边往上、流出左边往下，没数据不画", () => {
  const c = m.tideColumns([{ id: "a", name: "a", fund_flow: 5e8, change_pct: 1 }, { id: "b", name: "b", fund_flow: -10e8, change_pct: -1 }, { id: "c", name: "c", fund_flow: null, change_pct: 0 }]);
  assert.equal(c.length, 2);
  const a = c.find(x => x.sector.id === "a")!, b = c.find(x => x.sector.id === "b")!;
  assert.ok(a.x > 0 && a.h > 0); assert.ok(b.x < 0 && b.h < 0);
  assert.equal(b.h, -4); assert.equal(a.h, 2);
});

test("复盘长廊：旧在左新在右，高度按加权分，颜色按结果", () => {
  const c = m.corridor([{ record_id: "2", created_at: "2026-12-10", weighted_score: 80, outcome: "correct" as const }, { record_id: "1", created_at: "2026-12-01", weighted_score: 30, outcome: "pending" as const }]);
  assert.equal(c[0].record.record_id, "1");
  assert.ok(c[1].x > c[0].x);
  assert.equal(c[1].h, 2.48);
  assert.equal(c[1].color, m.OUTCOME_COLORS.correct);
});

test("板块城：涨的往上跌的往下，缺涨跌的不画，内圈最多 12", () => {
  const stocks = Array.from({ length: 15 }, (_, i) => ({ code: String(i), name: String(i), change_pct: 7 - i }));
  const c = m.sectorCity([...stocks, { code: "x", name: "x", change_pct: null }]);
  assert.equal(c.length, 15);
  assert.equal(c[0].h, 2.1); assert.ok(c[14].h < 0);
  assert.ok(Math.abs(Math.hypot(c[0].x, c[0].z) - 4.2) < 0.01);
  assert.ok(Math.abs(Math.hypot(c[12].x, c[12].z) - 7) < 0.01);
});
