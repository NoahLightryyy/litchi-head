/* 三个 3D 场景读取的后端数据：只做最小校验，数据不完整时宁可报错也不画半截。 */
import { api } from "../api/client.ts";

/* ── 漏斗 ── */
export type FunnelScore = { fundamental: number; valuation: number; activity: number; funds: number; total: number };
export type FunnelCandidate = {
  code: string; name: string; industry: string | null; score: FunnelScore;
  roe_pct: (number | null)[]; revenue_yoy_pct: (number | null)[]; profit_yoy_pct: (number | null)[];
  ocf_to_profit: number | null; debt_ratio_pct: number | null; latest_profit_yoy_pct: number | null;
  close: number | null; last_trade_date: string | null; pe_ttm: number | null; pe_percentile_5y: number | null;
  change_20d_pct: number | null; avg_amount_yi: number | null;
};
export type FunnelRun = {
  status: "idle" | "running" | "succeeded" | "failed"; message: string;
  started_at: string | null; finished_at: string | null;
  annual_report_dates: string[]; latest_report_date: string | null; margin_window: string | null;
  steps: { label: string; remaining: number }[]; candidates: FunnelCandidate[];
  warnings: string[]; sources: string[]; disclaimer: string;
};

const num = (v: unknown) => typeof v === "number" && Number.isFinite(v);
const numOrNull = (v: unknown) => v === null || v === undefined || num(v);

export function isFunnelRun(v: unknown): v is FunnelRun {
  if (!v || typeof v !== "object") return false;
  const r = v as Record<string, unknown>;
  if (!["idle", "running", "succeeded", "failed"].includes(r.status as string) || typeof r.message !== "string") return false;
  if (!Array.isArray(r.steps) || !Array.isArray(r.candidates) || !Array.isArray(r.warnings)) return false;
  if (!r.steps.every(s => s && typeof s.label === "string" && Number.isInteger(s.remaining) && s.remaining >= 0)) return false;
  for (let i = 1; i < r.steps.length; i++) if (r.steps[i].remaining > r.steps[i - 1].remaining) return false; // 漏斗只会越筛越少
  return r.candidates.every((c: Record<string, unknown>) => {
    const s = c?.score as Record<string, unknown> | undefined;
    return typeof c.code === "string" && /^\d{6}$/.test(c.code) && typeof c.name === "string" && !!s
      && ["fundamental", "valuation", "activity", "funds", "total"].every(k => num(s[k]))
      && numOrNull(c.close) && numOrNull(c.pe_ttm);
  });
}

export async function readFunnel(): Promise<FunnelRun> {
  const raw = await api.getRaw<unknown>("/funnel/latest");
  if (!isFunnelRun(raw)) throw new Error("漏斗结果不完整，请刷新");
  return raw;
}

export async function startFunnel(): Promise<{ accepted: boolean }> {
  return api.postRaw<{ accepted: boolean }>("/funnel/refresh", {});
}

/* ── 行业星系 ── */
export type SectorLite = { id: string; name: string; change_pct: number | null; fund_flow: number | null; category: string; as_of: string | null; source: string };
export type SectorStock = { code: string; name: string; price: number | null; change_pct: number | null; fund_flow: number | null };

export async function readSectors(): Promise<{ sectors: SectorLite[]; asOf: string | null; source: string | null }> {
  const raw = await api.getRaw<{ data?: unknown }>("/market/sectors");
  const list = Array.isArray(raw?.data) ? raw.data : null;
  if (!list) throw new Error("行业数据不完整，请刷新");
  const sectors = list.filter((s): s is SectorLite => !!s && typeof s.id === "string" && typeof s.name === "string" && numOrNull(s.change_pct) && numOrNull(s.fund_flow))
    .map(s => ({ id: s.id, name: s.name, change_pct: s.change_pct ?? null, fund_flow: s.fund_flow ?? null, category: String(s.category ?? ""), as_of: s.as_of ?? null, source: String(s.source ?? "") }));
  return { sectors, asOf: sectors[0]?.as_of ?? null, source: sectors[0]?.source ?? null };
}

/** history：东方财富断开、显示的是上次保存的数据时，说明是什么时候的数据；实时数据为 null。 */
export async function readSectorStocks(id: string): Promise<{ list: SectorStock[]; history: string | null }> {
  const raw = await api.getRaw<{ data?: { stocks?: unknown }; meta?: { status?: string; limitations?: { code: string; message: string }[] } }>(`/market/sector/${encodeURIComponent(id)}`);
  const list = raw?.data?.stocks;
  if (!Array.isArray(list)) throw new Error("成分股数据不完整");
  const history = raw.meta?.status === "stale"
    ? raw.meta.limitations?.find(l => l.code === "BOARD_SNAPSHOT_MAY_BE_DELAYED")?.message ?? "更新暂不可用，显示上次行情。"
    : null;
  const stocks = list.filter((s): s is SectorStock => !!s && typeof s.code === "string" && /^\d{6}$/.test(s.code) && typeof s.name === "string" && numOrNull(s.change_pct))
    .map(s => ({ code: s.code, name: s.name, price: s.price ?? null, change_pct: s.change_pct ?? null, fund_flow: s.fund_flow ?? null }));
  return { list: stocks, history };
}

