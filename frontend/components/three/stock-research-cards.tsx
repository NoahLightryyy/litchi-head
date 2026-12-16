"use client";
/**
 * 个股 3D 世界里从二维个股页搬过来的功能：资料馆（新闻与公告）、公司档案（生态位、竞争、风险）、加入自选。
 * 数据、校验和提示口径跟二维页一致（同一套接口、解析和缓存键），只是换成 3D 世界里的玻璃卡片样式。
 */
import { T } from "@/components/shared/t";
import { MachineText } from "@/components/shared/machine-text";
import { useLocale } from "@/components/shared/locale-provider";
import { useState, useSyncExternalStore } from "react";
import Link from "next/link";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { api, ApiError } from "@/lib/api/client";
import { fetchNewsDisplay, NewsDisplayError } from "@/lib/api/news-display";
import { newsPage, publicationLabel, type NewsKind } from "@/lib/news-display";
import { parseCompanyResearch, type CitedInsight, type CompanyResearch } from "@/lib/company-research";
import { useResearchList } from "@/lib/hooks/use-research-list";
import { addWatchEntry } from "@/lib/watchlist-reminders";
import { useDebateHistory, useDebateResult, useRunDebate } from "@/lib/hooks/use-debate";
import { debateInstrumentMatches, debateRequest } from "@/lib/debate-instrument";
import { debateErrorMessage } from "@/lib/debate-error";
import { DEBATE_FAILURE_MESSAGE, DEBATE_TIMEOUT_MESSAGE } from "@/lib/debate-session";
import { selectDebateView } from "@/lib/debate-history";
import { FUNDAMENTAL_ROWS, checkedResearch, displayMetric, publicationDate, type Metric } from "@/lib/sector-fundamentals";
import { estimatePe, type EpsRow } from "@/lib/three/pe-estimate";

export const NEWS_LABELS: Record<NewsKind, string> = { report: "相关新闻", announcement: "公司公告", mention: "提及该股" };
export const NEWS_COLORS: Record<NewsKind, string> = { report: "#7aa2f7", announcement: "#f6c945", mention: "#b49cf0" };
const SOURCES = { eastmoney: "东方财富搜索", cninfo: "巨潮资讯" };
const STATES = { success: "检索完成", empty: "当前范围无匹配", partial: "部分结果", failed: "获取失败" };
const LIMITS: Record<string, string> = { SOURCE_TIMEOUT: "请求超时", SOURCE_UNAVAILABLE: "来源暂不可用",
  SEARCH_WINDOW_LIMITED: "仅获取部分搜索页", INVALID_ROWS_SKIPPED: "已过滤无效记录", PUBLICATION_TIME_MISSING: "部分记录缺少发布时间" };
const chip = "rounded-full px-2.5 py-0.5 text-xs disabled:opacity-40";
const on = "bg-white/25 text-white";
const off = "bg-white/5 text-white/70 hover:bg-white/10";
const beijing = (v: string) => new Date(v).toLocaleString("zh-CN", { timeZone: "Asia/Shanghai", hour12: false });

function subscribeOnline(notify: () => void) {
  window.addEventListener("online", notify); window.addEventListener("offline", notify);
  return () => { window.removeEventListener("online", notify); window.removeEventListener("offline", notify); };
}
function useOnline() { return useSyncExternalStore(subscribeOnline, () => navigator.onLine, () => true); }

/** 资料馆的数据：和二维页共用缓存键，场景里的书架和卡片读的是同一份。 */
export function useNewsDisplay(code: string, days: number) {
  return useQuery({ queryKey: ["stocks", code, "news-display", days],
    queryFn: ({ signal }) => fetchNewsDisplay(code, days, AbortSignal.any([signal, AbortSignal.timeout(15000)])),
    retry: false, staleTime: 120000, refetchOnWindowFocus: false });
}

