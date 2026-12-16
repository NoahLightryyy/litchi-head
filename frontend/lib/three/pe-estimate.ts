/**
 * 估算市盈率（TTM）＝最新价 ÷ 近四季每股收益。用户 2026-12-13 选定此口径。
 * 近四季 EPS：年报直接用全年；否则 本期累计 + 上年全年 − 上年同期。缺任一期返回 null，不猜。
 * 局限：各期 EPS 按当期加权股本计算，股本变化（增发、送转）时与「总市值÷净利润」略有出入。
 */
export type EpsRow = { report_date: string; eps: number | null };
export type PeEstimate =
  | { kind: "ok"; pe: number; epsTtm: number; price: number; periods: string[] }
  | { kind: "loss"; epsTtm: number; periods: string[] }
  | { kind: "missing"; reason: string };

export function epsTtm(rows: EpsRow[]): { value: number; periods: string[] } | null {
  const byDate = new Map(rows.filter(r => typeof r.eps === "number" && Number.isFinite(r.eps)).map(r => [r.report_date, r.eps as number]));
  const latest = [...byDate.keys()].sort().at(-1);
  if (!latest) return null;
  const year = Number(latest.slice(0, 4));
  const md = latest.slice(5);
  if (md === "12-31") return { value: byDate.get(latest)!, periods: [latest] };
  const annual = `${year - 1}-12-31`;
  const prior = `${year - 1}-${md}`;
  if (!byDate.has(annual) || !byDate.has(prior)) return null;
  return { value: byDate.get(latest)! + byDate.get(annual)! - byDate.get(prior)!, periods: [latest, annual, prior] };
}

export function estimatePe(price: number | null | undefined, rows: EpsRow[]): PeEstimate {
  if (typeof price !== "number" || !Number.isFinite(price) || price <= 0) return { kind: "missing", reason: "缺少最新价" };
  const ttm = epsTtm(rows);
  if (!ttm) return { kind: "missing", reason: "缺少上年年报或上年同期的每股收益，凑不齐近四季" };
  if (ttm.value <= 0) return { kind: "loss", epsTtm: ttm.value, periods: ttm.periods };
  return { kind: "ok", pe: price / ttm.value, epsTtm: ttm.value, price, periods: ttm.periods };
}
