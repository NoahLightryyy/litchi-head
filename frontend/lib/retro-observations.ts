import { api } from "./api/client.ts";
import type { RetroRecord } from "./types/retro.ts";

export type Alignment = "same" | "opposite" | "flat" | "no_direction";
export interface RetroHorizon {
  trading_days: 5 | 20 | 60; status: "observed" | "waiting";
  end_date: string | null; end_price: number | null; change_pct: number | null;
  benchmark_change_pct: number | null; excess_pct: number | null; excess_alignment: Alignment | null;
}
export interface RetroObservation {
  record_id: string; stock_code: string;
  status: "observed" | "waiting" | "unavailable" | "not_found";
  message: string; recorded_date: string | null; baseline_date: string | null; latest_date: string | null;
  baseline_price: number | null; latest_price: number | null; change_pct: number | null;
  alignment: "same" | "opposite" | "flat" | "no_direction" | null;
  source: "tencent" | "sina"; price_basis: "raw"; baseline_method: "first_available_close_on_or_after_record_date";
  fetched_at: string | null;
  benchmark: "csi300"; benchmark_status: "ok" | "unavailable" | null;
  benchmark_change_pct: number | null; excess_pct: number | null; excess_alignment: Alignment | null;
  horizons: RetroHorizon[];
}
export const excessLabel = { same: "相对大盘与判断同向", opposite: "相对大盘与判断反向", flat: "与大盘持平", no_direction: "当时未给明确方向" };
const close = (a: number, b: number) => Math.abs(a - b) <= 0.00011;
function checkHorizon(item: RetroObservation, h: RetroHorizon): boolean {
  if (![5, 20, 60].includes(h?.trading_days)) return false;
  if (h.status === "waiting") return h.change_pct == null && h.excess_pct == null;
  if (h.status !== "observed" || item.baseline_price == null || item.baseline_date == null) return false;
  if (!/^\d{4}-\d{2}-\d{2}$/.test(h.end_date ?? "") || (h.end_date ?? "") <= item.baseline_date) return false;
  if (!Number.isFinite(h.end_price) || (h.end_price ?? 0) <= 0 || !Number.isFinite(h.change_pct)) return false;
  if (!close(h.change_pct as number, ((h.end_price as number) / item.baseline_price - 1) * 100)) return false;
  if (h.excess_pct == null) return h.excess_alignment == null;
  return Number.isFinite(h.benchmark_change_pct) && close(h.excess_pct, (h.change_pct as number) - (h.benchmark_change_pct as number))
    && Object.hasOwn(excessLabel, h.excess_alignment ?? "");
}
export const observationLabel = { same: "目前与判断同向", opposite: "目前与判断反向", flat: "收盘价暂未变化", no_direction: "当时未给明确方向" };
export async function readRetroObservations(records: Pick<RetroRecord, "record_id" | "stock_code">[], signal: AbortSignal): Promise<RetroObservation[]> {
  const raw = await api.get<unknown>("/retro/observations", { record_ids: records.map(r => r.record_id).join(",") }, { signal });
  if (!Array.isArray(raw) || raw.length !== records.length) throw new Error("市场观察暂时不完整，请刷新");
  const seen = new Set<string>();
  for (const item of raw) {
    const record = records.find(r => r.record_id === item?.record_id);
    if (!record || seen.has(item.record_id) || (item.status !== "not_found" && record.stock_code !== item.stock_code)
      || !["observed", "waiting", "unavailable", "not_found"].includes(item.status)
      || !["tencent", "sina"].includes(item.source) || item.price_basis !== "raw" || typeof item.message !== "string"
      || item.baseline_method !== "first_available_close_on_or_after_record_date") throw new Error("市场观察和研究记录没有对上");
    seen.add(item.record_id);
    if (item.status === "observed" && (
      !/^\d{4}-\d{2}-\d{2}$/.test(item.baseline_date) || !/^\d{4}-\d{2}-\d{2}$/.test(item.latest_date)
      || item.latest_date <= item.baseline_date || !Number.isFinite(item.baseline_price) || item.baseline_price <= 0
      || !Number.isFinite(item.latest_price) || item.latest_price <= 0 || !Number.isFinite(item.change_pct)
      || Math.abs(item.change_pct - (item.latest_price / item.baseline_price - 1) * 100) > 0.00011
      || !Object.hasOwn(observationLabel, item.alignment))) throw new Error("市场观察的价格或日期不完整");
    if (item.status === "observed" && (!Array.isArray(item.horizons) || item.horizons.length !== 3
      || !item.horizons.every((h: RetroHorizon) => checkHorizon(item, h)))) throw new Error("固定周期的观察不完整");
  }
  return raw;
}

export interface GroupScore { count: number; avg_excess_pct: number | null }
export interface HorizonScore {
  trading_days: 5 | 20 | 60; directional_observed: number; excess_same: number; hit_rate: number | null;
  waiting: number; missing_benchmark: number; bullish: GroupScore; bearish: GroupScore; neutral: GroupScore;
}
export interface RetroScorecard {
  benchmark: "csi300"; records_total: number; independent_calls: number; unavailable: number;
  horizons: HorizonScore[]; min_sample: number; sample_sufficient: boolean; sample_note: string;
}
export function isScorecard(raw: unknown): raw is RetroScorecard {
  const card = raw as RetroScorecard;
  return !!card && typeof card === "object" && card.benchmark === "csi300" && Array.isArray(card.horizons)
    && card.horizons.length === 3 && typeof card.sample_note === "string"
    && card.horizons.every(h => Number.isInteger(h.directional_observed) && h.excess_same <= h.directional_observed
      && (h.hit_rate == null ? h.directional_observed === 0 : close(h.hit_rate, h.excess_same / h.directional_observed)));
}
export async function readRetroScorecard(signal: AbortSignal): Promise<RetroScorecard> {
  const raw = await api.get<unknown>("/retro/scorecard", undefined, { signal });
  if (!isScorecard(raw)) throw new Error("复盘成绩不完整，请刷新");
  return raw;
}