/** 资料馆卡片：按时间范围检索，按类别筛、按关键词搜，每条带发布时间和原文链接。只用于阅读，不会自动变成 AI 决策证据。 */
export function NewsCard({ code, days, onDays }: { code: string; days: number; onDays: (d: number) => void }) {
  const { t: tr } = useLocale();
  const [kind, setKind] = useState<NewsKind | "all">("all");
  const [keyword, setKeyword] = useState("");
  const [page, setPage] = useState(1);
  const online = useOnline();
  const query = useNewsDisplay(code, days);
  const data = query.data;
  const sources = query.error instanceof NewsDisplayError ? query.error.result?.sources : data?.sources;
  const view = newsPage(data?.items ?? [], kind, keyword, page);
  return <div className="mt-3 space-y-3 text-xs">
    <div className="flex flex-wrap items-center gap-1">
      <span className="mr-1 text-white/55"><T s={"时间范围"} /></span>
      {[7, 30, 90].map(d => <button key={d} onClick={() => { onDays(d); setPage(1); }} className={`${chip} ${days === d ? on : off}`}><T s={"近 {0} 天"} v={[d]} /></button>)}
      <button disabled={query.isFetching || !online} onClick={() => void query.refetch()} className={`${chip} ${off} ml-auto`}><T s={query.isFetching ? "检索中…" : "刷新"} /></button>
    </div>
    {!online && <p role="status" className="text-[#f6c945]"><T s={"当前离线；已加载的内容仍可阅读，联网后可刷新。"} /></p>}
    {query.isError && <p role="alert" className="rounded-lg bg-[#e5534b]/20 p-2 text-[#ffb4ae]"><T s={query.error instanceof NewsDisplayError ? query.error.message : "新闻检索连接失败，请检查网络后重试"} /><T s={data ? "；下面保留上次结果，尚未更新。" : ""} /></p>}
    {query.isPending && online && <p role="status" className="py-4 text-center text-white/60"><T s={"正在搜索新闻与公司公告…"} /></p>}
    {data && <>
      <p className="text-white/50"><T s={data.company_name ?? code} /><T s={" "} /><T s={"· {0} — {1} · 取得 {2} 条"} v={[data.start_date, data.end_date, data.items.length]} /><T s={data.cached ? "（缓存）" : ""} /><T s={" "} /><T s={"· 检索于 {0}"} v={[beijing(data.fetched_at)]} /></p>
      {data.status === "partial" && <p role="status" className="rounded-lg bg-[#f6c945]/15 p-2 text-[#f6c945]"><T s={"部分来源或记录不完整，先显示可用内容；最下面可以看检索来源的情况。"} /></p>}
      {data.items.some(n => n.published_at === null) && <p className="text-white/50"><T s={"缺少发布时间的条目单独标注，不能确认它属于所选时间范围。"} /></p>}
      <div className="flex flex-wrap gap-1" aria-label={tr("资料分类")}>
        {(["all", "announcement", "report", "mention"] as const).map(k => <button key={k} aria-pressed={kind === k} onClick={() => { setKind(k); setPage(1); }} className={`${chip} ${kind === k ? on : off}`}>
          {k !== "all" && <span style={{ color: NEWS_COLORS[k] }}>■ </span>}<T s={k === "all" ? "全部" : NEWS_LABELS[k]} /> {data.items.filter(n => k === "all" || n.kind === k).length}
        </button>)}
      </div>
      <input aria-label={tr("搜索已取得的资料")} placeholder={tr("在已取得的资料里搜索")} value={keyword} onChange={e => { setKeyword(e.target.value); setPage(1); }}
        className="w-full rounded-full border border-white/15 bg-white/5 px-3 py-1.5 text-white placeholder:text-white/35 focus:outline-none focus:ring-2 focus:ring-[#7aa2f7]" />
      {kind === "mention" && <p className="text-white/50"><T s={"这些报道的搜索摘要提到了这只股票，主题可能涉及多家公司；不等于公司公告，也没有核验。"} /></p>}
      {!view.items.length ? <p role="status" className="py-3 text-white/60"><T s={data.status === "empty" ? "所选时间范围内，检索来源没找到匹配的新闻或公告。" : "当前分类或关键词没有匹配条目。"} /></p>
        : <ul className="space-y-2">{view.items.map(item => <li key={item.id} className="rounded-lg border border-white/10 bg-white/5 p-2.5">
          <p className="text-[11px]" style={{ color: NEWS_COLORS[item.kind] }}><T s={NEWS_LABELS[item.kind]} /> · <span className="text-white/55"><T s={publicationLabel(item)} /></span></p>
          <p className="mt-1 text-sm leading-snug text-white"><MachineText text={item.title} /></p>
          <div className="mt-1 flex flex-wrap gap-x-3">{item.provenance.map(p => <a key={`${p.source}:${p.publisher}:${p.url}`} href={p.url} target="_blank" rel="noopener noreferrer" className="text-[#9fb7ff] hover:underline"><T s={"{0} · 原文 ↗"} v={[p.publisher]} /></a>)}</div>
        </li>)}</ul>}
      {view.total > 10 && <nav aria-label={tr("资料分页")} className="flex items-center justify-center gap-1">
        <button className={`${chip} ${off}`} disabled={view.current === 1} onClick={() => setPage(view.current - 1)}><T s={"上一页"} /></button>
        <span className="px-1 text-white/55"><T s={"{0} / {1} 页 · {2} 条"} v={[view.current, view.pages, view.total]} /></span>
        <button className={`${chip} ${off}`} disabled={view.current === view.pages} onClick={() => setPage(view.current + 1)}><T s={"下一页"} /></button>
      </nav>}
    </>}
    {sources && <details className="border-t border-white/10 pt-2 text-white/55"><summary className="cursor-pointer"><T s={"检索来源与范围"} /></summary>
      <ul className="mt-1 space-y-1">{sources.map(s => <li key={s.source}><T s={"{0}：{1} · 检索 {2} 条候选，匹配 {3} 条"} v={[SOURCES[s.source], STATES[s.status], s.scanned, s.matched]} /><T s={s.error_code ? ` · ${LIMITS[s.error_code] ?? "来源存在限制"}` : ""} /></li>)}</ul>
      <p className="mt-1"><T s={"结果可能包含转载和搜索摘要，没有读全部原文。检索完成不等于覆盖了全部市场消息；这里的内容不会自动成为 AI 决策证据。"} /></p>
    </details>}
  </div>;
}

