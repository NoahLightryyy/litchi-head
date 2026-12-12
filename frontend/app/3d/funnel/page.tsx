"use client";
import { T } from "@/components/shared/t";
import { MachineText } from "@/components/shared/machine-text";
import { useLocale } from "@/components/shared/locale-provider";
import { useCallback, useEffect, useState } from "react";
import dynamic from "next/dynamic";
import Link from "next/link";
import { fmt, readFunnel, startFunnel, type FunnelRun } from "@/lib/three/scene-data";
import { Glass, SceneMessage, useReducedMotion } from "@/components/three/scene-kit";

const FunnelScene = dynamic(() => import("@/components/three/funnel-scene").then(m => m.FunnelScene), {
  ssr: false, loading: () => <SceneMessage title="正在搭建 3D 漏斗…" />,
});

export default function FunnelPage() {
  const { t: tr } = useLocale();
  const [run, setRun] = useState<FunnelRun | null>(null);
  const [error, setError] = useState("");
  const [selected, setSelected] = useState<string | null>(null);
  const [activeStep, setActiveStep] = useState<number | null>(null);
  const [starting, setStarting] = useState(false);
  const [tick, setTick] = useState(0);
  const reducedMotion = useReducedMotion();
  const reload = useCallback(() => setTick(t => t + 1), []);

  useEffect(() => {
    let alive = true;
    readFunnel().then(r => { if (alive) { setRun(r); setError(""); } }).catch(e => { if (alive) setError(e instanceof Error ? e.message : "读取失败"); });
    return () => { alive = false; };
  }, [tick]);
  useEffect(() => { // 运行中每 5 秒看一次进度
    if (run?.status !== "running") return;
    const id = setInterval(reload, 5000);
    return () => clearInterval(id);
  }, [run?.status, reload]);

  async function start() {
    setStarting(true);
    try { await startFunnel(); reload(); }
    catch (e) { setError(e instanceof Error ? e.message : "启动失败"); }
    finally { setStarting(false); }
  }

  const pick = run?.candidates.find(c => c.code === selected) ?? null;
  const steps = run?.status === "succeeded" ? run.steps : [];

  return <div className="relative h-full w-full">
    <div className="absolute inset-0">
      <FunnelScene steps={steps} candidates={run?.status === "succeeded" ? run.candidates : []} selected={selected} onSelect={setSelected} activeStep={activeStep} reducedMotion={reducedMotion} />
    </div>

    {!run && !error && <SceneMessage title={tr("正在读取漏斗结果…")} />}
    {error && <SceneMessage title={tr("漏斗结果读取失败")}><p className="mb-3 text-white/70"><T s={error} /></p><button onClick={reload} className="rounded-full bg-white/15 px-4 py-1.5 hover:bg-white/25"><T s={"重试"} /></button></SceneMessage>}
    {run && run.status !== "succeeded" && <SceneMessage title={run.status === "running" ? "正在筛选全市场…" : run.status === "failed" ? "上次筛选没有成功" : "还没有运行过筛选"}>
      <p className="mb-3 text-white/70"><T s={run.message} /></p>
      {run.status === "running"
        ? <p className="text-xs text-white/50"><T s={"首次运行要下载全市场财报，约 5~10 分钟；这里每 5 秒自动刷新。"} /></p>
        : <button disabled={starting} onClick={start} className="rounded-full bg-[#4fd1c5] px-4 py-1.5 font-medium text-black disabled:opacity-50"><T s={starting ? "正在启动…" : "开始筛选"} /></button>}
    </SceneMessage>}

    {run?.status === "succeeded" && <>
      <Glass className="absolute left-4 top-20 z-10 w-80 max-h-[calc(100%-6rem)] overflow-y-auto">
        <p className="text-base font-semibold text-white"><T s={"全市场漏斗"} /></p>
        <p className="mt-1 text-xs text-white/60"><T s={"年报"} /><T s={" "} /><T s={run.annual_report_dates.map(d => d.slice(0, 4)).join("、")} /><T s={" "} /><T s={"· 最新一期"} /><T s={" "} /><T s={run.latest_report_date ?? "—"} /><T s={" "} /><T s={"· 完成于"} /><T s={" "} /><T s={run.finished_at?.slice(5, 16).replace("T", " ") ?? "—"} /></p>
        <ol className="mt-3 space-y-1">
          {run.steps.map((s, i) => <li key={i}>
            <button onMouseEnter={() => setActiveStep(i)} onMouseLeave={() => setActiveStep(null)} onFocus={() => setActiveStep(i)} onBlur={() => setActiveStep(null)} className="flex w-full justify-between gap-2 rounded px-2 py-1 text-left hover:bg-white/10">
              <span className="text-white/80"><T s={s.label} /></span><b className="shrink-0 text-white">{s.remaining}</b>
            </button>
          </li>)}
        </ol>
        {run.warnings.map(w => <p key={w} className="mt-2 text-xs text-[#f6ad55]">⚠️ <T s={w} /></p>)}
        <p className="mt-3 text-xs text-white/50"><T s={"粒子数量按比例缩放，每颗不对应具体股票；底部发光的球是最后的研究候选，点它看详情。{0}。"} v={[run.disclaimer]} /></p>
        <button disabled={starting} onClick={start} className="mt-3 rounded-full bg-white/10 px-3 py-1 text-xs hover:bg-white/20 disabled:opacity-50"><T s={"重新筛选"} /></button>
      </Glass>

      {pick && <Glass className="absolute right-4 top-20 z-10 w-80">
        <div className="flex items-start justify-between gap-2">
          <div><p className="text-base font-semibold text-white"><MachineText text={pick.name} /></p><p className="text-xs text-white/60"><T s={pick.code} /> · <T s={pick.industry ?? "—"} /></p></div>
          <button onClick={() => setSelected(null)} aria-label={tr("关闭")} className="text-white/60 hover:text-white">✕</button>
        </div>
        <p className="mt-3 text-3xl font-semibold text-[#fbd38d]">{pick.score.total}<span className="ml-1 text-sm text-white/60">/ 100</span></p>
        <div className="mt-2 grid grid-cols-4 gap-1 text-center text-xs">
          {([["基本面", pick.score.fundamental], ["估值", pick.score.valuation], ["活跃", pick.score.activity], ["资金", pick.score.funds]] as const).map(([k, v]) => <div key={k} className="rounded bg-white/5 py-1"><p className="text-white/50"><T s={k} /></p><p className="font-medium">{v}</p></div>)}
        </div>
        <dl className="mt-3 grid grid-cols-2 gap-x-3 gap-y-1 text-xs">
          <dt className="text-white/50"><T s={"ROE 近3年"} /></dt><dd><T s={pick.roe_pct.map(v => fmt(v, 0)).join(" / ")} />%</dd>
          <dt className="text-white/50"><T s={"最新利润同比"} /></dt><dd><T s={fmt(pick.latest_profit_yoy_pct, 1, "%")} /></dd>
          <dt className="text-white/50"><T s={"现金流/利润"} /></dt><dd><T s={fmt(pick.ocf_to_profit, 2)} /></dd>
          <dt className="text-white/50"><T s={"负债率"} /></dt><dd><T s={fmt(pick.debt_ratio_pct, 1, "%")} /></dd>
          <dt className="text-white/50"><T s={"PE（5年分位）"} /></dt><dd><T s={fmt(pick.pe_ttm, 1)} />（<T s={fmt(pick.pe_percentile_5y, 0, "%")} />）</dd>
          <dt className="text-white/50"><T s={"近20日"} /></dt><dd><T s={fmt(pick.change_20d_pct, 1, "%")} /></dd>
          <dt className="text-white/50"><T s={"收盘（"} /><T s={pick.last_trade_date ?? "—"} />）</dt><dd><T s={fmt(pick.close, 2)} /></dd>
        </dl>
        <Link href={`/stock/${pick.code}`} className="mt-3 inline-block rounded-full bg-[#f6ad55] px-3 py-1 text-xs font-medium text-black"><T s={"打开个股详情 →"} /></Link>
        <p className="mt-2 text-[11px] text-white/45"><T s={"研究候选，不是买入清单；不构成投资建议。"} /></p>
      </Glass>}
    </>}
  </div>;
}
