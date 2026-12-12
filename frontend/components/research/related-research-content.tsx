import { MachineText } from "@/components/shared/machine-text";
import { T } from "@/components/shared/t";
import type { RelatedDocument, RelatedKeywordOrigin, RelatedResearchResult } from "@/lib/related-research";

const origins: Record<RelatedKeywordOrigin, string> = { name: "名称", business: "主营业务", expanded: "关联主题", user: "自定", code: "代码" };
const sourceLabels = { policy_archive: "政策归档", news_archive: "报道资料库", company_profile: "主营资料", company_news: "公司新闻与公告" };

function DocumentCard({ item }: { item: RelatedDocument }) {
  return <article className="rounded-md border border-bg-tertiary bg-bg-primary p-3 space-y-2">
    <a className="text-sm font-medium text-accent-blue underline underline-offset-2" href={item.url} target="_blank" rel="noopener noreferrer"><MachineText text={item.title} /> ↗</a>
    <p className="text-xs text-text-muted"><T s={"{0} · 发布 {1} · {2}"} v={[item.publisher, item.published_at, sourceLabels[item.source]]} /></p>
    {item.excerpt && <p className="line-clamp-3 text-sm leading-6 text-text-secondary whitespace-pre-wrap"><MachineText text={item.excerpt} /></p>}
    <p className="text-xs leading-5 text-text-muted"><span><T s={item.relevance === "direct" ? "名称／代码提及" : "主题相关"} /></span> · <T s={item.reason} /></p>
    <p className="text-xs text-text-muted"><T s={"匹配词：{0}"} v={[item.matched_keywords.join("、")]} /></p>
  </article>;
}

function DocumentGroup({ title, items }: { title: string; items: RelatedDocument[] }) {
  if (!items.length) return null;
  return <section aria-label={title} className="space-y-3">
    <h4 className="text-sm font-semibold"><T s={title} /> <span className="font-normal text-text-muted"><T s={"{0} 篇"} v={[items.length]} /></span></h4>
    {items.slice(0, 3).map(item => <DocumentCard key={item.id} item={item} />)}
    {items.length > 3 && <details className="text-sm">
      <summary className="cursor-pointer text-accent-blue"><T s={"展开其余"} /><T s={" "} />{items.length - 3}<T s={" "} /><T s={"篇{0}"} v={[title]} /></summary>
      <div className="mt-3 space-y-3">{items.slice(3).map(item => <DocumentCard key={item.id} item={item} />)}</div>
    </details>}
  </section>;
}

export interface RelatedResearchContentProps {
  data?: RelatedResearchResult;
  pending: boolean;
  failed: boolean;
  paused: boolean;
  error?: string;
  onKeyword: (term: string) => void;
}
export function RelatedResearchContent({ data, pending, failed, paused, error, onKeyword }: RelatedResearchContentProps) {
  return <div className="space-y-4">
    {paused ? <p role="status" className="text-sm text-text-muted"><T s={"当前离线。"} /><T s={data ? "保留上次同条件检索结果。" : "联网后可继续检索。"} /></p>
      : pending ? <p role="status" className="text-sm text-text-muted"><T s={"正在查找相关政策与资讯…"} /></p>
      : failed && <p role="alert" className="text-sm"><T s={error || "相关资料检索暂不可用，请重试。"} /><T s={data && "保留上次同条件检索结果，检索时间未更新。"} /></p>}
    {data && <>
      <div className="flex flex-wrap items-center gap-2 text-xs">
        <span className="text-text-muted"><T s={data.query ? "本次检索词" : "自动提词"} /></span>
        {data.keywords.map(keyword => <button key={`${keyword.origin}:${keyword.term}`} type="button" onClick={() => onKeyword(keyword.term)} className="rounded-full border border-bg-tertiary px-2.5 py-1 text-accent-blue" title={`按“${keyword.term}”单独检索`}>
          <T s={keyword.term} /> <span className="text-text-muted">· <T s={origins[keyword.origin]} /></span>
        </button>)}
      </div>
      {data.status === "empty" && <p className="rounded-md bg-bg-primary p-3 text-sm text-text-secondary"><T s={"现有资料库中暂无匹配内容，可调整关键词。没有检索结果不代表没有相关政策。"} /></p>}
      {data.status === "partial" && <p className="text-xs text-text-muted"><T s={"部分资料源暂不可用，先展示已找到的内容。"} /></p>}
      <DocumentGroup title="政策相关资料" items={data.data.filter(item => item.category === "policy")} />
      <DocumentGroup title="相关报道" items={data.data.filter(item => item.category === "report")} />
      <p className="text-xs text-text-muted"><T s={"检索时间（北京时间）："} /><T s={new Date(data.searched_at).toLocaleString("zh-CN", { timeZone: "Asia/Shanghai", hour12: false })} /><T s={" "} /><T s={"· 近 {0} 天报道及已归档政策"} v={[data.window_days]} /></p>
      <details className="text-xs text-text-muted leading-6">
        <summary className="cursor-pointer"><T s={"检索范围与来源状态"} /></summary>
        <p className="mt-2"><T s={"按关键词关联，不等同于已核验的标的证据；“政策相关资料”也包含政策报道，请以链接原文为准。"} /></p>
        {data.limitations.map((limitation, index) => <p key={index}><T s={limitation} /></p>)}
        <ul>{data.sources.map(source => <li key={source.source}><T s={sourceLabels[source.source]} />：<T s={{ ok: "可用", unavailable: "暂不可用", not_requested: "本次未调用" }[source.status]} /><T s={source.message && ` · ${source.message}`} /></li>)}</ul>
      </details>
    </>}
  </div>;
}
