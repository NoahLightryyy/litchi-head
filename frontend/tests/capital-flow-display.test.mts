import test from "node:test";
import assert from "node:assert/strict";
import { formatYuan } from "../lib/capital-flow-display.ts";

test("资金流金额：1 亿 = 1e8 元（曾把 10 亿当 1 亿显示）", () => {
  assert.equal(formatYuan(2e9), "+20.00亿");
  assert.equal(formatYuan(1e8), "+1.00亿");
  assert.equal(formatYuan(5e8), "+5.00亿");
  assert.equal(formatYuan(-3.456e8), "-3.46亿");
  assert.equal(formatYuan(99_990_000), "+9999万");
  assert.equal(formatYuan(-56_000), "-6万");
  assert.equal(formatYuan(9_999), "+9999元");
  assert.equal(formatYuan(0), "0元");
  assert.equal(formatYuan(Number.NaN), "—");
});
