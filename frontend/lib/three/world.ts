/* 3D 世界的纯计算：地标布局、漏斗分层、星系排布、圆桌座位、涨跌配色。不依赖 three.js，便于测试。 */

export type Vec3 = [number, number, number];
export type LandmarkShape = "tower" | "globe" | "galaxy" | "funnel" | "star" | "vault" | "table" | "book" | "pulse" | "gear" | "scroll" | "coin";
export type Landmark = { route: string; label: string; shape: LandmarkShape; color: string; position: Vec3; hint: string };

/** 每个页面在 3D 世界里的位置。三个 3D 场景（漏斗、星系、圆桌）也在这里。 */
const SPOTS: Omit<Landmark, "position">[] = [
  { route: "/", label: "市场总览", shape: "tower", color: "#e8a33d", hint: "大盘指数与市场脉搏" },
  { route: "/3d/galaxy", label: "行业星系", shape: "galaxy", color: "#7aa2ff", hint: "每个行业一颗星球，点开看成分股" },
  { route: "/3d/funnel", label: "全市场漏斗", shape: "funnel", color: "#4fd1c5", hint: "5000 多只股票一层层筛到 10 只" },
  { route: "/3d/debate", label: "大师圆桌", shape: "table", color: "#f6ad55", hint: "看每位分析师怎么表态" },
  { route: "/search", label: "搜索与发现", shape: "globe", color: "#9f7aea", hint: "找股票、ETF 和涨幅榜" },
  { route: "/industries", label: "行业研究", shape: "book", color: "#68d391", hint: "行业与板块的二维详情" },
  { route: "/screening", label: "选股与对比", shape: "coin", color: "#f687b3", hint: "条件选股与横向对比" },
  { route: "/watchlist", label: "自选与跟踪", shape: "star", color: "#faf089", hint: "关注的股票和提醒" },
  { route: "/portfolio", label: "持仓与风险", shape: "vault", color: "#fc8181", hint: "手动持仓与风险" },
  { route: "/retro", label: "研究与复盘", shape: "scroll", color: "#90cdf4", hint: "过去的判断后来怎样了" },
  { route: "/data-status", label: "数据状态", shape: "pulse", color: "#c6f6d5", hint: "各数据源是否正常" },
  { route: "/settings", label: "设置", shape: "gear", color: "#cbd5e0", hint: "备份与每日优选订阅" },
];

export const WORLD_RADIUS = 9;

export function landmarks(radius = WORLD_RADIUS): Landmark[] {
  const n = SPOTS.length;
  return SPOTS.map((spot, i) => {
    const angle = (i / n) * Math.PI * 2 - Math.PI / 2;
    return { ...spot, position: [round(Math.cos(angle) * radius), 0, round(Math.sin(angle) * radius)] };
  });
}

/** 当前路径属于哪个地标（子页面归到父页面：/stock/xxx → 搜索；/sector/xxx → 行业研究）。 */
export function landmarkFor(pathname: string, list: Landmark[] = landmarks()): Landmark {
  const exact = list.find(l => l.route === pathname);
  if (exact) return exact;
  const prefix: [string, string][] = [["/stock/", "/search"], ["/etf/", "/search"], ["/sector/", "/industries"], ["/policy", "/industries"], ["/capital", "/portfolio"], ["/index", "/"]];
  const parent = prefix.find(([p]) => pathname.startsWith(p))?.[1] ?? "/";
  return list.find(l => l.route === parent) ?? list[0];
}

/** 是否是全屏 3D 场景页（不显示浮动内容面板）。 */
export const isScenePath = (pathname: string) => pathname.startsWith("/3d/");

/** 相机看向地标时的位置：在地标外侧、稍高处。 */
export function cameraFor(target: Vec3, distance = 10, height = 5.5): Vec3 {
  const [x, , z] = target;
  const len = Math.hypot(x, z) || 1;
  return [round(x + (x / len) * distance), height, round(z + (z / len) * distance)];
}

/* ── A 股配色：红涨绿跌 ── */
export const UP = "#e5534b";
export const DOWN = "#2ea043";
export const FLAT = "#8b949e";

export function changeColor(pct: number | null | undefined): string {
  if (pct == null || !Number.isFinite(pct) || Math.abs(pct) < 0.005) return FLAT;
  return pct > 0 ? UP : DOWN;
}

/** 涨跌幅映射到 0~1 的发光强度（±5% 封顶）。 */
export function changeIntensity(pct: number | null | undefined): number {
  if (pct == null || !Number.isFinite(pct)) return 0.2;
  return round(0.2 + Math.min(Math.abs(pct), 5) / 5 * 0.8);
}

