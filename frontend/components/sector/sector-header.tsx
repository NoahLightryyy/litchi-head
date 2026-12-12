"use client";

import { T } from "@/components/shared/t";
interface SectorHeaderProps {
  name: string;
  changePct: number | null;
  fundFlow: number | null;
  heat: "high" | "medium" | "low";
}

/** 板块头部信息：名称 + 涨跌幅 + 资金 + 热度标签 */
export function SectorHeader({ name, changePct, fundFlow, heat }: SectorHeaderProps) {
  const heatLabels = { high: "🔥 热门", medium: "📌 关注", low: "— 平静" };
  const heatColors = { high: "bg-accent-green/10 text-accent-green", medium: "bg-accent-gold/10 text-accent-gold", low: "bg-bg-tertiary text-text-muted" };

  return (
    <div className="flex items-center gap-4 flex-wrap">
      <h1 className="text-xl font-bold text-text-primary"><T s={name} /></h1>
      <span className={`font-number text-lg ${changePct === null ? "text-text-muted" : changePct >= 0 ? "text-accent-green" : "text-accent-red"}`}>
        <T s={changePct === null ? "涨跌幅 暂无数据" : `${changePct >= 0 ? "+" : ""}${changePct.toFixed(2)}%`} />
      </span>
      <span className="text-sm text-text-secondary"><T s={"主力净流入{0}"} v={[" "]} /><span className={`font-number ${fundFlow === null ? "text-text-muted" : fundFlow >= 0 ? "text-accent-green" : "text-accent-red"}`}>
          <T s={fundFlow === null ? "暂无数据" : `${fundFlow >= 0 ? "+" : ""}${fundFlow.toFixed(1)}亿`} />
        </span>
      </span>
      <span className={`px-2 py-0.5 rounded text-xs font-medium ${heatColors[heat]}`}>
        <T s={heatLabels[heat]} />
      </span>
    </div>
  );
}