/** 公司档案的数据：已保存的解读 + 生成/更新。和二维页共用缓存键。 */
export function useCompanyResearch(code: string) {
  const client = useQueryClient();
  const queryKey = ["company-research", code];
  const saved = useQuery({
    queryKey,
    queryFn: async () => {
      if (!navigator.onLine) throw new Error("当前网络已断开，联网后可读取已保存的公司解读");
      return parseCompanyResearch(await api.getRaw<unknown>(`/stocks/${code}/company-research`), code);
    },
    networkMode: "always", retry: false, staleTime: 60_000,
  });
  const generate = useMutation({
    networkMode: "always",
    mutationFn: async () => {
      if (!navigator.onLine) throw new Error("当前网络已断开，联网后可生成公司解读");
      const value = await api.postRaw<unknown>(`/stocks/${code}/company-research`, {}, { signal: AbortSignal.timeout(120_000) });
      const result = parseCompanyResearch(value, code);
      if (!result) throw new Error("未取得公司解读，请重试");
      return result;
    },
    onSuccess: result => client.setQueryData(queryKey, result),
    onError: () => { void saved.refetch(); },
    retry: false,
  });
  return { saved, generate };
}

function Insight({ insight, result }: { insight: CitedInsight; result: CompanyResearch }) {
  return <div className="space-y-1.5">
    <p className="whitespace-pre-line break-words text-sm leading-relaxed text-white/90">{insight.basis === "disclosed" && <span className="text-white/50"><T s={"按所引资料口径："} /></span>}<MachineText text={insight.text} /></p>
    {insight.stock_impact && <div className="space-y-1 rounded-lg border border-[#7aa2f7]/25 bg-[#7aa2f7]/10 p-2 text-xs leading-relaxed text-white/85">
      <p className="font-medium text-white"><T s={"对股票的可能影响"} /><T s={" "} /><span className="font-normal text-white/50"><T s={"条件性 AI 推断"} /></span></p>
      <p><span className="text-white/50"><T s={"影响路径："} /></span><T s={insight.stock_impact.mechanism} /></p>
      <p><span className="text-white/50"><T s={"观察周期："} /></span><T s={insight.stock_impact.horizon} /></p>
      <p><span className="text-white/50"><T s={"成立与失效条件："} /></span><T s={insight.stock_impact.conditions} /></p>
    </div>}
    <p className="flex flex-wrap gap-x-2 text-[11px] text-white/45">
      <span><T s={insight.basis === "disclosed" ? "资料整理 · 未独立核验" : "AI 推断"} /></span>
      {insight.source_ids.map(id => { const src = result.sources.find(s => s.id === id); return src ? <a key={id} href={src.url} target="_blank" rel="noopener noreferrer" className="text-[#9fb7ff] hover:underline"><MachineText text={src.title} /> ↗</a> : null; })}
    </p>
  </div>;
}

