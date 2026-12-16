"use client";

import { T } from "@/components/shared/t";
import { useState, useEffect, useMemo, useSyncExternalStore } from "react";
import { BackendStatusIndicator, HeaderStatusDot } from "@/components/shared/backend-status";
import { usePathname, useRouter } from "next/navigation";
import dynamic from "next/dynamic";
import { isScenePath, landmarkFor, landmarks, threeDTarget } from "@/lib/three/world";
import { StockWorldView } from "@/components/three/stock-world-view";
import { LanguageSelect, useLocale } from "@/components/shared/locale-provider";
import Link from "next/link";

/* ── 路径 → 标题 映射 ── */
function useRouteMeta(pathname: string): { title: string } {
  const { t } = useLocale();
  if (pathname === "/") return { title: t("市场总览") };
  const titles: Record<string, string> = { "/search": "搜索与发现", "/policy": "政策与国家战略", "/capital": "本金策略对照", "/screening": "选股与对比", "/watchlist": "自选与跟踪", "/portfolio": "持仓与风险", "/data-status": "数据状态", "/settings": "设置", "/3d/funnel": "全市场漏斗", "/3d/galaxy": "行业星系", "/3d/debate": "大师圆桌", "/3d/market": "市场总览 · 3D", "/3d/watchlist": "自选与跟踪 · 3D", "/3d/data": "数据状态 · 3D", "/3d/portfolio": "持仓与风险 · 3D", "/3d/screening": "选股与对比 · 3D", "/3d/chain": "产业链 · 3D", "/3d/search": "搜索与发现 · 3D", "/3d/industries": "行业研究 · 3D", "/3d/retro": "研究与复盘 · 3D", "/3d/settings": "设置 · 3D", "/3d/etf": "ETF · 3D", "/3d/kline": "K 线馆 · 3D", "/3d/sector": "板块 · 3D" };
  if (titles[pathname]) return { title: t(titles[pathname]) };
  if (pathname === "/industries") return { title: t("行业研究") };
  if (pathname === "/retro") return { title: t("研究与复盘") };
  if (pathname.startsWith("/sector/sina/")) return { title: t("板块研究 · 新浪分类") };
  if (pathname.startsWith("/sector/"))
    return { title: `${t("板块")} · ${pathname.slice(8)}` };
  if (pathname.startsWith("/etf/")) return { title: `ETF · ${pathname.slice(5)}` };
  if (pathname.startsWith("/stock/"))
    return { title: `${t("个股")} · ${pathname.slice(7)}` };
  return { title: pathname };
}

/** 全局网络状态 */
function subscribeToOnlineStatus(onStoreChange: () => void): () => void {
  window.addEventListener("online", onStoreChange);
  window.addEventListener("offline", onStoreChange);
  return () => {
    window.removeEventListener("online", onStoreChange);
    window.removeEventListener("offline", onStoreChange);
  };
}

function useOnlineStatus(): boolean {
  return useSyncExternalStore(
    subscribeToOnlineStatus,
    () => navigator.onLine,
    () => true,
  );
}

/* ── 3D 世界外壳（实验版本） ── */
const HubWorld = dynamic(() => import("@/components/three/hub-world").then(m => m.HubWorld), {
  ssr: false,
  loading: () => <div className="absolute inset-0 grid place-items-center text-sm text-white/50"><T s={"正在搭建 3D 世界…"} /></div>,
});

const MODE_KEY = "litchi-view-mode";
const MODE_EVENT = "litchi-view-mode";
type ViewMode = "3d" | "2d";

function subscribeMode(cb: () => void) {
  window.addEventListener(MODE_EVENT, cb);
  window.addEventListener("storage", cb);
  return () => { window.removeEventListener(MODE_EVENT, cb); window.removeEventListener("storage", cb); };
}
function readMode(): ViewMode {
  try { return localStorage.getItem(MODE_KEY) === "2d" ? "2d" : "3d"; } catch { return "3d"; }
}
/** 3D 场景里的"打开原来的…页"链接：下一个页面进来时直接展开页面面板（首页默认是收起的）。 */
let panelOnNextPage = false;
export function openPanelOnNextPage() { panelOnNextPage = true; }
function panelRequested(): boolean { return panelOnNextPage; }
function clearPanelRequest() { panelOnNextPage = false; }

export function setViewMode(mode: ViewMode) {
  try { localStorage.setItem(MODE_KEY, mode); } catch { /* 存储不可用时只在本次生效 */ }
  window.dispatchEvent(new Event(MODE_EVENT));
}

