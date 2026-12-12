"use client";

import { T } from "@/components/shared/t";
import { useLocale } from "@/components/shared/locale-provider";
import { ResearchContext } from "@/components/research/research-context";
import { EtfKlinePanel } from "@/components/etf/etf-kline-panel";
import { DebatePanel } from "@/components/stock/debate-panel";

import Link from "next/link";
import { useParams } from "next/navigation";
import { useQuery } from "@tanstack/react-query";
import { api } from "@/lib/api/client";
import { parseEtfDetail } from "@/lib/etf-display";

const time = (value: string) => new Date(value).toLocaleString("zh-CN", {timeZone:"Asia/Shanghai",hour12:false});
const price = (value: number | null) => value === null ? "—" : value.toFixed(3);

export default function EtfPage() {
  const { t: tr } = useLocale();
  const {code} = useParams<{code:string}>();
  const valid = /^\d{6}$/.test(code);
  const query = useQuery({queryKey:["etf",code],enabled:valid,retry:false,staleTime:30000,
    queryFn:async ({signal}) => parseEtfDetail(await api.getRaw<unknown>(`/etfs/${code}`,undefined,{signal}),code)});
  const data = query.data, quote = data?.quote;
  return <div className="mx-auto max-w-5xl space-y-6">
    <Link href="/search" className="text-sm text-accent-blue"><T s={"← 搜索与发现"} /></Link>
    <div className="flex flex-wrap items-center justify-between gap-4">
      <div><p className="mb-1 text-xs text-accent-blue"><T s={"场内 ETF"} /></p><h1 className="text-2xl font-semibold"><T s={data?.identity.name ?? "ETF资料与行情"} /></h1>
        <p className="mt-2 text-sm text-text-muted"><T s={code} /><T s={data ? ` · ${data.identity.exchange === "SH" ? "上海" : "深圳"}证券交易所` : ""} /></p></div>
      <button disabled={!valid || query.isFetching} onClick={()=>void query.refetch()} className="rounded-lg border border-bg-tertiary px-4 py-2 text-sm text-accent-blue disabled:opacity-50"><T s={query.isFetching ? "正在读取…" : "刷新行情"} /></button>
    </div>
    {!valid ? <p role="alert"><T s={"ETF代码格式无效"} /></p> : query.isPending ? <p role="status" className="rounded-lg bg-bg-secondary p-6"><T s={"正在读取ETF身份与行情…"} /></p> : null}
    {query.isError && <p role="alert" className="rounded-lg bg-accent-red/10 p-4 text-accent-red"><T s={query.error.message} /><T s={data ? "；以下保留上次成功取得的数据，请留意时间。" : ""} /></p>}
    {data &&
      <section className="rounded-xl border border-bg-tertiary bg-bg-secondary p-5 space-y-5">
        <div><h2 className="text-sm text-text-muted"><T s={"场内交易价格 / 元"} /></h2>
          <p className="mt-2 text-4xl font-number"><T s={quote ? price(quote.price) : "—"} /></p>
          {quote && <p className={`mt-2 font-number ${quote.change>=0 ? "text-stock-up" : "text-stock-down"}`}><T s={quote.change>0 ? "+" : ""} /><T s={quote.change.toFixed(3)} />（<T s={quote.change_pct>0 ? "+" : ""} /><T s={quote.change_pct.toFixed(2)} />%）</p>}
        </div>
        {quote ? <>
          <dl className="grid grid-cols-2 gap-4 sm:grid-cols-4">{[["前收",quote.previous_close],["今开",quote.open],["最高",quote.high],["最低",quote.low]].map(([label,value])=><div key={String(label)}><dt className="text-xs text-text-muted">{label}</dt><dd className="mt-1 font-number"><T s={price(value as number|null)} /></dd></div>)}</dl>
          <p className="text-xs text-text-muted"><T s={"报价时间：{0}（北京时间） · 行情简称：{1}"} v={[time(quote.quoted_at), quote.source_name]} /></p>
        </> : <p role="status" className="text-sm text-text-muted"><T s={"暂无可核验报价"} /></p>}
        {data.limitations.map(item=><p key={item} className="text-sm leading-6 text-text-muted"><T s={item} /></p>)}
      </section>}
    {valid && <>
      <nav aria-label={tr("ETF详情模块")} className="flex flex-wrap gap-4 text-sm text-accent-blue">
        <a href="#etf-kline" className="underline underline-offset-4"><T s={"K线行情"} /></a>
        <a href="#etf-debate" className="underline underline-offset-4"><T s={"AI 辩论"} /></a>
        <a href="#etf-related" className="underline underline-offset-4"><T s={"政策与相关资料"} /></a>
      </nav>
      <div id="etf-kline"><EtfKlinePanel key={`kline-${code}`} code={code} /></div>
      <section id="etf-debate" aria-label={tr("ETF 各流派分析与辩论")} className="rounded-xl border border-bg-tertiary bg-bg-secondary p-5">
        <DebatePanel stockCode={code} stockName={data?.identity.name ?? code} instrumentType="etf" />
      </section>
      <div id="etf-related"><ResearchContext key={code} kind="etf" code={code} name={data?.identity.name ?? code} /></div>
    </>}
    {data && <details className="rounded-xl border border-bg-tertiary bg-bg-secondary p-5">
        <summary className="cursor-pointer font-semibold"><T s={"基金身份与来源"} /></summary>
        <div className="mt-3 space-y-3">
        <p className="text-sm"><T s={data.identity.name} /> · <T s={data.identity.symbol} /> · ETF</p>
        <p className="text-sm text-text-muted"><T s={"基金身份来自新浪ETF分类目录。报价日期可能早于当前日期，请结合报价时间查看。"} /></p>
        <p className="text-xs text-text-muted"><T s={"目录采集：{0}（北京时间）"} v={[time(data.catalog_fetched_at)]} /></p>
        <a href={data.source_url} target="_blank" rel="noopener noreferrer" className="inline-block text-sm text-accent-blue underline"><T s={"查看新浪ETF目录 ↗"} /></a>
        </div>
    </details>}
  </div>;
}
