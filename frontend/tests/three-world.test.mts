import test from "node:test";
import assert from "node:assert/strict";
import { api } from "../lib/api/client.ts";
import * as w from "../lib/three/world.ts";
import * as data from "../lib/three/scene-data.ts";

test("每个页面都有地标，路由不重复，子页面归到父地标", () => {
  const list = w.landmarks();
  assert.equal(new Set(list.map(l => l.route)).size, list.length);
  for (const route of ["/", "/3d/galaxy", "/3d/funnel", "/3d/debate", "/search", "/retro", "/settings"]) assert.ok(list.some(l => l.route === route), route);
  for (const l of list) assert.ok(Math.abs(Math.hypot(l.position[0], l.position[2]) - w.WORLD_RADIUS) < 0.01, "都在岛的圆周上");
  assert.equal(w.landmarkFor("/stock/600519").route, "/search");
  assert.equal(w.landmarkFor("/sector/BK1036").route, "/industries");
  assert.equal(w.landmarkFor("/unknown-page").route, "/");
  assert.equal(w.isScenePath("/3d/funnel"), true);
  assert.equal(w.isScenePath("/retro"), false);
});

test("相机在地标外侧且更高", () => {
  const [x, y, z] = w.cameraFor([9, 0, 0]);
  assert.ok(x > 9 && y > 0 && Math.abs(z) < 1e-9);
});

test("A 股配色：红涨绿跌，平盘和缺数据为灰色", () => {
  assert.equal(w.changeColor(1.2), w.UP);
  assert.equal(w.changeColor(-0.3), w.DOWN);
  assert.equal(w.changeColor(0), w.FLAT);
  assert.equal(w.changeColor(null), w.FLAT);
  assert.equal(w.changeColor(Number.NaN), w.FLAT);
  assert.equal(w.changeIntensity(10), w.changeIntensity(5), "±5% 封顶");
  assert.ok(w.changeIntensity(4) > w.changeIntensity(1));
});

test("漏斗：层越往下越窄、粒子越少且封顶，剩 0 只的层没有粒子", () => {
  const layers = w.funnelLayers([{ label: "全部", remaining: 11516 }, { label: "A股", remaining: 5228 }, { label: "ROE", remaining: 648 }, { label: "最后", remaining: 30 }, { label: "空", remaining: 0 }]);
  assert.equal(layers.length, 5);
  for (let i = 1; i < layers.length; i++) {
    assert.ok(layers[i].radius <= layers[i - 1].radius);
    assert.ok(layers[i].y < layers[i - 1].y);
    assert.ok(layers[i].particles <= layers[i - 1].particles);
  }
  assert.ok(layers[0].particles <= 1200);
  assert.equal(layers[3].particles, 8, "剩 30 只也至少画 8 个粒子");
  assert.equal(layers[4].particles, 0);
  assert.deepEqual(w.funnelLayers([]), []);
});

test("候选股：分数高的位置更高", () => {
  const spots = w.candidateSpots([90, 60], -5);
  assert.ok(spots[0][1] > spots[1][1]);
});

test("星系：资金流越大越靠中心、越大，最多画 limit 个", () => {
  const sectors = Array.from({ length: 80 }, (_, i) => ({ id: `B${i}`, name: `行业${i}`, change_pct: i % 2 ? 1 : -1, fund_flow: i * (i % 3 ? 1 : -1) }));
  const planets = w.galaxyLayout(sectors, 60);
  assert.equal(planets.length, 60);
  assert.equal(planets[0].id, "B79");
  const dist = (p: w.Planet) => Math.hypot(p.position[0], p.position[2]);
  assert.ok(dist(planets[0]) < dist(planets[59]));
  assert.ok(planets[0].size > planets[59].size);
  assert.equal(planets[0].color, w.UP);
});

test("圆桌：座位数与方向文案", () => {
  assert.equal(w.seatPositions(5).length, 5);
  assert.equal(w.directionLabel("Bullish"), "看多");
  assert.equal(w.directionLabel("Bearish"), "看空");
  assert.equal(w.directionLabel(null), "未给方向");
  assert.equal(w.directionColor("Bullish"), w.UP);
});

const run = {
  status: "succeeded", message: "ok", started_at: null, finished_at: "2026-12-11T17:35:56+08:00",
  annual_report_dates: ["2025-12-31"], latest_report_date: "2026-09-30", margin_window: null,
  steps: [{ label: "全部", remaining: 100 }, { label: "ROE", remaining: 10 }],
  candidates: [{ code: "605117", name: "德业股份", industry: "光伏设备", score: { fundamental: 30, valuation: 20, activity: 20, funds: 10, total: 80 }, roe_pct: [30], revenue_yoy_pct: [], profit_yoy_pct: [], close: 68.3, pe_ttm: 17 }],
  warnings: [], sources: [], disclaimer: "研究候选",
};

test("漏斗数据校验：越筛越多、分数缺失、代码不对都拒绝", () => {
  assert.equal(data.isFunnelRun(run), true);
  assert.equal(data.isFunnelRun({ ...run, steps: [{ label: "a", remaining: 10 }, { label: "b", remaining: 20 }] }), false);
  assert.equal(data.isFunnelRun({ ...run, candidates: [{ ...run.candidates[0], score: { total: 80 } }] }), false);
  assert.equal(data.isFunnelRun({ ...run, candidates: [{ ...run.candidates[0], code: "60511" }] }), false);
  assert.equal(data.isFunnelRun({ ...run, status: "done" }), false);
});

test("读取漏斗与成分股：数据不完整时报错，坏条目被过滤", async () => {
  const old = api.getRaw;
  try {
    api.getRaw = async () => run as never;
    assert.equal((await data.readFunnel()).candidates.length, 1);
    api.getRaw = async () => ({ ...run, steps: "x" }) as never;
    await assert.rejects(data.readFunnel(), /不完整/);
    api.getRaw = async () => ({ data: { stocks: [{ code: "001309", name: "德明利", price: 176.5, change_pct: -4.36, fund_flow: -1.4 }, { code: "bad", name: "x" }] } }) as never;
    const stocks = await data.readSectorStocks("BK1036");
    assert.deepEqual(stocks.map(s => s.code), ["001309"]);
    api.getRaw = async () => ({ data: {} }) as never;
    await assert.rejects(data.readSectorStocks("BK1036"), /不完整/);
  } finally { api.getRaw = old; }
});

test("读取辩论：缺 analyses 时报错，失败的分析师标记为未完成", async () => {
  const old = api.getRaw;
  try {
    api.getRaw = async () => ({ data: { session_id: "deb_1", stock_code: "600519", stock_name: "贵州茅台", analyses: [
      { agent_name: "a", skill_name: "巴菲特", direction: "Neutral", score: 50, confidence: 0.7, success: true },
      { agent_name: "b", skill_name: "索罗斯", success: false },
    ], vote_summary: { consensus: "观望", weighted_score: 46.1, confidence: 0.75, total_votes: 2 } } }) as never;
    const t = await data.readDebate("deb_1");
    assert.equal(t.analyses[1].success, false);
    assert.equal(t.vote.consensus, "观望");
    assert.equal(t.instrument_type, "stock");
    api.getRaw = async () => ({ data: null }) as never;
    await assert.rejects(data.readDebate("deb_x"), /不完整或已过期/);
  } finally { api.getRaw = old; }
});
