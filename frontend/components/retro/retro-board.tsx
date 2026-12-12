"use client";

import { T } from "@/components/shared/t";
import { useLocale } from "@/components/shared/locale-provider";
import { useState } from "react";
import Link from "next/link";
import { useQuery } from "@tanstack/react-query";
import { readRetroObservations, readRetroScorecard, isScorecard, observationLabel, excessLabel, type RetroObservation, type RetroScorecard } from "@/lib/retro-observations";
import {
  BarChart3,
  TrendingUp,
  TrendingDown,
  Minus,
  Trash2,
  CheckCircle2,
  XCircle,
  Clock,
} from "lucide-react";
import {
  useRetroRecords,
  useRetroSummary,
  useDeleteRecord,
} from "@/lib/hooks/use-retro";
import type { RetroRecord } from "@/lib/types/retro";

/** 复盘看板主组件 */
export function RetroBoard() {
  const { t: tr } = useLocale();
  const [page, setPage] = useState(1);
  const [expandedId, setExpandedId] = useState<string | null>(null);

  const { data: records = [], isLoading: recordsLoading, isError: recordsFailed, refetch: retryRecords } = useRetroRecords({
    limit: 200,
  });
  const { data: summary, isLoading: summaryLoading, isError: summaryFailed, refetch: retrySummary } = useRetroSummary();
  const { mutate: deleteRecord, isError: deleteFailed } = useDeleteRecord();

  const pageCount = Math.max(1, Math.ceil(records.length / 10));
  const currentPage = Math.min(page, pageCount);
  const visible = records.slice((currentPage - 1) * 10, currentPage * 10);
  const observations = useQuery({
    queryKey: ["retro", "observations", visible.map(r => r.record_id)],
    queryFn: ({ signal }) => readRetroObservations(visible, AbortSignal.any([signal, AbortSignal.timeout(60_000)])),
    enabled: visible.length > 0,
    staleTime: 30_000, refetchInterval: 60_000, retry: false,
  });
  const byId = new Map(observations.data?.map(item => [item.record_id, item]));
  const scorecard = useQuery({
    queryKey: ["retro", "scorecard", records.length],
    queryFn: ({ signal }) => readRetroScorecard(AbortSignal.any([signal, AbortSignal.timeout(120_000)])),
    enabled: records.length > 0,
    staleTime: 300_000, retry: false,
  });
  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-xl font-semibold"><T s={"研究记录"} /></h1>
        <p className="mt-2 text-sm text-text-muted"><T s={"打开本页会自动查看研究后的收盘价变化，每分钟检查更新，不用你填写结果。以记录日期起首个可取得收盘价为起点；这段变化不是账户盈亏，也不是研究的最终成绩。"} /></p>
        <p className="mt-1 text-xs text-text-muted"><T s={"历史评分和置信度保留原始值；当前接口未提供样本有效性和校准证明，暂不以其均值评价研究质量。"} /></p>
      </div>
      {summaryFailed && <div role="alert" className="text-sm text-accent-red"><T s={"研究统计加载失败。"} /><button className="ml-2 underline" onClick={() => void retrySummary()}><T s={"重试统计"} /></button></div>}
      {deleteFailed && <p role="alert" className="text-sm text-accent-red"><T s={"记录更新未成功确认，请重新加载记录核对后再操作。"} /></p>}
      {/* 聚合统计卡片 */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <StatCard
          icon={<BarChart3 className="w-4 h-4" />}
          label={tr("研究记录数")}
          value={summaryFailed ? "加载失败" : summary?.total_records ?? "-"}
          loading={summaryLoading}
          color="blue"
        />
        <StatCard
          icon={<CheckCircle2 className="w-4 h-4" />}
          label={tr("本页已更新行情")}
          value={observations.data?.filter(item => item.status === "observed").length ?? "-"}
          loading={summaryLoading}
          color="green"
        />
        <StatCard
          icon={<Clock className="w-4 h-4" />}
          label={tr("本页等后续收盘")}
          value={observations.data?.filter(item => item.status === "waiting").length ?? "-"}
          loading={summaryLoading}
          color="purple"
        />
        <StatCard
          icon={<BarChart3 className="w-4 h-4" />}
          label={tr("今日新增记录")}
          value={summaryFailed ? "加载失败" : summary?.today_records ?? "-"}
          loading={summaryLoading}
          color="blue"
        />
      </div>

      {records.length > 0 && <ScorecardPanel
        card={isScorecard(scorecard.data) ? scorecard.data : undefined}
        loading={scorecard.isLoading} failed={scorecard.isError} onRetry={() => void scorecard.refetch()} />}

      <div className="flex flex-wrap items-center justify-between gap-3 text-sm text-text-muted">
        <p><T s={"每页10条 · 使用已取得的历史日线，通常次日补齐；不复权，分红和除权可能影响比较。"} /></p>
        <button disabled={observations.isFetching || !visible.length} onClick={() => void observations.refetch()} className="text-accent-blue disabled:opacity-50"><T s={observations.isFetching ? "正在更新行情…" : "更新市场观察"} /></button>
      </div>
      {observations.isError && <p role="alert" className="text-sm text-accent-gold"><T s={"这次行情没有更新成功；已显示的价格仍对应原来的收盘日期。可以稍后刷新。"} /></p>}

      {/* 记录列表 */}
      {recordsLoading ? (
        <div className="space-y-2">
          {[1, 2, 3].map((i) => (
            <div key={i} className="h-16 rounded-md bg-bg-secondary animate-pulse border border-bg-tertiary" />
          ))}
        </div>
      ) : recordsFailed ? (
        <div role="alert" className="rounded border border-accent-red/30 p-6 text-sm"><T s={"研究记录加载失败，无法确认是否有记录。"} /><button className="ml-3 text-accent-blue underline" onClick={() => void retryRecords()}><T s={"重新加载记录"} /></button>
        </div>
      ) : records.length === 0 ? (
        <div className="text-center py-12">
          <div className="text-4xl mb-4">📋</div>
          <p className="text-sm text-text-muted"><T s={"暂无复盘记录"} /></p>
          <p className="text-xs text-text-muted mt-1"><T s={"触发 AI 辩论后会自动生成记录"} /></p>
        </div>
      ) : (
        <div className="border border-bg-tertiary rounded-md overflow-x-auto">
          <table className="w-full text-sm">
            <thead>
              <tr className="bg-bg-secondary border-b border-bg-tertiary">
                <Th><T s={"时间"} /></Th>
                <Th><T s={"股票"} /></Th>
                <Th><T s={"共识"} /></Th>
                <Th><T s={"原始置信度"} /></Th>
                <Th><T s={"原始评分"} /></Th>
                <Th><T s={"操作标签"} /></Th>
                <Th><T s={"收盘价变化"} /></Th>
                <Th><T s={"当前观察"} /></Th>
                <Th className="text-right"><T s={"操作"} /></Th>
              </tr>
            </thead>
            <tbody>
              {visible.map((record) => (
                <RetroRow
                  key={record.record_id}
                  record={record}
                  observation={byId.get(record.record_id)}
                  observationFailed={observations.isError}
                  expanded={expandedId === record.record_id}
                  onToggle={() =>
                    setExpandedId(
                      expandedId === record.record_id ? null : record.record_id
                    )
                  }
                  onDelete={(id) => deleteRecord(id)}
                />
              ))}
            </tbody>
          </table>
          <nav aria-label={tr("研究记录分页")} className="flex items-center justify-end gap-4 p-4 text-sm">
            <span><T s={"第 {0} / {1} 页 · 已加载 {2} 条"} v={[currentPage, pageCount, records.length]} /></span>
            <button disabled={currentPage <= 1} className="disabled:opacity-40" onClick={() => setPage(currentPage - 1)}><T s={"上一页"} /></button>
            <button disabled={currentPage >= pageCount} className="disabled:opacity-40" onClick={() => setPage(currentPage + 1)}><T s={"下一页"} /></button>
          </nav>
        </div>
      )}
    </div>
  );
}

