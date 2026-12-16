/* 3D 世界的纯计算：地标布局、漏斗分层、星系排布、圆桌座位、涨跌配色。不依赖 three.js，便于测试。 */

export type Vec3 = [number, number, number];
export type LandmarkShape = "tower" | "globe" | "galaxy" | "funnel" | "star" | "vault" | "table" | "book" | "pulse" | "gear" | "scroll" | "coin";
/** scene：这个页面另有一个全屏 3D 场景（比如市场总览的指数塔），在岛上可以直接进入。 */
export type Landmark = { route: string; label: string; shape: LandmarkShape; color: string; position: Vec3; hint: string; scene?: string };

/** 每个页面在 3D 世界里的位置。三个 3D 场景（漏斗、星系、圆桌）也在这里。 */
const SPOTS: Omit<Landmark, "position">[] = [
  { route: "/", label: "市场总览", shape: "tower", color: "#e8a33d", hint: "大盘指数与市场脉搏", scene: "/3d/market" },
  { route: "/3d/galaxy", label: "行业星系", shape: "galaxy", color: "#7aa2ff", hint: "每个行业一颗星球，点开看成分股" },
  { route: "/3d/funnel", label: "全市场漏斗", shape: "funnel", color: "#4fd1c5", hint: "5000 多只股票一层层筛到 10 只" },
  { route: "/3d/debate", label: "大师圆桌", shape: "table", color: "#f6ad55", hint: "看每位分析师怎么表态" },
  { route: "/search", label: "搜索与发现", shape: "globe", color: "#9f7aea", hint: "找股票、ETF 和涨幅榜", scene: "/3d/search" },
  { route: "/industries", label: "行业研究", shape: "book", color: "#68d391", hint: "板块资金流进流出", scene: "/3d/industries" },
  { route: "/screening", label: "选股与对比", shape: "coin", color: "#f687b3", hint: "条件选股与横向对比", scene: "/3d/screening" },
  { route: "/watchlist", label: "自选与跟踪", shape: "star", color: "#faf089", hint: "关注的股票和提醒", scene: "/3d/watchlist" },
  { route: "/portfolio", label: "持仓与风险", shape: "vault", color: "#fc8181", hint: "手动持仓与风险", scene: "/3d/portfolio" },
  { route: "/retro", label: "研究与复盘", shape: "scroll", color: "#90cdf4", hint: "过去的判断后来怎样了", scene: "/3d/retro" },
  { route: "/data-status", label: "数据状态", shape: "pulse", color: "#c6f6d5", hint: "各数据源是否正常", scene: "/3d/data" },
  { route: "/settings", label: "设置", shape: "gear", color: "#cbd5e0", hint: "备份与每日优选订阅", scene: "/3d/settings" },
];

export const WORLD_RADIUS = 9;

/**
 * 穿过各地标的那条光带是倾斜的：只绕 x 轴往观众这边倾，再整体抬高，最低点永远在正前方（+z，镜头那一侧）。
 * 光带和镜头都不动，地标沿着光带转（见 FRONT_ANGLE / carouselTarget）；地标转到哪儿就有多高。
 */
export const BAND_TILT: Vec3 = [0.26, 0, 0];
/** 光带上正对观众的角度：onBand(FRONT_ANGLE) 是光带最低、离镜头最近的点。 */
export const FRONT_ANGLE = Math.PI / 2;
/** 第 i 个地标在转盘不转时的角度。 */
export function bandBase(i: number, n: number): number {
  return (i / n) * Math.PI * 2 - Math.PI / 2;
}
/** 转盘要转到的角度，让角度为 a 的东西停在 front：取离当前角度最近的那一圈，不绕远路。 */
export function carouselTarget(current: number, a: number, front = 0): number {
  const want = front - a;
  const turn = Math.PI * 2;
  return want + Math.round((current - want) / turn) * turn;
}
/** 抬高多少：让光带最低点（正前方）始终离岛面约 0.25，倾角加大时后面那半圈会更高。 */
export const BAND_LIFT = 0.25 + WORLD_RADIUS * Math.sin(BAND_TILT[0]);
/** 光带上某个角度的点（和 three.js 的 Euler XYZ 旋转一致：先绕 z、再绕 y、最后绕 x）。 */
export function onBand(angle: number, radius = WORLD_RADIUS): Vec3 {
  const [b, , c] = BAND_TILT;
  const x = Math.cos(angle) * radius, z = Math.sin(angle) * radius;
  const x1 = x * Math.cos(c), y1 = x * Math.sin(c);
  return [round(x1), round(BAND_LIFT + y1 * Math.cos(b) - z * Math.sin(b)), round(y1 * Math.sin(b) + z * Math.cos(b))];
}

