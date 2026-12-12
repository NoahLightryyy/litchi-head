"use client";
/**
 * 选股与对比 · 3D 里的搜索：和二维页同一套接口、校验和缓存键（公司搜索、东方财富行业/概念、板块成分股），
 * 换成玻璃卡片样式，结果分成"公司 / 板块"两栏，不再把二维面板塞进窄窗。
 */
import { T } from "@/components/shared/t";
import { MachineText } from "@/components/shared/machine-text";
import { useLocale } from "@/components/shared/locale-provider";
import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import Link from "next/link";
import { api } from "@/lib/api/client";
import { parseSectorDetailEnvelope, parseSectorsEnvelope } from "@/lib/market-contract";
import { addComparisonCompany, exactSearchBoard, matchingBoards, readSearchCompanies, shouldRetryScreening, type ComparisonCompany } from "@/lib/screening";
import { useDebounce } from "@/lib/hooks/use-debounce";
import type { SectorItem } from "@/lib/types/market";

const signalOf = (signal: AbortSignal) => AbortSignal.any([signal, AbortSignal.timeout(20_000)]);
const chip = "rounded-full px-2.5 py-0.5 text-xs disabled:opacity-40";
const on = "bg-white/25 text-white";
const off = "bg-white/5 text-white/70 hover:bg-white/10";

interface Props { selected: ComparisonCompany[]; onAdd: (c: ComparisonCompany) => void }

function AddButton({ company, selected, onAdd }: Props & { company: ComparisonCompany }) {
  const { t: tr } = useLocale();
  const added = selected.some(s => s.code === company.code);
  return <button type="button" disabled={addComparisonCompany(selected, company) === selected} onClick={() => onAdd(company)}
    aria-label={tr(`${added ? "已加入" : "加入对比"} ${company.name} ${company.code}`)}
    className={`${chip} shrink-0 ${added ? "bg-[#4fd1c5]/20 text-[#4fd1c5]" : "bg-[#7aa2f7]/25 text-white hover:bg-[#7aa2f7]/45"}`}>
    <T s={added ? "✓ 已加入" : selected.length >= 4 ? "已满 4 家" : "＋ 对比"} />
  </button>;
}

function Companies({ companies, selected, onAdd }: Props & { companies: ComparisonCompany[] }) {
  return <ul className="space-y-1">{companies.map(c => <li key={c.code} className="flex items-center justify-between gap-2 rounded-lg bg-white/5 px-2.5 py-1.5">
    <Link href={`/stock/${c.code}`} className="min-w-0 truncate text-sm text-white hover:text-[#9fb7ff]"><MachineText text={c.name} /> <span className="text-xs text-white/45"><T s={c.code} /></span></Link>
    <AddButton company={c} selected={selected} onAdd={onAdd} />
  </li>)}</ul>;
}

function BoardMembers({ board, selected, onAdd }: Props & { board: SectorItem }) {
  const { t: tr } = useLocale();
  const [filter, setFilter] = useState("");
  const [page, setPage] = useState(1);
  const members = useQuery({
    queryKey: ["screening", "members", "eastmoney", board.id],
    queryFn: async ({ signal }) => {
      const res = parseSectorDetailEnvelope(await api.getRaw(`/market/sector/${encodeURIComponent(board.id)}`, undefined, { signal: signalOf(signal) }));
      return { ...res, companies: readSearchCompanies(res.data.stocks) };
    },
    retry: shouldRetryScreening, retryDelay: 800, staleTime: 60_000,
  });
  const kw = filter.trim().toLowerCase();
  const all = members.data?.companies ?? [];
  const list = all.filter(c => c.name.toLowerCase().includes(kw) || c.code.includes(kw));
  const pages = Math.max(1, Math.ceil(list.length / 12));
  const cur = Math.min(page, pages);
  return <div className="space-y-2 rounded-xl border border-[#7aa2f7]/25 bg-[#7aa2f7]/5 p-2.5">
    <div className="flex items-center justify-between gap-2">
      <p className="text-sm font-medium text-white"><T s={"{0} · 成分股"} v={[board.name]} /><T s={members.data ? ` ${all.length} 家` : ""} /></p>
      <Link href={`/3d/sector?id=${encodeURIComponent(board.id)}`} className="text-xs text-[#9fb7ff] hover:underline"><T s={"走进板块城 →"} /></Link>
    </div>
    <p className="text-[11px] text-white/45"><T s={"依据东方财富「{0}」板块成分股；属于这个板块不代表主营占比，也不是推荐。"} v={[board.name]} /><T s={members.data?.meta.status && members.data.meta.status !== "success" ? " 部分数据可用（行情可能是上次成功的快照）。" : ""} /><T s={members.data?.meta.cached ? " 缓存。" : ""} /></p>
    {members.fetchStatus === "paused" ? <p role="status" className="text-xs text-white/60"><T s={"网络已断开，恢复后继续加载成分股。"} /></p>
      : members.isPending ? <p role="status" className="text-xs text-white/60"><T s={members.failureCount ? "成分股请求失败，正在自动重试…" : "正在加载成分股（板块大时要十几秒）…"} /></p> : null}
    {members.isError && <p role="alert" className="text-xs text-[#ffb4ae]"><T s={"成分股加载失败。"} /><button className="ml-1 underline" onClick={() => void members.refetch()}><T s={"重试"} /></button></p>}
    {members.data && (all.length ? <>
      <input value={filter} onChange={e => { setFilter(e.target.value); setPage(1); }} placeholder={tr("在板块里按名称或代码筛")} aria-label={tr("在板块内筛选公司")}
        className="w-full rounded-full border border-white/15 bg-white/5 px-3 py-1 text-xs text-white placeholder:text-white/35 focus:outline-none focus:ring-2 focus:ring-[#7aa2f7]" />
      {list.length ? <Companies companies={list.slice((cur - 1) * 12, cur * 12)} selected={selected} onAdd={onAdd} /> : <p className="text-xs text-white/60"><T s={"板块里没有匹配的公司，换个筛选词。"} /></p>}
      {pages > 1 && <nav aria-label={tr("成分股分页")} className="flex items-center justify-center gap-1 text-xs">
        <button className={`${chip} ${off}`} disabled={cur === 1} onClick={() => setPage(cur - 1)}><T s={"上一页"} /></button>
        <span className="px-1 text-white/55"><T s={"{0} / {1} · {2} 家"} v={[cur, pages, list.length]} /></span>
        <button className={`${chip} ${off}`} disabled={cur === pages} onClick={() => setPage(cur + 1)}><T s={"下一页"} /></button>
      </nav>}
    </> : <p role="status" className="text-xs text-white/60"><T s={"这个板块暂未返回可用成分股，稍后重试。"} /></p>)}
  </div>;
}