/** 公司档案卡片：生态位、产业链上下游、亮点、竞争、风险，每条附出处；没生成过就提供生成按钮（约一分钟，会调用 AI）。 */
export function CompanyCard({ code }: { code: string }) {
  const { saved, generate } = useCompanyResearch(code);
  const result = saved.data;
  const [section, setSection] = useState<"chain" | "highlights" | "competition" | "watchpoints" | "sources">("chain");
  return <div className="mt-3 space-y-3 text-xs">
    <button type="button" disabled={generate.isPending || saved.isPending} onClick={() => generate.mutate()}
      className="w-full rounded-full bg-[#7aa2f7]/80 px-3 py-1.5 text-sm font-medium text-white hover:bg-[#7aa2f7] disabled:opacity-50">
      <T s={generate.isPending ? "正在读公司资料和定期报告…" : result ? "✨ 更新公司解读" : "✨ 生成公司解读"} />
    </button>
    {generate.isPending && <p role="status" className="text-white/60"><T s={"通常需要约一分钟，成功后自动保存，下次打开还在。"} /></p>}
    {saved.isPending && <p role="status" className="text-white/60"><T s={"正在读取已保存的解读…"} /></p>}
    {(saved.isError || generate.isError) && <div role="alert" className="rounded-lg bg-[#e5534b]/20 p-2 text-[#ffb4ae]">
      <p><T s={generate.error?.message || saved.error?.message} /></p>
      {result && <p className="mt-1 text-white/60"><T s={"下面保留上次成功的解读，生成时间没有更新。"} /></p>}
      <button type="button" onClick={() => void saved.refetch()} disabled={saved.isFetching} className="mt-1 underline"><T s={result ? "重新读取已保存结果" : "重试读取"} /></button>
    </div>}
    {!result && !saved.isPending && !generate.isPending && !saved.isError && !generate.isError &&
      <p className="rounded-lg bg-white/5 p-3 leading-relaxed text-white/70"><T s={"还没有这家公司的解读。点上面的按钮，AI 会读公司资料和定期报告，整理出业务定位、产业链位置、亮点、竞争和风险，每条附出处。"} /></p>}
    {result && <>
      <p className="text-white/45"><T s={"{0} · AI 解读，未经人工复核 · 生成于 {1}（北京时间）· 依据下列资料节选，不代表最新完整信息或投资建议。"} v={[result.company_name, beijing(result.generated_at)]} /></p>
      <div className="rounded-lg border border-[#7aa2f7]/30 bg-[#7aa2f7]/10 p-2.5"><p className="mb-1 text-[11px] text-[#9fb7ff]"><T s={"生态位"} /></p><Insight insight={result.interpretation.niche} result={result} /></div>
      <div className="flex flex-wrap gap-1">
        {([["chain", "产业链"], ["highlights", "亮点"], ["competition", "竞争"], ["watchpoints", "风险"], ["sources", "出处"]] as const).map(([id, label]) =>
          <button key={id} onClick={() => setSection(id)} className={`${chip} ${section === id ? on : off}`}><T s={label} /></button>)}
      </div>
      {section === "chain" && <div className="space-y-2">
        {([["上游", result.interpretation.upstream], ["本公司", result.interpretation.role], ["下游", result.interpretation.downstream]] as const).map(([label, insight]) =>
          <div key={label} className={`rounded-lg border p-2.5 ${label === "本公司" ? "border-[#7aa2f7]/40 bg-[#7aa2f7]/10" : "border-white/10 bg-white/5"}`}>
            <p className="mb-1 text-[11px] text-[#9fb7ff]"><T s={label} /></p><Insight insight={insight} result={result} />
          </div>)}
        <p className="text-white/45"><T s={"一般业务环节示意。经营优势或风险会通过盈利预期、估值影响股价，市场可能已经反映了这些预期，不代表必然涨跌。"} /></p>
      </div>}
      {(section === "highlights" || section === "competition" || section === "watchpoints") && (() => {
        const items = section === "highlights" ? result.interpretation.highlights : section === "competition" ? result.interpretation.competition ?? [] : result.interpretation.watchpoints;
        return items.length === 0
          ? <p className="text-white/60"><T s={"这份历史解读还没有这一项，点「更新公司解读」补上。"} /></p>
          : <ul className="space-y-3">{items.map((insight, i) => <li key={i} className="border-l-2 border-white/15 pl-2.5"><Insight insight={insight} result={result} /></li>)}</ul>;
      })()}
      {section === "sources" && <ul className="space-y-2">
        {result.sources.map(src => <li key={src.id} className="rounded-lg bg-white/5 p-2">
          <a href={src.url} target="_blank" rel="noopener noreferrer" className="text-[#9fb7ff] hover:underline"><MachineText text={src.title} /> ↗</a>
          <p className="text-white/45"><T s={src.published_at ? `公告日期 ${src.published_at}` : "更新日期未提供"} /></p>
          <details className="text-white/70"><summary className="cursor-pointer text-white/55"><T s={"本次用到的资料节选"} /></summary><p className="mt-1 max-h-48 overflow-y-auto whitespace-pre-wrap break-words leading-relaxed"><T s={src.excerpt} /></p></details>
        </li>)}
        {result.gaps.length > 0 && <li className="rounded-lg bg-white/5 p-2 text-white/60"><p className="font-medium text-white/80"><T s={"本次资料范围"} /></p>{result.gaps.map((g, i) => <p key={i}><T s={g} /></p>)}</li>}
        <li className="text-white/45"><T s={"采集于 {0}（北京时间）· {1}"} v={[beijing(result.fetched_at), result.model]} /></li>
      </ul>}
    </>}
  </div>;
}