export function landmarks(radius = WORLD_RADIUS): Landmark[] {
  const n = SPOTS.length;
  return SPOTS.map((spot, i) => ({ ...spot, position: onBand(bandBase(i, n), radius) }));
}

/** 当前路径属于哪个地标（子页面归到父页面：/stock/xxx → 搜索；/sector/xxx → 行业研究）。 */
export function landmarkFor(pathname: string, list: Landmark[] = landmarks()): Landmark {
  const exact = list.find(l => l.route === pathname || l.scene === pathname);
  if (exact) return exact;
  const prefix: [string, string][] = [["/stock/", "/search"], ["/etf/", "/search"], ["/sector/", "/industries"], ["/policy", "/industries"], ["/capital", "/portfolio"], ["/index", "/"]];
  const parent = prefix.find(([p]) => pathname.startsWith(p))?.[1] ?? "/";
  return list.find(l => l.route === parent) ?? list[0];
}

/** 是否是全屏 3D 场景页（不显示浮动内容面板）。 */
export const isScenePath = (pathname: string) => pathname.startsWith("/3d/");

/** 相机看向地标时的位置：在地标外侧、稍高处。 */
/** 看地标时镜头离地标多远、多高（沿着岛的半径往外）。 */
export const CAMERA_DISTANCE = 10;
export const CAMERA_HEIGHT = 4.2;
export function cameraFor(target: Vec3, distance = CAMERA_DISTANCE, height = CAMERA_HEIGHT): Vec3 {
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

/** 涨的在上、跌的在下：每 1% 高 0.8，超过 ±10% 按 ±10% 算；没有涨跌数据的待在中间平面。 */
export const GALAXY_Y_PER_PCT = 0.8;
export function galaxyHeight(changePct: number | null): number {
  if (changePct == null || !Number.isFinite(changePct)) return 0;
  return round(Math.max(-10, Math.min(10, changePct)) * GALAXY_Y_PER_PCT);
}

/** 行业按资金流大小排成螺旋：资金流越大越靠中心、星球越大；高度按当天涨跌。 */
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
      position: [round(Math.cos(a) * r), galaxyHeight(s.change_pct), round(Math.sin(a) * r)],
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

/** 圆桌上分数柱的高度：分数 0..100 映射到 0..max，缺分数或越界都夹住，缺分数给一个很矮的柱子表示"没有"。 */
export function pillarHeight(score: number | null | undefined, max = 1.4): number {
  if (score == null || !Number.isFinite(score)) return 0.04;
  return Math.max(0.04, (Math.min(100, Math.max(0, score)) / 100) * max);
}

/** 气泡里只放论点开头：按字截断，超长加省略号。 */
export function excerpt(text: string | null | undefined, n = 60): string {
  const t = (text ?? "").replace(/\s+/g, " ").trim();
  return t.length > n ? `${t.slice(0, n)}…` : t;
}

/** 圆环仪表的弧度：0..100 → 0..2π，缺值为 0。 */
export function gaugeArc(value: number | null | undefined, full = 100): number {
  if (value == null || !Number.isFinite(value)) return 0;
  return (Math.min(full, Math.max(0, value)) / full) * Math.PI * 2;
}

/** 指数塔高度：基础高度 + 涨跌幅放大，±10% 封顶；跌的塔变矮但不会消失。 */
export function towerHeight(changePct: number | null | undefined, base = 3, perPct = 0.55): number {
  if (changePct == null || !Number.isFinite(changePct)) return base;
  return Math.max(0.6, base + Math.max(-10, Math.min(10, changePct)) * perPct);
}

/** 涨幅榜/跌幅榜各取 n 个，沿两段圆弧摆开：涨的在右（红），跌的在左（绿），高度按涨跌幅绝对值。 */
export interface Beacon { id: string; name: string; change_pct: number; position: Vec3; height: number; color: string }
export function sectorBeacons(sectors: { id: string; name: string; change_pct: number | null }[], n = 8, radius = 9): { up: Beacon[]; down: Beacon[] } {
  const valid = sectors.filter((s): s is { id: string; name: string; change_pct: number } => s.change_pct != null && Number.isFinite(s.change_pct));
  const sorted = [...valid].sort((a, b) => b.change_pct - a.change_pct);
  const up = sorted.filter(s => s.change_pct > 0).slice(0, n);
  const down = sorted.filter(s => s.change_pct < 0).reverse().slice(0, n);
  const place = (list: typeof valid, side: 1 | -1, color: string) => list.map((s, i) => {
    const a = list.length > 1 ? (i / (list.length - 1) - 0.5) * (Math.PI * 2 / 3) : 0; // -60°..+60°
    const position: Vec3 = [round(side * Math.cos(a) * radius), 0, round(Math.sin(a) * radius)];
    return { id: s.id, name: s.name, change_pct: s.change_pct, position, height: 0.4 + Math.min(Math.abs(s.change_pct), 10) * 0.35, color };
  });
  return { up: place(up, 1, UP), down: place(down, -1, DOWN) };
}

/** 数据源状态 → 颜色：正常青绿、没数据琥珀、失败红。注意这里是"健康度"配色，不是涨跌。 */
export type SourceStatus = "healthy" | "empty" | "failed";
export function sourceColor(status: SourceStatus): string {
  return status === "healthy" ? "#4fd1c5" : status === "empty" ? "#f6ad55" : "#f0645a";
}

/** 发电机排成两圈：最多 n 台，内圈 8 台、其余外圈。 */
export function generatorSpots(n: number): Vec3[] {
  return Array.from({ length: n }, (_, i) => {
    const inner = i < 8;
    const count = inner ? Math.min(n, 8) : n - 8;
    const k = inner ? i : i - 8;
    const r = inner ? 4.2 : 7.4;
    const a = (k / Math.max(1, count)) * Math.PI * 2 + (inner ? 0 : Math.PI / Math.max(1, count));
    return [round(Math.cos(a) * r), 0, round(Math.sin(a) * r)] as Vec3;
  });
}

/** 自选股轨道：每圈最多 6 颗，往外一圈半径 +2.2，同一圈均匀分布，每圈转速递减。 */
export function orbitSlots(n: number): { radius: number; phase: number; speed: number }[] {
  return Array.from({ length: n }, (_, i) => {
    const ring = Math.floor(i / 6);
    const inRing = Math.min(6, n - ring * 6);
    return { radius: 3 + ring * 2.2, phase: ((i % 6) / inRing) * Math.PI * 2 + ring * 0.5, speed: 0.25 / (1 + ring * 0.6) };
  });
}

/** 数据源内部名 → 中文名；没登记的显示原名，不猜。 */
const SOURCE_NAMES: Record<string, string> = {
  all_stocks: "全市场股票列表", capital_flow: "资金流向", dns_fallback: "备用 DNS", financials: "财务报表", valuation: "估值",
  funnel_margin_detail: "漏斗·两融明细", funnel_tencent_daily: "漏斗·腾讯日线", funnel_valuation_history: "漏斗·历史估值",
  "market_index:eastmoney": "大盘指数·东方财富", "market_index:sina": "大盘指数·新浪", "market_index:tencent": "大盘指数·腾讯",
};
export function sourceLabel(name: string): string { return SOURCE_NAMES[name] ?? name; }

/** 二维详情页在 3D 世界里对应的场景；没有对应就返回 null。 */
export function threeDTarget(pathname: string): string | null {
  const etf = /^\/etf\/(\d{6})(?:\/|$)/.exec(pathname)?.[1];
  if (etf) return `/3d/etf?code=${etf}`;
  const sector = /^\/sector\/([^/]+)\/?$/.exec(pathname)?.[1];
  if (sector) return `/3d/sector?id=${sector}`;
  return null;
}
