"use client";
/**
 * 政策馆 · 3D：二维「政策与相关资料」的全部阅读功能换成玻璃卡片 ——
 * 相关政策与报道检索（自动提词 / 自定关键词，每篇带发布方、日期、原文）、AI 通俗解读（读取 / 生成）、
 * 人工核验的证据包（声明、原文定位、ETF 历史持仓）。接口、解析和缓存键与二维页一致。
 */
import { useEffect, useState, useSyncExternalStore } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { fetchRelatedResearch, relatedResearchKey, relatedResearchQueryPolicy, relatedResearchRequest, type RelatedDocument, type RelatedKeywordOrigin, type RelatedResearchResult } from "@/lib/related-research";
import { generateRelatedInterpretation, INTERPRETATION_DIMENSIONS, INTERPRETATION_DIRECTION, readRelatedInterpretation, relatedInterpretationKey, relatedInterpretationQueryPolicy, relatedSnapshotChanged, SYNTHESIS_DIMENSIONS, type RelatedInterpretationResult } from "@/lib/related-interpretation";
import { packageId, parsePackage, researchFetch, ResearchApiError, VERIFIED_SAMPLE_SUBJECTS, type EvidencePackage, type Subject } from "@/lib/policy-capital";
import { api, ApiError } from "@/lib/api/client";

const chip = "rounded-full px-2.5 py-0.5 text-xs disabled:opacity-40";
const on = "bg-white/25 text-white";
const off = "bg-white/5 text-white/70 hover:bg-white/10";
const box = "rounded-lg border border-white/10 bg-white/5 p-2.5";
const btn = "rounded-full px-3 py-1 text-xs disabled:opacity-40";
const ORIGINS: Record<RelatedKeywordOrigin, string> = { name: "名称", business: "主营业务", expanded: "关联主题", user: "自定", code: "代码" };
const SOURCES = { policy_archive: "政策归档", news_archive: "报道资料库", company_profile: "主营资料", company_news: "公司新闻与公告" };
const ASSESS = { supported: ["有证据支持", "#4fd1c5"], inferred: ["推断待验证", "#f6c945"], insufficient: ["证据不足", "#a0aec0"], contradicted: ["存在反证", "#e5534b"] } as const;
const DIRECTION_COLOR = { positive: "#e5534b", negative: "#3fb950", mixed: "#f6c945", unclear: "#a0aec0" } as const;
const beijing = (v: string) => new Date(v).toLocaleString("zh-CN", { timeZone: "Asia/Shanghai", hour12: false });
const pubTime = (v: string) => (/^\d{4}-\d{2}-\d{2}T/.test(v) && Number.isFinite(Date.parse(v)) ? beijing(v) : v);

function subscribeOnline(notify: () => void) {
  window.addEventListener("online", notify); window.addEventListener("offline", notify);
  return () => { window.removeEventListener("online", notify); window.removeEventListener("offline", notify); };
}

/** 政策馆的检索数据：场景里的石碑和卡片共用这一份。 */
export function useRelatedResearch(subject: Subject & { name: string }, q: string) {
  const request = relatedResearchRequest(subject, q);
  const query = useQuery({ queryKey: relatedResearchKey(request), ...relatedResearchQueryPolicy, queryFn: ({ signal }) => fetchRelatedResearch(request, signal) });
  return { request, query };
}

type Tab = "docs" | "originals" | "ai" | "verified";

