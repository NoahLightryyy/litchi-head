"use client";
import { T } from "@/components/shared/t";
import { MachineText } from "@/components/shared/machine-text";
import { useLocale } from "@/components/shared/locale-provider";
import { Suspense, useState } from "react";
import dynamic from "next/dynamic";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { useQueries, useQuery } from "@tanstack/react-query";
import { api } from "@/lib/api/client";
import { readSearchCompanies } from "@/lib/screening";
import { fetchFinancials, fetchValuation } from "@/lib/api/stocks";
import { ScreeningSearch3D } from "@/components/three/screening-search-3d";
import { addComparisonCompany, type ComparisonCompany } from "@/lib/screening";
import { useResearchList } from "@/lib/hooks/use-research-list";
import { SECTOR_COLORS, type CompareRow } from "@/lib/three/more-scenes";
import { Glass, SceneMessage, useReducedMotion } from "@/components/three/scene-kit";
import type { CompareHit, Metric } from "@/components/three/compare-scene";

const CompareScene = dynamic(() => import("@/components/three/compare-scene").then(m => m.CompareScene), {
  ssr: false, loading: () => <SceneMessage title="正在搭竞技场…" />,
});

const METRICS: Metric[] = [
  { key: "roe", label: "ROE", unit: "%" }, { key: "gross_margin", label: "毛利率", unit: "%" },
  { key: "operating_cf_per_share", label: "每股经营现金流", unit: "元" }, { key: "revenue_growth", label: "营收增长", unit: "%" },
  { key: "net_profit_growth", label: "净利润增长", unit: "%" }, { key: "debt_ratio", label: "资产负债率", unit: "%" },
  { key: "pe", label: "PE", unit: "倍" }, { key: "pb", label: "PB", unit: "倍" }, { key: "ps", label: "PS", unit: "倍" },
];
const FIN_KEYS = ["roe", "gross_margin", "operating_cf_per_share", "revenue_growth", "net_profit_growth", "debt_ratio"] as const;
const num = (v: unknown) => (typeof v === "number" && Number.isFinite(v) ? v : null);

export default function ScreeningWorldPage() {
  const { t: tr } = useLocale(); return <Suspense fallback={<SceneMessage title={tr("正在加载选股区…")} />}><Screening /></Suspense>; }