/** 加入自选：和二维页同一份自选清单。 */
export function WatchToggle({ code, name }: { code: string; name: string }) {
  const { entries, save, error, readError } = useResearchList();
  const [added, setAdded] = useState(false);
  const exists = entries.some(item => item.code === code);
  return <div className="mt-2 flex flex-wrap items-center gap-2 text-xs">
    {exists ? <Link href="/3d/watchlist" className="rounded-full bg-[#f6c945]/20 px-3 py-1 text-[#f6c945] hover:bg-[#f6c945]/30"><T s={"★ 已在自选 · 去看提醒"} /></Link>
      : <button disabled={!!readError || !/^\d{6}$/.test(code) || !name.trim() || name === code}
        onClick={() => { if (save(addWatchEntry(entries, { code, name }, new Date().toISOString()))) setAdded(true); }}
        className="rounded-full bg-white/10 px-3 py-1 text-white/85 hover:bg-white/20 disabled:opacity-40"><T s={"☆ 加入自选，方便看提醒"} /></button>}
    {added && <span role="status" className="text-white/55"><T s={"已保存，不用填理由。"} /></span>}
    {error && <span role="alert" className="text-[#ffb4ae]"><T s={error} /></span>}
  </div>;
}

/**
 * 大师圆桌的「开一场」按钮：和二维个股页同一套触发、轮询和历史逻辑（useRunDebate / useDebateResult / useDebateHistory），
 * 跑完后刷新场景里的圆桌。详细的分周期研究在 3D 圆桌里看。
 */
