/** Explicit UI translations; source content is never machine-translated implicitly. */
import { EN_GENERATED } from "./messages/en.ts";
export type Locale = "zh-CN" | "en";
export const LOCALE_COOKIE = "litchi-locale";
export function normalizeLocale(value: unknown): Locale { return value === "en" ? "en" : "zh-CN"; }
export const EN_MESSAGES: Readonly<Record<string, string>> = {
  "搜索与发现": "Search & discover",
  "市场总览": "Market overview", "行业研究": "Industry research", "选股与对比": "Screen & compare",
  "自选与跟踪": "Watchlist", "持仓与风险": "Portfolio & risk", "研究与复盘": "Research & review",
  "数据状态": "Data status", "设置": "Settings", "工具与设置": "Tools & settings",
  "最近浏览": "Recently viewed", "暂无记录": "No recent activity", "个股": "Stock", "板块": "Sector",
  "板块研究 · 新浪分类": "Sector research · Sina categories", "数据来源": "Data source",
  "网络已断开，数据可能无法更新": "You are offline. Data may not update.",
  "正在连接后端服务...": "Connecting to the backend…", "后端服务未连接 — 请启动后端服务（port 8000）": "Backend disconnected — start the backend service (port 8000)",
  "重试": "Retry", "部分服务降级": "Some services are degraded", "后端已连接，部分服务状态异常": "Backend connected; some services are unavailable",
  "后端已连接，诊断信息暂不可用": "Backend connected; diagnostics are temporarily unavailable",
  "连接中": "Connecting", "已连接": "Connected", "诊断不可用": "Diagnostics unavailable", "部分异常": "Partially degraded", "未连接": "Disconnected",
  "已连接 · 数据受限": "Connected · Some data unavailable", "已连接 · 诊断暂缺": "Connected · Diagnostics unavailable",
  "股票搜索目录": "Stock search directory", "股票名称搜索暂不可用": "Stock name search unavailable",
  "股票名称搜索可能不完整": "Stock name search may be incomplete",
  "指数已使用备用来源": "Indices available from an alternative source",
  "技术分析": "Technical analysis", "资金流向": "Capital flows", "财务分析": "Financial analysis", "流派分析": "Investment perspectives", "信任度": "Reliability",
  "报价暂未取得": "Quote temporarily unavailable", "正在获取…": "Loading…", "重新获取报价": "Retry quote",
  "报价来源暂时不可用，可稍后重试。公司资料和K线仍可单独查看。": "Quote providers are temporarily unavailable. Retry later; company information and charts remain independent.",
  "刷新未成功，先显示上次报价，请留意报价时间。": "Refresh failed. Showing the previous quote; check its timestamp.",
  "AI 投资决策平台": "AI investment research platform",
  "语言偏好仅在本次页面生效，浏览器未允许保存。": "This language applies to the current page only; your browser did not allow saving the preference.",
};
const CJK = /[一-鿿]/;
const MAX_PATTERN_TEXT = 160;

type Pattern = { re: RegExp; en: string; fixed: number };
let patterns: Pattern[] | null = null;
const cache = new Map<string, string>();