/** 选股与对比 · 3D：左边搜索加公司（最多四家），中间竞技场按指标并排立柱，点柱子看原始数字和报告期。 */
function Screening() {
  const { t: tr } = useLocale();
  const reducedMotion = useReducedMotion();
  const initial = useSearchParams().get("code") ?? "";
  const [selected, setSelected] = useState<ComparisonCompany[]>(/^\d{6}$/.test(initial) ? [{ code: initial, name: initial }] : []);
  const [hit, setHit] = useState<CompareHit | null>(null);
  const { entries } = useResearchList();
  const codes = selected.map(c => c.code);
  const fin = useQueries({ queries: codes.map(code => ({ queryKey: ["stocks", code, "financials"], queryFn: ({ signal }: { signal: AbortSignal }) => fetchFinancials(code, AbortSignal.any([signal, AbortSignal.timeout(15000)])), retry: false, staleTime: 300000 })) });
  const val = useQueries({ queries: codes.map(code => ({ queryKey: ["stocks", code, "valuation"], queryFn: ({ signal }: { signal: AbortSignal }) => fetchValuation(code, AbortSignal.any([signal, AbortSignal.timeout(15000)])), retry: false, staleTime: 300000 })) });
  // 从个股页带代码进来时只有代码：用搜索接口补上公司名
  const bare = selected.find(c => c.name === c.code)?.code ?? "";
  const named = useQuery({ queryKey: ["screening", "search", bare], enabled: !!bare, retry: false, staleTime: 60_000,
    queryFn: async ({ signal }) => readSearchCompanies(await api.get<unknown>("/stocks/search", { q: bare }, { signal })) });
  const realName = named.data?.find(c => c.code === bare)?.name;
  if (bare && realName) setSelected(cur => cur.map(c => (c.code === bare ? { ...c, name: realName } : c)));
  const add = (c: ComparisonCompany) => setSelected(cur => addComparisonCompany(cur, c));
  const remove = (code: string) => { setSelected(cur => cur.filter(c => c.code !== code)); setHit(null); };

  const rows: CompareRow[] = selected.map((c, i) => {
    const f = fin[i]?.data?.[0], v = val[i]?.data;
    const values: Record<string, number | null> = {};
    for (const k of FIN_KEYS) values[k] = num(f?.[k]);
    for (const k of ["pe", "pb", "ps"] as const) values[k] = num(v?.[k]);
    return { code: c.code, name: c.name, values };
  });
  const status = (i: number) => {
    const f = fin[i], v = val[i];
    if (f?.isPending || v?.isPending) return "读取中…";
    const parts = [f?.isError ? "财务读取失败" : `财报 ${f?.data?.[0]?.report_date ?? "暂无"}`, v?.isError ? "估值读取失败" : `估值 ${v?.data?.report_date ?? "暂无"}`];
    return parts.join(" · ");
  };
  const hitRow = hit ? selected.findIndex(c => c.code === hit.code) : -1;
  const metric = hit ? METRICS.find(m => m.key === hit.key) : null;
  const isVal = hit ? ["pe", "pb", "ps"].includes(hit.key) : false;

  return <div className="relative h-full w-full">
    <div className="absolute inset-0"><CompareScene rows={rows} metrics={METRICS} onPick={setHit} reducedMotion={reducedMotion} /></div>
    {!codes.length && <div className="pointer-events-none absolute inset-x-0 bottom-16 grid place-items-center"><p className="rounded-2xl bg-black/50 px-5 py-3 text-sm text-white/70 backdrop-blur"><T s={"竞技场还空着：从左边搜股票、行业或概念，加入公司后立起柱子（最多四家）"} /></p></div>}

    <Glass className="space-theme absolute left-4 top-20 z-10 w-[26rem] max-w-[calc(100vw-2rem)] max-h-[calc(100%-7rem)] overflow-y-auto">
      <p className="text-base font-semibold text-white"><T s={"对比竞技场"} /></p>
      <p className="mt-1 text-xs text-white/60"><T s={"每排一个指标、每条跑道一家公司（颜色只区分公司）。同一排里按最大的那家缩放，只横向比同一个指标；不生成综合评级。空心圈＝数值为 0（上游可能缺值，待核验），灰球＝拿不到。"} /></p>
      <div className="mt-3"><ScreeningSearch3D selected={selected} onAdd={add} /></div>
      <p className="mt-3 text-xs text-white/70"><T s={"已选 {0} / 4"} v={[selected.length]} /></p>
      <ul className="mt-1 space-y-1">{selected.map((c, i) => <li key={c.code} className="flex items-center justify-between gap-2 rounded bg-white/5 px-2 py-1 text-xs">
        <span><span style={{ color: SECTOR_COLORS[i % SECTOR_COLORS.length] }}>●</span> <MachineText text={c.name} />{c.name !== c.code && <span className="text-white/45"> <T s={c.code} /></span>}<span className="block text-[11px] text-white/45"><T s={status(i)} /></span></span>
        <button aria-label={tr(`移除对比${c.code}`)} onClick={() => remove(c.code)} className="text-white/60 hover:text-white">✕</button>
      </li>)}</ul>
      {entries.length > 0 && <div className="mt-2 flex flex-wrap gap-1 text-xs"><span className="text-white/50"><T s={"从自选加入"} /></span>{entries.slice(0, 20).map(item => <button key={item.code}
        disabled={codes.includes(item.code) || selected.length >= 4} onClick={() => add(item)} className="rounded bg-white/5 px-1.5 text-[#7aa2f7] disabled:opacity-40"><MachineText text={item.name} /></button>)}</div>}
      <p className="mt-3 text-[11px] text-white/40"><T s={"原始指标对照：报告期可能较早，尚不能确认是最新披露；估值行情时点与公司产业映射尚未补齐。"} /></p>
    </Glass>

    {hit && metric && hitRow >= 0 && <Glass className="absolute right-4 top-20 z-10 w-72">
      <div className="flex items-start justify-between"><p className="text-base font-semibold text-white"><MachineText text={selected[hitRow].name} /> · <T s={metric.label} /></p><button onClick={() => setHit(null)} aria-label={tr("关闭")} className="text-white/60 hover:text-white">✕</button></div>
      <p className="mt-2 text-2xl font-semibold text-white"><T s={hit.flag === "missing" ? "未知" : hit.flag === "zero" ? "0" : hit.value!.toFixed(2)} /> <span className="text-sm text-white/60"><T s={metric.unit} /></span></p>
      {hit.flag === "zero" && <p className="mt-1 text-xs text-[#f6ad55]"><T s={"0 无法区分真实为零与上游缺值，待核验。"} /></p>}
      <p className="mt-2 text-xs text-white/55"><T s={isVal ? `估值依据报告期 ${val[hitRow]?.data?.report_date ?? "暂无"}` : `财务报告期 ${fin[hitRow]?.data?.[0]?.report_date ?? "暂无"}`} /></p>
      <div className="mt-2 space-y-0.5 text-xs">{selected.map((c, i) => { const v = rows[i].values[hit.key]; return <div key={c.code} className="flex justify-between"><span style={{ color: SECTOR_COLORS[i % SECTOR_COLORS.length] }}><MachineText text={c.name} /></span><span className="text-white"><T s={v == null ? "未知" : v === 0 ? "0（待核验）" : v.toFixed(2)} /></span></div>; })}</div>
      <Link href={`/stock/${selected[hitRow].code}`} className="mt-3 inline-block rounded-full bg-white/15 px-3 py-1 text-xs text-white hover:bg-white/25"><T s={"走进这只股票的 3D 世界 →"} /></Link>
    </Glass>}
  </div>;
}
