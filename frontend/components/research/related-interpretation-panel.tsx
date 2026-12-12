"use client";

import { MachineText } from "@/components/shared/machine-text";
import { T } from "@/components/shared/t";
import { useLocale } from "@/components/shared/locale-provider";
import { useState, useSyncExternalStore } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import type { RelatedResearchRequest, RelatedResearchResult } from "@/lib/related-research";
import { copyableRelatedInterpretation, generateRelatedInterpretation, INTERPRETATION_DIMENSIONS, INTERPRETATION_DIRECTION, SYNTHESIS_DIMENSIONS, readRelatedInterpretation, relatedInterpretationKey, relatedInterpretationQueryPolicy, relatedSnapshotChanged, type RelatedEvent, type RelatedInterpretationResult } from "@/lib/related-interpretation";

const button = "rounded-md border border-bg-tertiary px-3 py-2 text-sm text-accent-blue disabled:opacity-50";
const time = (value: string) => new Date(value).toLocaleString("zh-CN", { timeZone: "Asia/Shanghai", hour12: false });
const publicationTime = (value: string) => /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(?::\d{2}(?:\.\d+)?)?(?:Z|[+-]\d{2}:\d{2})$/i.test(value) && Number.isFinite(Date.parse(value)) ? time(value) : value;
function subscribeOnline(listener: () => void) {
  window.addEventListener("online", listener); window.addEventListener("offline", listener);
  return () => { window.removeEventListener("online", listener); window.removeEventListener("offline", listener); };
}

export function RelatedInterpretationPanel(props: { request: RelatedResearchRequest; current?: RelatedResearchResult }) {
  return <QueryInterpretationPanel key={JSON.stringify(relatedInterpretationKey(props.request))} {...props} />;
}
function QueryInterpretationPanel({ request, current }: { request: RelatedResearchRequest; current?: RelatedResearchResult }) {
  const client = useQueryClient();
  const online = useSyncExternalStore(subscribeOnline, () => navigator.onLine, () => true);
  const queryKey = relatedInterpretationKey(request);
  const saved = useQuery({
    queryKey, ...relatedInterpretationQueryPolicy,
    queryFn: ({ signal }) => readRelatedInterpretation(request, signal),
  });
  const generation = useMutation({
    mutationFn: (refresh: boolean) => {
      if (!navigator.onLine) throw new Error("当前离线，请联网后手动生成资料解读。");
      return generateRelatedInterpretation(request, refresh);
    },
    networkMode: "always", retry: false,
    onSuccess: async (result) => {
      try { await client.cancelQueries({ queryKey, exact: true }); }
      catch { console.warn("取消旧资料解读读取失败，继续保留新生成的结果。"); }
      client.setQueryData(queryKey, result);
    },
  });
  const error = generation.error ?? saved.error;
  return <RelatedInterpretationContent key={saved.data?.generated_at ?? "empty"}
    data={saved.data ?? null} current={current} query={request.q}
    loading={saved.isPending} reading={saved.isFetching} generating={generation.isPending}
    offline={!online || saved.isPaused} error={error instanceof Error ? error.message : null}
    canGenerate={saved.isSuccess || saved.isError || !!saved.data} readFailed={saved.isError}
    onRead={() => { generation.reset(); void saved.refetch(); }}
    onGenerate={() => generation.mutate(saved.isError || Boolean(saved.data))}
  />;
}