/* ── 漏斗 ── */
export type FunnelLayer = { label: string; remaining: number; radius: number; y: number; particles: number };

/** 每一步筛选是一层圆环：半径按剩余数量开方缩放，顶层最宽；粒子数按剩余数量缩放并封顶，保证低配电脑不卡。 */
export function funnelLayers(steps: { label: string; remaining: number }[], opts = { topRadius: 6, minRadius: 0.6, height: 10, maxParticles: 1200 }): FunnelLayer[] {
  if (steps.length === 0) return [];
  const top = Math.max(1, ...steps.map(s => s.remaining));
  const gap = steps.length > 1 ? opts.height / (steps.length - 1) : 0;
  return steps.map((s, i) => {
    const share = Math.max(0, s.remaining) / top;
    return {
      label: s.label,
      remaining: s.remaining,
      radius: round(Math.max(opts.minRadius, Math.sqrt(share) * opts.topRadius)),
      y: round(opts.height / 2 - i * gap),
      particles: Math.min(s.remaining, Math.max(s.remaining > 0 ? 8 : 0, Math.round(share * opts.maxParticles))),
    };
  });
}

/** 候选股在漏斗底部排成一圈，分数高的更靠上。 */
export function candidateSpots(scores: number[], bottomY: number, radius = 2.2): Vec3[] {
  const n = scores.length;
  const max = Math.max(1, ...scores);
  return scores.map((score, i) => {
    const angle = (i / Math.max(1, n)) * Math.PI * 2;
    return [round(Math.cos(angle) * radius), round(bottomY - 2.2 + (score / max) * 1.2), round(Math.sin(angle) * radius)];
  });
}

/* ── 行业星系 ── */
export type Planet = { id: string; name: string; change_pct: number | null; fund_flow: number | null; position: Vec3; size: number; color: string };

/** 行业按资金流大小排成螺旋：资金流越大越靠中心、星球越大。 */
export function galaxyLayout(sectors: { id: string; name: string; change_pct: number | null; fund_flow: number | null }[], limit = 60): Planet[] {
  const ranked = [...sectors].sort((a, b) => Math.abs(b.fund_flow ?? 0) - Math.abs(a.fund_flow ?? 0)).slice(0, limit);
  const maxFlow = Math.max(1, ...ranked.map(s => Math.abs(s.fund_flow ?? 0)));
  const golden = Math.PI * (3 - Math.sqrt(5));
  return ranked.map((s, i) => {
    const r = 2.5 + Math.sqrt(i) * 2.1;
    const a = i * golden;
    const flow = Math.abs(s.fund_flow ?? 0) / maxFlow;
    return {
      ...s,
      position: [round(Math.cos(a) * r), round(Math.sin(i * 1.7) * 0.8), round(Math.sin(a) * r)],
      size: round(0.35 + Math.sqrt(flow) * 0.9),
      color: changeColor(s.change_pct),
    };
  });
}

/** 成分股绕行业星球的轨道：取资金流绝对值最大的若干只，分两到三圈。 */
export function satelliteOrbits(count: number, planetSize: number): { radius: number; angle: number; tilt: number }[] {
  return Array.from({ length: count }, (_, i) => {
    const ring = i % 3;
    return { radius: round(planetSize + 0.9 + ring * 0.7), angle: round((i / Math.max(1, count)) * Math.PI * 2 * 3), tilt: round((ring - 1) * 0.35) };
  });
}

/* ── 大师圆桌 ── */
export type Direction = "Bullish" | "Bearish" | "Neutral" | string | null | undefined;

export function directionLabel(d: Direction): string {
  return d === "Bullish" ? "看多" : d === "Bearish" ? "看空" : d === "Neutral" ? "中性" : "未给方向";
}

export function directionColor(d: Direction): string {
  return d === "Bullish" ? UP : d === "Bearish" ? DOWN : d === "Neutral" ? "#d29922" : FLAT;
}

export function seatPositions(n: number, radius = 3.4): { position: Vec3; facing: number }[] {
  return Array.from({ length: n }, (_, i) => {
    const angle = (i / Math.max(1, n)) * Math.PI * 2 + Math.PI / 2;
    return { position: [round(Math.cos(angle) * radius), 0, round(Math.sin(angle) * radius)], facing: round(-angle - Math.PI / 2) };
  });
}

function round(v: number): number {
  return Math.round(v * 1000) / 1000;
}