export function DebateRunner({ code, name, kind = "stock" }: { code: string; name: string; kind?: "stock" | "etf" }) {
  const client = useQueryClient();
  const { trigger, sessionId, running } = useRunDebate();
  const [error, setError] = useState<string | null>(null);
  const [triggered, setTriggered] = useState(false);
  const [showHistory, setShowHistory] = useState(false);
  const history = useDebateHistory(code, 0, kind);
  const records = (history.data ?? []).filter(r => debateInstrumentMatches(r, code, kind));
  const { sessionId: current } = selectDebateView(records, code, null, sessionId, triggered);
  const record = records.find(r => r.session_id === current);
  const serverRunning = record?.status === "running" || record?.status === "queued";
  const serverFailed = record?.status === "failed";
  const result = useDebateResult(triggered && !serverFailed ? current : null, serverRunning, kind);
  const done = triggered && !!result.data?.vote_summary && result.data.session_id === current;
  const [refreshed, setRefreshed] = useState<string | null>(null);
  if (done && current && refreshed !== current) {
    setRefreshed(current);
    void client.invalidateQueries({ queryKey: ["3d", "latest-debate", code] });
  }
  const active = records.some(r => r.status === "running" || r.status === "queued");
  const busy = running || active || (triggered && !done && !serverFailed && !result.isTimedOut && !result.isError);
  const shownError = error ?? (triggered && serverFailed ? record?.error || DEBATE_FAILURE_MESSAGE : null)
    ?? (triggered && result.isTimedOut ? DEBATE_TIMEOUT_MESSAGE : null) ?? (triggered && result.isError ? DEBATE_FAILURE_MESSAGE : null);
  const start = async () => {
    setError(null); setTriggered(true);
    try { await trigger(debateRequest(code, name, kind)); }
    catch (cause) { setError(debateErrorMessage(cause, kind)); }
    finally { void history.refetch(); }
  };
  const when = (v: string) => new Date(v).toLocaleString("zh-CN", { timeZone: "Asia/Shanghai", hour12: false });
  return <div className="mt-3 space-y-2 text-xs">
    <button type="button" onClick={() => void start()} disabled={history.isPending || busy || name === code}
      className="w-full rounded-full bg-[#f6ad55]/80 px-3 py-1.5 text-sm font-medium text-black hover:bg-[#f6ad55] disabled:opacity-50">
      <T s={busy ? "大师们正在讨论…" : history.isPending ? "读取记录…" : "🎙 帮我看看机会和风险"} />
    </button>
    <p className="text-white/50"><T s={name} /> · <T s={kind === "etf" ? "围绕 ETF 主题、场内行情和相关资料；" : ""} /><T s={"同时研究短期 1–5 个交易日、中期 1–3 个月、长期 1–3 年；多轮分析加交叉审阅，通常要几分钟。"} /></p>
    {busy && <p role="status" className="rounded-lg bg-[#f6ad55]/15 p-2 text-[#f6c98b]"><T s={"正在进行多轮分析与交叉审阅，可能需要数分钟，请勿重复提交。可以先去看别的展台，跑完圆桌会自动亮起来。"} /></p>}
    {done && <p role="status" className="rounded-lg bg-[#4fd1c5]/15 p-2 text-[#4fd1c5]"><T s={"这一场已经结束，圆桌和下面的结论已更新。"} /></p>}
    {shownError && <p role="alert" className="rounded-lg bg-[#e5534b]/20 p-2 text-[#ffb4ae]"><T s={shownError} /></p>}
    {history.isError && <p role="alert" className="text-[#ffb4ae]"><T s={"历史记录加载失败。"} /><button className="ml-1 underline" onClick={() => void history.refetch()}><T s={"重试"} /></button></p>}
    {records.length > 0 && <div>
      <button className="text-white/60 underline" onClick={() => setShowHistory(v => !v)}><T s={showHistory ? "收起" : "看"} /><T s={"分析历史（{0} 场）"} v={[records.length]} /></button>
      {showHistory && <ul className="mt-1 max-h-40 space-y-1 overflow-y-auto">{records.map(r => <li key={r.session_id} className="flex items-center justify-between gap-2 rounded bg-white/5 px-2 py-1">
        <span className="text-white/70"><T s={when(r.created_at)} /> · <T s={r.status === "completed" ? "已完成" : r.status === "failed" ? "失败" : "分析中"} /></span>
        {r.status === "completed" ? <Link href={`/3d/debate?session=${encodeURIComponent(r.session_id)}`} className="text-[#9fb7ff] hover:underline"><T s={"进圆桌看 →"} /></Link>
          : r.status === "failed" ? <span className="truncate text-[#ffb4ae]"><T s={r.error || "分析未完成"} /></span> : <span className="text-white/45"><T s={"完成后可看"} /></span>}
      </li>)}</ul>}
    </div>}
  </div>;
}

/**
 * 财务城市的「合并报表金额」：营业收入、归母净利润（本年累计和 TTM）、同比、经营现金流，来自新浪合并报表（现有接口）。
 * 和板块页的基本面对比共用缓存键。PE/PB/PS 按接口给的原因如实说明，不自己估算。
 */
/** 单季指标是新接口字段（PR #11）；后端未更新时不存在，按「暂未提供」显示，不报错。 */
function extraMetric(metrics: Record<string, unknown>, key: string): Metric | undefined {
  const m = metrics[key] as Metric | undefined;
  if (!m || typeof m !== "object" || typeof m.unit !== "string") return undefined;
  return m.value === null || (typeof m.value === "number" && Number.isFinite(m.value)) ? m : undefined;
}