function EventCard({ event, result }: { event: RelatedEvent; result: RelatedInterpretationResult }) {
  const { t: tr } = useLocale();
  const sources = result.snapshot.data.filter((source) => event.source_ids.includes(source.id));
  return <article className="min-w-0 rounded-lg border border-bg-tertiary bg-bg-primary/60 p-4 space-y-4">
    <header className="flex flex-wrap items-start justify-between gap-2"><h5 className="font-semibold text-text-primary"><MachineText text={event.title} /></h5><span className="rounded-full bg-bg-tertiary px-2.5 py-1 text-xs text-text-secondary"><T s={"{0} · 推断"} v={[INTERPRETATION_DIRECTION[event.impact_direction]]} /></span></header>
    <div className="text-sm leading-7"><p className="mb-1 text-xs font-medium text-text-muted"><T s={"资料说了什么"} /></p><p className="whitespace-pre-line break-words"><MachineText text={event.summary.text} /></p></div>
    <dl className="grid gap-x-5 gap-y-4 sm:grid-cols-2">{INTERPRETATION_DIMENSIONS.map(([key, label]) => <div key={key} className="min-w-0"><dt className="mb-1 text-xs font-medium text-accent-blue"><T s={label} /> <span className="font-normal text-text-muted"><T s={"· AI 推断"} /></span></dt><dd className="text-sm leading-6 whitespace-pre-line break-words"><T s={event[key].text} /></dd></div>)}</dl>
    <div className="text-sm"><h6 className="font-medium"><T s={"接下来核查什么"} /></h6><ul className="mt-1 list-disc pl-5 space-y-1 leading-6">{event.watchpoints.map((point, index) => <li key={index}><T s={point} /></li>)}</ul></div>
    <ul aria-label={tr(String((`${event.title}的资料来源`) || "")) || undefined} className="space-y-2 border-t border-bg-tertiary pt-3 text-xs text-text-muted">{sources.map((source) => <li key={source.id}>
      <a href={source.url} target="_blank" rel="noopener noreferrer" className="text-accent-blue underline underline-offset-2"><MachineText text={source.title} /> ↗</a>
      <p className="mt-1"><T s={"{0} · 发布 {1} ·"} v={[source.publisher, publicationTime(source.published_at)]} /><T s={" "} /><T s={source.source === "policy_archive" ? "政策档案摘要" : "报道资料"} /></p>
    </li>)}</ul>
    <details className="text-xs text-text-muted"><summary className="cursor-pointer"><T s={"查看引用片段与原始资料范围"} /></summary><div className="mt-3 space-y-3 leading-6">
      {event.summary.quotes.map((quote, index) => {
        const source = sources.find((item) => item.id === quote.source_id)!;
        return <div key={index}><p><MachineText text={source.title} /> · <T s={quote.field === "title" ? "标题" : source.source === "policy_archive" ? "档案摘要" : "报道节选"} /></p><blockquote className="mt-1 border-l-2 border-bg-tertiary pl-3 whitespace-pre-wrap break-words"><T s={quote.quote} /></blockquote></div>;
      })}
      <p><T s={"引用片段来自本次保存的标题或节选，不代表已经阅读完整原文；同一事件的转载不算独立验证。"} /></p>
    </div></details>
  </article>;
}

function CombinedBrief({ result }: { result: RelatedInterpretationResult }) {
  const { t: tr } = useLocale();
  const brief = result.analysis.synthesis;
  if (!brief) return <div className="space-y-3 rounded-md bg-accent-blue/5 p-4 text-sm leading-7">
    <p className="font-medium text-accent-blue"><T s={"先看重点"} /></p><p><T s={result.analysis.overview} /></p>
    {result.analysis.events.length > 0 && <><p className="font-medium"><T s={"股价可能怎样反应 · 原有解读中的判断"} /></p>
      <ul className="list-disc space-y-2 pl-4">{result.analysis.events.slice(0, 3).map((event, index) => <li key={index}><MachineText text={event.title} />：<MachineText text={event.market_reaction.text} /></li>)}</ul>
      <p className="text-xs text-text-muted"><T s={"这是原有解读，尚未生成跨事件综合结论；更新后会把产业、股价与业绩节奏放在一起讲清楚。"} /></p></>}
  </div>;
  return <section aria-label={tr("综合影响解读")} className="space-y-4 rounded-lg bg-accent-blue/5 p-4 text-sm leading-7">
    <div><h5 className="font-semibold"><T s={"这件事，一起看"} /></h5><p className="mt-1"><T s={brief.what_happened} /></p></div>
    <p className="text-xs text-text-muted"><T s={"影响判断是 AI 推测；报道与涨跌同期出现，不等于已经证明因果。"} /></p>
    <div className="rounded-md border border-accent-blue/20 bg-bg-secondary p-3"><h5 className="font-semibold text-accent-blue"><T s={"可能怎样影响股价"} /></h5><p className="mt-1"><MachineText text={brief.price_impact.text} /></p></div>
    <dl className="grid gap-4 sm:grid-cols-2">{SYNTHESIS_DIMENSIONS.slice(1).map(([key, label]) => <div key={key}><dt className="font-medium"><T s={label} /></dt><dd className="mt-1 text-text-secondary"><T s={brief[key].text} /></dd></div>)}</dl>
    <div><h5 className="font-semibold"><T s={"接下来只盯这几件事"} /></h5><ul className="mt-1 list-disc space-y-1 pl-4">{brief.watchpoints.map((point, index) => <li key={index}><T s={point} /></li>)}</ul></div>
  </section>;
}

