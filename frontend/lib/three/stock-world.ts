/**
 * 个股 3D 世界的纯计算：把 K 线、资金流、财报这些数字换成 3D 坐标。
 * 不碰 three.js，方便用 node:test 测。真实数字始终随模型一起显示，这里只决定"摆在哪、多高"。
 */
import { DOWN, FLAT, UP } from "./world.ts";

export type Vec3 = [number, number, number];

/**
 * 展台围着中央报价台排一圈：K 线山脉、盘中战场、财务城市、大师圆桌、信任擂台、资金水库，
 * 再加上从二维个股页搬过来的资料馆（新闻、公告）和公司档案（业务、竞争、风险）。
 */
export type StationId = "kline" | "battle" | "finance" | "debate" | "trust" | "flow" | "archive" | "company" | "policy" | "holdings";
export interface Station { id: StationId; label: string; hint: string; position: Vec3 }
export const STATION_RADIUS = 9;
/** 展台台面半径 3.6：相邻两个圆心至少隔 7.6，展台多了就把圈放大，免得台面叠在一起。 */
export function stationRadius(count: number): number {
  if (count <= 6) return STATION_RADIUS;
  return round3(Math.max(STATION_RADIUS, 3.8 / Math.sin(Math.PI / count)));
}
/** ids 给了就只摆这几个展台（比如 ETF 只有 K 线和圆桌），按给的顺序均匀排一圈。 */
export function stations(ids?: StationId[]): Station[] {
  const all: [StationId, string, string][] = [
    ["kline", "K 线山脉", "最近的日线：每根立柱一天，红涨绿跌"],
    ["battle", "盘中战场", "最近一个交易日每分钟的价格（休市时就是上一个交易日）：光带在昨收平面上方是涨、下方是跌"],
    ["finance", "财务城市", "每条街一个财务指标，每栋楼一期财报"],
    ["debate", "大师圆桌", "AI 分析师们怎么看这只股票"],
    ["trust", "信任擂台", "每位分析师过去说得准不准（全部股票的整体战绩）"],
    ["flow", "资金水库", "主力资金每天流进流出多少"],
    ["archive", "资料馆", "公司新闻、官方公告和提及这只股票的报道，每条带出处和日期"],
    ["company", "公司档案", "做什么业务、在产业链哪一环、优势和竞争压力、要盯的风险（AI 整理，附出处）"],
    ["policy", "政策馆", "和这只股票相关的国家政策与报道（每篇带发布方、日期和原文），AI 通俗解读，以及人工核验的证据"],
  ];
  // 只在 ETF 世界摆的展台：个股默认列表不含
  const extra: [StationId, string, string][] = [
    ["holdings", "持仓馆", "这只 ETF 最近一期季报披露的前十大股票，柱子越高占净值越多（季度末数据，不是现在的持仓）"],
  ];
  const pool = [...all, ...extra];
  const list = ids ? ids.map(id => pool.find(x => x[0] === id)!).filter(Boolean) : all;
  const radius = stationRadius(list.length);
  return list.map(([id, label, hint], i) => {
    const a = (i / list.length) * Math.PI * 2;
    return { id, label, hint, position: [round3(Math.sin(a) * radius), 0, round3(Math.cos(a) * radius)] as Vec3 };
  });
}
const round3 = (v: number) => Math.round(v * 1000) / 1000;

/** 看某个展台时相机的位置：在展台外侧、稍高。 */
export function stationCamera(p: Vec3, distance = 12, height = 7): Vec3 {
  const len = Math.hypot(p[0], p[2]) || 1;
  return [p[0] + (p[0] / len) * distance, height, p[2] + (p[2] / len) * distance];
}