/* ── 大师圆桌 ── */
export type DebateRecord = { session_id: string; stock_code: string; stock_name: string; instrument_type: string; created_at: string; consensus: string | null };
export type DebateAnalysis = { agent_name: string; skill_name: string; rating: string | null; score: number | null; confidence: number | null; summary: string | null; risk_warning: string | null; direction: string | null; success: boolean };
export type DebateTable = {
  session_id: string; stock_code: string; stock_name: string; instrument_type: string; analyses: DebateAnalysis[];
  vote: { consensus: string | null; weighted_score: number | null; confidence: number | null; total_votes: number | null };
};

export async function readDebateRecords(): Promise<DebateRecord[]> {
  const raw = await api.getRaw<{ data?: unknown }>("/retro/records");
  const list = Array.isArray(raw?.data) ? raw.data : null;
  if (!list) throw new Error("辩论记录不完整，请刷新");
  return list.filter((r): r is DebateRecord => !!r && typeof r.session_id === "string" && typeof r.stock_code === "string")
    .map(r => ({ session_id: r.session_id, stock_code: r.stock_code, stock_name: String(r.stock_name ?? r.stock_code), instrument_type: String(r.instrument_type ?? "stock"), created_at: String(r.created_at ?? ""), consensus: r.consensus ?? null }));
}

export async function readDebate(sessionId: string): Promise<DebateTable> {
  const raw = await api.getRaw<{ data?: Record<string, unknown> | null }>(`/debate/result/${encodeURIComponent(sessionId)}`);
  const d = raw?.data;
  if (!d || !Array.isArray(d.analyses)) throw new Error("这场辩论的结果不完整或已过期");
  const v = (d.vote_summary ?? {}) as Record<string, unknown>;
  const analyses = (d.analyses as Record<string, unknown>[]).map(a => ({
    agent_name: String(a.agent_name ?? ""), skill_name: String(a.skill_name ?? a.agent_name ?? "分析师"),
    rating: (a.rating as string) ?? null, score: num(a.score) ? (a.score as number) : null,
    confidence: num(a.confidence) ? (a.confidence as number) : null, summary: (a.summary as string) ?? null,
    risk_warning: (a.risk_warning as string) ?? null, direction: (a.direction as string) ?? null, success: a.success !== false,
  }));
  return {
    session_id: String(d.session_id), stock_code: String(d.stock_code), stock_name: String(d.stock_name ?? d.stock_code), instrument_type: String(d.instrument_type ?? "stock"), analyses,
    vote: { consensus: (v.consensus as string) ?? null, weighted_score: num(v.weighted_score) ? (v.weighted_score as number) : null, confidence: num(v.confidence) ? (v.confidence as number) : null, total_votes: num(v.total_votes) ? (v.total_votes as number) : null },
  };
}

export function fmt(v: number | null | undefined, digits = 1, suffix = ""): string {
  return v == null || !Number.isFinite(v) ? "—" : `${v.toFixed(digits)}${suffix}`;
}

/* ── 数据状态（发电站） ── */
export interface SourceStat { name: string; status: "healthy" | "empty" | "failed"; total_calls: number; failures: number; failure_rate: number; avg_latency_ms: number | null; last_error: string | null; last_success_ago_s: number | null }
/** 读 /health/data-source 的每个数据源统计；格式不对就报错，不猜。 */
export async function readSourceStats(): Promise<{ overall: string; sources: SourceStat[] }> {
  const raw = await api.getRaw<{ status?: unknown; stats?: Record<string, unknown> }>("/health/data-source");
  if (!raw || (raw.status !== "ok" && raw.status !== "degraded") || !raw.stats || typeof raw.stats !== "object") throw new Error("数据源诊断格式不对，请刷新");
  const sources: SourceStat[] = [];
  for (const [name, v] of Object.entries(raw.stats)) {
    if (name.startsWith("__") || !v || typeof v !== "object") continue;
    const r = v as Record<string, unknown>;
    if (r.current_status !== "healthy" && r.current_status !== "empty" && r.current_status !== "failed") continue;
    const n = (x: unknown) => (typeof x === "number" && Number.isFinite(x) ? x : null);
    sources.push({ name, status: r.current_status, total_calls: n(r.total_calls) ?? 0, failures: n(r.failures) ?? 0, failure_rate: n(r.failure_rate) ?? 0,
      avg_latency_ms: n(r.avg_latency_ms), last_error: typeof r.last_error === "string" ? r.last_error : null, last_success_ago_s: n(r.last_success_ago_s) });
  }
  return { overall: String(raw.status), sources: sources.sort((a, b) => (a.status === b.status ? a.name.localeCompare(b.name) : a.status === "failed" ? -1 : b.status === "failed" ? 1 : a.status === "empty" ? -1 : 1)) };
}
