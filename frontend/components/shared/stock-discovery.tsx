"use client";

import { T } from "@/components/shared/t";
import { useLocale } from "@/components/shared/locale-provider";
import {useState, useMemo, useSyncExternalStore} from "react";
import Link from "next/link";
import {useQuery} from "@tanstack/react-query";
import {api} from "@/lib/api/client";
import {useDebounce} from "@/lib/hooks/use-debounce";

import {addSearchHistory, parseSearchHistory, saveSearchHistory, searchHistorySnapshot, subscribeSearchHistory} from "@/lib/search-history";

import {parseDiscoveryResults, discoveryHref} from "@/lib/discovery-search";

import {DiscoveryRankings} from "@/components/shared/discovery-rankings";

const labels = {stock:"个股",industry:"行业板块",concept:"概念板块",etf:"ETF基金"};

export function StockDiscovery({showGainers=false, collapseHistory=false}:{showGainers?:boolean; collapseHistory?:boolean}) {
  const { t: tr } = useLocale();
  const [query,setQuery]=useState("");
  const historyRaw = useSyncExternalStore(subscribeSearchHistory, searchHistorySnapshot, () => "[]");
  const history = useMemo(() => parseSearchHistory(historyRaw), [historyRaw]);
  const remember = (value: string) => {
    if (value.trim()) saveSearchHistory(addSearchHistory(parseSearchHistory(searchHistorySnapshot()), value));
  };
  const keyword=useDebounce(query.trim(),300);
  const results=useQuery({queryKey:["discovery","search",keyword],queryFn:async ()=>parseDiscoveryResults(await api.getRaw<unknown>(`/discovery/search?q=${encodeURIComponent(keyword)}`)),enabled:!!keyword,retry:false,staleTime:60000});
  const searchAgain = () => {
    // A changed input is fetched by debounce; never refetch the previous keyword.
    if (query.trim() && query.trim() === keyword && !results.isFetching) void results.refetch();
  };
  return <div className="space-y-4">
    <form onSubmit={event => { event.preventDefault(); remember(query); searchAgain(); }} className="flex items-end gap-2">
    <label className="block flex-1 text-sm text-text-secondary"><T s={"搜索股票、ETF或板块"} /><input maxLength={80} aria-label={tr("搜索股票、ETF或板块")} value={query} onChange={event=>setQuery(event.target.value)} placeholder={tr("输入代码、股票/ETF名称或板块，例如：510050")}
        className="mt-2 w-full rounded-lg border border-bg-tertiary bg-bg-secondary px-4 py-3 text-text-primary focus:outline-accent-blue"/>
    </label>
    <button type="submit" disabled={!query.trim() || results.isFetching} className="rounded-lg bg-accent-blue px-4 py-3 text-sm text-white disabled:opacity-50"><T s={results.isFetching ? "搜索中…" : "搜索"} /></button>
    </form>
    <details open={collapseHistory ? undefined : true} aria-label={tr("搜索历史")} className="rounded-lg border border-bg-tertiary bg-bg-secondary p-4">
      <summary className="cursor-pointer text-sm font-medium select-none"><T s={"搜索历史"} /><T s={" "} /><span className="text-xs text-text-muted">（{history.length}）</span></summary>
      <div className="mt-3 flex justify-end">
        {history.length > 0 && <button onClick={() => saveSearchHistory([])} className="text-xs text-text-muted hover:text-accent-blue"><T s={"清空历史"} /></button>}
      </div>
      <p className="mt-1 text-xs text-text-muted"><T s={"保留最近20条；按回车、点击搜索或打开结果时记录。仅存于此浏览器，禁用存储时仅当前页面有效。"} /></p>
      {!history.length ? <p className="mt-3 text-sm text-text-muted"><T s={"暂无搜索记录"} /></p> : <ul className="mt-3 flex flex-wrap gap-2">
        {history.map(item => <li key={item.toLocaleLowerCase()} className="flex rounded-md border border-bg-tertiary text-sm">
          <button onClick={() => { setQuery(item); remember(item); }} className="px-3 py-2 hover:text-accent-blue"><T s={item} /></button>
          <button aria-label={tr(String((`删除搜索记录：${item}`) || "")) || undefined} onClick={() => saveSearchHistory(parseSearchHistory(searchHistorySnapshot()).filter(value => value !== item))} className="px-2 text-text-muted hover:text-accent-red">×</button>
        </li>)}
      </ul>}
    </details>
    {!!query.trim() && <section aria-live="polite" className="rounded-lg border border-bg-tertiary bg-bg-secondary p-4">
      {query.trim()!==keyword || results.isLoading ? <p><T s={"正在搜索…"} /></p> : results.isError ? <div role="alert"><T s={"搜索暂时失败。"} /><button onClick={()=>void results.refetch()} className="ml-2 text-accent-blue"><T s={"重试"} /></button></div> : results.data && <>
        {!!results.data.failed_sources.length && <div role="status" className="mb-2 text-accent-gold">
          <p><T s={results.data.failed_sources.includes("股票目录") ? (results.data.total ? "股票目录未完整加载，已取得的结果仍可使用。" : "股票目录暂时没加载成功，股票名称搜索可能不完整。") : `暂未取得：${results.data.failed_sources.join("、")}，当前结果可能不完整。`} /></p>
          {results.data.failed_sources.includes("股票目录") && results.data.failed_sources.length > 1 && <p><T s={"其他未取得目录："} /><T s={results.data.failed_sources.filter(source => source !== "股票目录").join("、")} />。</p>}
          <button disabled={results.isFetching} onClick={searchAgain} className="mt-2 text-accent-blue disabled:opacity-50"><T s={results.isFetching ? "搜索中…" : "重新搜索"} /></button>
        </div>}
        {(results.data.notices ?? []).map(notice => <p key={notice} role="status" className="mb-2 text-xs text-text-muted"><T s={notice} /></p>)}
        <p className="mb-2 text-xs text-text-muted"><T s={results.data.total ? `找到 ${results.data.total} 项，显示前 ${results.data.data.length} 项` : results.data.failed_sources.length ? "当前资料不完整，不能据此判断没有这只股票或基金。请稍后重新搜索。" : "未找到匹配结果，可尝试证券代码、股票/ETF名称或板块名称。"} /></p>
        <div className="max-h-80 overflow-y-auto divide-y divide-bg-tertiary">{results.data.data.map(hit=><Link key={`${hit.kind}:${hit.code}`} onClick={() => remember(keyword)} href={discoveryHref(hit)} className="flex flex-wrap justify-between gap-2 py-3 text-sm hover:text-accent-blue"><span><T s={hit.name} /> <span className="text-text-muted"><T s={hit.code} /></span></span><span><T s={labels[hit.kind]} /></span></Link>)}</div>
      </>}
    </section>}
    {showGainers && <DiscoveryRankings/>}
  </div>;
}