/* ── K 线山脉 ── */
export interface Bar { date: string; open: number; high: number; low: number; close: number; volume: number }
export interface Candle {
  date: string; bar: Bar; x: number; color: string;
  bodyY: number; bodyH: number; wickY: number; wickH: number; volumeH: number;
}
/** 最近 limit 天的 K 线排成一排：x 从左到右，价格映射到 0..height，成交量映射到 0..volumeHeight。 */
export function candleLayout(bars: Bar[], { width = 9, height = 3.6, volumeHeight = 0.8, limit = 60 } = {}): { candles: Candle[]; low: number; high: number; step: number } {
  const recent = bars.slice(-limit);
  if (!recent.length) return { candles: [], low: 0, high: 0, step: 0 };
  const low = Math.min(...recent.map(b => b.low));
  const high = Math.max(...recent.map(b => b.high));
  const span = high - low || high * 0.01 || 1;
  const maxVol = Math.max(...recent.map(b => b.volume)) || 1;
  const step = width / recent.length;
  const y = (p: number) => ((p - low) / span) * height;
  const candles = recent.map((bar, i) => {
    const top = y(Math.max(bar.open, bar.close));
    const bottom = y(Math.min(bar.open, bar.close));
    const bodyH = Math.max(top - bottom, 0.02); // 一字线也要看得见
    return {
      date: bar.date, bar, x: -width / 2 + step * (i + 0.5),
      color: bar.close > bar.open ? UP : bar.close < bar.open ? DOWN : FLAT,
      bodyY: (top + bottom) / 2, bodyH,
      wickY: (y(bar.high) + y(bar.low)) / 2, wickH: Math.max(y(bar.high) - y(bar.low), 0.01),
      volumeH: Math.max((bar.volume / maxVol) * volumeHeight, 0.005),
    };
  });
  return { candles, low, high, step };
}

/** n 日均线；不足 n 天的位置为 null（不画），不会拿不够的数据硬算。 */
export function movingAverage(closes: number[], n: number): (number | null)[] {
  let sum = 0;
  return closes.map((c, i) => {
    sum += c;
    if (i >= n) sum -= closes[i - n];
    return i >= n - 1 ? sum / n : null;
  });
}

/* ── 资金水库 ── */
export interface Flow { date: string; main_net_inflow: number; retail_net_inflow: number; institutional_net_inflow: number }
export interface FlowColumn { date: string; x: number; value: number; h: number; color: string }
/** 最近 limit 天主力净流入：流入向上（红），流出向下（绿），高度按最大绝对值缩放；level 是累计净流入占比（-1..1），给水位用。 */
export function flowColumns(flows: Flow[], { width = 7, height = 2.2, limit = 20 } = {}): { columns: FlowColumn[]; total: number; level: number } {
  const recent = flows.filter(f => Number.isFinite(f.main_net_inflow)).slice(-limit);
  if (!recent.length) return { columns: [], total: 0, level: 0 };
  const maxAbs = Math.max(...recent.map(f => Math.abs(f.main_net_inflow))) || 1;
  const step = width / recent.length;
  const total = recent.reduce((s, f) => s + f.main_net_inflow, 0);
  const grossTotal = recent.reduce((s, f) => s + Math.abs(f.main_net_inflow), 0) || 1;
  return {
    columns: recent.map((f, i) => ({
      date: f.date, x: -width / 2 + step * (i + 0.5), value: f.main_net_inflow,
      h: (f.main_net_inflow / maxAbs) * height,
      color: f.main_net_inflow > 0 ? UP : f.main_net_inflow < 0 ? DOWN : FLAT,
    })),
    total, level: total / grossTotal,
  };
}

/** 资金金额（单位：元）换成"亿/万"。1 亿 = 1e8 元。 */
export function yuan(v: number | null | undefined): string {
  if (v == null || !Number.isFinite(v)) return "—";
  const a = Math.abs(v);
  const sign = v > 0 ? "+" : v < 0 ? "-" : "";
  if (a >= 1e8) return `${sign}${(a / 1e8).toFixed(2)}亿`;
  if (a >= 1e4) return `${sign}${(a / 1e4).toFixed(0)}万`;
  return `${sign}${a.toFixed(0)}元`;
}