/* ── 表头 ── */
function Th({
  children,
  className = "",
}: {
  children: React.ReactNode;
  className?: string;
}) {
  return (
    <th
      className={`px-4 py-3 text-left text-xs font-medium text-text-muted uppercase tracking-wider ${className}`}
    >
      {children}
    </th>
  );
}

/* ── 单行记录 ── */
export function RetroRow({
  record,
  observation,
  observationFailed = false,
  expanded,
  onToggle,
  onDelete,
}: {
  record: RetroRecord;
  observation?: RetroObservation;
  observationFailed?: boolean;
  expanded: boolean;
  onToggle: () => void;
  onDelete: (id: string) => void;
}) {
  const { t: tr } = useLocale();
  const isEtf = record.instrument_type === "etf";
  const timeStr = record.created_at
    ? new Date(record.created_at).toLocaleString("zh-CN", {
        month: "2-digit",
        day: "2-digit",
        hour: "2-digit",
        minute: "2-digit",
      })
    : "-";

  return (
    <>
      <tr
        className="border-b border-bg-tertiary hover:bg-bg-secondary/50 cursor-pointer transition-colors"
        onClick={onToggle}
      >
        <td className="px-4 py-3 text-text-muted font-number text-xs"><T s={timeStr} /></td>
        <td className="px-4 py-3">
          <Link href={`/${isEtf ? "etf" : "stock"}/${record.stock_code}`} onClick={e => e.stopPropagation()} className="text-accent-blue hover:underline block min-w-24">
            <span className="block font-medium"><T s={record.stock_code} />{isEtf && <span className="ml-1 rounded bg-bg-tertiary px-1 text-[10px] text-text-muted align-middle">ETF</span>}</span>
            <span className="text-xs"><T s={record.stock_name} /></span>
          </Link>
        </td>
        <td className="px-4 py-3">
          <ConsensusBadge consensus={record.consensus} />
        </td>
        <td className="px-4 py-3">
          <span className="font-number text-text-primary">
            <T s={(record.confidence * 100).toFixed(0)} />%
          </span>
        </td>
        <td className="px-4 py-3">
          <span className="font-number text-text-secondary">
            <T s={record.weighted_score.toFixed(1)} />
          </span>
        </td>
        <td className="px-4 py-3">
          <T s={record.user_action ? ({buy:"买入",sell:"卖出",hold:"持有",skip:"跳过"}[record.user_action] ?? record.user_action) : "未记录"} />
        </td>
        <td className="px-4 py-3">
          {observation?.status === "observed" && observation.change_pct != null ? <>
            <span className={`font-number ${observation.change_pct >= 0 ? "text-accent-green" : "text-accent-red"}`}><T s={observation.change_pct >= 0 ? "+" : ""} /><T s={observation.change_pct.toFixed(2)} />%</span>
            <span className="block text-xs text-text-muted whitespace-nowrap"><T s={observation.baseline_date} /> →<br /><T s={observation.latest_date} /></span>
            {observation.excess_pct != null && <span className="block text-xs text-text-muted whitespace-nowrap"><T s={"相对沪深300"} /><T s={" "} /><span className="font-number"><T s={fmtPct(observation.excess_pct)} /></span></span>}
          </> : <span className="text-text-muted text-xs"><T s={observation?.status === "waiting" ? "等后续收盘" : observation || observationFailed ? "暂无行情" : "正在查看…"} /></span>}
        </td>
        <td className="px-4 py-3 min-w-36 text-xs">
          {observation?.alignment ? <><T s={observationLabel[observation.alignment]} /><span className="block text-text-muted mt-1"><T s={observation.message} /></span></> : observation?.message ?? (observationFailed ? "暂未取得行情" : "正在读取市场观察")}
        </td>
        <td className="px-4 py-3 text-right">
          <button
            onClick={(e) => {
              e.stopPropagation();
              onDelete(record.record_id);
            }}
            className="p-1 rounded hover:bg-bg-tertiary text-text-muted hover:text-accent-red transition-colors"
            title={tr("删除")}
          >
            <Trash2 className="w-3.5 h-3.5" />
          </button>
        </td>
      </tr>
      {expanded && (
        <tr>
          <td colSpan={9} className="px-6 py-4 bg-bg-secondary/30">
            {observation && <div className="mb-4 text-sm text-text-muted">
              <p><T s={observation.message} /></p>
              {observation.baseline_price != null && <p><T s={"起点收盘 {0}：¥{1}；最新收盘 {2}：¥{3} ·"} v={[observation.baseline_date, observation.baseline_price, observation.latest_date, observation.latest_price]} /><T s={" "} /><T s={observation.source === "sina" ? "新浪" : "腾讯"} /><T s={" "} /><T s={"· 不复权"} /><T s={isEtf ? " · 场内价格，不是基金净值" : ""} /></p>}
              {isEtf && observation.horizons?.length > 0 && <p className="text-xs"><T s={"ETF 与沪深300比较：行业或主题 ETF 反映的是这个板块相对大盘的表现。"} /></p>}
              {observation.horizons?.length > 0 && <HorizonTable observation={observation} />}
            </div>}
            <DetailPanel record={record} />
          </td>
        </tr>
      )}
    </>
  );
}