let webglCache: boolean | null = null;
function hasWebGL(): boolean {
  if (webglCache !== null) return webglCache;
  try {
    const canvas = document.createElement("canvas");
    webglCache = !!(canvas.getContext("webgl2") || canvas.getContext("webgl"));
  } catch { webglCache = false; }
  return webglCache;
}
const noop = () => () => {};

function subscribeMotion(cb: () => void) {
  const q = window.matchMedia("(prefers-reduced-motion: reduce)");
  q.addEventListener("change", cb);
  return () => q.removeEventListener("change", cb);
}

/** 客户端外壳：默认 3D 世界；设备不支持 WebGL 或用户选了 2D 时，用原来的侧边栏布局。 */
export function AppShell({ children }: { children: React.ReactNode }) {
  const mode = useSyncExternalStore(subscribeMode, readMode, () => null);
  const webgl = useSyncExternalStore(noop, hasWebGL, () => false);
  // 服务器不知道用户选的是 3D 还是 2D：先只画一块深色底，等浏览器读到设置再画外壳。
  // 以前这里先画二维侧边栏，刷新或打开新页面时会闪一下旧界面。
  if (mode === null) return <div className="h-screen bg-[#05070d]" aria-busy="true" />;
  if (mode === "3d" && webgl) return <WorldShell>{children}</WorldShell>;
  return <ClassicShell webglMissing={mode === "3d" && !webgl}>{children}</ClassicShell>;
}