/* ── 财务城市 ── */
export interface Report {
  report_date: string; roe: number; gross_margin: number | null; net_profit_margin: number;
  revenue_growth: number; net_profit_growth: number; debt_ratio: number;
}
export type FinanceKey = "gross_margin" | "net_profit_margin" | "revenue_growth" | "net_profit_growth" | "debt_ratio";
/** 选这几项是因为它们跨季度可比：毛利率、净利率、负债率是比率；增长是同比。ROE 是年内累计，不同季度不能直接比，只在卡片里显示最新值。 */
export const FINANCE_STREETS: { key: FinanceKey; label: string; higherIsBetter: boolean }[] = [
  { key: "gross_margin", label: "毛利率", higherIsBetter: true },
  { key: "net_profit_margin", label: "净利率", higherIsBetter: true },
  { key: "revenue_growth", label: "营收同比", higherIsBetter: true },
  { key: "net_profit_growth", label: "净利同比", higherIsBetter: true },
  { key: "debt_ratio", label: "资产负债率", higherIsBetter: false },
];
export interface Building { key: FinanceKey; street: string; date: string; value: number | null; x: number; z: number; h: number; color: string; latest: boolean }
/**
 * 每条街一个指标（z 方向排开），每栋楼一期财报（x 方向按时间从旧到新）。
 * 每条街单独按最大绝对值缩放；负数（如营收下滑）楼往地下长，用绿色。缺数据的期不建楼（h=0, value=null）。
 */
export function financeGrid(reports: Report[], { limit = 8, spacingX = 0.9, spacingZ = 1.2, height = 3 } = {}): { buildings: Building[]; dates: string[] } {
  const recent = [...reports].filter(r => /^\d{4}-\d{2}-\d{2}$/.test(r.report_date)).sort((a, b) => a.report_date.localeCompare(b.report_date)).slice(-limit);
  const dates = recent.map(r => r.report_date);
  const buildings: Building[] = [];
  FINANCE_STREETS.forEach((street, si) => {
    const values = recent.map(r => { const v = r[street.key]; return v == null || !Number.isFinite(v) ? null : v; });
    const maxAbs = Math.max(0, ...values.map(v => (v == null ? 0 : Math.abs(v)))) || 1;
    values.forEach((value, i) => {
      buildings.push({
        key: street.key, street: street.label, date: dates[i], value,
        x: (i - (dates.length - 1) / 2) * spacingX,
        z: (si - (FINANCE_STREETS.length - 1) / 2) * spacingZ,
        h: value == null ? 0 : (value / maxAbs) * height,
        color: value == null ? FLAT : street.key === "debt_ratio" ? "#8fa3bf" : value >= 0 ? UP : DOWN,
        latest: i === dates.length - 1,
      });
    });
  });
  return { buildings, dates };
}

/** 报告期显示成 "2026Q3"、"2025年报"。 */
export function reportLabel(date: string): string {
  const [y, m] = date.split("-");
  return m === "12" ? `${y}年报` : `${y}Q${Math.ceil(Number(m) / 3)}`;
}

/* ── 展台转盘：圆线和相机固定，展台沿圆线转 ── */
/** 展台在圈上的角度（0 = 正前方，离观众最近的那一点）。 */
export function stationAngle(p: Vec3): number {
  return Math.atan2(p[0], p[2]);
}
/** 让角度为 a 的展台转到正前方，转盘要转到的角度：取离当前角度最近的那一圈，避免绕远路。 */
export function carouselTarget(current: number, a: number): number {
  const want = -a;
  const turn = Math.PI * 2;
  return want + Math.round((current - want) / turn) * turn;
}
/** 正前方展台的位置（转盘转好以后）。 */
export function frontPosition(radius: number): Vec3 {
  return [0, 0, radius];
}
