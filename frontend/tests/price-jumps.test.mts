import test from "node:test";
import assert from "node:assert/strict";
import { jumpMarkers, jumpPct, priceJumps } from "../lib/price-jumps.ts";

test("单日超过 35% 记为跳变，涨跌停幅度内的不算", () => {
  const rows = [["2026-06-24", 3.6], ["2026-06-25", 3.777], ["2026-06-26", 1.307], ["2026-06-29", 1.35], ["2026-06-30", 1.62]] as const;
  const jumps = priceJumps(rows.map(([date, close]) => ({ date, close })));
  assert.equal(jumps.length, 1, "+20% 的涨停不算跳变");
  assert.equal(jumps[0].date, "2026-06-26");
  assert.equal(jumpPct(jumps[0]), "-65.4%");
});

test("北交所 30% 涨停不算，合并（价格翻倍）算", () => {
  assert.equal(priceJumps([{ date: "a", close: 10 }, { date: "b", close: 13 }]).length, 0);
  assert.equal(priceJumps([{ date: "a", close: 10 }, { date: "b", close: 20 }])[0].pct, 100);
});

test("周线/月线：跳变落在包含那一天的那根上；超出显示范围就不标", () => {
  const jump = { date: "2026-06-26", from: 3.777, to: 1.307, pct: -65.4 };
  const weekly = [{ date: "2026-06-19" }, { date: "2026-06-26" }, { date: "2026-07-03" }];
  assert.deepEqual(jumpMarkers(weekly, [jump]).map(m => m.date), ["2026-06-26"]);
  const monthly = [{ date: "2026-05-29" }, { date: "2026-06-30" }];
  assert.deepEqual(jumpMarkers(monthly, [jump]).map(m => m.date), ["2026-06-30"]);
  assert.deepEqual(jumpMarkers([{ date: "2026-05-29" }], [jump]), []);
});
