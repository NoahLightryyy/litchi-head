/**
 * 盘中战场、信任擂台、持仓金库、对比竞技场的纯布局计算。不碰 three.js，用 node:test 测。
 * 真实数字一直跟着模型显示在卡片里，这里只决定"摆在哪、多高、什么颜色"。
 */
import { DOWN, FLAT, UP } from "./world.ts";

export type Vec3 = [number, number, number];
const r3 = (v: number) => Math.round(v * 1000) / 1000;

/* ── 盘中战场：分时光带 ── */
/** 备用的五日分时只有价格没有成交量，这时 cumulative_volume 为 null，量柱整排不画（不编数）。 */
export interface MinutePoint { timestamp: string; close: number; cumulative_volume: number | null }
export interface Ribbon {
  points: Vec3[]; colors: string[]; refY: number | null; low: number; high: number;
  volumes: { x: number; h: number; color: string; from: string; to: string; volume: number }[];
}
/** 价格映射到 0..height；有昨收时把昨收也算进上下界，好画"昨收平面"。成交量按 bucket 分钟聚成柱子（由累计量相减，负值视为 0）。 */
export function minuteRibbon(points: MinutePoint[], ref: number | null, { width = 9, height = 3, buckets = 48, volumeHeight = 0.8 } = {}): Ribbon {
  const list = points.filter(p => Number.isFinite(p.close) && p.close > 0);
  if (!list.length) return { points: [], colors: [], refY: null, low: 0, high: 0, volumes: [] };
  const closes = list.map(p => p.close);
  const low = Math.min(...closes, ...(ref ? [ref] : [])), high = Math.max(...closes, ...(ref ? [ref] : []));
  const span = high - low || 1;
  const y = (v: number) => r3(((v - low) / span) * height);
  const x = (i: number) => r3(-width / 2 + (list.length === 1 ? 0.5 : i / (list.length - 1)) * width);
  const tone = (v: number) => (ref == null ? FLAT : v > ref ? UP : v < ref ? DOWN : FLAT);
  const per = Math.max(1, Math.ceil(list.length / buckets));
  const hasVolume = list.every(p => p.cumulative_volume != null && Number.isFinite(p.cumulative_volume));
  const raw: { x: number; v: number; color: string; from: string; to: string }[] = [];
  for (let i = 0; hasVolume && i < list.length; i += per) {
    const end = Math.min(list.length - 1, i + per - 1);
    const before = i === 0 ? 0 : list[i - 1].cumulative_volume ?? 0;
    const v = Math.max(0, (list[end].cumulative_volume ?? 0) - before);
    raw.push({ x: r3((x(i) + x(end)) / 2), v, color: tone(list[end].close), from: list[i].timestamp, to: list[end].timestamp });
  }
  const maxV = Math.max(...raw.map(b => b.v)) || 1;
  return {
    points: list.map((p, i) => [x(i), y(p.close), 0] as Vec3), colors: list.map(p => tone(p.close)),
    refY: ref == null ? null : y(ref), low, high,
    volumes: raw.map(b => ({ x: b.x, h: r3((b.v / maxV) * volumeHeight), color: b.color, from: b.from, to: b.to, volume: b.v })),
  };
}

/* ── 信任擂台 ── */
export interface TrustLike { agent_name: string; win_rate: number; brier_score: number; confidence_bias: number; trend_direction: "improving" | "declining" | "stable"; total_predictions: number; is_reliable: boolean }
export const RELIABLE = "#4fd1c5";
export const WATCHING = "#f6ad55";
/** 胜率高的站中间、往两边递减（像领奖台）；高度 0.3 + 胜率×3。颜色只表示"可靠/待观察"，不是涨跌。 */
export function trustPodiums<T extends TrustLike>(reports: T[], { spacing = 1.3 } = {}): { report: T; x: number; h: number; color: string; rank: number }[] {
  const sorted = [...reports].filter(r => Number.isFinite(r.win_rate)).sort((a, b) => b.win_rate - a.win_rate);
  return sorted.map((report, rank) => {
    const side = rank === 0 ? 0 : rank % 2 === 1 ? -Math.ceil(rank / 2) : Math.ceil(rank / 2);
    return { report, rank: rank + 1, x: r3(side * spacing), h: r3(0.3 + Math.min(1, Math.max(0, report.win_rate)) * 3), color: report.is_reliable ? RELIABLE : WATCHING };
  });
}
export function biasText(bias: number): string {
  return Math.abs(bias) < 0.1 ? "校准良好" : bias > 0 ? "过度自信" : "偏保守";
}

