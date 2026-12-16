/** 3D K 线的指标层与金叉/死叉标注。指标用全部历史日线算（和二维图同一套公式），只取最近一段画出来。 */
import { chartIndicators, type CandleInput, type Value } from "../chart-indicators.ts";

export type SignalKind = "golden" | "death" | "overbought" | "oversold";
export type SignalLine = "ma" | "macd" | "kdj" | "rsi";
export interface Signal { index: number; date: string; line: SignalLine; kind: SignalKind; title: string; note: string; values: [string, string][]; /** 在价格跳变后 60 根以内：不复权数据的均线/指标此时会失真 */ distorted: boolean }
export interface PriceJump { index: number; date: string; from: number; to: number; pct: number }

/** A 股单日涨跌幅上限最多 30%（北交所），超过 35% 的单根跳变基本是拆分/合并/除权，不是真实涨跌。 */
export const JUMP_LIMIT = 0.35;
/** 跳变后多少根之内的指标受影响：最长的 MA60 要 60 根才能把跳变前的价格挤出去。 */
export const JUMP_SHADOW = 60;
export function priceJumps(rows: { date: string; close: number }[], limit = JUMP_LIMIT): PriceJump[] {
  const out: PriceJump[] = [];
  for (let i = 1; i < rows.length; i++) {
    const pct = rows[i].close / rows[i - 1].close - 1;
    if (Math.abs(pct) > limit) out.push({ index: i, date: rows[i].date, from: rows[i - 1].close, to: rows[i].close, pct: pct * 100 });
  }
  return out;
}

export const GOLDEN = "#f5c542";
export const DEATH = "#9aa7b8";

const f2 = (v: Value) => (v == null ? "—" : v.toFixed(2));

/** a 从下往上穿过 b → 金叉；从上往下 → 死叉。相等的那根不算，等真正分出上下才记（避免平着走时反复报）。 */
export function crossings(a: Value[], b: Value[]): { index: number; kind: "golden" | "death" }[] {
  const out: { index: number; kind: "golden" | "death" }[] = [];
  let last = 0;
  for (let i = 0; i < a.length; i++) {
    const x = a[i], y = b[i];
    if (x == null || y == null) { last = 0; continue; }
    const sign = Math.sign(x - y);
    if (sign === 0) continue;
    if (last !== 0 && sign !== last) out.push({ index: i, kind: sign > 0 ? "golden" : "death" });
    last = sign;
  }
  return out;
}

/** RSI 从界内进到 70 以上（超买）或 30 以下（超卖）的那一天。 */
export function rsiZones(rsi: Value[], high = 70, low = 30): { index: number; kind: "overbought" | "oversold" }[] {
  const out: { index: number; kind: "overbought" | "oversold" }[] = [];
  for (let i = 1; i < rsi.length; i++) {
    const p = rsi[i - 1], c = rsi[i];
    if (p == null || c == null) continue;
    if (p <= high && c > high) out.push({ index: i, kind: "overbought" });
    if (p >= low && c < low) out.push({ index: i, kind: "oversold" });
  }
  return out;
}

export interface IndicatorView {
  /** 画出来的最后 limit 根，下标都相对这一段 */
  dates: string[];
  ma5: Value[]; ma10: Value[]; ma20: Value[]; ma60: Value[];
  upper: Value[]; middle: Value[]; lower: Value[];
  dif: Value[]; dea: Value[]; histogram: Value[];
  k: Value[]; d: Value[]; j: Value[];
  rsi: Value[];
  signals: Signal[];
  /** 这一段里的价格跳变（下标相对这一段） */
  jumps: PriceJump[];
  /** 这一段有没有受跳变影响的部分（包括跳变在这一段之前、余波延续进来） */
  distorted: boolean;
}

/** 画 [end-limit, end) 这一段；end 不给就是最新。指标、信号都用全量 rows 算，翻到早期也不会因为窗口切断而失真。 */
export function indicatorView(rows: CandleInput[], { limit = 60, end = rows.length } = {}): IndicatorView {
  const all = chartIndicators(rows);
  const stop = Math.max(0, Math.min(rows.length, end));
  const start = Math.max(0, stop - limit);
  const cut = (v: Value[]) => v.slice(start, stop);
  const dates = rows.slice(start, stop).map(r => r.date);
  const signals: Signal[] = [];
  const allJumps = priceJumps(rows);
  const shadowed = (i: number) => allJumps.some(j => i >= j.index && i < j.index + JUMP_SHADOW);
  const add = (index: number, line: SignalLine, kind: SignalKind, title: string, note: string, values: [string, string][]) => {
    if (index >= start && index < stop) signals.push({ index: index - start, date: rows[index].date, line, kind, title, note, values, distorted: shadowed(index) });
  };
  for (const c of crossings(all.ma5, all.ma20)) add(c.index, "ma", c.kind, c.kind === "golden" ? "均线金叉" : "均线死叉",
    c.kind === "golden" ? "MA5 从下往上穿过 MA20：近 5 根 K 线的平均成本高过近 20 根。" : "MA5 从上往下穿过 MA20：近 5 根 K 线的平均成本低于近 20 根。",
    [["MA5", f2(all.ma5[c.index])], ["MA20", f2(all.ma20[c.index])]]);
  for (const c of crossings(all.dif, all.dea)) {
    const above = (all.dif[c.index] ?? 0) > 0;
    add(c.index, "macd", c.kind, `MACD ${above ? "零轴上" : "零轴下"}${c.kind === "golden" ? "金叉" : "死叉"}`,
      c.kind === "golden" ? "DIF 从下往上穿过 DEA：短期动能比中期强了。" : "DIF 从上往下穿过 DEA：短期动能比中期弱了。",
      [["DIF", f2(all.dif[c.index])], ["DEA", f2(all.dea[c.index])]]);
  }
  for (const c of crossings(all.k, all.d)) {
    const k = all.k[c.index] ?? 50, zone = k < 20 ? "低位" : k > 80 ? "高位" : "";
    add(c.index, "kdj", c.kind, `KDJ ${zone}${c.kind === "golden" ? "金叉" : "死叉"}`,
      c.kind === "golden" ? "K 线从下往上穿过 D 线：收盘价在近 9 根 K 线区间里的位置在抬高。" : "K 线从上往下穿过 D 线：收盘价在近 9 根 K 线区间里的位置在降低。",
      [["K", f2(all.k[c.index])], ["D", f2(all.d[c.index])], ["J", f2(all.j[c.index])]]);
  }
  for (const z of rsiZones(all.rsi)) add(z.index, "rsi", z.kind, z.kind === "overbought" ? "RSI 进入超买区" : "RSI 进入超卖区",
    z.kind === "overbought" ? "RSI14 升到 70 以上：近期上涨占比很高。" : "RSI14 降到 30 以下：近期下跌占比很高。",
    [["RSI14", f2(all.rsi[z.index])]]);
  signals.sort((a, b) => a.index - b.index);
  return { dates, ma5: cut(all.ma5), ma10: cut(all.ma10), ma20: cut(all.ma20), ma60: cut(all.ma60), upper: cut(all.upper), middle: cut(all.middle), lower: cut(all.lower),
    dif: cut(all.dif), dea: cut(all.dea), histogram: cut(all.histogram), k: cut(all.k), d: cut(all.d), j: cut(all.j), rsi: cut(all.rsi), signals,
    jumps: allJumps.filter(j => j.index >= start && j.index < stop).map(j => ({ ...j, index: j.index - start })),
    distorted: allJumps.some(j => j.index < stop && j.index + JUMP_SHADOW > start) };
}
