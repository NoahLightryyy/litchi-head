"use client";

import { useLocale } from "@/components/shared/locale-provider";
import { T } from "@/components/shared/t";
interface RankingPaginationProps {
  label: string;
  view: { page: number; pageCount: number; total: number; start: number; end: number };
  onPage: (page: number) => void;
}

export function RankingPagination({ label, view, onPage }: RankingPaginationProps) {
  const { t: tr } = useLocale();
  if (!view.total) return null;
  const button = "rounded border border-bg-tertiary px-3 py-1.5 text-accent-blue disabled:opacity-40";
  return <nav aria-label={tr(String((`${label}分页`) || "")) || undefined} className="flex flex-wrap items-center justify-between gap-3 text-sm">
    <span className="text-text-muted" role="status"><T s={"显示 {0}–{1} / {2} 条 · 每页10条"} v={[view.start, view.end, view.total]} /></span>
    <div className="flex items-center gap-3">
      <button type="button" className={button} disabled={view.page === 1} onClick={() => onPage(view.page - 1)}><T s={"上一页"} /></button>
      <span className="text-text-muted"><T s={"第 {0} / {1} 页"} v={[view.page, view.pageCount]} /></span>
      <button type="button" className={button} disabled={view.page === view.pageCount} onClick={() => onPage(view.page + 1)}><T s={"下一页"} /></button>
    </div>
  </nav>;
}
