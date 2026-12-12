"use client";

import { T } from "@/components/shared/t";
import { useLocale } from "@/components/shared/locale-provider";
import { useState } from "react";
import { MessageSquare, RefreshCw } from "lucide-react";
import { useRunDebate, useDebateResult, useDebateHistory } from "@/lib/hooks/use-debate";
import type { AgentAnalysis, VoteSummary, InstrumentType } from "@/lib/types/debate";
import { debateInstrumentMatches, debateRequest } from "@/lib/debate-instrument";
import { debateErrorMessage } from "@/lib/debate-error";
import { TechnicalSupplementPanel } from "./technical-supplement-panel";
import { HorizonResearch } from "./horizon-research";
import { EntryPlanPanel } from "./entry-plan-panel";
import { AgentAnalysisList } from "./agent-analysis-list";
import { DEBATE_FAILURE_MESSAGE, DEBATE_TIMEOUT_MESSAGE } from "@/lib/debate-session";
import { selectDebateView } from "@/lib/debate-history";
import { DebateFailureNotice } from "./debate-failure-notice";
import { DebateDataNotice } from "./debate-data-notice";

interface DebatePanelProps {
  stockCode: string;
  stockName: string;
  instrumentType?: InstrumentType;
}

/** AI 辩论面板：触发辩论 → 后端真实调用 → 展示大师分析 → 共识汇总 */
export function DebatePanel(props: DebatePanelProps) {
  return <InstrumentDebatePanel key={`${props.instrumentType ?? "stock"}:${props.stockCode}`} {...props} />;
}
function InstrumentDebatePanel({ stockCode, stockName, instrumentType = "stock" }: DebatePanelProps) {
  const { t: tr } = useLocale();
  const { trigger, sessionId, running } = useRunDebate();
  const [error, setError] = useState<string | null>(null);
  const [triggered, setTriggered] = useState(false);

  const [selectedHistory, setSelectedHistory] = useState<string | null>(null);
  const [historyOffset, setHistoryOffset] = useState(0);
  const history = useDebateHistory(stockCode, historyOffset, instrumentType);
  const records = (history.data ?? []).filter((item) => debateInstrumentMatches(item, stockCode, instrumentType));
  const {sessionId: effectiveSessionId, historical: viewingHistory} = selectDebateView(
    records, stockCode, selectedHistory, sessionId, triggered,
  );
  const selectedRecord = records.find((item) => item.session_id === effectiveSessionId);
  const serverRunning = selectedRecord?.status === "running" || selectedRecord?.status === "queued";
  const serverFailed = selectedRecord?.status === "failed";
  const { data: debateResult, isError: resultQueryFailed, isTimedOut } = useDebateResult(
    serverFailed ? null : effectiveSessionId, serverRunning, instrumentType,
  );
  const hasActiveRecord = records.some((item) => item.status === "running" || item.status === "queued");

  const handleDebate = async () => {
    setError(null);
    setSelectedHistory(null);
    setHistoryOffset(0);
    setTriggered(true);
    try {
      await trigger(debateRequest(stockCode, stockName, instrumentType));
    } catch (cause) {
      setError(debateErrorMessage(cause, instrumentType));
    } finally {
      void history.refetch();
    }
  };

  const resultIdentityMismatch = Boolean(
    effectiveSessionId && debateResult && (debateResult.session_id !== effectiveSessionId
      || !debateInstrumentMatches(debateResult, stockCode, instrumentType)),
  );
  const resultFailed = resultQueryFailed || resultIdentityMismatch;
  const visibleError = (viewingHistory ? null : error)
    ?? (serverFailed ? selectedRecord?.error || DEBATE_FAILURE_MESSAGE : null)
    ?? (isTimedOut ? DEBATE_TIMEOUT_MESSAGE : null)
    ?? (resultFailed ? DEBATE_FAILURE_MESSAGE : null);
  const awaitingResult = Boolean(
    effectiveSessionId && !debateResult?.vote_summary && !resultFailed && !isTimedOut && !serverFailed,
  );
  const isRunning = (!viewingHistory && running) || awaitingResult;
  const results = !visibleError && (!running || viewingHistory) && effectiveSessionId
    && debateInstrumentMatches(debateResult, stockCode, instrumentType)
    && debateResult
    && debateResult?.session_id === effectiveSessionId && debateResult.vote_summary
    ? {
        voteSummary: debateResult.vote_summary as VoteSummary,
        analyses: (debateResult.analyses ?? []) as AgentAnalysis[],
      }
    : null;

  const hasResearch = results?.analyses.some(a => a.success === true) ?? false;

  return (
    <div>
      {/* 头部 */}
      <div className="flex flex-wrap items-center justify-between gap-3 mb-4">
        <div>
          <h3 className="text-sm font-semibold text-text-primary"><T s={"帮你看机会和风险"} /></h3>
          <p className="text-xs text-text-muted mt-0.5">
            <T s={"{0} · 同时研究短期 1–5 个交易日、中期 1–3 个月、长期 1–3 年"} v={[stockName]} /></p>
          {instrumentType === "etf" && <p className="mt-1 text-xs text-text-muted"><T s={"围绕 ETF 主题、场内行情和相关资料，沿用各流派分析与交叉审阅。"} /></p>}
        </div>
        <button
          onClick={handleDebate}
          disabled={history.isPending || running || hasActiveRecord || isRunning}
          className="flex items-center gap-2 px-4 py-2 rounded-md bg-accent-blue text-white text-sm font-medium hover:bg-accent-blue/90 disabled:opacity-50 disabled:cursor-not-allowed transition-colors"
        >
          {isRunning ? (
            <><RefreshCw className="w-4 h-4 animate-spin" /><T s={" "} /><T s={"分析中..."} /></>
          ) : history.isPending ? (
            <><RefreshCw className="w-4 h-4 animate-spin" /><T s={" "} /><T s={"读取记录…"} /></>
          ) : (
            <><MessageSquare className="w-4 h-4" /><T s={" "} /><T s={"帮我看看机会和风险"} /></>
          )}
        </button>
      </div>

      <section aria-label={tr("分析历史")} className="mb-4 rounded-md border border-bg-tertiary p-3">
        <div className="flex items-center justify-between gap-2">
          <h4 className="text-sm font-medium"><T s={"分析历史"} /></h4>
          <button onClick={() => void history.refetch()} className="text-xs text-accent-blue"><T s={"刷新记录"} /></button>
        </div>
        {history.isPending && <p className="text-xs text-text-muted mt-2"><T s={"正在读取历史记录…"} /></p>}
        {history.isError && <p className="text-xs text-accent-red mt-2"><T s={"历史记录加载失败，请刷新记录重试。"} /></p>}
        {!history.isPending && !history.isError && records.length === 0 && (
          <p className="text-xs text-text-muted mt-2"><T s={"暂无完整分析记录。旧复盘摘要可在“研究与复盘”查看。"} /></p>
        )}
        {records.length > 0 && (
          <ul className="mt-2 max-h-48 overflow-y-auto space-y-2">
            {records.map((record) => (
              <li key={record.session_id} className="flex flex-wrap items-center justify-between gap-2 text-xs">
                <span><T s={new Date(record.created_at).toLocaleString("zh-CN", {timeZone: "Asia/Shanghai"})} /><T s={"（北京时间） ·"} /><T s={" "} /><T s={record.status === "completed" ? (results && effectiveSessionId === record.session_id ? (hasResearch ? "已完成" : "未生成成功") : "已结束（可查看记录）") : record.status === "failed" ? "失败" : "分析中"} /></span>
                {record.status === "completed" ? (
                  <button className="text-accent-blue" onClick={() => setSelectedHistory(record.session_id)}>
                    <T s={effectiveSessionId === record.session_id ? "正在查看" : "查看结果"} />
                  </button>
                ) : record.status === "failed" ? (
                  <span className="text-accent-red"><T s={record.error || "分析未完成"} /></span>
                ) : <span className="text-text-muted"><T s={"完成后可查看，无需重复提交"} /></span>}
              </li>
            ))}
          </ul>
        )}
        {(records.length >= 50 || historyOffset > 0) && (
          <div className="flex gap-4 mt-3 text-xs text-accent-blue">
            <button disabled={historyOffset === 0} onClick={() => setHistoryOffset(Math.max(0, historyOffset - 50))}><T s={"较新记录"} /></button>
            <button disabled={records.length < 50} onClick={() => setHistoryOffset(historyOffset + 50)}><T s={"更早记录"} /></button>
          </div>
        )}
      </section>
      {viewingHistory && selectedRecord && (
        <p className="mb-3 text-xs text-text-muted"><T s={"历史分析 ·"} /><T s={" "} /><T s={new Date(selectedRecord.created_at).toLocaleString("zh-CN", {timeZone: "Asia/Shanghai"})} /><T s={"（北京时间）。"} /><T s={results && !hasResearch ? "以下为当时的失败记录。" : "以下为当时的数据与结论。"} />
        </p>
      )}

      {/* 错误态 */}
      {visibleError && (
        <div className="p-3 rounded-md bg-accent-red/10 border border-accent-red/20 text-sm text-accent-red mb-3">
          <T s={visibleError} />
        </div>
      )}

      {/* 加载中 — 骨架屏 */}
      {isRunning && !results && (
        <div className="space-y-2" role="status">
          <p className="text-sm text-text-muted"><T s={"正在进行多轮分析与交叉审阅，可能需要数分钟，请勿重复提交。"} /></p>
          {[1, 2, 3, 4].map((i) => (
            <div
              key={i}
              className="flex items-center gap-3 p-3 rounded-md bg-bg-primary/50 border border-bg-tertiary animate-pulse"
            >
              <div className="w-8 h-8 rounded-full bg-bg-tertiary" />
              <div className="flex-1">
                <div className="h-3 w-32 bg-bg-tertiary rounded" />
                <div className="h-2 w-48 bg-bg-tertiary rounded mt-2" />
              </div>
              <div className="h-4 w-16 bg-bg-tertiary rounded" />
            </div>
          ))}
        </div>
      )}

      {/* 结果 — 来自后端真实辩论数据 */}
      {results && (
        <>
          {!hasResearch && <DebateFailureNotice analyses={results.analyses} />}
          {hasResearch && debateResult && <EntryPlanPanel result={debateResult} instrumentType={instrumentType} />}
          {hasResearch && debateResult && <DebateDataNotice key={debateResult.session_id} result={debateResult} />}
          {instrumentType === "stock" && <TechnicalSupplementPanel stockCode={stockCode} />}
          {hasResearch && <HorizonResearch analyses={results.analyses} />}
          <details className="rounded-md border border-bg-tertiary p-3">
            <summary className="cursor-pointer text-sm"><T s={hasResearch ? "原始流派论证（未限定周期的历史方向不作结论）" : "查看未完成的流派与失败原因"} /></summary>
            <AgentAnalysisList analyses={results.analyses} />
          </details>
        </>
      )}

      {/* 空态 */}
      {!triggered && !isRunning && !history.isPending && !visibleError && !results && (
        <div className="text-center py-8">
          <div className="text-3xl mb-3">🤖</div>
          <p className="text-sm text-text-muted"><T s={"点击「帮我看看机会和风险」，自动分析"} /><T s={instrumentType === "etf" ? "这只 ETF" : "这只股票"} /><T s={"，不用自己写问题。完成后查看机会、风险和买入前需要等待的条件。"} /></p>
        </div>
      )}
    </div>
  );
}