export function PolicyCard({ subject, q, onQuery }: { subject: Subject & { name: string }; q: string; onQuery: (q: string) => void }) {
  const [tab, setTab] = useState<Tab>("docs");
  const [draft, setDraft] = useState(q);
  const { request, query } = useRelatedResearch(subject, q);
  const sample = VERIFIED_SAMPLE_SUBJECTS.some(s => s.kind === subject.kind && s.code === subject.code);
  const search = (v: string) => { const t = v.trim(); setDraft(t); if (t === q) void query.refetch(); else onQuery(t); };
  return <div className="mt-3 space-y-3 text-xs">
    <div className="flex flex-wrap gap-1">
      {([["docs", "政策与报道"], ["originals", "政策原文"], ["ai", "AI 通俗解读"], ["verified", sample ? "已核验证据 ✓" : "已核验证据"]] as const).map(([t, label]) =>
        <button key={t} onClick={() => setTab(t)} className={`${chip} ${tab === t ? on : off}`}>{label}</button>)}
    </div>
    {tab !== "verified" && <form onSubmit={e => { e.preventDefault(); search(draft); }} className="flex gap-1.5">
      <input aria-label="相关资料检索关键词" maxLength={80} value={draft} onChange={e => setDraft(e.target.value)} placeholder="留空自动提词；可输入行业或业务，如 AI芯片"
        className="min-w-0 flex-1 rounded-full border border-white/15 bg-white/5 px-3 py-1 text-white placeholder:text-white/35 focus:outline-none focus:ring-2 focus:ring-[#7aa2f7]" />
      <button type="submit" disabled={query.isFetching || query.isPaused} className={`${btn} bg-[#7aa2f7]/80 text-white hover:bg-[#7aa2f7]`}>{query.isFetching ? "检索中…" : "搜索"}</button>
      {q && <button type="button" onClick={() => search("")} className={`${btn} bg-white/10 text-white/80`}>自动提词</button>}
    </form>}
    {tab === "docs" && <Docs data={query.data} pending={query.isPending} failed={query.isError} paused={query.isPaused} error={query.error?.message} onKeyword={search} />}
    {tab === "originals" && <Originals terms={q ? q : (query.data?.keywords ?? []).filter(k => k.origin !== "code" && k.origin !== "name" && !/^\d+$/.test(k.term)).slice(0, 3).map(k => k.term).join(" ")} waiting={!q && query.isPending} />}
    {tab === "ai" && <Interpretation key={JSON.stringify(relatedInterpretationKey(request))} request={request} current={query.data} />}
    {tab === "verified" && <Verified subject={subject} />}
  </div>;
}

function Doc({ item }: { item: RelatedDocument }) {
  return <li className={box}>
    <a href={item.url} target="_blank" rel="noopener noreferrer" className="text-sm leading-snug text-[#9fb7ff] hover:underline">{item.title} ↗</a>
    <p className="mt-0.5 text-[11px] text-white/50">{item.publisher} · 发布 {item.published_at} · {SOURCES[item.source]}</p>
    {item.excerpt && <p className="mt-1 line-clamp-3 whitespace-pre-wrap leading-relaxed text-white/70">{item.excerpt}</p>}
    <p className="mt-1 text-[11px] text-white/40">{item.relevance === "direct" ? "名称／代码提及" : "主题相关"} · {item.reason} · 匹配词 {item.matched_keywords.join("、")}</p>
  </li>;
}

function Docs({ data, pending, failed, paused, error, onKeyword }: { data?: RelatedResearchResult; pending: boolean; failed: boolean; paused: boolean; error?: string; onKeyword: (t: string) => void }) {
  const [cat, setCat] = useState<"policy" | "report">("policy");
  const [more, setMore] = useState(false);
  const list = data?.data.filter(d => d.category === cat) ?? [];
  return <div className="space-y-2">
    <p className="text-[11px] text-white/45">搜索和刷新只做检索，不调用 AI。多个关键词用空格或逗号分隔，命中任意一个即可。</p>
    {paused ? <p role="status" className="text-[#f6c945]">当前离线。{data ? "保留上次结果。" : "联网后可继续检索。"}</p>
      : pending ? <p role="status" className="text-white/60">正在查找相关政策与报道…</p>
      : failed && <p role="alert" className="rounded-lg bg-[#e5534b]/20 p-2 text-[#ffb4ae]">{error || "相关资料检索暂不可用，请重试。"}{data && " 下面保留上次结果，检索时间未更新。"}</p>}
    {data && <>
      <div className="flex flex-wrap items-center gap-1">
        <span className="text-white/45">{data.query ? "检索词" : "自动提词"}</span>
        {data.keywords.map(k => <button key={`${k.origin}:${k.term}`} onClick={() => onKeyword(k.term)} title={`只按「${k.term}」检索`} className="rounded-full bg-white/5 px-2 py-0.5 text-[#9fb7ff] hover:bg-white/10">{k.term} <span className="text-white/40">· {ORIGINS[k.origin]}</span></button>)}
      </div>
      {data.status === "empty" && <p className={box + " text-white/70"}>资料库里暂时没有匹配内容，可以换关键词。没有检索结果不代表没有相关政策。</p>}
      {data.status === "partial" && <p className="text-[11px] text-[#f6c945]">部分资料源暂不可用，先显示已找到的内容。</p>}
      <div className="flex gap-1">
        <button onClick={() => { setCat("policy"); setMore(false); }} className={`${chip} ${cat === "policy" ? on : off}`}>📜 政策相关 {data.data.filter(d => d.category === "policy").length}</button>
        <button onClick={() => { setCat("report"); setMore(false); }} className={`${chip} ${cat === "report" ? on : off}`}>📰 相关报道 {data.data.filter(d => d.category === "report").length}</button>
      </div>
      {list.length === 0 ? <p className="text-white/55">这一类没有匹配资料。</p> : <ul className="space-y-1.5">{(more ? list : list.slice(0, 5)).map(d => <Doc key={d.id} item={d} />)}</ul>}
      {list.length > 5 && <button className="text-[#9fb7ff] underline" onClick={() => setMore(v => !v)}>{more ? "收起" : `展开其余 ${list.length - 5} 篇`}</button>}
      <p className="text-[11px] text-white/45">检索于 {beijing(data.searched_at)}（北京时间）· 近 {data.window_days} 天报道及已归档政策。按关键词关联，不等于已核验的标的证据；「政策相关」也包含政策报道，以原文为准。</p>
      <details className="text-[11px] text-white/45"><summary className="cursor-pointer">检索范围与来源状态</summary><div className="mt-1 space-y-0.5">
        {data.limitations.map((l, i) => <p key={i}>{l}</p>)}
        {data.sources.map(s => <p key={s.source}>{SOURCES[s.source]}：{{ ok: "可用", unavailable: "暂不可用", not_requested: "本次未调用" }[s.status]}{s.message && ` · ${s.message}`}</p>)}
      </div></details>
    </>}
  </div>;
}

