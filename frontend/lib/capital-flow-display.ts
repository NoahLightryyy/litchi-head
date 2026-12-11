/**
 * 资金流金额（接口单位：元）换成带单位的文字。1 亿 = 1e8 元，1 万 = 1e4 元。
 * 正数带 "+"，负数带 "-"，0 和非有限数分别显示 "0元" 和 "—"。
 */
export function formatYuan(value: number): string {
  if (!Number.isFinite(value)) return "—";
  const abs = Math.abs(value);
  const sign = value > 0 ? "+" : value < 0 ? "-" : "";
  if (abs >= 1e8) return `${sign}${(abs / 1e8).toFixed(2)}亿`;
  if (abs >= 1e4) return `${sign}${(abs / 1e4).toFixed(0)}万`;
  return `${sign}${abs.toFixed(0)}元`;
}

/** A 股习惯：净流入红、净流出绿、0 或无效为灰。汇总卡片和明细共用，不按卡片类别固定颜色。 */
export function flowColorClass(value: number): string {
  if (!Number.isFinite(value) || value === 0) return "text-text-muted";
  return value > 0 ? "text-accent-red" : "text-accent-green";
}
