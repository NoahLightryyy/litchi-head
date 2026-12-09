import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import ts from "typescript";
import { api } from "../lib/api/client.ts";
import * as observation from "../lib/retro-observations.ts";

const record = { record_id: "retro_a", stock_code: "300916", stock_name: "朗特智能", created_at: "2026-10-07T12:00:00", confidence: .6, weighted_score: 60, consensus: "Bullish" };
const item = { record_id: "retro_a", stock_code: "300916", status: "observed", message: "按已取得的收盘日期比较。", recorded_date: "2026-10-07", baseline_date: "2026-10-07", latest_date: "2026-10-26", baseline_price: 10, latest_price: 11, change_pct: 10, alignment: "same", source: "tencent", price_basis: "raw", baseline_method: "first_available_close_on_or_after_record_date", fetched_at: "2026-10-27T06:00:00+08:00",
  benchmark: "csi300", benchmark_status: "ok", benchmark_change_pct: -2, excess_pct: 12, excess_alignment: "same",
  horizons: [
    { trading_days: 5, status: "observed", end_date: "2026-10-14", end_price: 10.5, change_pct: 5, benchmark_change_pct: 6, excess_pct: -1, excess_alignment: "opposite" },
    { trading_days: 20, status: "waiting", end_date: null, end_price: null, change_pct: null, benchmark_change_pct: null, excess_pct: null, excess_alignment: null },
    { trading_days: 60, status: "waiting", end_date: null, end_price: null, change_pct: null, benchmark_change_pct: null, excess_pct: null, excess_alignment: null },
  ] };
const card = { benchmark: "csi300", records_total: 14, independent_calls: 9, unavailable: 1, min_sample: 30, sample_sufficient: false,
  sample_note: "样本只有 3 次有方向的判断可以比较，少于 30 次，命中率波动很大，只能看趋势，不能当作准确率。",
  horizons: [5, 20, 60].map(d => ({ trading_days: d, directional_observed: 3, excess_same: 2, hit_rate: 0.6667, waiting: 1, missing_benchmark: 0,
    bullish: { count: 0, avg_excess_pct: null }, bearish: { count: 3, avg_excess_pct: -4.5 }, neutral: { count: 5, avg_excess_pct: 1.25 } })) };
