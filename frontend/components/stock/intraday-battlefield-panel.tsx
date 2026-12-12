"use client";

import { T } from "@/components/shared/t";
import { useLocale } from "@/components/shared/locale-provider";
import { useMemo, useRef, useState } from "react";
import { stepPriceWindow, type PriceWindow, type SemanticZoom, type ZoomControls, type ZoomDirection } from "@/lib/chart-zoom";
import { FiveDayChart } from "./five-day-chart";
import { KlineChart } from "./kline-chart";
import {
  Activity,
  ChevronDown,
  Database,
  RefreshCw,
} from "lucide-react";

import { IntradayLineChart } from "@/components/stock/intraday-line-chart";
import {
  describeIntradayDiagnostics,
  describeIntradayRequestError,
  describeIntradaySourceState,
  resolveIntradayPanelMode,
  type IntradaySourceState,
} from "@/lib/intraday-source-state";
import { useFiveDayDisplay } from "@/lib/hooks/use-five-day-display";
import { automaticPriceWindow, IntradayUnavailableError, latestMinuteSession } from "@/lib/intraday-recovery";
import { intradayReferenceClose } from "@/lib/intraday-percent";
import { useStockQuote, useIntradayBattlefield } from "@/lib/hooks/use-stock";
import type {
  IntradayBattlefield,
  IntradayBattlefieldSnapshot,
} from "@/lib/types/stock";

interface IntradayBattlefieldPanelProps {
  code: string;
}

const TONE_STYLES: Record<IntradaySourceState["tone"], string> = {
  available: "border-bg-tertiary bg-bg-secondary text-text-secondary",
  verified: "border-accent-green/35 bg-accent-green/10 text-accent-green",
  warning: "border-accent-gold/35 bg-accent-gold/10 text-accent-gold",
  conflict: "border-accent-red/35 bg-accent-red/10 text-accent-red",
  unavailable: "border-bg-elevated bg-bg-tertiary text-text-secondary",
};

const compactNumber = new Intl.NumberFormat("zh-CN", {
  notation: "compact",
  maximumFractionDigits: 2,
});

function SourceStatusBadge({ state }: { state: IntradaySourceState }) {
  return (
    <div
      className={`min-w-56 rounded-md border px-3 py-2 text-right ${TONE_STYLES[state.tone]}`}
      aria-live="polite"
    >
      <div className="text-xs font-semibold"><T s={state.label} /></div>
      <div className="mt-0.5 text-[11px] opacity-75"><T s={state.detail} /></div>
    </div>
  );
}

function MetricRow({
  label,
  explanation,
  value,
}: {
  label: string;
  explanation: string;
  value: string;
}) {
  return (
    <div className="flex items-end justify-between gap-4 border-b border-bg-tertiary py-3 last:border-0">
      <div>
        <div className="text-xs font-medium text-text-secondary"><T s={label} /></div>
        <div className="mt-0.5 text-[10px] leading-4 text-text-muted">
          <T s={explanation} />
        </div>
      </div>
      <div className="kpi shrink-0 text-base font-semibold text-text-primary">
        <T s={value} />
      </div>
    </div>
  );
}