const fmtPct = (v: number) => `${v >= 0 ? "+" : ""}${v.toFixed(2)}%`;

/* ── 固定观察期（交易日） ── */
export function HorizonTable({ observation }: { observation: RetroObservation }) {
  return (
    <table className="mt-3 text-xs">
      <thead><tr className="text-text-muted">
        <th className="pr-4 text-left font-normal"><T s={"观察期"} /></th><th className="pr-4 text-left font-normal"><T s={"截止收盘"} /></th>
        <th className="pr-4 text-left font-normal"><T s={"股价变化"} /></th><th className="pr-4 text-left font-normal"><T s={"沪深300"} /></th>
        <th className="pr-4 text-left font-normal"><T s={"相对大盘"} /></th><th className="text-left font-normal"><T s={"按相对大盘看"} /></th>
      </tr></thead>
      <tbody>{observation.horizons.map(h => (
        <tr key={h.trading_days}>
          <td className="pr-4"><T s={"{0} 个交易日"} v={[h.trading_days]} /></td>
          {h.status === "waiting" ? <td colSpan={5} className="text-text-muted"><T s={"还没到这个观察期，到期后自动计算"} /></td> : <>
            <td className="pr-4 font-number"><T s={h.end_date} /></td>
            <td className="pr-4 font-number"><T s={h.change_pct != null ? fmtPct(h.change_pct) : "-"} /></td>
            <td className="pr-4 font-number"><T s={h.benchmark_change_pct != null ? fmtPct(h.benchmark_change_pct) : "未取得"} /></td>
            <td className="pr-4 font-number"><T s={h.excess_pct != null ? fmtPct(h.excess_pct) : "-"} /></td>
            <td><T s={h.excess_alignment ? excessLabel[h.excess_alignment] : "未取得大盘数据"} /></td>
          </>}
        </tr>
      ))}</tbody>
    </table>
  );
}