test("消费者核对身份、区间及价格算术，不接受错股/重复/不合理涨幅", async () => {
  const old = api.get;
  try {
    api.get = async () => [item] as never;
    assert.equal((await observation.readRetroObservations([record], new AbortController().signal))[0].change_pct, 10);
    for (const replacement of [{ ...item, stock_code: "000001" }, { ...item, change_pct: 99 }, { ...item, latest_date: item.baseline_date }]) {
      api.get = async () => [replacement] as never;
      await assert.rejects(observation.readRetroObservations([record], new AbortController().signal));
    }
    api.get = async () => [item, item] as never;
    await assert.rejects(observation.readRetroObservations([record, { ...record, record_id: "b" }], new AbortController().signal));
  } finally { api.get = old; }
});
let capturedQuery: Record<string, unknown> = {};
const component = new URL("../components/retro/retro-board.tsx", import.meta.url);
// Dynamic transpilation harness inspects React element props for actual event behavior.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const loaded = { exports: {} as Record<string, (props: any) => any> };
new Function("require", "module", "exports", ts.transpileModule(readFileSync(component, "utf8"), {
  compilerOptions: { jsx: ts.JsxEmit.ReactJSX, module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
}).outputText)((id: string) => {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  if (id === "next/link") return { default: (props: any) => createElement("a", props) };
  if (id === "@/lib/retro-observations") return observation;
  if (id === "@tanstack/react-query") return { useQuery: (options: Record<string, unknown>) => { if ((options.queryKey as string[])[1] === "scorecard") return { data: card }; capturedQuery = options; return { data: [item] }; } };
  if (id === "@/lib/hooks/use-retro") return { useRetroRecords: () => ({ data: Array.from({length: 14}, (_, i) => ({ ...record, record_id: `r${i}` })) }), useRetroSummary: () => ({ data: { total_records: 14, today_records: 1 } }), useDeleteRecord: () => ({ mutate: () => {} }) };
  return createRequire(component)(id);
}, loaded, loaded.exports);
test("复盘自动读取本页10条，不再要求人工判定；下一页可用", () => {
  const html = renderToStaticMarkup(createElement(loaded.exports.RetroBoard));
  assert.equal((html.match(/href="\/stock\/300916"/g) ?? []).length, 10);
  assert.match(html, /第 1 \/ 2 页/); assert.match(html, /不用你填写结果/);
  assert.equal(capturedQuery.refetchInterval, 60000); assert.equal(capturedQuery.retry, false);
  assert.doesNotMatch(html, /待标记结果|待判定/);
});
test("名称与代码都是详情链接；点击不会同时展开行；行情带实际日期", () => {
  const row = loaded.exports.RetroRow({ record, observation: item, expanded: false, onToggle: () => assert.fail("must not toggle"), onDelete: () => {} });
  const link = row.props.children[0].props.children[1].props.children;
  assert.equal(link.props.href, "/stock/300916");
  let stopped = false; link.props.onClick({ stopPropagation: () => { stopped = true; } }); assert.equal(stopped, true);
  const html = renderToStaticMarkup(row);
  assert.match(html, /10.00%/); assert.match(html, /2026-10-07/); assert.match(html, /目前与判断同向/);
  assert.doesNotMatch(html, /正确|收益/);
});

test("固定周期的价格算术和超额算术都要核对", async () => {
  const old = api.get;
  try {
    const bad5 = (patch: object) => ({ ...item, horizons: [{ ...item.horizons[0], ...patch }, ...item.horizons.slice(1)] });
    for (const replacement of [bad5({ change_pct: 9 }), bad5({ excess_pct: 3 }), bad5({ end_date: "2026-10-01" }), { ...item, horizons: item.horizons.slice(0, 2) }]) {
      api.get = async () => [replacement] as never;
      await assert.rejects(observation.readRetroObservations([record], new AbortController().signal));
    }
    api.get = async () => [bad5({ benchmark_change_pct: null, excess_pct: null, excess_alignment: null })] as never;
    assert.equal((await observation.readRetroObservations([record], new AbortController().signal))[0].horizons[0].excess_pct, null);
    api.get = async () => ({ ...card, horizons: card.horizons.map(h => ({ ...h, hit_rate: 0.9 })) }) as never;
    await assert.rejects(observation.readRetroScorecard(new AbortController().signal));
  } finally { api.get = old; }
});
test("整体表现写明样本不足、按相对大盘计，展开行显示三个观察期", () => {
  const html = renderToStaticMarkup(createElement(loaded.exports.RetroBoard));
  assert.match(html, /相对沪深300的整体表现/); assert.match(html, /少于 30 次/);
  assert.match(html, /2 \/ 3（67%）/); assert.match(html, /-4.50%（3 次）/);
  const detail = renderToStaticMarkup(createElement(loaded.exports.HorizonTable, { observation: item }));
  assert.match(detail, /5 个交易日/); assert.match(detail, /相对大盘与判断反向/); assert.match(detail, /还没到这个观察期/);
  assert.doesNotMatch(html + detail, /正确|收益/);
});
test("成绩算不出来时给出重试；缺大盘数据的判断会写明未计入", () => {
  let retried = false;
  const failed = loaded.exports.ScorecardPanel({ card: undefined, loading: false, failed: true, onRetry: () => { retried = true; } });
  assert.match(renderToStaticMarkup(failed), /没有算出来/);
  const missing = { ...card, horizons: card.horizons.map(h => ({ ...h, directional_observed: 0, excess_same: 0, hit_rate: null, missing_benchmark: 4 })) };
  assert.match(renderToStaticMarkup(createElement(loaded.exports.ScorecardPanel, { card: missing, loading: false, failed: false, onRetry: () => {} })), /4 次缺沪深300数据，未计入/);
  assert.equal(retried, false);
});
test("ETF 记录链到 ETF 页面、标出 ETF 并写明来源与基准含义", () => {
  const full = { ...record, session_id: "deb_fixture0001", debate_latency_ms: 1000, avg_score: 50, direction_distribution: {}, rating_distribution: {}, price_at_debate: null, user_action: null, user_action_at: null, actual_return_pct: null, actual_price: null, outcome: "pending", notes: "" };
  const etf = { ...full, record_id: "e", stock_code: "560780", stock_name: "半导体设备ETF", instrument_type: "etf" };
  const html = renderToStaticMarkup(loaded.exports.RetroRow({ record: etf, observation: { ...item, record_id: "e", stock_code: "560780", source: "sina" }, expanded: true, onToggle: () => {}, onDelete: () => {} }));
  assert.match(html, /href="\/etf\/560780"/); assert.match(html, />ETF</);
  assert.match(html, /新浪 · 不复权 · 场内价格，不是基金净值/); assert.match(html, /板块相对大盘/);
  const stock = renderToStaticMarkup(loaded.exports.RetroRow({ record: full, observation: item, expanded: true, onToggle: () => {}, onDelete: () => {} }));
  assert.match(stock, /href="\/stock\/300916"/); assert.doesNotMatch(stock, /基金净值|>ETF</);
});
test("观察来源只接受腾讯或新浪", async () => {
  const old = api.get;
  try {
    api.get = async () => [{ ...item, source: "sina" }] as never;
    assert.equal((await observation.readRetroObservations([record], new AbortController().signal))[0].source, "sina");
    api.get = async () => [{ ...item, source: "akshare" }] as never;
    await assert.rejects(observation.readRetroObservations([record], new AbortController().signal));
  } finally { api.get = old; }
});