export interface RelatedInterpretationContentProps {
  data: RelatedInterpretationResult | null;
  current?: RelatedResearchResult;
  query: string;
  loading: boolean;
  reading: boolean;
  generating: boolean;
  offline: boolean;
  error: string | null;
  canGenerate: boolean;
  readFailed?: boolean;
  onRead: () => void;
  onGenerate: () => void;
}

export function RelatedInterpretationContent(props: RelatedInterpretationContentProps) {
  const { t: tr } = useLocale();
  const { data, loading, reading, generating, offline, error } = props;
  const [copyMessage, setCopyMessage] = useState("");
  async function copy() {
    if (!data) return;
    try { await navigator.clipboard.writeText(copyableRelatedInterpretation(data)); setCopyMessage("研究要点已复制，包含来源和 AI 推断标记。"); }
    catch { setCopyMessage("复制未成功，可选中本页文字手动复制。"); }
  }
  return <section aria-label={tr("政策与资讯通俗解读")} className="rounded-lg border border-accent-blue/20 bg-bg-secondary p-4 space-y-4">
    <header className="flex flex-wrap items-start justify-between gap-3">
      <div><h4 className="font-semibold"><T s={"政策与资讯通俗解读"} /></h4><p className="mt-1 text-sm text-text-muted"><T s={"把相关消息合起来讲清楚：发生了什么、可能怎样影响股价、多久能看到经营变化。"} /></p></div>
      <div className="flex flex-wrap gap-2">
        <button type="button" className={button} disabled={reading || generating || offline} onClick={props.onRead}><T s={reading ? "正在读取…" : "读取已存解读"} /></button>
        <button type="button" className={`${button} bg-accent-blue text-white`} disabled={!props.canGenerate || loading || generating || offline} onClick={props.onGenerate}><T s={generating ? "AI 正在解读…" : props.readFailed ? "AI 重新生成" : data ? "AI 更新解读" : "AI 生成解读"} /></button>
      </div>
    </header>
    <p className="text-xs text-text-muted"><T s={"读取已存解读不调用模型；点击 AI 生成或更新时会产生推理调用，失败不会自动重试生成。"} /></p>
    {offline && <p role="status" className="text-sm text-text-secondary"><T s={"当前离线。"} /><T s={data ? "保留已保存解读和原资料快照。" : "联网后可读取已保存解读。"} /></p>}
    {loading && !data && !offline && <p role="status" className="text-sm text-text-muted"><T s={"正在读取本标的、当前检索条件的已存解读…"} /></p>}
    {generating && <p role="status" className="text-sm text-text-muted"><T s={"正在重新检索相关资料并整理事件与影响，请勿重复提交。"} /><T s={data ? "下方保留上次成功解读。" : ""} /></p>}
    {error && <p role="alert" className="rounded-md bg-amber-500/10 p-3 text-sm"><T s={error} /><T s={data && " 下方保留上次成功解读，生成时间未更新。"} /></p>}
    {!data && !loading && !generating && !error && <p className="text-sm text-text-secondary"><T s={"尚无当前检索条件的解读。点击「AI 生成解读」，即可整理资料概况、产业传导、涉及范围、持续条件和反馈节奏。"} /></p>}
    {data && <>
      <div className="text-xs text-text-muted space-y-1">
        <p><T s={data.subject_name} /> · <T s={data.subject_id} /> · <T s={data.query ? `检索词：${data.query}` : "自动提词资料"} /><T s={" "} /><T s={"· AI 解读，未经人工复核"} /></p>
        <p><T s={"生成于 {0} · 资料快照检索于 {1}"} v={[time(data.generated_at), time(data.snapshot.searched_at)]} /></p>
        <p><T s={"{0} 篇资料 · {1} 个事件 · 时刻按北京时间显示，只有日期的按来源保留"} v={[data.snapshot.data.length, data.analysis.events.length]} /></p>
      </div>
      {relatedSnapshotChanged(data, props.current) && <p role="status" className="rounded-md bg-bg-primary p-3 text-sm text-text-secondary"><T s={"当前检索资料已变化；下方解读仍基于原资料快照。点击「AI 更新解读」可重新整理。"} /></p>}
      <CombinedBrief result={data} />
      {data.status === "no_relevant_events" && <p className="text-sm text-text-secondary"><T s={"这批资料没有适合展开的相关事件。可在下方查看排除原因，或调整关键词后重新检索。"} /></p>}
      {data.analysis.events.length > 0 && <details className="text-sm"><summary className="cursor-pointer text-accent-blue"><T s={"为什么这样判断？查看 {0} 条事件主线与资料依据"} v={[data.analysis.events.length]} /></summary>
        <div className="mt-4 space-y-3" aria-label={tr("主要相关事件")}>{data.analysis.events.map((event, index) => <details key={index} className="rounded-md border border-bg-tertiary p-3"><summary className="cursor-pointer font-medium"><MachineText text={event.title} /> · <T s={INTERPRETATION_DIRECTION[event.impact_direction]} /></summary><div className="mt-3"><EventCard event={event} result={data} /></div></details>)}</div>
      </details>}
      <div className="flex flex-wrap items-center gap-3"><button type="button" className={button} onClick={() => void copy()}><T s={"复制研究要点"} /></button><p className="text-xs text-text-muted"><T s={props.query.trim() ? "自定关键词的解读可复制到后续研究中，保留来源与推断标记。" : "自动提词的已存解读会供后续辩论参考，保留资料来源与推断标记。"} /></p></div>
      {copyMessage && <p role="status" className="text-xs text-text-muted"><T s={copyMessage} /></p>}
      <details className="border-t border-bg-tertiary pt-3 text-xs text-text-muted"><summary className="cursor-pointer"><T s={"本次资料范围与排除原因"} /></summary><div className="mt-3 space-y-3 leading-6">
        <p><T s={"解读使用本页保存的资料快照。事件归并与产业影响属于 AI 判断，资料概况也未经独立核验。"} /></p>
        {data.analysis.excluded_sources.length > 0 && <ul className="space-y-2">{data.analysis.excluded_sources.map((excluded) => {
          const source = data.snapshot.data.find((item) => item.id === excluded.source_id)!;
          return <li key={excluded.source_id}><a className="text-accent-blue underline" href={source.url} target="_blank" rel="noopener noreferrer"><MachineText text={source.title} /></a><T s={" "} /><T s={"· 发布 {0}"} v={[publicationTime(source.published_at)]} /><p><T s={"未展开原因：{0}"} v={[excluded.reason]} /></p></li>;
        })}</ul>}
        <ul className="list-disc pl-5 space-y-1">{[...new Set([...data.analysis.limitations, ...data.snapshot.limitations])].map((limitation, index) => <li key={index}><T s={limitation} /></li>)}</ul>
        <p><T s={"模型 {0} · 提示版本 {1}"} v={[data.model, data.prompt_version]} /></p>
      </div></details>
    </>}
  </section>;
}
