/** 不复权日线里的价格跳变（份额拆分/合并、大比例送转除权）。跳变本身不是真实涨跌，之后一段的均线和指标也会失真。 */

/** A 股单日涨跌幅上限最多 30%（北交所）；超过 35% 的单日变化基本只能是拆分、合并或除权。 */
export const JUMP_LIMIT = 0.35;
/** 跳变后多少根 K 线内的指标受影响：最长的 MA60 要 60 根才能把跳变前的价格挤出去。 */
export const JUMP_SHADOW = 60;

export interface PriceJump { date: string; from: number; to: number; pct: number }

/** 只对日线用：周线/月线的真实涨幅可能超过 35%。 */
export function priceJumps(daily: { date: string; close: number }[], limit = JUMP_LIMIT): PriceJump[] {
  const out: PriceJump[] = [];
  for (let i = 1; i < daily.length; i++) {
    const ratio = daily[i].close / daily[i - 1].close - 1;
    if (Math.abs(ratio) > limit) out.push({ date: daily[i].date, from: daily[i - 1].close, to: daily[i].close, pct: ratio * 100 });
  }
  return out;
}

/** 把日线跳变对到显示用的 K 线上（周线/月线取包含那一天的那根，即日期不早于跳变日的第一根）。 */
export function jumpMarkers(bars: { date: string }[], jumps: PriceJump[]): { date: string; jump: PriceJump }[] {
  return jumps.flatMap(jump => {
    const bar = bars.find(b => b.date >= jump.date);
    return bar ? [{ date: bar.date, jump }] : [];
  });
}

export const jumpPct = (j: PriceJump) => `${j.pct > 0 ? "+" : ""}${j.pct.toFixed(1)}%`;
