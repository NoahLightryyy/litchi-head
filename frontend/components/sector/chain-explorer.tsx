"use client";

import { MachineText } from "@/components/shared/machine-text";
import { useLocale } from "@/components/shared/locale-provider";
import { T } from "@/components/shared/t";
import { useMutation } from "@tanstack/react-query";
import { api } from "@/lib/api/client";
import { parseChainInterpretation } from "@/lib/chain-interpretation";
import type { ChainEvidence } from "@/lib/types/market";
import { ChainDraftMap } from "./chain-draft-map";
import { ChainMap } from "./chain-map";

export function ChainExplorer({ evidence, code, name }: { evidence?: ChainEvidence | null; code?: string; name?: string }) {
  if (!evidence && code && name) return <ChainDraftMap key={`${code}:${name}`} code={code} name={name} />;
  if (!evidence) return <ChainMap evidence={evidence} />;
  return <EvidenceExplorer key={JSON.stringify(evidence)} evidence={evidence} />;
}

function EvidenceExplorer({ evidence }: { evidence: ChainEvidence }) {
  const { t: tr } = useLocale();
  const subject = evidence.map_kind === "market_structure" ? "市场结构" : "产业链";
  const analysis = useMutation({
    mutationFn: async () => {
      if (!navigator.onLine) throw new Error("当前网络已断开，联网后可生成 AI 解读；资料图仍可查看");
      const response = await api.postRaw<unknown>(
        `/market/sector/${evidence.sector_code}/chain-analysis`, {},
        { signal: AbortSignal.timeout(55_000) },
      );
      return parseChainInterpretation(response, evidence);
    },
    retry: false,
  });
  const result = analysis.data;
  return <div className="space-y-4">
    <div className="rounded-lg border border-accent-blue/20 bg-accent-blue/5 p-3 space-y-2">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="text-sm font-semibold"><T s={"AI {0}解读"} v={[subject]} /></h3>
        <button type="button" onClick={() => analysis.mutate()} disabled={analysis.isPending || !!result}
          className="rounded-md bg-accent-blue px-3 py-2 text-xs font-medium text-white disabled:opacity-50">
          <T s={analysis.isPending ? "正在生成…" : result ? "解读已生成" : analysis.isError ? "重试 AI 解读" : "生成 AI 解读"} />
        </button>
      </div>
      {!result && <p className="text-xs text-text-muted"><T s={"根据下方核验资料解释各环节。点击生成后，可在图中查看对应解读。"} /></p>}
      {analysis.isPending && <p role="status" className="text-xs text-text-muted"><T s={"AI 正在解读资料，通常需要数十秒；结构图可继续查看。"} /></p>}
      {analysis.isError && <p role="alert" className="text-xs text-accent-red"><T s={analysis.error.message} /></p>}
      {result && <section aria-label={tr(String((`AI ${subject}解读结果`) || "")) || undefined} className="space-y-2">
        <p className="text-xs text-text-muted"><T s={"AI 解读 · 未经人工复核 · 引用覆盖 100%（不代表准确率）"} /></p>
        <p className="text-sm leading-relaxed text-text-secondary whitespace-pre-line"><MachineText text={result.interpretation.summary} /></p>
        <p className="text-xs text-text-muted"><T s={result.model} /> · <T s={new Date(result.generated_at).toLocaleString("zh-CN", { timeZone: "Asia/Shanghai" })} /><T s={"（北京时间）"} /><T s={" "} /><T s={result.cached ? "· 已缓存的解读" : ""} /></p>
      </section>}
    </div>
    <ChainMap evidence={evidence} interpretation={result?.interpretation} />
  </div>;
}