function WorldShell({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  const router = useRouter();
  const meta = useRouteMeta(pathname);
  const online = useOnlineStatus();
  const { t } = useLocale();
  const reducedMotion = useSyncExternalStore(subscribeMotion, () => window.matchMedia("(prefers-reduced-motion: reduce)").matches, () => false);
  const scene = isScenePath(pathname);
  // 页面面板默认收起，只看 3D 世界；点"打开页面内容"或再点一次当前地标才展开。
  // 在面板里点链接跳转时保持展开；点别的地标会收起并飞过去。
  const stockCode = /^\/stock\/(\d{6})(?:\/|$)/.exec(pathname)?.[1] ?? null;
  // 首页和个股页默认先看 3D；其它没有 3D 场景的页面（自选的添加、政策、本金策略等）是专门点进来看内容的，
  // 一进来就把页面面板打开，不再落在一座空岛上、还得再找"打开页面内容"。
  const panelByDefault = !scene && !stockCode && pathname !== "/";
  const [panelOpen, setPanelOpen] = useState(panelByDefault);
  const [panelPath, setPanelPath] = useState(pathname);
  // 在面板里点链接去别的页面（比如另一只股票）时保持展开；回首页或进 3D 场景就收起。
  if (panelPath !== pathname) {
    const asked = panelRequested(); // 只读不清：开发模式下渲染会跑两遍，清除放到提交后的 effect 里
    setPanelPath(pathname);
    setPanelOpen(!scene && (asked || panelByDefault || (panelOpen && pathname !== "/")));
  }
  useEffect(() => { clearPanelRequest(); }, [pathname]);
  const landmark = landmarkFor(pathname);
  // 3D 模式下 ETF 和板块的二维详情页一律换成 3D 版本（2D 模式不受影响）
  const forward = threeDTarget(pathname);
  useEffect(() => { if (forward) router.replace(forward); }, [forward, router]);
  // 在岛上挑地标：只转镜头，不加载页面；离开当前页面后自动作废。
  const [pick, setPick] = useState<{ route: string; at: string } | null>(null);
  const ring = useMemo(() => landmarks(), []);
  const focusRoute = pick && pick.at === pathname ? pick.route : landmark.route;
  const focusIndex = Math.max(0, ring.findIndex(l => l.route === focusRoute));
  const focus = ring[focusIndex];
  const atCurrent = focus.route === landmark.route;
  const step = (d: number) => setPick({ route: ring[(focusIndex + d + ring.length) % ring.length].route, at: pathname });
  const enter = () => {
    // 有 3D 场景的地标一律进 3D 场景，不再打开原来的二维页
    if (focus.scene) { setPick(null); setPanelOpen(false); router.push(focus.scene); return; }
    if (atCurrent) { setPanelOpen(true); return; }
    setPick(null);
    setPanelOpen(!isScenePath(focus.route));
    router.push(focus.route);
  };
  const browsing = !scene && !stockCode && !panelOpen;
  useEffect(() => {
    if (!browsing) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.target instanceof HTMLElement && e.target.closest("input,textarea,select,[contenteditable]")) return;
      if (e.key === "ArrowLeft") setPick(p => ({ route: ring[(Math.max(0, ring.findIndex(l => l.route === (p && p.at === pathname ? p.route : landmark.route))) - 1 + ring.length) % ring.length].route, at: pathname }));
      if (e.key === "ArrowRight") setPick(p => ({ route: ring[(Math.max(0, ring.findIndex(l => l.route === (p && p.at === pathname ? p.route : landmark.route))) + 1) % ring.length].route, at: pathname }));
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [browsing, ring, pathname, landmark.route]);
  useEffect(() => {
    if (!panelOpen) return;
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") setPanelOpen(false); };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [panelOpen]);

  // 要转去 3D 版本的二维详情页：转之前什么都不画，免得先闪一下岛和旧页面。
  if (forward) return <div className="h-screen bg-[#05070d]" aria-busy="true" />;

  return (
    <div className="space-theme relative h-screen overflow-clip bg-[#05070d] text-text-primary">
      {!scene && stockCode && <div className="absolute inset-0" aria-hidden={panelOpen}>
        <StockWorldView key={stockCode} code={stockCode} reducedMotion={reducedMotion} />
      </div>}
      {!scene && !stockCode && <div className="absolute inset-0" aria-hidden={panelOpen}>
        <HubWorld focusRoute={focus.route} currentRoute={landmark.route} reducedMotion={reducedMotion} onSelect={route => {
          if (route === focus.route) { enter(); return; } // 再点一次已选中的地标＝进入
          setPick({ route, at: pathname });
        }} />
      </div>}
      <header className="pointer-events-none absolute inset-x-0 top-0 z-30 flex items-center justify-between gap-3 px-4 py-3">
        <div className="pointer-events-auto flex items-center gap-3 rounded-full border border-white/10 bg-black/50 px-4 py-2 text-sm backdrop-blur">
          <Link href="/" className="text-[11px] font-medium uppercase tracking-[0.35em] text-white">litchi·head</Link>
          <span className="text-white/40">/</span>
          <span className="font-medium text-white"><T s={meta.title} /></span>
          <span className="hidden text-white/40 md:inline">· <T s={landmark.hint} /></span>
        </div>
        <div className="pointer-events-auto flex items-center gap-2 rounded-full border border-white/10 bg-black/50 px-3 py-1.5 text-xs backdrop-blur">
          <HeaderStatusDot />
          {scene
            ? <Link href="/" className="rounded-full px-2 py-1 text-white/80 hover:bg-white/10">{t("回到世界")}</Link>
            : <button onClick={() => setPanelOpen(o => !o)} className="rounded-full px-2 py-1 text-white/80 hover:bg-white/10"><T s={panelOpen ? t("探索 3D 世界") : t("打开页面内容")} /></button>}
          <button onClick={() => setViewMode("2d")} className="rounded-full px-2 py-1 text-white/80 hover:bg-white/10" title={t("切回原来的二维布局")}>2D</button>
          <LanguageSelect />
        </div>
      </header>
      {!online && <div className="absolute inset-x-0 top-16 z-30 mx-auto w-fit rounded-full bg-accent-red/80 px-4 py-1 text-xs text-white">⚠ {t("网络已断开，数据可能无法更新")}</div>}
      {/* 数据诊断：在 3D 里收成左下角一枚小玻璃牌，不再横穿页面；展开时往上长。 */}
      {(scene || panelOpen) && <div className="absolute bottom-4 left-4 z-20 max-h-[50vh] max-w-[min(28rem,calc(100vw-2rem))] overflow-y-auto rounded-xl border border-white/10 bg-black/60 backdrop-blur empty:hidden [&_details]:border-0"><BackendStatusIndicator /></div>}
      {/* 两个 main 各用自己的 key：否则 React 会复用同一个元素、只改样式，
          从 3D 场景切到别的页面时面板会带着淡出动画从全屏可见开始退场，旧的二维页面就闪一下。 */}
      {scene
        ? <main key="scene" className="absolute inset-0">{children}</main>
        : <main
            key="panel"
            className={`space-theme absolute bottom-4 right-4 top-20 z-10 flex w-[min(1040px,calc(100vw-2rem))] origin-right flex-col overflow-hidden rounded-2xl border border-white/12 bg-bg-primary/80 text-text-primary shadow-[0_0_60px_rgba(0,0,0,0.6)] backdrop-blur-xl transition duration-500 ${panelOpen ? "opacity-100" : "pointer-events-none translate-x-[110%] opacity-0"}`}
            style={{ transform: panelOpen ? "perspective(2000px) rotateY(-3deg)" : undefined }}
            aria-hidden={!panelOpen}
          >
            <div className="flex shrink-0 items-center gap-2 border-b border-white/10 bg-black/20 px-3 py-2">
              <button onClick={() => router.back()} className="rounded-full px-3 py-1 text-sm text-white/80 hover:bg-white/10" title={t("回到上一个页面")}>← {t("返回")}</button>
              <span className="min-w-0 flex-1 truncate text-center text-sm font-medium text-white"><T s={meta.title} /></span>
              <button onClick={() => setPanelOpen(false)} className="rounded-full px-3 py-1 text-sm text-white/80 hover:bg-white/10" title={t("收起页面，回到 3D 世界（Esc）")}>✕ {t("关闭")}</button>
            </div>
            <div className="min-h-0 flex-1 overflow-y-auto p-3 sm:p-6">{children}</div>
          </main>}
      {browsing && <div className="absolute bottom-6 left-1/2 z-10 flex -translate-x-1/2 items-center gap-2 rounded-full border border-white/10 bg-black/60 p-1.5 text-xs text-white/70 backdrop-blur">
        <button onClick={() => step(-1)} aria-label={t("上一个地标")} className="grid h-9 w-9 place-items-center rounded-full border border-white/15 text-sm text-white/80 transition hover:border-white/40 hover:text-white">‹</button>
        <span className="min-w-[180px] px-2 text-center">
          <span className="block text-sm font-medium text-white"><T s={focus.label} /><T s={atCurrent ? ` · ${t("当前")}` : ""} /></span>
          <span className="hidden text-white/55 sm:block"><T s={focus.hint} /></span>
        </span>
        <button onClick={enter} className="rounded-full bg-white px-5 py-2 text-xs font-medium uppercase tracking-[0.18em] text-black transition hover:bg-white/85"><T s={focus.scene ? `${t("进入 3D")} →` : atCurrent ? t("打开页面内容") : `${t("进入")} →`} /></button>
        <button onClick={() => step(1)} aria-label={t("下一个地标")} className="grid h-9 w-9 place-items-center rounded-full border border-white/15 text-sm text-white/80 transition hover:border-white/40 hover:text-white">›</button>
      </div>}
      {!scene && stockCode && !panelOpen && <div className="absolute bottom-6 left-1/2 z-10 flex -translate-x-1/2 items-center gap-3 rounded-full border border-white/10 bg-black/55 py-1.5 pl-4 pr-1.5 text-xs text-white/70 backdrop-blur">
        <span><span className="font-medium text-white"><T s={meta.title} /></span><span className="hidden sm:inline"> · {t("拖动旋转、滚轮缩放，点别的地标飞过去")}</span></span>
        <button onClick={() => setPanelOpen(true)} className="rounded-full bg-white/15 px-3 py-1 text-white hover:bg-white/25">{t("打开页面内容")}</button>
      </div>}
    </div>
  );
}

/** 原来的二维布局（侧边栏 + 顶栏），用于 2D 模式和不支持 WebGL 的设备 */
function ClassicShell({ children, webglMissing }: { children: React.ReactNode; webglMissing: boolean }) {
  const pathname = usePathname();
  const meta = useRouteMeta(pathname);
  const online = useOnlineStatus();
  const { t } = useLocale();

  return (
    <div className="flex h-screen overflow-hidden bg-bg-primary">
      <SidebarNav pathname={pathname} />
      <div className="flex min-w-0 flex-1 flex-col overflow-hidden">
        {!online && (
          <div className="px-4 py-2 bg-accent-red/10 text-accent-red text-xs text-center border-b border-accent-red/20">
            ⚠ {t("网络已断开，数据可能无法更新")}
          </div>
        )}
        {webglMissing && <div className="border-b border-bg-tertiary px-4 py-2 text-center text-xs text-text-muted"><T s={"这台设备的浏览器不支持 3D 显示（WebGL），已自动使用二维布局。"} /></div>}
        <BackendStatusIndicator />
        <LoadingBar />
        <Header meta={meta} />
        <main className="flex-1 overflow-y-auto p-3 sm:p-6">{children}</main>
      </div>
    </div>
  );
}

/* ── 全局顶部加载进度条 ── */
function LoadingBar() {
  const pathname = usePathname();
  const [settledPath, setSettledPath] = useState(pathname);
  const loading = settledPath !== pathname;

  useEffect(() => {
    const timer = setTimeout(() => setSettledPath(pathname), 400);
    return () => clearTimeout(timer);
  }, [pathname]);

  return (
    <div className="h-0.5 bg-bg-primary relative overflow-hidden">
      <div
        className={`absolute inset-0 bg-accent-blue transition-all duration-300 ease-out ${
          loading ? "w-4/5 opacity-100" : "w-0 opacity-0"
        }`}
      />
    </div>
  );
}

/* ── 侧边栏导航 ── */
const STOCK_PREFIX = "/stock/";
const SECTOR_PREFIX = "/sector/";

function SidebarNav({ pathname }: { pathname: string }) {
  const { t } = useLocale();
  const navItems = [
    { href: "/", icon: "🏠", label: "市场总览" },
    { href: "/search", icon: "🔎", label: "搜索与发现" },
    { href: "/industries", icon: "🧭", label: "行业研究" },
    { href: "/screening", icon: "🔎", label: "选股与对比" },
    { href: "/watchlist", icon: "⭐", label: "自选与跟踪" },
    { href: "/portfolio", icon: "💼", label: "持仓与风险" },
    { href: "/retro", icon: "📋", label: "研究与复盘" },
  ];

  return (
    <aside className="w-16 sm:w-56 border-r border-bg-tertiary bg-bg-secondary p-2 sm:p-4 flex flex-col gap-6 shrink-0 overflow-y-auto">
      <div className="flex items-center gap-2 px-2">
        <span className="text-2xl">🍒</span>
        <span className="hidden sm:block font-bold text-lg text-text-primary tracking-tight">
          litchi-head
        </span>
      </div>
      <nav className="flex flex-col gap-1">
        {navItems.map((item) => {
          const active = item.href === "/" ? pathname === "/" : (pathname === item.href || (item.href === "/industries" && pathname.startsWith("/sector/")));
          return (
            <Link
              key={item.href}
              href={item.href}
              aria-current={active ? "page" : undefined}
              aria-label={t(item.label)}
              title={t(item.label)}
              className={`flex items-center gap-3 px-3 py-2 rounded-md text-sm transition-colors ${
                active
                  ? "bg-accent-blue/10 text-accent-blue font-medium"
                  : "text-text-secondary hover:bg-bg-tertiary hover:text-text-primary"
              }`}
            >
              <span><T s={item.icon} /></span>
              <span className="hidden sm:inline">{t(item.label)}</span>
            </Link>
          );
        })}
      </nav>
      <nav aria-label={t("工具与设置")} className="mt-auto flex flex-col gap-2">
        {[{href:"/data-status",label:"数据状态",icon:"📡"},{href:"/settings",label:"设置",icon:"⚙"}].map((item)=><Link key={item.href} href={item.href} aria-label={t(item.label)} title={t(item.label)} aria-current={pathname===item.href ? "page" : undefined} className={`rounded px-3 py-2 text-sm ${pathname===item.href ? "bg-accent-blue/10 text-accent-blue" : "text-text-muted"}`}><span><T s={item.icon} /></span><span className="ml-3 hidden sm:inline">{t(item.label)}</span></Link>)}
      </nav>
      <LanguageSelect />
      <div className="hidden sm:block">
        <div className="px-3 py-2 text-xs text-text-muted uppercase tracking-wider">{t("最近浏览")}</div>
        <div className="px-3 py-4 text-xs text-text-muted text-center">
          {pathname.startsWith(STOCK_PREFIX) || pathname.startsWith(SECTOR_PREFIX) ? (
            <span className="text-accent-blue text-[10px] break-all"><T s={pathname} /></span>
          ) : (
            t("暂无记录")
          )}
        </div>
      </div>
    </aside>
  );
}

/* ── 顶部栏 ── */
function Header({ meta }: { meta: { title: string } }) {
  const { t } = useLocale();
  return (
    <header className="flex items-center justify-between h-14 px-6 border-b border-bg-tertiary bg-bg-secondary shrink-0">
      <div className="flex items-center gap-3 text-sm text-text-secondary">
        <span className="text-text-muted">/</span>
        <span className="text-text-primary font-medium"><T s={meta.title} /></span>
      </div>
      <div className="flex items-center gap-4">
        <button onClick={() => setViewMode("3d")} className="rounded border border-bg-tertiary px-2 py-1 text-xs text-text-secondary hover:text-text-primary">🌐 3D</button>
        <HeaderStatusDot />
        <span className="text-xs text-text-muted">{t("数据来源")}: akshare</span>
      </div>
    </header>
  );
}