export function FinanceStatements({ code, price, eps }: { code: string; price: number | null; eps: EpsRow[] | null }) {
  const { t: tr } = useLocale();
  const q = useQuery({ queryKey: ["sector-research", code, "statements-v1"], retry: false, staleTime: 60000,
    queryFn: async ({ signal }) => checkedResearch(await api.getRaw(`/stocks/${code}/fundamental-research`, undefined, { signal: AbortSignal.any([signal, AbortSignal.timeout(15000)]) }), code) });
  const d = q.data;
  return <div className="mt-3 space-y-1.5 border-t border-white/10 pt-3 text-xs">
    <p className="font-medium text-white"><T s={"合并报表金额"} /><T s={" "} /><span className="font-normal text-white/45"><T s={"新浪 · 单一来源"} /></span></p>
    {q.isPending && <p role="status" className="text-white/60"><T s={"正在读取合并利润表…"} /></p>}
    {q.isError && <p role="alert" className="text-[#ffb4ae]"><T s={"合并报表读取失败。"} /><button className="underline" onClick={() => void q.refetch()}><T s={"重试"} /></button></p>}
    {d && d.status === "unavailable" && <p className="text-white/60"><T s={d.warnings.join("；") || "暂未取得合并报表"} /></p>}
    {d && d.status !== "unavailable" && <>
      <p className="text-white/50"><T s={"报告期 {0} · 公告日 {1}（金额为本年累计，TTM＝最近四个季度）"} v={[d.report_date, publicationDate(d)]} /></p>
      <dl className="space-y-0.5">{FUNDAMENTAL_ROWS.map(({ key, label }) => { const m = d.metrics[key]; return <div key={key} className="flex justify-between gap-3" title={tr(String((m?.basis) || "")) || undefined}>
        <dt className="text-white/55"><T s={label.replace(/^[^·]+· /, "")} /></dt>
        <dd className={`text-right ${m?.value == null ? "text-white/40" : "text-white"}`}><T s={m?.value == null ? (m?.reason ? "暂不计算" : "—") : displayMetric(m)} /></dd>
      </div>; })}</dl>
      <p className="pt-1 font-medium text-white"><T s={"最近单季（{0}）"} v={[d.report_date]} /></p>
      <dl className="space-y-0.5">{([["revenue_quarter", "单季营业收入"], ["parent_profit_quarter", "单季归母净利润"]] as const).map(([key, label]) => { const m = extraMetric(d.metrics, key); return <div key={key} className="flex justify-between gap-3" title={tr(String((m?.basis) || "")) || undefined}>
        <dt className="text-white/55"><T s={label} /></dt>
        <dd className={`text-right ${m?.value == null ? "text-white/40" : "text-white"}`}><T s={!m ? "后端待更新" : m.value === null ? "缺上一季，暂不计算" : displayMetric(m)} /></dd>
      </div>; })}</dl>
      <PeLine price={price} eps={eps} />
      {(["pb", "ps"] as const).some(k => d.metrics[k]?.value == null) && <p className="text-[11px] text-white/45">PB / PS：<T s={d.metrics.pb?.reason ?? "暂不计算"} /></p>}
      {d.warnings.map(w => <p key={w} className="text-[11px] text-white/45"><T s={w} /></p>)}
    </>}
  </div>;
}

function PeLine({ price, eps }: { price: number | null; eps: EpsRow[] | null }) {
  if (!eps) return <p className="text-[11px] text-white/45"><T s={"估算市盈率：财报每股收益还没读到"} /></p>;
  const pe = estimatePe(price, eps);
  return <div className="rounded-lg bg-white/5 p-2">
    <div className="flex justify-between gap-3"><span className="text-white/55"><T s={"估算市盈率（TTM）"} /></span>
      <span className="text-white"><T s={pe.kind === "ok" ? `${pe.pe.toFixed(1)} 倍` : pe.kind === "loss" ? "近四季亏损，不适用" : "—"} /></span></div>
    <p className="mt-1 text-[11px] leading-relaxed text-white/45">
      <T s={pe.kind === "ok" ? `＝最新价 ${pe.price} ÷ 近四季每股收益 ${pe.epsTtm.toFixed(3)}（${pe.periods.join("、")}）。` : pe.kind === "loss" ? `近四季每股收益 ${pe.epsTtm.toFixed(3)}。` : `${pe.reason}。`} /><T s={"估算值：各期每股收益按当期股本算，股本变动时和其他网站的市盈率会有差别。"} /></p>
  </div>;
}