/** 句式（含 {0}…）编译成正则：固定文字要有足够中文，避免「{0}的{1}」这种句式吞掉任意句子。 */
function compilePatterns(): Pattern[] {
  const list: Pattern[] = [];
  for (const [zh, en] of Object.entries(EN_GENERATED)) {
    if (!/\{\d+\}/.test(zh)) continue;
    const parts = zh.split(/\{\d+\}/);
    const fixedCjk = parts.join("").match(/[一-鿿]/g)?.length ?? 0;
    const open = zh.startsWith("{") && zh.endsWith("}") && /^\{\d+\}/.test(zh) && /\{\d+\}$/.test(zh);
    if (fixedCjk < (open ? 3 : 2)) continue;
    const order = [...zh.matchAll(/\{(\d+)\}/g)].map(m => Number(m[1]));
    const body = parts.map(p => p.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")).join("(.+?)");
    const re = new RegExp(`^${body}$`, "s");
    const en2 = en.replace(/\{(\d+)\}/g, (_w, i: string) => `\u0000${order.indexOf(Number(i))}\u0000`);
    list.push({ re, en: en2, fixed: fixedCjk });
  }
  return list.sort((a, b) => b.fixed - a.fixed); // 固定文字越多越具体，优先匹配
}

const UNIT: Readonly<Record<string, number>> = { "万亿": 1e12, "亿": 1e8, "万": 1e4 };

/** 76.3亿 → 7.63B，496.8万 → 4.97M：按数值换算，不是只换字面。 */
function englishAmount(value: number, unit: string, currency: boolean): string {
  const n = value * UNIT[unit];
  const abs = Math.abs(n);
  const [scaled, suffix] = abs >= 1e12 ? [n / 1e12, "T"] : abs >= 1e9 ? [n / 1e9, "B"] : abs >= 1e6 ? [n / 1e6, "M"] : abs >= 1e3 ? [n / 1e3, "K"] : [n, ""];
  const digits = Math.abs(scaled) >= 100 ? 0 : Math.abs(scaled) >= 10 ? 1 : 2;
  return `${Number(scaled.toFixed(digits))}${suffix}${currency ? " CNY" : ""}`;
}

/** 英文句子里常见的中文小片段（单位、括注、来源名）。只在英文界面、已翻译或无整句译文时使用。 */
const FRAGMENTS: readonly [RegExp, string | ((...m: string[]) => string)][] = [
  [/([+-]?\d+(?:\.\d+)?)\s*(万亿|亿|万)(元)?/g, (_m, v, unit, yuan) => englishAmount(Number(v), unit, Boolean(yuan))],
  [/（北京时间）/g, " (Beijing time)"], [/北京时间/g, "Beijing time"],
  [/（(\d+) ?次）/g, " (×$1)"], [/(\d+) ?次/g, "$1 times"],
  [/(\d+) ?只/g, "$1 stocks"], [/(\d+) ?个/g, "$1"], [/(\d+) ?条/g, "$1 items"], [/(\d+) ?天/g, "$1 days"],
  [/新浪/g, "Sina"], [/腾讯/g, "Tencent"], [/东方财富/g, "Eastmoney"], [/同花顺/g, "THS"], [/巨潮资讯/g, "CNINFO"],
  [/＋/g, " + "], [/（/g, " ("], [/）/g, ")"], [/：/g, ": "], [/，/g, ", "], [/；/g, "; "], [/、/g, ", "], [/。/g, ". "],
];

/** 只在处理后不再含中文时采用（避免把中文新闻标题改成中英混杂）；否则只换算金额单位。 */
function polishFragments(text: string): string {
  if (!CJK.test(text) && !/[（）：，；、。＋]/.test(text)) return text;
  let out = text;
  for (const [re, rep] of FRAGMENTS) out = out.replace(re, rep as never);
  out = out.replace(/ {2,}/g, " ").replace(/\( /g, "(").replace(/ +([).,;:])/g, "$1");
  return CJK.test(out) ? text : out;
}

const SEGMENT = /(；|。|\s+\|\s+|\s+·\s+)/;

/** 后端常把几句提示用「；」「。」「|」「·」拼在一起：逐句翻译，只要有一句译出来就采用（没译出的句子保持原样）。 */
function translateSegments(text: string, depth: number): string | undefined {
  const parts = text.split(SEGMENT);
  if (parts.length < 3) return undefined;
  let changed = false;
  const out = parts.map((part, i) => {
    if (i % 2 === 1) return part === "；" ? "; " : part === "。" ? ". " : part.includes("·") ? " · " : " | ";
    if (!part.trim()) return part;
    const en = toEnglish(part, depth + 1);
    if (en !== part) changed = true;
    return en;
  });
  return changed ? out.join("").replace(/\s+$/, "") : undefined;
}

const EDGE = /^[\s·•\-–—:：、|]+|[\s·•:：、|]+$/g;

function lookupExact(text: string): string | undefined {
  if (Object.hasOwn(EN_MESSAGES, text)) return EN_MESSAGES[text];
  if (Object.hasOwn(EN_GENERATED, text)) return EN_GENERATED[text];
  const core = text.replace(EDGE, "");
  if (core !== text && core) {
    const hit = lookupExact(core);
    if (hit !== undefined) return text.slice(0, text.indexOf(core)) + hit + text.slice(text.indexOf(core) + core.length);
  }
  return undefined;
}

/** 英文界面：整句对照 → 句式匹配（变量部分若是已知词也翻译）→ 原样中文。中文界面直接返回原文。 */
function toEnglish(text: string, depth = 0): string {
  if (!CJK.test(text) || depth > 3) return text;
  const core = text.replace(EDGE, "");
  if (core && core !== text) {
    // 「 · 报价时间 …」这类前后带分隔符的片段：只翻中间，分隔符原样保留
    const start = text.indexOf(core);
    return text.slice(0, start) + toEnglish(core, depth + 1) + text.slice(start + core.length);
  }
  const exact = lookupExact(text);
  if (exact !== undefined) return exact;
  if (text.length > MAX_PATTERN_TEXT) return translateSegments(text, depth) ?? polishFragments(text);
  const hit = cache.get(text);
  if (hit !== undefined) return hit;
  patterns ??= compilePatterns();
  let out = text;
  for (const p of patterns) {
    const m = p.re.exec(text);
    if (!m) continue;
    out = p.en.replace(/\u0000(\d+)\u0000/g, (_w, i: string) => {
      const value = m[Number(i) + 1] ?? "";
      return toEnglish(value, depth + 1);
    });
    break;
  }
  if (out === text) out = translateSegments(text, depth) ?? polishFragments(text);
  if (cache.size > 5000) cache.clear();
  cache.set(text, out);
  return out;
}

/** 占位符 {0}、{1}… 按 vars 顺序替换；词典没有的句子原样显示中文（界面文字之外的内容不在这里机器翻译）。 */
export function translate(locale: Locale, text: string, vars?: readonly unknown[]): string {
  const out = locale === "en" ? (Object.hasOwn(EN_MESSAGES, text) ? EN_MESSAGES[text] : toEnglish(text)) : text;
  if (!vars?.length) return out;
  return out.replace(/\{(\d+)\}/g, (_whole, index: string) => {
    const value = vars[Number(index)];
    const shown = value === undefined || value === null ? "" : String(value);
    return locale === "en" ? (lookupExact(shown) ?? polishFragments(shown)) : shown;
  });
}