/* ── 持仓金库 ── */
export interface HoldingLike { id: string; name: string; sector: string; value: number; cost: number | null }
export const SECTOR_COLORS = ["#f6c945", "#7aa2f7", "#b49cf0", "#4fd1c5", "#f687b3", "#90cdf4", "#fbd38d", "#9ae6b4"];
/** 按自填行业分组、组内按金额从大到小，沿圆环排开；高度按占比（0.25 + 占比×5），所以一眼看出集中度。 */
export function vaultLayout<T extends HoldingLike>(holdings: T[], { radius = 4.6 } = {}) {
  const total = holdings.reduce((s, h) => s + (Number.isFinite(h.value) && h.value > 0 ? h.value : 0), 0);
  const groups = new Map<string, T[]>();
  for (const h of holdings) { const k = h.sector.trim() || "未分类"; groups.set(k, [...(groups.get(k) ?? []), h]); }
  const ordered = [...groups.entries()].map(([name, list]) => ({ name, list: [...list].sort((a, b) => b.value - a.value), value: list.reduce((s, h) => s + h.value, 0) })).sort((a, b) => b.value - a.value);
  const n = holdings.length;
  const items: { holding: T; x: number; z: number; h: number; share: number; color: string; angle: number; gain: number | null }[] = [];
  const sectors: { name: string; color: string; value: number; share: number; angle: number }[] = [];
  let i = 0;
  ordered.forEach((g, gi) => {
    const color = SECTOR_COLORS[gi % SECTOR_COLORS.length];
    const first = i;
    for (const h of g.list) {
      const angle = (i / Math.max(1, n)) * Math.PI * 2;
      const share = total > 0 ? h.value / total : 0;
      items.push({ holding: h, angle: r3(angle), x: r3(Math.sin(angle) * radius), z: r3(Math.cos(angle) * radius), h: r3(0.25 + share * 5), share, color, gain: h.cost == null ? null : h.value - h.cost });
      i++;
    }
    sectors.push({ name: g.name, color, value: g.value, share: total > 0 ? g.value / total : 0, angle: r3((((first + i - 1) / 2) / Math.max(1, n)) * Math.PI * 2) });
  });
  return { items, sectors, total };
}

/* ── 对比竞技场 ── */
export interface CompareRow { code: string; name: string; values: Record<string, number | null> }
/** 每个指标一排、每家公司一条跑道。柱高按该指标里绝对值最大的那家归一到 ±maxH；0 和缺值不画高度，单独标出来。 */
export function compareBars(rows: CompareRow[], keys: string[], { maxH = 1.8, spacingX = 1.7, spacingZ = 1.4 } = {}) {
  const bars: { code: string; key: string; x: number; z: number; h: number; value: number | null; flag: "ok" | "zero" | "missing" }[] = [];
  keys.forEach((key, ki) => {
    const vals = rows.map(r => r.values[key]).filter((v): v is number => typeof v === "number" && Number.isFinite(v) && v !== 0);
    const max = Math.max(0, ...vals.map(Math.abs)) || 1;
    rows.forEach((r, ri) => {
      const v = r.values[key];
      const flag = typeof v !== "number" || !Number.isFinite(v) ? "missing" : v === 0 ? "zero" : "ok";
      bars.push({ code: r.code, key, value: flag === "missing" ? null : (v as number), flag, h: flag === "ok" ? r3(((v as number) / max) * maxH) : 0,
        x: r3((ki - (keys.length - 1) / 2) * spacingX), z: r3((ri - (rows.length - 1) / 2) * spacingZ) });
    });
  });
  return bars;
}

/* ── 产业链 3D ── */
export interface ChainGraphNode { id: string; label: string; sub: string; detail: string; stockCode: string | null; sourceIds: string[] }
export interface ChainGraphEdge { source: string; target: string; text: string; sourceIds: string[] }
/**
 * 按"上游→下游"分层：没有上游的在第 0 层，其余在它所有上游的最深层 +1（有环时把回边忽略，不死循环）。
 * 同层节点上下排开；x 是层、y 是层内位置。
 */
export function chainLayout(nodes: { id: string }[], edges: { source: string; target: string }[], { gapX = 3.2, gapY = 1.9 } = {}): Map<string, Vec3> {
  const ids = new Set(nodes.map(n => n.id));
  const ups = new Map<string, string[]>(nodes.map(n => [n.id, []]));
  for (const e of edges) if (ids.has(e.source) && ids.has(e.target) && e.source !== e.target) ups.get(e.target)!.push(e.source);
  const depth = new Map<string, number>();
  const visiting = new Set<string>();
  const level = (id: string): number => {
    if (depth.has(id)) return depth.get(id)!;
    if (visiting.has(id)) return 0;
    visiting.add(id);
    const d = Math.max(-1, ...ups.get(id)!.map(level)) + 1;
    visiting.delete(id);
    depth.set(id, d);
    return d;
  };
  nodes.forEach(n => level(n.id));
  const layers = new Map<number, string[]>();
  for (const n of nodes) { const d = depth.get(n.id)!; layers.set(d, [...(layers.get(d) ?? []), n.id]); }
  const maxD = Math.max(0, ...layers.keys());
  const out = new Map<string, Vec3>();
  for (const [d, list] of layers) list.forEach((id, i) => out.set(id, [r3((d - maxD / 2) * gapX), r3(2.2 + ((list.length - 1) / 2 - i) * gapY), r3((i % 2 ? 0.6 : -0.6) * (list.length > 2 ? 1 : 0))]));
  return out;
}