function Interpretation({ request, current }: { request: ReturnType<typeof relatedResearchRequest>; current?: RelatedResearchResult }) {
  const client = useQueryClient();
  const online = useSyncExternalStore(subscribeOnline, () => navigator.onLine, () => true);
  const queryKey = relatedInterpretationKey(request);
  const saved = useQuery({ queryKey, ...relatedInterpretationQueryPolicy, queryFn: ({ signal }) => readRelatedInterpretation(request, signal) });
  const gen = useMutation({
    mutationFn: (refresh: boolean) => { if (!navigator.onLine) throw new Error("当前离线，请联网后手动生成资料解读。"); return generateRelatedInterpretation(request, refresh); },
    networkMode: "always", retry: false,
    onSuccess: async result => { try { await client.cancelQueries({ queryKey, exact: true }); } catch { /* 旧读取取消失败不影响新结果 */ } client.setQueryData(queryKey, result); },
  });
  const data: RelatedInterpretationResult | null = saved.data ?? null;
  const offline = !online || saved.isPaused;
  const error = gen.error ?? saved.error;
  const [copied, setCopied] = useState("");
  return <div className="space-y-2">
    <p className="text-white/60">把相关消息合起来讲清楚：发生了什么、可能怎样影响股价、多久能看到经营变化。读取已存解读不调用模型；生成或更新会调用 AI，失败不自动重试。</p>
    <div className="flex flex-wrap gap-1.5">
      <button className={`${btn} bg-white/10 text-white/85 hover:bg-white/20`} disabled={saved.isFetching || gen.isPending || offline} onClick={() => { gen.reset(); void saved.refetch(); }}>{saved.isFetching ? "正在读取…" : "读取已存解读"}</button>
      <button className={`${btn} bg-[#7aa2f7]/80 text-white hover:bg-[#7aa2f7]`} disabled={!(saved.isSuccess || saved.isError || data) || saved.isPending || gen.isPending || offline} onClick={() => gen.mutate(saved.isError || Boolean(data))}>{gen.isPending ? "AI 正在解读…" : saved.isError ? "AI 重新生成" : data ? "AI 更新解读" : "✨ AI 生成解读"}</button>
    </div>
    {offline && <p role="status" className="text-[#f6c945]">当前离线。{data ? "保留已保存的解读。" : "联网后可读取。"}</p>}
    {saved.isPending && !data && !offline && <p role="status" className="text-white/60">正在读取已存解读…</p>}
    {gen.isPending && <p role="status" className="text-white/60">正在重新检索资料并整理事件与影响，请勿重复提交。</p>}
    {error instanceof Error && <p role="alert" className="rounded-lg bg-[#f6c945]/15 p-2 text-[#f6c945]">{error.message}{data && " 下面保留上次成功的解读。"}</p>}
    {!data && !saved.isPending && !gen.isPending && !error && <p className={box + " text-white/70"}>当前检索条件还没有解读。点「AI 生成解读」，整理资料概况、产业传导、涉及范围、持续条件和反馈节奏。</p>}
    {data && <>
      <p className="text-[11px] text-white/45">{data.subject_name} · {data.query ? `检索词：${data.query}` : "自动提词资料"} · AI 解读，未经人工复核 · 生成于 {beijing(data.generated_at)} · 资料快照 {data.snapshot.data.length} 篇、{data.analysis.events.length} 个事件</p>
      {relatedSnapshotChanged(data, current) && <p role="status" className={box + " text-white/70"}>当前检索结果已经变了；下面的解读仍基于原资料快照，点「AI 更新解读」可重新整理。</p>}
      {data.analysis.synthesis ? <div className="space-y-2 rounded-lg border border-[#7aa2f7]/30 bg-[#7aa2f7]/10 p-2.5 leading-relaxed">
        <p className="font-medium text-white">这件事，一起看</p><p className="text-white/85">{data.analysis.synthesis.what_happened}</p>
        <p className="text-[11px] text-white/45">影响判断是 AI 推测；报道和涨跌同时出现，不等于已经证明因果。</p>
        {SYNTHESIS_DIMENSIONS.map(([k, label]) => <div key={k}><p className="text-[#9fb7ff]">{label}</p><p className="text-white/80">{data.analysis.synthesis![k].text}</p></div>)}
        <p className="text-[#9fb7ff]">接下来只盯这几件事</p><ul className="list-disc pl-4 text-white/80">{data.analysis.synthesis.watchpoints.map((w, i) => <li key={i}>{w}</li>)}</ul>
      </div> : <p className={box + " leading-relaxed text-white/80"}>{data.analysis.overview}</p>}
      {data.status === "no_relevant_events" && <p className="text-white/60">这批资料没有适合展开的相关事件。可以换关键词重新检索。</p>}
      {data.analysis.events.length > 0 && <ul className="space-y-1.5">{data.analysis.events.map((ev, i) => {
        const srcs = data.snapshot.data.filter(s => ev.source_ids.includes(s.id));
        return <li key={i}><details className={box}>
          <summary className="cursor-pointer"><span className="font-medium text-white">{ev.title}</span> <span style={{ color: DIRECTION_COLOR[ev.impact_direction] }}>· {INTERPRETATION_DIRECTION[ev.impact_direction]}（推断）</span></summary>
          <div className="mt-1.5 space-y-1.5 leading-relaxed text-white/80">
            <p><span className="text-white/50">资料说了什么：</span>{ev.summary.text}</p>
            {INTERPRETATION_DIMENSIONS.map(([k, label]) => <p key={k}><span className="text-[#9fb7ff]">{label}：</span>{ev[k].text}</p>)}
            <p className="text-white/50">接下来核查</p><ul className="list-disc pl-4">{ev.watchpoints.map((w, j) => <li key={j}>{w}</li>)}</ul>
            <ul className="space-y-0.5 border-t border-white/10 pt-1.5">{srcs.map(s => <li key={s.id}><a href={s.url} target="_blank" rel="noopener noreferrer" className="text-[#9fb7ff] hover:underline">{s.title} ↗</a><span className="text-white/45"> · {s.publisher} · 发布 {pubTime(s.published_at)}</span></li>)}</ul>
            <p className="text-[11px] text-white/40">引用片段来自保存的标题或节选，不代表读过完整原文；同一事件的转载不算独立验证。</p>
          </div>
        </details></li>;
      })}</ul>}
      <button className={`${btn} bg-white/10 text-white/80`} onClick={() => { void import("@/lib/related-interpretation").then(m => navigator.clipboard.writeText(m.copyableRelatedInterpretation(data))).then(() => setCopied("研究要点已复制，带来源和 AI 推断标记。"), () => setCopied("复制没成功，可以手动选中文字复制。")); }}>复制研究要点</button>
      {copied && <p role="status" className="text-[11px] text-white/50">{copied}</p>}
      <details className="text-[11px] text-white/45"><summary className="cursor-pointer">资料范围与排除原因</summary><div className="mt-1 space-y-1">
        {data.analysis.excluded_sources.map(x => { const s = data.snapshot.data.find(d => d.id === x.source_id); return s ? <p key={x.source_id}>{s.title}：{x.reason}</p> : null; })}
        {[...new Set([...data.analysis.limitations, ...data.snapshot.limitations])].map((l, i) => <p key={i}>{l}</p>)}
        <p>模型 {data.model} · 提示版本 {data.prompt_version}</p>
      </div></details>
    </>}
  </div>;
}