export function ScreeningSearch3D({ selected, onAdd }: Props) {
  const { t: tr } = useLocale();
  const [input, setInput] = useState("");
  const debounced = useDebounce(input.trim(), 300);
  const [submitted, setSubmitted] = useState<string | null>(null);
  const query = input.trim() ? submitted ?? debounced : "";
  const [board, setBoard] = useState<SectorItem | null>(null);
  const [boardPage, setBoardPage] = useState(1);
  const [tab, setTab] = useState<"boards" | "companies">("boards");
  const stocks = useQuery({
    queryKey: ["screening", "search", query], enabled: !!query,
    queryFn: async ({ signal }) => readSearchCompanies(await api.get<unknown>("/stocks/search", { q: query }, { signal: signalOf(signal) })),
    retry: shouldRetryScreening, retryDelay: 800, staleTime: 60_000,
  });
  const boards = useQuery({
    queryKey: ["screening", "boards", "eastmoney"], enabled: !!query,
    queryFn: async ({ signal }) => parseSectorsEnvelope(await api.getRaw("/market/sectors", { source: "eastmoney", sort: "change_pct" }, { signal: signalOf(signal) })),
    retry: shouldRetryScreening, retryDelay: 800, staleTime: 60_000,
  });
  const matches = matchingBoards(boards.data?.data ?? [], query);
  const active = board ?? exactSearchBoard(matches, query) ?? (matches.length === 1 ? matches[0] : null);
  const boardPages = Math.max(1, Math.ceil(matches.length / 8));
  const bp = Math.min(boardPage, boardPages);
  const companyCount = stocks.data?.length ?? 0;
  // 名字里带关键词的公司常常很少（比如"半导体"），这时先给板块；搜代码或公司名时先给公司
  const preferCompanies = /^\d/.test(query) || (companyCount > 0 && matches.length === 0);
  const shown = query ? (preferCompanies && tab === "boards" && companyCount > 0 && matches.length === 0 ? "companies" : tab) : tab;

  return <div className="space-y-2">
    <form onSubmit={e => { e.preventDefault(); const next = input.trim(); if (!next) return; setBoard(null); setBoardPage(1); if (next === query) { void stocks.refetch(); void boards.refetch(); } setSubmitted(next); }} className="flex gap-1.5">
      <input aria-label={tr("搜索股票、行业或概念")} value={input} onChange={e => { setInput(e.target.value); setSubmitted(null); setBoard(null); setBoardPage(1); setTab(/^\d/.test(e.target.value.trim()) ? "companies" : "boards"); }}
        placeholder={tr("代码、公司名、行业或概念，如 半导体 / 中微 / 600519")}
        className="min-w-0 flex-1 rounded-full border border-white/15 bg-white/5 px-3 py-1.5 text-sm text-white placeholder:text-white/35 focus:outline-none focus:ring-2 focus:ring-[#7aa2f7]" />
      <button type="submit" className="shrink-0 rounded-full bg-[#7aa2f7]/80 px-3 text-sm text-white hover:bg-[#7aa2f7]"><T s={"搜索"} /></button>
    </form>
    {!input.trim() && <p className="text-xs text-white/50"><T s={"输入就会自动搜。行业或概念（如「半导体」）会列出整个板块的公司；公司名或代码直接给出匹配公司。"} /></p>}
    {input.trim() && input.trim() !== query && <p role="status" className="text-xs text-white/55"><T s={"正在搜索…"} /></p>}
    {query && input.trim() === query && <>
      <div className="flex gap-1">
        <button className={`${chip} ${shown === "boards" ? on : off}`} onClick={() => setTab("boards")}><T s={"行业与概念"} /><T s={" "} />{boards.data ? matches.length : "…"}</button>
        <button className={`${chip} ${shown === "companies" ? on : off}`} onClick={() => setTab("companies")}><T s={"名称匹配的公司"} /><T s={" "} />{stocks.data ? companyCount : "…"}</button>
      </div>
      {shown === "companies" && <div className="space-y-1">
        {stocks.fetchStatus === "paused" ? <p role="status" className="text-xs text-white/60"><T s={"网络已断开，恢复后继续搜索公司。"} /></p> : stocks.isFetching ? <p role="status" className="text-xs text-white/60"><T s={"正在搜索公司…"} /></p> : null}
        {stocks.isError && <p role="alert" className="text-xs text-[#ffb4ae]"><T s={"公司搜索失败。"} /><button className="ml-1 underline" onClick={() => void stocks.refetch()}><T s={"重试"} /></button></p>}
        {stocks.data && <Companies companies={stocks.data} selected={selected} onAdd={onAdd} />}
        {stocks.isSuccess && !companyCount && <p className="text-xs text-white/60"><T s={"没有名称或代码匹配的公司。"} /><T s={matches.length ? "看看「行业与概念」里的板块。" : ""} /></p>}
        {companyCount >= 20 && <p className="text-[11px] text-white/45"><T s={"公司接口最多返回 20 家，输得更完整一点能缩小范围。"} /></p>}
        {stocks.isSuccess && companyCount > 0 && companyCount < 5 && matches.length > 0 && <p className="text-[11px] text-white/45"><T s={"这里只按公司名字匹配；名字里不带「{0}」的同行公司在「行业与概念」的板块里。"} v={[query]} /></p>}
      </div>}
      {shown === "boards" && <div className="space-y-2">
        {boards.fetchStatus === "paused" ? <p role="status" className="text-xs text-white/60"><T s={"网络已断开，恢复后继续搜索板块。"} /></p> : boards.isFetching && !boards.data ? <p role="status" className="text-xs text-white/60"><T s={"正在搜索板块…"} /></p> : null}
        {boards.isError && <p role="alert" className="text-xs text-[#ffb4ae]"><T s={"板块搜索失败。"} /><button className="ml-1 underline" onClick={() => void boards.refetch()}><T s={"重试"} /></button></p>}
        {boards.data && boards.data.meta.status !== "success" && <p className="text-[11px] text-[#f6c945]"><T s={"板块行情没刷新成功，用的是上次成功的快照（不影响成分股名单）。"} /></p>}
        {boards.data && !matches.length && <p className="text-xs text-white/60"><T s={"没有匹配的行业或概念，换个说法试试（比如「芯片」「半导体」）。"} /></p>}
        {matches.length > 0 && <div className="grid grid-cols-2 gap-1">
          {matches.slice((bp - 1) * 8, bp * 8).map(m => <button key={m.id} type="button" aria-pressed={active?.id === m.id} onClick={() => setBoard(m)}
            className={`rounded-lg border px-2 py-1 text-left text-xs ${active?.id === m.id ? "border-[#7aa2f7] bg-[#7aa2f7]/20 text-white" : "border-white/10 bg-white/5 text-white/80 hover:bg-white/10"}`}>
            <span className="block truncate font-medium"><MachineText text={m.name} /></span><span className="text-[10px] text-white/45"><T s={m.category === "industry" ? "行业" : "概念"} /> · <T s={m.id} /></span>
          </button>)}
        </div>}
        {boardPages > 1 && <nav aria-label={tr("板块分页")} className="flex items-center justify-center gap-1 text-xs">
          <button className={`${chip} ${off}`} disabled={bp === 1} onClick={() => setBoardPage(bp - 1)}><T s={"上一组"} /></button>
          <span className="px-1 text-white/55">{bp} / {boardPages}</span>
          <button className={`${chip} ${off}`} disabled={bp === boardPages} onClick={() => setBoardPage(bp + 1)}><T s={"下一组"} /></button>
        </nav>}
        {active ? <BoardMembers key={active.id} board={active} selected={selected} onAdd={onAdd} />
          : matches.length > 1 && <p className="text-xs text-white/55"><T s={"点一个板块，看里面的全部公司。"} /></p>}
      </div>}
    </>}
  </div>;
}
