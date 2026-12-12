"use client";
import { T } from "@/components/shared/t";
import { useState } from "react";
import dynamic from "next/dynamic";
import { restorePersonalRecords } from "@/lib/personal-backup";
import { parseResearchList } from "@/lib/research-list";
import { parseHoldings } from "@/lib/portfolio";
import { useResearchList } from "@/lib/hooks/use-research-list";
import { useHoldings } from "@/lib/hooks/use-holdings";
import { SubscriberPanel } from "@/components/settings/subscriber-panel";
import { Glass, SceneMessage, useReducedMotion } from "@/components/three/scene-kit";

const ConsoleScene = dynamic(() => import("@/components/three/more-worlds").then(m => m.ConsoleScene), {
  ssr: false, loading: () => <SceneMessage title="正在打开控制室…" />,
});

/** 设置 · 3D：控制室。备份 / 恢复本机记录、每日优选订阅都在浮动玻璃面板里，逻辑与原设置页相同。 */
export default function SettingsWorldPage() {
  const reducedMotion = useReducedMotion();
  const watch = useResearchList(); const holdings = useHoldings();
  const [message, setMessage] = useState("");
  const [pending, setPending] = useState<{ watchlist: ReturnType<typeof parseResearchList>; holdings: ReturnType<typeof parseHoldings> } | null>(null);
  function backup() {
    const blob = new Blob([JSON.stringify({ version: 1, exportedAt: new Date().toISOString(), watchlist: watch.entries, holdings: holdings.entries }, null, 2)], { type: "application/json" });
    const url = URL.createObjectURL(blob); const a = document.createElement("a");
    a.href = url; a.download = "litchi-personal-records.json"; a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000); setMessage("备份文件已生成，请妥善保存，其中包含你的持仓和自选记录。");
  }
  async function pickFile(file: File | undefined) {
    setPending(null);
    if (!file) return;
    try {
      if (file.size > 2000000) throw new Error("文件过大");
      const data = JSON.parse(await file.text());
      if (data.version !== 1 || !Array.isArray(data.watchlist) || !Array.isArray(data.holdings)) throw new Error("格式无效");
      setPending({ watchlist: parseResearchList(JSON.stringify(data.watchlist)), holdings: parseHoldings(JSON.stringify(data.holdings)) });
      setMessage("备份校验通过，请核对数量后确认替换。");
    } catch { setMessage("备份格式无效或文件过大，原有数据未改动。"); }
  }
  return <div className="relative h-full w-full">
    <div className="absolute inset-0"><ConsoleScene watchCount={watch.entries.length} holdingCount={holdings.entries.length} reducedMotion={reducedMotion} /></div>
    <Glass className="space-theme absolute left-4 top-20 z-10 w-80 max-h-[calc(100%-7rem)] overflow-y-auto">
      <p className="text-base font-semibold text-white"><T s={"本机数据与备份"} /></p>
      <p className="mt-1 text-xs text-white/60"><T s={"自选与手动持仓仅保存在当前浏览器、当前站点地址。更换端口或设备不会自动迁移；清理浏览器存储会丢失这些记录。研究复盘记录由后端保存，不包含在此备份中。"} /></p>
      <p className="mt-2 text-sm text-white"><T s={"自选 {0} 条 · 持仓 {1} 条"} v={[watch.entries.length, holdings.entries.length]} /></p>
      {(watch.error || holdings.error) && <p role="alert" className="mt-1 text-xs text-[#ffb4ae]"><T s={watch.error || holdings.error} /></p>}
      <button disabled={!!watch.error || !!holdings.error} onClick={backup} className="mt-3 rounded-full bg-[#7aa2f7] px-4 py-1.5 text-sm text-white disabled:opacity-40"><T s={"导出本机记录备份"} /></button>
      <label className="mt-3 flex cursor-pointer items-center justify-between gap-2 rounded-full border border-white/15 bg-white/5 px-4 py-1.5 text-xs text-white/80 hover:bg-white/10 focus-within:ring-2 focus-within:ring-[#7aa2f7]">
        <span><T s={"📂 从备份文件恢复…"} /></span><span className="text-white/45"><T s={"选 .json 文件"} /></span>
        <input type="file" accept="application/json,.json" className="sr-only" onChange={e => void pickFile(e.target.files?.[0])} />
      </label>
      {pending && <div className="mt-2 rounded border border-white/15 p-2 text-xs text-white/85"><p><T s={"将用文件中的 {0} 条自选、{1} 条持仓替换本机对应记录。建议先导出当前备份。"} v={[pending.watchlist.length, pending.holdings.length]} /></p>
        <button className="mt-2 rounded-full border border-[#7aa2f7] px-3 py-1 text-[#7aa2f7]" onClick={() => {
          try { restorePersonalRecords(localStorage, pending); window.dispatchEvent(new Event("litchi-research-list")); window.dispatchEvent(new Event("litchi-holdings")); setPending(null); setMessage("备份恢复完成"); }
          catch (error) { setMessage(error instanceof Error ? error.message : "恢复失败"); }
        }}><T s={"确认替换并恢复"} /></button><button className="ml-3 text-white/60" onClick={() => setPending(null)}><T s={"取消"} /></button></div>}
      <p role="status" className="mt-2 text-xs text-white/70"><T s={message} /></p>
      <p className="mt-2 text-[11px] text-white/45"><T s={"当前账户连接：未接入券商或支付宝；系统不保存交易密码，不发送订单。"} /></p>
    </Glass>
    <Glass className="space-theme absolute right-4 top-20 z-10 w-96 max-h-[calc(100%-7rem)] overflow-y-auto"><SubscriberPanel /></Glass>
  </div>;
}
