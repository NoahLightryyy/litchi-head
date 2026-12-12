"use client";

import { T } from "@/components/shared/t";
import { useLocale } from "@/components/shared/locale-provider";
import { ResearchContext } from "@/components/research/research-context";

import { ApiError } from "@/lib/api/client";
import { useParams } from "next/navigation";
import Link from "next/link";
import { ArrowLeft, Network, List, BrainCircuit } from "lucide-react";
import { useSectorDetail } from "@/lib/hooks/use-market";
import { SectorHeader } from "@/components/sector/sector-header";
import { ChainExplorer } from "@/components/sector/chain-explorer";
import { GeneratedMap } from "@/components/sector/generated-map";
import { ChainAnalysis } from "@/components/sector/chain-analysis";
import { StockList } from "@/components/sector/stock-list";
import { MarketDataNotice } from "@/components/macro/market-data-notice";
import { resolveSectorDetailViewMode } from "@/lib/sector-detail-view";

/** 板块详情 / 产业链分析页 */
export default function SectorPage() {
  const { t: tr } = useLocale();
  const params = useParams();
  const sectorId = params.id as string;
  const { data: sectorEnvelope, isLoading, isError, error, isFetching, refetch } = useSectorDetail(sectorId);
  const sector = sectorEnvelope?.data;
  const viewMode = resolveSectorDetailViewMode({ sector, isLoading, isError: isError && !(error instanceof ApiError && error.status === 404 && error.code === "MARKET_SECTOR_NOT_FOUND") });

  // ── 加载态 ──
  if (viewMode === "loading") {
    return (
      <div
        className="flex flex-col gap-6 max-w-7xl mx-auto animate-pulse"
        role="status"
        aria-busy="true"
        aria-label={tr("板块详情加载中")}
      >
        <div className="h-4 w-40 bg-bg-tertiary rounded" />
        <div className="h-8 w-60 bg-bg-tertiary rounded" />
        <div className="grid grid-cols-1 lg:grid-cols-5 gap-6">
          <div className="lg:col-span-3 h-80 bg-bg-tertiary rounded" />
          <div className="lg:col-span-2 space-y-4">
            <div className="h-32 bg-bg-tertiary rounded" />
            <div className="h-48 bg-bg-tertiary rounded" />
          </div>
        </div>
      </div>
    );
  }

  // ── 错误/空态 ──
  if (viewMode === "error" || viewMode === "empty") {
    const requestFailed = viewMode === "error";
    return (
      <div className="flex flex-col gap-6 max-w-7xl mx-auto">
        <div className="flex items-center gap-2 text-sm">
          <Link href="/industries" className="text-text-secondary hover:text-text-primary transition-colors"><T s={"行业研究"} /></Link>
          <span className="text-text-muted">/</span>
          <span className="text-text-muted"><T s={requestFailed ? `板块 · ${sectorId}` : "板块未找到"} /></span>
        </div>
        <div
          className="p-8 rounded-lg border border-bg-tertiary bg-bg-secondary text-center"
          role={requestFailed ? "alert" : "status"}
        >
          <div className="text-4xl mb-4">📡</div>
          <p className="text-sm text-text-muted mb-2">
            <T s={requestFailed ? "板块数据加载失败" : "板块未找到"} />
          </p>
          {requestFailed && (
            <p className="text-xs text-text-muted mb-4"><T s={"数据源可能暂时不可用，请稍后重试"} /></p>
          )}
          <div className="flex items-center justify-center gap-3">
            <Link
              href="/industries"
              className="px-4 py-2 rounded-md bg-bg-tertiary text-text-secondary text-sm font-medium hover:bg-bg-elevated transition-colors"
            ><T s={"返回行业研究"} /></Link>
            {requestFailed && (
              <button
                onClick={() => void refetch()}
                disabled={isFetching}
                className="px-4 py-2 rounded-md bg-accent-blue text-white text-sm font-medium hover:bg-accent-blue/90 transition-colors"
              >
                <T s={isFetching ? "正在重试…" : "重新加载"} />
              </button>
            )}
          </div>
        </div>
        <ResearchContext key={sectorId} kind="sector" code={sectorId} name={sectorId} />
        {requestFailed && <section className="rounded-lg border border-bg-tertiary bg-bg-secondary p-4">
          <h2 className="mb-3 text-sm font-semibold"><T s={"板块资料地图"} /></h2>
          <GeneratedMap key={sectorId} sectorId={sectorId} />
        </section>}
      </div>
    );
  }

  if (!sectorEnvelope || !sector) {
    throw new Error("板块详情状态解析异常");
  }

  return (
    <div className="flex flex-col gap-6 max-w-7xl mx-auto">
      <MarketDataNotice meta={sectorEnvelope.meta} refreshError={isError} />
      {/* 面包屑 */}
      <div className="flex items-center gap-2 text-sm">
        <Link href="/industries" className="text-text-secondary hover:text-text-primary transition-colors"><T s={"行业研究"} /></Link>
        <span className="text-text-muted">/</span>
        <span className="text-text-primary font-medium"><T s={sector.name} /></span>
      </div>

      {/* 板块头部 */}
      <div className="flex items-start justify-between gap-4">
        <SectorHeader
          name={sector.name}
          changePct={sector.change_pct}
          fundFlow={sector.fund_flow}
          heat={sector.heat as "high" | "medium" | "low"}
        />
        <Link
          href="/industries"
          className="flex items-center gap-1 text-sm text-text-secondary hover:text-text-primary transition-colors"
        >
          <ArrowLeft className="w-3 h-3" /><T s={" "} /><T s={"返回"} /></Link>
      </div>

      <ResearchContext key={sector.id} kind="sector" code={sector.id} name={sector.name} />

      {/* 两列布局 */}
      <div className="grid grid-cols-1 lg:grid-cols-5 gap-6">
        {/* 左列：产业链地图 (3/5) */}
        <div className="lg:col-span-3">
          <div className="flex items-center gap-2 mb-3">
            <Network className="w-4 h-4 text-accent-blue" />
            <h2 className="text-sm font-semibold text-text-primary"><T s={sector.chain_evidence?.map_kind === "market_structure" ? "市场结构图" : "产业链地图"} /></h2>
            <span className="text-xs text-text-muted ml-auto"><T s={sector.chain_evidence ? "资料可追溯" : "AI自动绘图 · 待核验"} /></span>
          </div>
          <div className="rounded-lg border border-bg-tertiary bg-bg-secondary p-4">
            <ChainExplorer evidence={sector.chain_evidence} code={sector.id} name={sector.name} />
            <GeneratedMap key={sectorId} sectorId={sectorId} />
          </div>
        </div>

        {/* 右列：个股排行 + AI 分析 (2/5) */}
        <div className="lg:col-span-2 flex flex-col gap-4">
          {/* 板块行情摘要 */}
          <div>
            <div className="flex items-center gap-2 mb-3">
              <BrainCircuit className="w-4 h-4 text-accent-blue" />
              <h2 className="text-sm font-semibold text-text-primary"><T s={"板块行情摘要"} /></h2>
              <span className="text-xs text-text-muted ml-auto"><T s={"自动生成"} /></span>
            </div>
            <ChainAnalysis analysis={sector.ai_analysis || null} />
          </div>

          {/* 板块个股列表 */}
          <div>
            <div className="flex items-center gap-2 mb-3">
              <List className="w-4 h-4 text-accent-blue" />
              <h2 className="text-sm font-semibold text-text-primary"><T s={"板块个股"} /></h2>
              <span className="text-xs text-text-muted ml-auto"><T s={"分维度筛选"} /></span>
            </div>
            <StockList key={sector.id} stocks={sector.stocks} />
          </div>
        </div>
      </div>
    </div>
  );
}
