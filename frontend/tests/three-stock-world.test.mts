import test from "node:test";
import assert from "node:assert/strict";
import * as s from "../lib/three/stock-world.ts";
import { DOWN, FLAT, UP } from "../lib/three/world.ts";

const bar = (date: string, open: number, close: number, high = Math.max(open, close) + 1, low = Math.min(open, close) - 1, volume = 1000) => ({ date, open, close, high, low, volume });

const f = (date: string, v: number) => ({ date, main_net_inflow: v, retail_net_inflow: 0, institutional_net_inflow: 0 });

test("展台：九个，围在中央四周、台面不重叠，相机在展台外侧", () => {
  const list = s.stations();
  assert.deepEqual(list.map(x => x.id), ["kline", "battle", "finance", "debate", "trust", "flow", "archive", "company", "policy"]);
  const r = s.stationRadius(list.length);
  assert.ok(r > s.STATION_RADIUS, "展台多了圈要放大");
  for (const st of list) assert.ok(Math.abs(Math.hypot(st.position[0], st.position[2]) - r) < 0.01);
  const gap = Math.hypot(list[0].position[0] - list[1].position[0], list[0].position[2] - list[1].position[2]);
  assert.ok(gap >= 7.6 - 0.01, `相邻展台圆心距 ${gap}`);
  assert.equal(s.stationRadius(6), s.STATION_RADIUS);
  const cam = s.stationCamera([0, 0, 8]);
  assert.ok(cam[2] > 8 && cam[1] > 0);
});

test("K 线：最高价在顶、最低价在底，红涨绿跌，只取最近 limit 天", () => {
  const bars = [bar("2026-12-01", 10, 12, 13, 9), bar("2026-12-02", 12, 11, 12.5, 10.5), bar("2026-12-03", 11, 11, 11, 11, 0)];
  const { candles, low, high } = s.candleLayout(bars, { height: 4 });
  assert.equal(low, 9); assert.equal(high, 13);
  assert.equal(candles[0].color, UP);
  assert.equal(candles[1].color, DOWN);
  assert.equal(candles[2].color, FLAT);
  assert.ok(Math.abs(candles[0].wickY + candles[0].wickH / 2 - 4) < 1e-9, "最高价顶到 height");
  assert.ok(Math.abs(candles[0].wickY - candles[0].wickH / 2) < 1e-9, "最低价贴地");
  assert.ok(candles[2].bodyH > 0 && candles[2].volumeH > 0, "一字线、零成交也看得见");
  assert.ok(candles[0].x < candles[1].x);
  assert.equal(s.candleLayout(Array.from({ length: 100 }, (_, i) => bar(`d${i}`, 10, 11)), { limit: 60 }).candles.length, 60);
  assert.deepEqual(s.candleLayout([]).candles, []);
});

test("均线：不足 n 天不算", () => {
  assert.deepEqual(s.movingAverage([1, 2, 3, 4], 3), [null, null, 2, 3]);
});

test("资金：流入向上红、流出向下绿，最大的顶到 height，水位是净流入占比", () => {
  const { columns, total, level } = s.flowColumns([f("a", 2e8), f("b", -1e8), f("c", Number.NaN)], { height: 2 });
  assert.equal(columns.length, 2, "坏数据剔除");
  assert.equal(columns[0].h, 2); assert.equal(columns[0].color, UP);
  assert.equal(columns[1].h, -1); assert.equal(columns[1].color, DOWN);
  assert.equal(total, 1e8);
  assert.ok(Math.abs(level - 1 / 3) < 1e-9);
  assert.deepEqual(s.flowColumns([]).columns, []);
});

test("资金水库：limit 控制摆几天，Infinity 就是数据源给的全部", () => {
  const many = Array.from({ length: 120 }, (_, i) => f(`d${String(i).padStart(3, "0")}`, i % 2 ? 1e8 : -1e8));
  assert.equal(s.flowColumns(many).columns.length, 20, "默认 20 天");
  assert.equal(s.flowColumns(many, { limit: 60 }).columns.length, 60);
  assert.equal(s.flowColumns(many, { limit: Infinity }).columns.length, 120);
  assert.equal(s.flowColumns(many, { limit: 60 }).columns[0].date, "d060", "取的是最近的 60 天");
});

test("金额：1 亿 = 1e8 元", () => {
  assert.equal(s.yuan(2e9), "+20.00亿");
  assert.equal(s.yuan(-1.5e8), "-1.50亿");
  assert.equal(s.yuan(56_000), "+6万");
  assert.equal(s.yuan(0), "0元");
  assert.equal(s.yuan(null), "—");
});

test("财务城市：按时间从旧到新，负增长往地下长，缺数据不建楼", () => {
  const r = (report_date: string, revenue_growth: number, gross_margin: number | null = 90) => ({ report_date, roe: 10, gross_margin, net_profit_margin: 50, revenue_growth, net_profit_growth: 1, debt_ratio: 15 });
  const { buildings, dates } = s.financeGrid([r("2026-09-30", -2), r("2025-12-31", 4, null), r("bad", 1)], { height: 3 });
  assert.deepEqual(dates, ["2025-12-31", "2026-09-30"]);
  const rev = buildings.filter(b => b.key === "revenue_growth");
  assert.equal(rev[0].h, 3);
  assert.equal(rev[1].h, -1.5); assert.equal(rev[1].color, DOWN); assert.equal(rev[1].latest, true);
  const gm = buildings.filter(b => b.key === "gross_margin");
  assert.equal(gm[0].value, null); assert.equal(gm[0].h, 0);
  assert.equal(buildings.length, s.FINANCE_STREETS.length * 2);
  assert.equal(s.reportLabel("2025-12-31"), "2025年报");
  assert.equal(s.reportLabel("2026-09-30"), "2026Q3");
});

test("展台子集：ETF 只摆 K 线和圆桌，均匀分布", () => {
  const list = s.stations(["kline", "debate"]);
  assert.deepEqual(list.map(x => x.id), ["kline", "debate"]);
  assert.ok(Math.abs(list[0].position[2] + list[1].position[2]) < 0.01, "两个展台对面摆");
});
