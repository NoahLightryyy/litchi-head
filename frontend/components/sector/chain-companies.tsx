"use client";

import { MachineText } from "@/components/shared/machine-text";
import { T } from "@/components/shared/t";
import { useLocale } from "@/components/shared/locale-provider";
import Link from "next/link";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { api } from "@/lib/api/client";
import { chainCompaniesKey, parseChainCompanies, type ChainCompanies } from "@/lib/chain-companies";
import type { ChainDraft } from "@/lib/chain-draft";

const stamp = (value: string) => new Date(value).toLocaleString("zh-CN", { timeZone: "Asia/Shanghai" });

export function ChainCompaniesPanel({ draft }: { draft: ChainDraft }) {
  const client = useQueryClient();
  const queryKey = chainCompaniesKey(draft);
  const fetchCompanies = async (refresh: boolean) => {
    if (!navigator.onLine) throw new Error("当前离线，联网后可继续读取企业清单。");
    return parseChainCompanies(await api.postRaw<unknown>(
      `/market/sector/${encodeURIComponent(draft.sector_code)}/chain-companies`,
      { sector_name: draft.sector_name, refresh }, { signal: AbortSignal.timeout(125_000) },
    ), draft);
  };
  const query = useQuery({ queryKey, queryFn: () => fetchCompanies(false), staleTime: Infinity,
    refetchOnWindowFocus: false, refetchOnReconnect: false, refetchOnMount: false, retry: false });
  const update = useMutation({ mutationFn: () => fetchCompanies(true), retry: false,
    onSuccess: async (data) => {
      try { await client.cancelQueries({ queryKey, exact: true }); }
      catch { console.warn("企业清单旧读取取消失败，仍保留本次成功结果"); }
      client.setQueryData(queryKey, data);
    },
  });
  const error = update.error ?? query.error;
  const storageFailed = (query.error as { code?: string } | null)?.code === "CHAIN_COMPANIES_STORAGE";
  return <ChainCompaniesContent draft={draft} data={query.data} loading={query.isFetching || update.isPending}
    offline={query.fetchStatus === "paused" || update.isPaused}
    error={error instanceof Error ? error.message : error ? "企业清单暂不可用" : null}
    onRetry={() => { if (query.data || storageFailed) update.mutate(); else void query.refetch(); }} />;
}

export function ChainCompaniesContent({ draft, data, loading, offline, error, onRetry }: {
  draft: ChainDraft; data?: ChainCompanies; loading: boolean; offline: boolean;
  error: string | null; onRetry: () => void;
}) {
  const { t: tr } = useLocale();
  return <section aria-label={tr("代表企业与影响力")} className="space-y-3 border-t border-bg-tertiary pt-4">
    <div className="flex flex-wrap items-center justify-between gap-2">
      <h4 className="font-semibold"><T s={"代表企业与影响力"} /></h4>
      {!loading && <button className="text-xs text-accent-blue disabled:opacity-50" onClick={onRetry} disabled={offline}>
        <T s={data ? "AI 更新企业清单" : "重新整理企业清单"} />
      </button>}
    </div>
    <p className="text-xs text-text-muted"><T s={"按产业环节列出代表企业，影响力为 AI 研究判断。首次补充或点击更新会调用 AI，再次打开复用记录。"} /></p>
    {loading && <p role="status" className="text-sm text-accent-blue"><T s={"正在整理代表企业、业务角色与关注理由…"} /><T s={data && "原清单仍可查看。"} /></p>}
    {offline && <p role="status" className="text-sm text-text-muted"><T s={"当前离线，"} /><T s={data ? "保留已保存企业清单。" : "联网后可继续读取。"} /></p>}
    {error && <p role="alert" className="text-sm text-accent-red"><T s={error} /><T s={data && " 保留上次成功清单与原时间。"} /></p>}
    {data && <>
      <p className="text-xs text-text-muted"><T s={"整理于 {0}（北京时间） · {1} 家企业"} v={[stamp(data.generated_at), data.companies.length]} /></p>
      <div className="space-y-4">
        {draft.graph.nodes.map((node) => {
          const companies = data.companies.filter((company) => company.node_id === node.id);
          if (!companies.length) return null;
          return <section key={node.id} aria-label={tr(String((`${node.label}代表企业`) || "")) || undefined}>
            <h5 className="mb-2 text-sm font-medium text-accent-blue"><T s={node.label} /></h5>
            <div className="grid gap-3 xl:grid-cols-2">
              {companies.map((company) => <article key={company.name} className="rounded-md border border-bg-tertiary bg-bg-primary p-3 text-sm">
                <p className="font-semibold">{company.a_share_code
                  ? <Link className="text-accent-blue hover:underline" href={`/stock/${company.a_share_code}`}><T s={company.name} /> · <T s={company.a_share_code} /> ↗</Link>
                  : company.name}</p>
                <p className="mt-2 text-text-secondary"><T s={company.business} /></p>
                <p className="mt-2"><span className="font-medium"><T s={"为何关注："} /></span><T s={company.influence} /></p>
                {company.reference_status === "ai_candidate" && <p className="mt-2 text-xs text-text-muted"><T s={"AI 候选 · 业务资料待补充"} /></p>}
                {company.sources.length > 0 && <details className="mt-2 text-xs text-text-muted">
                  <summary className="cursor-pointer text-accent-blue"><T s={"查看业务资料 · {0} 项"} v={[company.sources.length]} /></summary>
                  {company.sources.map((source) => <div key={source.url} className="mt-3 space-y-1">
                    <a href={source.url} target="_blank" rel="noopener noreferrer" className="text-accent-blue underline"><MachineText text={source.title} /> ↗</a>
                    <p><MachineText text={source.excerpt} /></p><p><T s={"资料读取于 {0}（北京时间），不代表发布日期。"} v={[stamp(source.accessed_at)]} /></p>
                  </div>)}
                </details>}
              </article>)}
            </div>
          </section>;
        })}
      </div>
      <p className="text-xs text-text-muted"><T s={"清单用于认识产业参与者，不是市占率排名；列在同一结构中不代表企业之间已存在供货关系。"} /></p>
    </>}
  </section>;
}