function SnapshotMetrics({
  snapshot,
  data,
}: {
  snapshot: IntradayBattlefieldSnapshot | null;
  data: IntradayBattlefield;
}) {
  const { t: tr } = useLocale();
  const latestPoint = data.price_points.at(-1);
  const currentPrice = snapshot?.current_price ?? latestPoint?.close;
  const volume = snapshot?.cumulative_volume ?? latestPoint?.cumulative_volume;

  return (
    <aside className="rounded-md border border-bg-tertiary bg-bg-primary px-4">
      {currentPrice !== undefined && (
        <MetricRow
          label={tr("当前价格")}
          explanation="最近一个已结束或进行中的分钟点"
          value={currentPrice.toFixed(2)}
        />
      )}
      {snapshot?.session_vwap !== null && snapshot?.session_vwap !== undefined && (
        <MetricRow
          label="VWAP"
          explanation="成交量加权平均价，用成交量衡量盘中平均成本"
          value={snapshot.session_vwap.toFixed(2)}
        />
      )}
      {volume !== undefined && (
        <MetricRow
          label={tr("累计成交量")}
          explanation="截至当前分钟的累计成交股数"
          value={`${compactNumber.format(volume)} 股`}
        />
      )}
      {snapshot?.relative_volume !== null &&
        snapshot?.relative_volume !== undefined && (
          <MetricRow
            label={tr("同期量比")}
            explanation={`对比同一分钟的历史中位数${snapshot.relative_volume_sample_days ? ` · ${snapshot.relative_volume_sample_days} 日样本` : ""}`}
            value={`${snapshot.relative_volume.toFixed(2)}×`}
          />
        )}
    </aside>
  );
}

function SourceDisclosure({ data }: { data: IntradayBattlefield }) {
  const diagnostics = describeIntradayDiagnostics(data);

  return (
    <details className="group mt-4 border-t border-bg-tertiary pt-3">
      <summary className="flex cursor-pointer list-none items-center gap-2 text-xs font-medium text-text-secondary transition-colors hover:text-text-primary">
        <Database className="h-3.5 w-3.5" /><T s={"查看数据来源"} /><span className="text-text-muted"><T s={"{0} 路诊断"} v={[diagnostics.length]} /></span>
        <ChevronDown className="ml-auto h-3.5 w-3.5 transition-transform group-open:rotate-180" />
      </summary>
      <div className="mt-3 grid gap-2 md:grid-cols-2">
        {diagnostics.map((diagnostic, index) => (
          <div
            key={diagnostic.sourceId || `${diagnostic.sourceName}-${index}`}
            className="rounded-md border border-bg-tertiary bg-bg-primary p-3"
          >
            <div className="flex items-center justify-between gap-3">
              <span className="text-xs font-semibold text-text-primary">
                <T s={diagnostic.sourceName} />
              </span>
              <span className="text-[11px] text-text-secondary">
                <T s={diagnostic.statusLabel} />
              </span>
            </div>
            <div className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-xs text-text-muted">
              <span><T s={"抓取 {0}"} v={[diagnostic.fetchedTime]} /></span>
              <span><T s={"检查点 {0}"} v={[diagnostic.checkpointCount]} /></span>
            </div>
            {diagnostic.errorMessage && (
              <p className="mt-2 break-words text-xs leading-5 text-accent-red">
                <T s={diagnostic.errorMessage} />
              </p>
            )}
          </div>
        ))}
      </div>
    </details>
  );
}

function LoadingState() {
  const { t: tr } = useLocale();
  return (
    <div
      className="grid animate-pulse gap-4 lg:grid-cols-[minmax(0,1fr)_15rem]"
      role="status"
      aria-label={tr("正在获取并核验分时数据")}
    >
      <div className="h-72 rounded-md bg-bg-primary" />
      <div className="h-72 rounded-md bg-bg-primary" />
    </div>
  );
}

/** 盘中价格事实、指标解释与逐源诊断的正式展示面板。 */
export function IntradayBattlefieldPanel({ code }: IntradayBattlefieldPanelProps) {
  return <PricePanel key={code} code={code} />;
}