/** 人工核验的证据包：目前只有少数示例标的有。没有就直说，不是加载失败。 */
function Verified({ subject }: { subject: Subject }) {
  const [state, setState] = useState<{ pkg: EvidencePackage | null; empty: boolean; error: string; loading: boolean }>({ pkg: null, empty: false, error: "", loading: true });
  const [tick, setTick] = useState(0);
  useEffect(() => {
    const c = new AbortController(); let alive = true;
    researchFetch(`/evidence/${encodeURIComponent(packageId(subject))}`, { signal: c.signal })
      .then(raw => { if (alive) setState({ pkg: parsePackage(raw, subject), empty: false, error: "", loading: false }); })
      .catch(e => { if (alive) setState(e instanceof ResearchApiError && e.status === 404 ? { pkg: null, empty: true, error: "", loading: false } : { pkg: null, empty: false, error: e instanceof Error ? e.message : "证据读取失败", loading: false }); });
    return () => { alive = false; c.abort(); };
  }, [subject, tick]);
  const { pkg } = state;
  return <div className="space-y-2">
    {state.loading && <p role="status" className="text-white/60">正在读取人工核验的证据包…</p>}
    {state.error && <p role="alert" className="rounded-lg bg-[#e5534b]/20 p-2 text-[#ffb4ae]">{state.error} <button className="underline" onClick={() => { setState(s => ({ ...s, loading: true, error: "" })); setTick(t => t + 1); }}>重新读取</button></p>}
    {state.empty && <p className={box + " leading-relaxed text-white/70"}>这个标的还没有人工核验的证据包（不是加载失败，重试也不会变）。目前只覆盖 {VERIFIED_SAMPLE_SUBJECTS.map(s => `${{ sector: "板块", stock: "股票", etf: "ETF" }[s.kind]} ${s.code}`).join("、")}。「政策与报道」里的资料仍可正常看。</p>}
    {pkg && <>
      <p className="font-medium text-white">央视报道与政策原文 · <span className={pkg.status === "partial" ? "text-[#f6c945]" : "text-[#4fd1c5]"}>{pkg.status === "partial" ? "证据仍有缺口" : "声明范围已核验"}</span></p>
      <ul className="space-y-1.5">{pkg.claims.map(c => <li key={c.id} className={box}>
        <p><span style={{ color: ASSESS[c.assessment][1] }}>{ASSESS[c.assessment][0]}</span> · <span className="text-white/90">{c.text}</span></p>
        {c.limitations.length > 0 && <p className="mt-0.5 text-white/55">{c.limitations.join("；")}</p>}
        <p className="text-[11px] text-white/40">引用：{c.evidence_ids.join("、") || "无"}</p>
      </li>)}</ul>
      {pkg.gaps.length > 0 && <div><p className="text-white/60">待补证据</p><ul className="list-disc pl-4 text-white/70">{pkg.gaps.map((g, i) => <li key={i}>{g}</li>)}</ul></div>}
      {pkg.holdings.map((h, i) => {
        const max = Math.max(...h.holdings.map(x => Number(x.nav_weight_pct) || 0), 1);
        return <div key={i} className={box}>
          <p className="font-medium text-white">ETF {h.etf_symbol} 历史持仓 · 截至 {h.as_of}</p>
          <p className="text-[11px] text-white/45">披露 {h.published_date} · {h.coverage === "top_ten" ? "前十大持仓" : h.coverage === "full_disclosure" ? "完整披露" : "部分持仓"}。历史数据不代表当前持仓；没披露的部分不能当作 0。</p>
          <ul className="mt-1.5 space-y-0.5">{h.holdings.map(x => <li key={x.symbol} className="flex items-center gap-2">
            <span className={`w-14 shrink-0 ${x.symbol === subject.code ? "text-[#f6c945]" : "text-white/75"}`}>{x.symbol}</span>
            <span className="h-1.5 rounded-full bg-[#7aa2f7]" style={{ width: `${(Number(x.nav_weight_pct) / max) * 60}%` }} />
            <span className="text-white/80">{x.nav_weight_pct}%</span>
          </li>)}</ul>
        </div>;
      })}
      <details className="text-white/60"><summary className="cursor-pointer">原始来源、定位与日期（{pkg.evidence.length}）</summary><ul className="mt-1.5 space-y-2">{pkg.evidence.map(e => <li key={e.id}>
        <a href={e.url} target="_blank" rel="noopener noreferrer" className="text-[#9fb7ff] hover:underline">{e.title} ↗</a>
        <p className="text-[11px] text-white/45">{e.id} · {e.publisher} · 发布 {e.published_date} · 成文 {e.authored_date || "未载明"} · 生效 {e.effective_date || "未核实"} · 检索 {e.retrieved_at}</p>
        <p className="text-[11px] text-white/45">定位：{e.locator}</p><p className="text-white/70">{e.summary}</p>
      </li>)}</ul></details>
    </>}
  </div>;
}