/* ── 搜索与发现：雷达上的涨幅柱 ── */
/** 榜单第一名在最里圈，往外按名次沿螺旋排开；柱高按数值归一到 0.3..maxH（负值按 0.3）。 */
export function radarSpots(values: number[], { inner = 2.2, step = 0.9, maxH = 3.5 } = {}): { x: number; z: number; h: number }[] {
  const max = Math.max(0, ...values.filter(Number.isFinite)) || 1;
  const golden = Math.PI * (3 - Math.sqrt(5));
  return values.map((v, i) => {
    const r = inner + Math.sqrt(i) * step * 1.6, a = i * golden;
    return { x: r3(Math.cos(a) * r), z: r3(Math.sin(a) * r), h: r3(0.3 + Math.max(0, Number.isFinite(v) ? v : 0) / max * (maxH - 0.3)) };
  });
}

/* ── 行业研究：资金潮汐 ── */
export interface FlowSector { id: string; name: string; fund_flow: number | null; change_pct: number | null }
/** 净流入最多的 n 个排在右半圈往上长，净流出最多的 n 个在左半圈往下沉；高度按全体里绝对值最大的那个归一。没有资金数据的不画。 */
export function tideColumns<T extends FlowSector>(sectors: T[], { n = 12, radius = 6.5, maxH = 4 } = {}) {
  const valid = sectors.filter(s => typeof s.fund_flow === "number" && Number.isFinite(s.fund_flow) && s.fund_flow !== 0);
  const ins = valid.filter(s => s.fund_flow! > 0).sort((a, b) => b.fund_flow! - a.fund_flow!).slice(0, n);
  const outs = valid.filter(s => s.fund_flow! < 0).sort((a, b) => a.fund_flow! - b.fund_flow!).slice(0, n);
  const max = Math.max(1, ...[...ins, ...outs].map(s => Math.abs(s.fund_flow!)));
  const place = (list: T[], side: 1 | -1) => list.map((s, i) => {
    const a = (side === 1 ? 0 : Math.PI) + ((i + 0.5) / Math.max(1, n) - 0.5) * (Math.PI * 0.8) * side;
    return { sector: s, side, x: r3(Math.cos(a) * radius), z: r3(Math.sin(a) * radius), h: r3((Math.abs(s.fund_flow!) / max) * maxH * side) };
  });
  return [...place(ins, 1), ...place(outs, -1)];
}

/* ── 研究与复盘：时间长廊 ── */
export interface RetroLike { record_id: string; created_at: string; weighted_score: number; outcome: "correct" | "wrong" | "pending" }
export const OUTCOME_COLORS = { correct: "#4fd1c5", wrong: "#e07a5f", pending: "#8b949e" } as const;
/** 按时间从左到右（旧→新）沿一条微弯的长廊排；石碑高度 0.4 + 加权分/100×2.6。 */
export function corridor<T extends RetroLike>(records: T[], { spacing = 1.15 } = {}) {
  const sorted = [...records].sort((a, b) => a.created_at.localeCompare(b.created_at));
  const n = sorted.length;
  return sorted.map((r, i) => {
    const t = n <= 1 ? 0 : i / (n - 1) - 0.5;
    const score = Number.isFinite(r.weighted_score) ? Math.max(0, Math.min(100, r.weighted_score)) : 0;
    return { record: r, x: r3((i - (n - 1) / 2) * spacing), z: r3(-t * t * n * 0.9), h: r3(0.4 + (score / 100) * 2.6), color: OUTCOME_COLORS[r.outcome] ?? OUTCOME_COLORS.pending };
  });
}

/* ── 板块详情：板块城 ── */
export interface CityStock { code: string; name: string; change_pct: number | null }
/** 成分股按涨跌从高到低排成两圈（内圈 12 只），最多 36 只；涨的往上长、跌的往下沉，每 1% 高 0.3（±10% 封顶）。 */
export function sectorCity<T extends CityStock>(stocks: T[], { limit = 36 } = {}) {
  const list = [...stocks].filter(s => typeof s.change_pct === "number" && Number.isFinite(s.change_pct)).sort((a, b) => b.change_pct! - a.change_pct!).slice(0, limit);
  const inner = Math.min(12, list.length);
  return list.map((s, i) => {
    const ring = i < inner ? 0 : 1, k = ring ? i - inner : i, count = ring ? list.length - inner : inner;
    const a = (k / Math.max(1, count)) * Math.PI * 2 + (ring ? Math.PI / Math.max(1, count) : 0);
    const r = ring ? 7 : 4.2;
    return { stock: s, x: r3(Math.cos(a) * r), z: r3(Math.sin(a) * r), h: r3(Math.max(-10, Math.min(10, s.change_pct!)) * 0.3) };
  });
}