function PricePanel({ code }: IntradayBattlefieldPanelProps) {
  const { t: tr } = useLocale();
  const [selectedWindow, setPriceWindow] = useState<PriceWindow | null>(null);
  const query = useIntradayBattlefield(code);
  const quote = useStockQuote(code);
  const failedResponse = query.error instanceof IntradayUnavailableError ? query.error.data : undefined;
  const mode = resolveIntradayPanelMode({
    data: query.data ?? failedResponse,
    isLoading: query.isLoading,
    isError: query.isError && (!!query.data || !failedResponse),
  });
  const unavailable = mode === "unavailable" || mode === "network_error";
  const backup = useFiveDayDisplay(code, unavailable && (selectedWindow === null || selectedWindow === "intraday"));
  const session = latestMinuteSession(backup.data, code);
  const priceWindow = automaticPriceWindow(selectedWindow, unavailable, backup.isPending, !!session);
  const retryMinutes = () => {
    void query.refetch();
    void backup.refetch();
  };
  const controls = useRef<ZoomControls | null>(null);
  const entry = useRef<ZoomDirection | null>(null);
  const [zoomReady, setZoomReady] = useState(false);
  const zoom = useMemo<SemanticZoom>(() => ({controls, entry, window: priceWindow, onReady: setZoomReady,
    onOut: priceWindow === "daily" ? undefined : () => setPriceWindow(stepPriceWindow(priceWindow, "out")),
    onIn: priceWindow === "intraday" ? undefined : () => setPriceWindow(stepPriceWindow(priceWindow, "in")),
    inThreshold: priceWindow === "five-day" ? 260 : 8,
  }), [priceWindow]);
  const referenceClose = intradayReferenceClose(code, quote.data, query.data?.price_points ?? []);
  const requestError = describeIntradayRequestError(query.error);
  const sourceState: IntradaySourceState = unavailable
    ? session
      ? { label: "备用分时 · 腾讯", detail: `行情时间 · ${session.day}`, tone: session.isToday ? "available" : "warning" }
      : { label: backup.isPending ? "正在尝试备用分时" : "分钟数据暂未取得", detail: "当日接口未取得数据", tone: "unavailable" }
    : query.data
    ? describeIntradaySourceState(query.data)
    : {
          label: "正在核验数据来源",
          detail: "等待分钟数据返回",
          tone: "unavailable",
        };

  return (
    <section className="rounded-lg border border-bg-tertiary bg-bg-secondary p-5">
      <header className="mb-4 flex flex-col justify-between gap-3 sm:flex-row sm:items-start">
        <div>
          <div className="flex items-center gap-2">
            <Activity className="h-4 w-4 text-accent-gold" />
            <h2 className="text-sm font-semibold text-text-primary"><T s={"价格走势"} /></h2>
            {query.isFetching && !query.isLoading && (
              <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-accent-blue" />
            )}
          </div>
          <p className="mt-1 text-xs text-text-muted"><T s={"用 ＋ / － 连续缩放视野，衔接当日 ↔ 五日 ↔ 日 K；滚轮用于滚动页面"} /></p>
        </div>
        {priceWindow === "intraday" && <SourceStatusBadge state={sourceState} />}
      </header>

      <nav aria-label={tr("走势时间范围")} className="mb-4 flex flex-wrap items-center gap-2">
        {([["intraday", "当日分时"], ["five-day", "五日分时"], ["daily", "日 K"]] as const).map(([value, label]) =>
          <button key={value} aria-pressed={priceWindow === value} onClick={() => { entry.current = null; setPriceWindow(value); }} className={`rounded px-3 py-2 text-sm ${priceWindow === value ? "bg-accent-blue text-white" : "bg-bg-tertiary text-text-secondary"}`}><T s={label} /></button>)}
        <button aria-label={tr("放大图表")} disabled={!zoomReady} className="ml-auto rounded border border-bg-tertiary px-3 py-2 text-xs disabled:opacity-40" onClick={() => controls.current?.step("in")}><T s={"＋ 放大"} /></button>
        <button aria-label={tr("缩小图表")} disabled={!zoomReady} className="rounded border border-bg-tertiary px-3 py-2 text-xs disabled:opacity-40" onClick={() => controls.current?.step("out")}><T s={"－ 缩小"} /></button>
      </nav>
      {priceWindow === "five-day" && <FiveDayChart code={code} zoom={zoom} />}

      {priceWindow === "intraday" && mode === "loading" && <LoadingState />}

      {unavailable && priceWindow !== "five-day" && (
        <>
          <div role="status" className="mb-3 rounded-md border border-bg-tertiary bg-bg-primary p-3 text-xs leading-5 text-text-secondary">
            {session && priceWindow === "intraday" ? <><T s={"当日接口暂未取得数据，已使用腾讯五日记录中的"} /><T s={session.isToday ? "当日" : "最近交易日"} /><T s={"分时。"} /><span className="block"><T s={"{0} · 截至"} v={[session.day]} /><T s={" "} /><T s={new Date(session.asOf).toLocaleTimeString("zh-CN", {timeZone: "Asia/Shanghai", hour: "2-digit", minute: "2-digit"})} /><T s={"（北京时间） · {0} 个分钟点 · 单源"} v={[session.points.length]} /><T s={!session.isToday && " · 非今日实时行情"} /><T s={session.incomplete && " · 部分分钟缺失，只画已返回的点"} />
              </span>
              {backup.isError && <span className="block text-accent-gold"><T s={"备用分时刷新未成功，保留上次记录。"} /></span>}
            </> : priceWindow === "daily" ? "分时暂未取得，先查看日 K；分钟接口恢复后可重新查看分时。"
              : backup.isPending ? "当日接口暂未取得数据，正在尝试备用分钟记录…"
              : "当前和备用分时都暂未取得数据，可切换日 K 查看历史走势。"}
            <button type="button" disabled={query.isFetching || backup.isFetching}
              onClick={retryMinutes} className="mt-2 flex items-center gap-2 text-accent-blue disabled:opacity-50">
              <RefreshCw className="h-3.5 w-3.5" /><T s={"重新获取分时"} /></button>
            {mode === "network_error" && <details className="mt-2"><summary className="cursor-pointer"><T s={"请求详情"} /></summary><T s={requestError.title} />：<T s={requestError.detail} /></details>}
          </div>
          {priceWindow === "intraday" && session && <IntradayLineChart
            points={session.points} zoom={zoom} reference={quote.data}
            referenceClose={intradayReferenceClose(code, quote.data, session.points)} />}
          {failedResponse && <SourceDisclosure data={failedResponse} />}
        </>
      )}

      {priceWindow === "daily" && <KlineChart code={code} zoom={zoom} />}

      {priceWindow === "intraday" && (mode === "usable" || mode === "stale_error") && query.data && (
        <>
          {mode === "stale_error" && (
            <div
              className="mb-4 flex flex-col justify-between gap-3 rounded-md border border-accent-red/40 bg-accent-red/10 p-3 text-xs text-accent-red sm:flex-row sm:items-center"
              role="alert"
            >
              <span><T s={"刷新失败，当前保留最后一次成功数据 · {0}"} v={[sourceState.detail]} /></span>
              <button
                type="button"
                onClick={() => void query.refetch()}
                className="flex w-fit items-center gap-2 rounded-md border border-accent-red/40 px-3 py-1.5 font-medium"
              >
                <RefreshCw className="h-3.5 w-3.5" /><T s={"立即重试"} /></button>
            </div>
          )}
          <div className="grid min-w-0 grid-cols-1 gap-4 lg:grid-cols-[minmax(0,1fr)_15rem]">
            <div className="min-w-0">
              <IntradayLineChart points={query.data.price_points} zoom={zoom} reference={quote.data} referenceClose={referenceClose} />
              <div className="mt-2 flex items-center justify-between text-xs text-text-muted">
                <span><T s={"折线仅表示分钟价格，不代表 K 线开高低收"} /></span>
                <span><T s={"{0} 个价格点"} v={[query.data.price_points.length]} /></span>
              </div>
            </div>
            <SnapshotMetrics snapshot={query.data.snapshot} data={query.data} />
          </div>
          <SourceDisclosure data={failedResponse ?? query.data} />
        </>
      )}
    </section>
  );
}