/* ── 相对沪深300的整体成绩 ── */
export function ScorecardPanel({ card, loading, failed, onRetry }: {
  card?: RetroScorecard; loading: boolean; failed: boolean; onRetry: () => void;
}) {
  const { t: tr } = useLocale();
  return (
    <section aria-label={tr("相对沪深300的整体表现")} className="rounded-md border border-bg-tertiary bg-bg-secondary p-4 text-sm">
      <h2 className="font-medium"><T s={"相对沪深300的整体表现"} /></h2>
      <p className="mt-1 text-xs text-text-muted"><T s={"同一只股票同一天跑多次只算最后一次；看多跑赢大盘、看跌跑输大盘，记为与判断同向。观望和中性只看平均相对涨跌，不计入同向比例。不是账户盈亏。"} /></p>
      {failed ? <p role="alert" className="mt-3 text-accent-gold"><T s={"整体表现这次没有算出来，可能是行情暂时取不到。"} /><button className="ml-2 underline" onClick={onRetry}><T s={"重新计算"} /></button></p>
        : loading || !card ? <div className="mt-3 h-16 rounded bg-bg-tertiary animate-pulse" />
        : <>
          <p className={`mt-3 text-xs ${card.sample_sufficient ? "text-text-muted" : "text-accent-gold"}`}><T s={card.sample_note} /></p>
          <table className="mt-3 w-full text-xs">
            <thead><tr className="text-text-muted">
              <th className="text-left font-normal"><T s={"观察期"} /></th><th className="text-left font-normal"><T s={"有方向的判断"} /></th>
              <th className="text-left font-normal"><T s={"与判断同向"} /></th><th className="text-left font-normal"><T s={"看跌平均相对大盘"} /></th>
              <th className="text-left font-normal"><T s={"看多平均相对大盘"} /></th><th className="text-left font-normal"><T s={"观望/中性平均相对大盘"} /></th>
            </tr></thead>
            <tbody>{card.horizons.map(h => (
              <tr key={h.trading_days}>
                <td><T s={"{0} 个交易日"} v={[h.trading_days]} /></td>
                <td className="font-number">{h.directional_observed}{h.waiting > 0 && <span className="text-text-muted"><T s={"（另有 {0} 次未到期）"} v={[h.waiting]} /></span>}{h.missing_benchmark > 0 && <span className="text-accent-gold"><T s={"（{0} 次缺沪深300数据，未计入）"} v={[h.missing_benchmark]} /></span>}</td>
                <td className="font-number"><T s={h.hit_rate != null ? `${h.excess_same} / ${h.directional_observed}（${(h.hit_rate * 100).toFixed(0)}%）` : "-"} /></td>
                {[h.bearish, h.bullish, h.neutral].map((g, i) => (
                  <td key={i} className="font-number"><T s={g.avg_excess_pct != null ? `${fmtPct(g.avg_excess_pct)}（${g.count} 次）` : "无"} /></td>
                ))}
              </tr>
            ))}</tbody>
          </table>
          <p className="mt-2 text-xs text-text-muted"><T s={"共 {0} 条记录，合并后 {1} 次独立判断"} v={[card.records_total, card.independent_calls]} /><T s={card.unavailable > 0 ? `，其中 ${card.unavailable} 次暂时取不到行情` : ""} />。</p>
        </>}
    </section>
  );
}