type EtfHoldings = {
  schema_version: 1; code: string; status: "available" | "empty" | "unavailable"; source: string; source_url: string;
  quarter: string | null; as_of: string | null; disclosed_count: number; fetched_at: string; limitations: string[]; retryable: boolean;
  holdings: { rank: number; symbol: string; name: string; nav_weight_pct: number; shares_10k: number | null; market_value_10k_cny: number | null }[];
};

/** ETF 持仓（PR #11 新接口）。后端还没更新时是 404，卡片说明原因而不是报错。 */
export function useEtfHoldings(code: string, enabled = true) {
  return useQuery({
    queryKey: ["etf", code, "holdings"], enabled, retry: false, staleTime: 600_000,
    queryFn: async ({ signal }): Promise<EtfHoldings | "not-deployed"> => {
      try {
        const d = await api.getRaw<EtfHoldings>(`/etfs/${code}/holdings`, undefined, { signal: AbortSignal.any([signal, AbortSignal.timeout(20000)]) });
        if (!d || d.schema_version !== 1 || d.code !== code || !Array.isArray(d.holdings) ||
            d.holdings.some(h => !/^\d{6}$/.test(h.symbol) || !Number.isFinite(h.nav_weight_pct))) throw new Error("持仓接口格式不兼容");
        return d;
      } catch (e) {
        if (e instanceof ApiError && e.status === 404) return "not-deployed";
        throw e;
      }
    },
  });
}

export function HoldingsCard({ code }: { code: string }) {
  const q = useEtfHoldings(code);
  const d = q.data;
  return <div className="space-y-2 text-xs">
    <p className="text-sm font-semibold text-white"><T s={"持仓馆"} /><T s={" "} /><span className="text-xs font-normal text-white/45"><T s={"东方财富基金持仓 · 单一来源"} /></span></p>
    {q.isPending && <p role="status" className="text-white/60"><T s={"正在读取最近一期季报持仓…"} /></p>}
    {q.isError && <p role="alert" className="text-[#ffb4ae]"><T s={"持仓读取失败。"} /><button className="underline" onClick={() => void q.refetch()}><T s={"重试"} /></button></p>}
    {d === "not-deployed" && <p className="text-white/60"><T s={"后端还没有持仓接口（PR #11 合并并重启后端后就有）。"} /></p>}
    {d && d !== "not-deployed" && d.status !== "available" && <p className="text-white/60"><T s={d.status === "empty" ? "这只 ETF 没有披露股票持仓（可能是债券、货币或跨境 ETF）。" : "持仓暂未取得，可稍后重试。"} />
      {d.retryable && <button className="ml-1 underline" onClick={() => void q.refetch()}><T s={"重试"} /></button>}</p>}
    {d && d !== "not-deployed" && d.status === "available" && <>
      <p className="text-white/50"><T s={"{0} · 截至 {1} · 该季披露 {2} 只，显示前 {3} 只"} v={[d.quarter, d.as_of, d.disclosed_count, d.holdings.length]} /></p>
      <ol className="space-y-1">{d.holdings.map(h => <li key={h.symbol} className="flex items-center gap-2">
        <span className="w-4 text-right text-white/40">{h.rank}</span>
        <a href={`/stock/${h.symbol}`} className="w-20 truncate text-white hover:underline"><MachineText text={h.name} /></a>
        <span className="h-1.5 flex-1 rounded bg-white/10"><span className="block h-1.5 rounded bg-[#7aa2f7]" style={{ width: `${Math.min(100, h.nav_weight_pct / Math.max(...d.holdings.map(x => x.nav_weight_pct)) * 100)}%` }} /></span>
        <span className="w-12 text-right text-white"><T s={h.nav_weight_pct.toFixed(2)} />%</span>
      </li>)}</ol>
      {d.limitations.map(t => <p key={t} className="text-[11px] text-white/45"><T s={t} /></p>)}
      <a href={d.source_url} target="_blank" rel="noreferrer" className="text-[11px] text-[#7aa2f7] underline"><T s={"东方财富持仓明细原页"} /></a>
    </>}
  </div>;
}
