"use client";
import { T } from "@/components/shared/t";
import { MachineText } from "@/components/shared/machine-text";
import { useLocale } from "@/components/shared/locale-provider";
import { useState } from "react";
import dynamic from "next/dynamic";
import { useHoldings } from "@/lib/hooks/use-holdings";
import { portfolioSummary, type Holding } from "@/lib/portfolio";
import { vaultLayout } from "@/lib/three/more-scenes";
import { Glass, SceneMessage, useReducedMotion } from "@/components/three/scene-kit";

const VaultScene = dynamic(() => import("@/components/three/vault-scene").then(m => m.VaultScene), {
  ssr: false, loading: () => <SceneMessage title="正在打开金库…" />,
});

const blank = { id: "", kind: "stock" as Holding["kind"], code: "", name: "", account: "", sector: "", value: "", cost: "", asOf: "" };
const money = (v: number) => v.toLocaleString("zh-CN", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const FIELDS = [["code", "代码"], ["name", "名称"], ["account", "账户标签（可选）"], ["sector", "行业/主题（可选，自填）"], ["value", "当前持仓金额（元）"], ["cost", "持仓总成本（元，可选）"], ["asOf", "金额对应日期"]] as const;

/** 持仓与风险 · 3D：金库里每摞金条是一笔持仓；录入、编辑、移除都在浮动的玻璃面板里完成，数据只存在本浏览器。 */
export default function PortfolioWorldPage() {
  const { t: tr } = useLocale();
  const reducedMotion = useReducedMotion();
  const { entries, error, readError, save } = useHoldings();
  const [selected, setSelected] = useState<string | null>(null);
  const [form, setForm] = useState<typeof blank | null>(null);
  const [message, setMessage] = useState("");
  const [removed, setRemoved] = useState<Holding | null>(null);
  const summary = portfolioSummary(entries);
  const shares = new Map(vaultLayout(entries).items.map(i => [i.holding.id, i.share]));
  const pick = entries.find(e => e.id === selected) ?? null;

  function submit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (!form) return;
    const item: Holding = { ...form, id: form.id || crypto.randomUUID(), value: Number(form.value), cost: form.cost === "" ? null : Number(form.cost) };
    if (save([...entries.filter(x => x.id !== item.id), item])) { setForm(null); setSelected(item.id); setMessage("持仓记录已保存"); }
  }

  return <div className="relative h-full w-full">
    <div className="absolute inset-0"><VaultScene holdings={entries} selected={selected} onSelect={id => { setSelected(id); if (id) setForm(null); }} reducedMotion={reducedMotion} /></div>

    <Glass className="absolute left-4 top-20 z-10 w-80 max-h-[calc(100%-7rem)] overflow-y-auto">
      <p className="text-base font-semibold text-white"><T s={"持仓金库"} /></p>
      <p className="mt-1 text-xs text-white/60"><T s={"每摞金条是一笔持仓，越高占比越大，同色＝同一自填行业。顶上小灯：红＝金额高于成本，绿＝低于成本，灰＝没填成本。数据仅保存在本浏览器，不连接任何券商账户。"} /></p>
      {error && <p role="alert" className="mt-2 text-xs text-[#ffb4ae]"><T s={error} /></p>}
      {entries.length > 0 ? <>
        <dl className="mt-3 space-y-1 text-sm">
          {([["已录入持仓合计", `${money(summary.total)} 元`], ["最大单项占比", summary.largestWeight === null ? "无法计算" : `${(summary.largestWeight * 100).toFixed(1)}%`], ["账面差额（金额−成本）", summary.costComplete ? `${money(summary.total - summary.cost)} 元` : "成本不完整，暂不计算"]] as [string, string][])
            .map(([k, v]) => <div key={k} className="flex justify-between gap-2"><dt className="text-white/55"><T s={k} /></dt><dd className="text-right text-white"><T s={v} /></dd></div>)}
        </dl>
        <p className="mt-2 text-[11px] text-white/45"><T s={"占比只针对已录入持仓，不含未录入现金或资产；账面差额不含历史卖出、分红和费用；基金未穿透底层持仓。"} /></p>
      </> : <p className="mt-3 text-sm text-white/70"><T s={"尚未录入持仓，录入后金库里会出现金条，显示金额分布与集中度。"} /></p>}
      <button disabled={!!readError} onClick={() => { setForm(blank); setSelected(null); setMessage(""); }} className="mt-3 rounded-full bg-[#f6c945]/90 px-4 py-1.5 text-sm font-medium text-black hover:bg-[#f6c945] disabled:opacity-40"><T s={"＋ 添加持仓"} /></button>
      {message && <p role="status" className="mt-2 text-xs text-white/70"><T s={message} /></p>}
      {removed && <p role="status" className="mt-2 text-xs text-white/70"><T s={"已移除 {0}"} v={[removed.name]} /><T s={" "} /><button className="text-[#7aa2f7] underline" onClick={() => { if (save([...entries, removed])) setRemoved(null); }}><T s={"撤销移除"} /></button></p>}
    </Glass>

    {form && <Glass className="space-theme absolute right-4 top-20 z-10 w-80 max-h-[calc(100%-7rem)] overflow-y-auto">
      <div className="flex items-start justify-between"><p className="text-base font-semibold text-white"><T s={form.id ? "编辑持仓" : "添加持仓"} /></p><button onClick={() => setForm(null)} aria-label={tr("关闭")} className="text-white/60 hover:text-white">✕</button></div>
      <form onSubmit={submit} className="mt-3 space-y-2">
        <label className="block text-xs text-white/70"><T s={"资产类型"} /><select value={form.kind} onChange={e => setForm({ ...form, kind: e.target.value as Holding["kind"] })} className="mt-0.5 block w-full rounded border border-white/15 p-1.5 text-sm"><option value="stock">{tr("股票")}</option><option value="fund">{tr("基金")}</option></select></label>
        {FIELDS.map(([key, label]) => <label key={key} className="block text-xs text-white/70"><T s={label} /><input
          name={key} required={["code", "name", "value", "asOf"].includes(key)} type={key === "asOf" ? "date" : key === "value" || key === "cost" ? "number" : "text"}
          min={key === "value" || key === "cost" ? 0 : undefined} step={key === "value" || key === "cost" ? "0.01" : undefined}
          pattern={key === "code" ? "[0-9]{6}" : undefined} maxLength={key === "code" ? 6 : 100}
          value={form[key]} onChange={e => setForm({ ...form, [key]: e.target.value })} className="mt-0.5 block w-full rounded border border-white/15 p-1.5 text-sm" /></label>)}
        <button disabled={!!readError} className="mt-1 w-full rounded-full bg-[#7aa2f7] py-1.5 text-sm text-white disabled:opacity-40"><T s={form.id ? "保存修改" : "添加持仓"} /></button>
      </form>
    </Glass>}

    {!form && pick && <Glass className="absolute right-4 top-20 z-10 w-80">
      <div className="flex items-start justify-between"><p className="text-base font-semibold text-white"><MachineText text={pick.name} /> <span className="text-xs text-white/50"><T s={pick.code} /></span></p><button onClick={() => setSelected(null)} aria-label={tr("关闭")} className="text-white/60 hover:text-white">✕</button></div>
      <dl className="mt-3 space-y-1 text-sm">
        {([["类型", pick.kind === "stock" ? "股票" : "基金"], ["账户", pick.account || "未填写"], ["行业/主题", pick.sector || "未分类"], ["金额", `${money(pick.value)} 元`], ["占已录入", `${((shares.get(pick.id) ?? 0) * 100).toFixed(1)}%`], ["成本", pick.cost == null ? "未填写" : `${money(pick.cost)} 元`], ["账面差额", pick.cost == null ? "没填成本，不计算" : `${money(pick.value - pick.cost)} 元`], ["金额日期", pick.asOf]] as [string, string][])
          .map(([k, v]) => <div key={k} className="flex justify-between gap-2"><dt className="text-white/55"><T s={k} /></dt><dd className="text-right text-white"><T s={v} /></dd></div>)}
      </dl>
      <div className="mt-3 flex gap-2">
        <button onClick={() => setForm({ ...pick, value: String(pick.value), cost: pick.cost === null ? "" : String(pick.cost) })} className="rounded-full bg-white/15 px-3 py-1 text-xs text-white hover:bg-white/25"><T s={"编辑"} /></button>
        <button onClick={() => { if (save(entries.filter(x => x.id !== pick.id))) { setRemoved(pick); setSelected(null); } }} className="rounded-full bg-white/5 px-3 py-1 text-xs text-white/70 hover:bg-white/15"><T s={"移除"} /></button>
      </div>
    </Glass>}
  </div>;
}
