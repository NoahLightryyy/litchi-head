"use client";
import { T } from "@/components/shared/t";
import { MachineText } from "@/components/shared/machine-text";
import { useLocale } from "@/components/shared/locale-provider";
import { useState } from "react";
import dynamic from "next/dynamic";
import Link from "next/link";
import { useQuery } from "@tanstack/react-query";
import { readSourceStats } from "@/lib/three/scene-data";
import { sourceColor, sourceLabel } from "@/lib/three/world";
import { Glass, SceneMessage, useReducedMotion } from "@/components/three/scene-kit";

const DataScene = dynamic(() => import("@/components/three/data-scene").then(m => m.DataScene), {
  ssr: false, loading: () => <SceneMessage title="正在启动发电站…" />,
});

const STATUS_TEXT = { healthy: "正常", empty: "没拿到数据", failed: "请求失败" } as const;
const ago = (s: number | null) => (s == null ? "还没成功过" : s < 60 ? `${Math.round(s)} 秒前` : s < 3600 ? `${Math.round(s / 60)} 分钟前` : `${(s / 3600).toFixed(1)} 小时前`);

export default function DataWorldPage() {
  const { t: tr } = useLocale();
  const reducedMotion = useReducedMotion();
  const [selected, setSelected] = useState<string | null>(null);
  const q = useQuery({ queryKey: ["3d", "source-stats"], queryFn: readSourceStats, refetchInterval: 30_000, retry: false });
  if (q.isPending) return <SceneMessage title={tr("正在读取各数据源状态…")} />;
  if (q.isError) return <SceneMessage title={tr("数据源诊断读取失败")}><p className="mb-3 text-white/70"><T s={q.error instanceof Error ? q.error.message : "请稍后重试"} /></p><button onClick={() => void q.refetch()} className="rounded-full bg-white/15 px-4 py-1.5 hover:bg-white/25"><T s={"重试"} /></button></SceneMessage>;
  const { overall, sources } = q.data;
  if (!sources.length) return <SceneMessage title={tr("还没有任何数据源被调用过")}><p className="text-white/70"><T s={"打开几个页面后再来看。"} /></p></SceneMessage>;
  const count = (s: keyof typeof STATUS_TEXT) => sources.filter(x => x.status === s).length;
  const pick = sources.find(s => s.name === selected);

  return <div className="relative h-full w-full">
    <div className="absolute inset-0"><DataScene overall={overall} sources={sources} selected={selected} onSelect={setSelected} reducedMotion={reducedMotion} /></div>
    <Glass className="absolute left-4 top-20 z-10 w-72">
      <p className="text-base font-semibold text-white"><T s={"数据发电站"} /></p>
      <p className="mt-1 text-xs text-white/60"><T s={"每台发电机是一个数据源：转得快＝正常，慢且发黄＝这次没拿到数据，红色停转＝请求失败。越高＝调用次数越多。每 30 秒刷新。"} /></p>
      <div className="mt-3 grid grid-cols-3 gap-1 text-center text-xs">
        {(["healthy", "empty", "failed"] as const).map(s => <div key={s} className="rounded bg-white/5 px-1 py-1.5"><p className="text-lg font-semibold" style={{ color: sourceColor(s) }}>{count(s)}</p><p className="text-white/60"><T s={STATUS_TEXT[s]} /></p></div>)}
      </div>
      <Link href="/data-status" className="mt-3 inline-block text-xs text-white/60 underline"><T s={"打开原来的数据状态页"} /></Link>
    </Glass>
    {pick && <Glass className="absolute right-4 top-20 z-10 w-80">
      <div className="flex items-start justify-between"><p className="text-base font-semibold text-white"><T s={sourceLabel(pick.name)} /> <span className="text-xs font-normal text-white/45"><MachineText text={pick.name} /></span></p><button onClick={() => setSelected(null)} aria-label={tr("关闭")} className="text-white/60 hover:text-white">✕</button></div>
      <p className="mt-1 text-sm" style={{ color: sourceColor(pick.status) }}><T s={STATUS_TEXT[pick.status]} /></p>
      <dl className="mt-3 space-y-1 text-sm">
        {([["调用次数", String(pick.total_calls)], ["失败次数", String(pick.failures)], ["失败率", `${(pick.failure_rate * 100).toFixed(1)}%`], ["平均耗时", pick.avg_latency_ms == null ? "—" : `${Math.round(pick.avg_latency_ms)} ms`], ["上次成功", ago(pick.last_success_ago_s)]] as [string, string][])
          .map(([k, v]) => <div key={k} className="flex justify-between"><dt className="text-white/55"><T s={k} /></dt><dd className="text-white"><T s={v} /></dd></div>)}
      </dl>
      {pick.last_error && <p className="mt-3 rounded bg-[#f0645a]/10 p-2 text-xs text-[#ffb4ae]"><T s={"最近错误：{0}"} v={[pick.last_error]} /></p>}
      <p className="mt-3 text-[11px] text-white/40"><T s={"统计从后端这次启动开始算。"} /></p>
    </Glass>}
  </div>;
}