type PolicyLibrary = {
  schema_version: 1; query: string; terms: string[]; status: "ready" | "empty" | "partial" | "unavailable"; fetched_at: string; limitations: string[];
  documents: { id: string; title: string; document_number: string | null; issuer: string | null; category: string; topic: string | null;
    written_at: string | null; published_at: string | null; url: string; summary: string; matched: string[] }[];
};

/** 政策原文：中国政府网国务院政策文件库（PR #11 新接口）。只列文件本身，不做 AI 判断。 */
function Originals({ terms, waiting }: { terms: string; waiting: boolean }) {
  const q = useQuery({
    queryKey: ["policy-library", terms], enabled: terms.trim().length >= 2, retry: false, staleTime: 600_000,
    queryFn: async ({ signal }): Promise<PolicyLibrary | "not-deployed"> => {
      try {
        const d = await api.getRaw<PolicyLibrary>("/research/policy-library", { q: terms }, { signal: AbortSignal.any([signal, AbortSignal.timeout(30000)]) });
        if (!d || d.schema_version !== 1 || !Array.isArray(d.documents) || d.documents.some(x => !x.url.startsWith("https://www.gov.cn/"))) throw new Error("政策文件库接口格式不兼容");
        return d;
      } catch (e) {
        if (e instanceof ApiError && e.status === 404) return "not-deployed";
        throw e;
      }
    },
  });
  if (waiting) return <p role="status" className="text-white/60">正在自动提取关键词…</p>;
  if (terms.trim().length < 2) return <p className="text-white/60">在上面输入关键词（如 集成电路、人工智能），检索国务院和部委发布的政策原文。</p>;
  if (q.isPending) return <p role="status" className="text-white/60">正在检索中国政府网政策文件库：{terms}</p>;
  if (q.isError) return <p role="alert" className="text-[#ffb4ae]">政策文件库检索失败。<button className="underline" onClick={() => void q.refetch()}>重试</button></p>;
  const d = q.data;
  if (d === "not-deployed") return <p className="text-white/60">后端还没有政策文件库接口（PR #11 合并并重启后端后就有）。</p>;
  return <div className="space-y-2">
    <p className="text-white/50">中国政府网 · 国务院政策文件库 · 关键词 {d.terms.map(t => `「${t}」`).join("")}</p>
    {d.status === "unavailable" && <p role="alert" className="text-[#ffb4ae]">政策文件库暂时连不上。<button className="underline" onClick={() => void q.refetch()}>重试</button></p>}
    {d.status === "empty" && <p className="text-white/60">没找到标题含这些词的国务院或部委文件，换个更通用的词试试。</p>}
    <ul className="space-y-2">{d.documents.map(doc => <li key={doc.id} className={box}>
      <a href={doc.url} target="_blank" rel="noopener noreferrer" className="text-sm leading-snug text-[#9fb7ff] hover:underline">{doc.title} ↗</a>
      <p className="mt-0.5 text-[11px] text-white/50">{[doc.document_number, doc.issuer, doc.published_at && `发布 ${doc.published_at}`, doc.written_at && doc.written_at !== doc.published_at && `成文 ${doc.written_at}`].filter(Boolean).join(" · ")}</p>
      <p className="text-[11px] text-white/40">{doc.category}{doc.topic ? ` · ${doc.topic}` : ""} · 命中 {doc.matched.join("、")}</p>
      {doc.summary && <p className="mt-1 line-clamp-3 leading-relaxed text-white/70">{doc.summary}</p>}
    </li>)}</ul>
    {d.limitations.map(t => <p key={t} className="text-[11px] text-white/45">{t}</p>)}
  </div>;
}