/* ── 展开详情 ── */
function DetailPanel({ record }: { record: RetroRecord }) {
  const { t: tr } = useLocale();
  const dir = record.direction_distribution || {};
  return (
    <div className="grid grid-cols-2 gap-6 text-sm">
      <div>
        <h4 className="text-xs font-medium text-text-muted uppercase mb-2"><T s={"辩论信息"} /></h4>
        <div className="space-y-1.5">
          <DetailRow label={tr("会话 ID")} value={record.session_id.slice(-12)} />
          <DetailRow label={tr("耗时")} value={`${(record.debate_latency_ms / 1000).toFixed(1)}s`} />
          <DetailRow label={tr("辩论时价格")} value={record.price_at_debate ? `¥${record.price_at_debate.toFixed(2)}` : "无"} />
          <DetailRow label={tr("方向分布")} value={`看涨 ${dir.Bullish ?? 0} / 看跌 ${dir.Bearish ?? 0} / 中性 ${dir.Neutral ?? 0}`} />
          <DetailRow label={tr("平均评分")} value={record.avg_score.toFixed(1)} />
        </div>
      </div>
      <div>
        <h4 className="text-xs font-medium text-text-muted uppercase mb-2"><T s={"操作标签与市场观察"} /></h4>
        <div className="space-y-1.5">
          <DetailRow
            label={tr("操作标签")}
            value={
              record.user_action
                ? { buy: "买入", sell: "卖出", hold: "持有", skip: "跳过" }[
                    record.user_action
                  ] ?? record.user_action
                : "未记录"
            }
          />
          <DetailRow label={tr("旧观察价格")} value={record.actual_price ? `¥${record.actual_price.toFixed(2)}` : "未更新"} />
          <div><T s={"历史人工标记："} /><OutcomeBadge outcome={record.outcome} /></div>
          <DetailRow label={tr("评级分布")} value={formatRatingDist(record.rating_distribution)} />
        </div>
      </div>
    </div>
  );
}

function DetailRow({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex justify-between">
      <span className="text-text-muted"><T s={label} /></span>
      <span className="text-text-primary"><T s={value} /></span>
    </div>
  );
}

/* ── 方向徽章 ── */
function ConsensusBadge({ consensus }: { consensus: string }) {
  const isBullish = consensus.includes("看涨") || consensus === "Bullish";
  const isBearish = consensus.includes("看跌") || consensus === "Bearish";
  const Icon = isBullish ? TrendingUp : isBearish ? TrendingDown : Minus;
  const color = isBullish
    ? "text-accent-green bg-accent-green/10"
    : isBearish
      ? "text-accent-red bg-accent-red/10"
      : "text-accent-gold bg-accent-gold/10";
  return (
    <span
      className={`inline-flex items-center gap-1 px-2 py-0.5 rounded text-xs font-medium ${color}`}
    >
      <Icon className="w-3 h-3" />
      <T s={isBullish ? "看涨" : isBearish ? "看跌" : "中性"} />
    </span>
  );
}

/* ── 结果徽章 ── */
function OutcomeBadge({ outcome }: { outcome: string }) {
  if (outcome === "correct")
    return (
      <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded text-xs font-medium text-accent-green bg-accent-green/10">
        <CheckCircle2 className="w-3 h-3" /><T s={" "} /><T s={"正确"} /></span>
    );
  if (outcome === "wrong")
    return (
      <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded text-xs font-medium text-accent-red bg-accent-red/10">
        <XCircle className="w-3 h-3" /><T s={" "} /><T s={"错误"} /></span>
    );
  return (
    <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded text-xs font-medium text-text-muted bg-bg-tertiary">
      <Clock className="w-3 h-3" /><T s={" "} /><T s={"待判定"} /></span>
  );
}

/* ── 统计卡片 ── */
function StatCard({
  icon,
  label,
  value,
  sub,
  loading,
  color,
}: {
  icon: React.ReactNode;
  label: string;
  value: string | number;
  sub?: string;
  loading: boolean;
  color: "blue" | "green" | "gold" | "purple" | "red";
}) {
  const colorMap = {
    blue: "bg-accent-blue/10 text-accent-blue",
    green: "bg-accent-green/10 text-accent-green",
    gold: "bg-accent-gold/10 text-accent-gold",
    purple: "bg-accent-purple/10 text-accent-purple",
    red: "bg-accent-red/10 text-accent-red",
  };

  return (
    <div className="p-4 rounded-md border border-bg-tertiary bg-bg-secondary">
      <div className="flex items-center gap-2 mb-2">
        <span className={colorMap[color]}>{icon}</span>
        <span className="text-xs text-text-muted"><T s={label} /></span>
      </div>
      {loading ? (
        <div className="h-6 w-20 bg-bg-tertiary rounded animate-pulse" />
      ) : (
        <>
          <div className="text-xl font-bold font-number text-text-primary">
            {value}
          </div>
          {sub && <div className="text-xs text-text-muted mt-0.5"><T s={sub} /></div>}
        </>
      )}
    </div>
  );
}

/* ── 工具函数 ── */
function formatRatingDist(dist: Record<string, number>): string {
  const entries = Object.entries(dist);
  if (entries.length === 0) return "无数据";
  return entries.map(([k, v]) => `${k}: ${v}`).join(" | ");
}
