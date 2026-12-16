"use client";
import { T } from "@/components/shared/t";
import { MachineText } from "@/components/shared/machine-text";
import { useLocale } from "@/components/shared/locale-provider";
import { Suspense, useState } from "react";
import dynamic from "next/dynamic";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { useQuery } from "@tanstack/react-query";
import { api } from "@/lib/api/client";
import { useSectorDetail } from "@/lib/hooks/use-market";
import { parseChainDraft, type ChainDraft } from "@/lib/chain-draft";
import { chainDraftRecovery } from "@/lib/chain-draft-query";
import type { ChainEvidence } from "@/lib/types/market";
import type { ChainGraphEdge, ChainGraphNode } from "@/lib/three/more-scenes";
import { Glass, SceneMessage, useReducedMotion } from "@/components/three/scene-kit";
import type { ChainPick } from "@/components/three/chain-scene";

const ChainScene = dynamic(() => import("@/components/three/chain-scene").then(m => m.ChainScene), {
  ssr: false, loading: () => <SceneMessage title="正在铺产业链…" />,
});

const RELATION: Record<string, string> = { industry_sequence: "产业先后", supplies: "供应", listing_relationship: "上市关系" };

function fromEvidence(ev: ChainEvidence): { nodes: ChainGraphNode[]; edges: ChainGraphEdge[] } {
  return {
    nodes: ev.nodes.map(n => ({ id: n.id, label: n.stage, sub: n.label, detail: n.label, stockCode: n.stock_code, sourceIds: n.source_ids })),
    edges: ev.edges.map(e => ({ source: e.source_node, target: e.target_node, text: `${RELATION[e.relation] ?? e.relation}：${e.description}`, sourceIds: e.source_ids })),
  };
}
function fromDraft(d: ChainDraft): { nodes: ChainGraphNode[]; edges: ChainGraphEdge[] } {
  return {
    nodes: d.graph.nodes.map(n => ({ id: n.id, label: n.label, sub: "", detail: `${n.role}\n\n需要核验：${n.verify}`, stockCode: null, sourceIds: [] })),
    edges: d.graph.edges.map(e => ({ source: e.source, target: e.target, text: e.explanation, sourceIds: [] })),
  };
}

export default function ChainWorldPage() {
  const { t: tr } = useLocale(); return <Suspense fallback={<SceneMessage title={tr("正在读取板块…")} />}><Chain /></Suspense>; }

/** 产业链 3D：有已核验资料就画核验图；没有就请 AI 画草图（明确标注待核验），和二维页同一个接口、同一份缓存。 */
function Chain() {
  const { t: tr } = useLocale();
  const reducedMotion = useReducedMotion();
  const params = useSearchParams();
  const id = params.get("sector") ?? "";
  const [pick, setPick] = useState<ChainPick>(null);
  const detail = useSectorDetail(id);
  const sector = detail.data?.data;
  const evidence = sector?.chain_evidence ?? null;
  const name = sector?.name ?? params.get("name") ?? id;
  const draft = useQuery({
    queryKey: ["chain-draft", id, name], ...chainDraftRecovery, enabled: !!sector && !evidence,
    queryFn: async () => parseChainDraft(await api.postRaw<unknown>(`/market/sector/${encodeURIComponent(id)}/chain-draft`, { sector_name: name }, { signal: AbortSignal.timeout(100_000) }), id, name),
  });

  if (!id) return <SceneMessage title={tr("先选一个板块")}><p className="mb-3 text-white/70"><T s={"从行业星系里点一颗星球，再点「产业链 3D」。"} /></p><Link href="/3d/galaxy" className="rounded-full bg-white/15 px-4 py-1.5 text-white hover:bg-white/25"><T s={"去行业星系"} /></Link></SceneMessage>;
  if (detail.isPending) return <SceneMessage title={tr("正在读取板块…")} />;
  if (detail.isError || !sector) return <SceneMessage title={tr("板块读取失败")}><p className="mb-3 text-white/70"><T s={detail.error instanceof Error ? detail.error.message : "请稍后重试"} /></p><button onClick={() => void detail.refetch()} className="rounded-full bg-white/15 px-4 py-1.5 hover:bg-white/25"><T s={"重试"} /></button></SceneMessage>;
  if (!evidence && draft.isFetching && !draft.data) return <SceneMessage title={`${name} · 暂无已核验地图`}><p className="animate-pulse text-white/70"><T s={draft.failureCount > 0 ? "请求暂未成功，正在自动恢复，请稍候…" : "AI 正在梳理环节、绘制关系并保存结果，通常需要几十秒…"} /></p></SceneMessage>;
  if (!evidence && draft.isError) return <SceneMessage title={`${name} · AI 草图没画成`}><p className="mb-3 text-white/70"><T s={draft.error instanceof Error ? draft.error.message : "AI绘图请求未成功，请稍后重试"} /></p><button onClick={() => void draft.refetch()} className="rounded-full bg-white/15 px-4 py-1.5 hover:bg-white/25"><T s={"重试 AI 绘图"} /></button></SceneMessage>;
  if (!evidence && draft.fetchStatus === "paused") return <SceneMessage title={tr("当前离线")}><p className="text-white/70"><T s={"恢复网络后可继续绘图。"} /></p></SceneMessage>;

  const verified = !!evidence;
  const graph = evidence ? fromEvidence(evidence) : draft.data ? fromDraft(draft.data) : null;
  if (!graph || !graph.nodes.length) return <SceneMessage title={`${name} · 暂无产业链资料`} />;
  const node = pick?.kind === "node" ? graph.nodes.find(n => n.id === pick.id) : null;
  const edge = pick?.kind === "edge" ? graph.edges[pick.index] : null;
  const label = (nid: string) => graph.nodes.find(n => n.id === nid)?.label ?? nid;
  const sources = (ids: string[]) => (evidence?.sources ?? []).filter(s => ids.includes(s.id));
  const links = node ? graph.edges.map((e, i) => ({ e, i })).filter(({ e }) => e.source === node.id || e.target === node.id) : [];

  return <div className="relative h-full w-full">
    <div className="absolute inset-0"><ChainScene nodes={graph.nodes} edges={graph.edges} verified={verified} pick={pick} onPick={setPick} reducedMotion={reducedMotion} /></div>
    <Glass className="absolute left-4 top-20 z-10 w-80 max-h-[calc(100%-7rem)] overflow-y-auto">
      <p className="text-base font-semibold text-white"><T s={"{0} · 产业链"} v={[name]} /></p>
      {verified
        ? <p className="mt-1 text-xs text-[#9fb4ff]"><T s={"已核验资料图 · {0} 个环节 · {1} 条关系"} v={[graph.nodes.length, graph.edges.length]} /></p>
        : <p className="mt-1 text-xs text-[#d6c8ff]"><T s={"AI 草图（紫色线框）：暂无已核验地图，节点与连线均为待核验推断，不代表真实公司供货关系。"} /></p>}
      <p className="mt-2 text-xs text-white/60"><T s={"上游在左、下游在右，光点顺着关系方向流动。点一个环节，和它相关联的环节会亮起来；点光管看两者是什么关系。"} /></p>
      {verified && evidence && <details className="mt-2 text-[11px] text-white/50"><summary className="cursor-pointer"><T s={"资料范围"} /></summary><p className="mt-1"><T s={evidence.scope} /></p></details>}
      {!verified && draft.data && <p className="mt-2 text-[11px] text-white/45"><T s={draft.data.model} /> · <T s={new Date(draft.data.generated_at).toLocaleString("zh-CN", { timeZone: "Asia/Shanghai" })} /><T s={"（北京时间） ·"} /><T s={" "} /><T s={draft.data.cached ? "已保存草图" : "本次生成，已保存"} /></p>}
      <div className="mt-3 flex flex-wrap gap-2 text-xs">
        <Link href={`/3d/galaxy`} className="rounded-full bg-white/10 px-3 py-1 text-white/80 hover:bg-white/20"><T s={"← 回行业星系"} /></Link>
        <Link href={`/3d/sector?id=${encodeURIComponent(id)}`} className="rounded-full bg-white/10 px-3 py-1 text-white/80 hover:bg-white/20"><T s={"板块城 3D"} /></Link>
      </div>
    </Glass>

    {(node || edge) && <Glass className="absolute right-4 top-20 z-10 w-80 max-h-[calc(100%-7rem)] overflow-y-auto">
      <div className="flex items-start justify-between gap-2">
        <p className="text-base font-semibold text-white"><T s={node ? node.label : edge ? `${label(edge.source)} → ${label(edge.target)}` : ""} /></p>
        <button onClick={() => setPick(null)} aria-label={tr("关闭")} className="text-white/60 hover:text-white">✕</button>
      </div>
      {node && <>
        <p className="mt-2 whitespace-pre-line text-sm text-white/85"><MachineText text={node.detail} /></p>
        {node.stockCode && <Link href={`/stock/${node.stockCode}`} className="mt-2 inline-block rounded-full bg-white/15 px-3 py-1 text-xs text-white hover:bg-white/25"><T s={"走进 {0} 的 3D 世界 →"} v={[node.stockCode]} /></Link>}
        {links.length > 0 && <><p className="mt-3 text-xs text-white/55"><T s={"相关联的环节"} /></p>
          <ul className="mt-1 space-y-1">{links.map(({ e, i }) => <li key={i}><button onClick={() => setPick({ kind: "edge", index: i })} className="w-full rounded bg-white/5 px-2 py-1 text-left text-xs text-white/85 hover:bg-white/10">
            <T s={e.source === node.id ? `下游 → ${label(e.target)}` : `上游 ← ${label(e.source)}`} />
          </button></li>)}</ul></>}
      </>}
      {edge && <p className="mt-2 text-sm text-white/85"><MachineText text={edge.text} /></p>}
      {verified && sources((node ?? edge)!.sourceIds).length > 0 && <div className="mt-3 space-y-1"><p className="text-xs text-white/55"><T s={"依据"} /></p>
        {sources((node ?? edge)!.sourceIds).map(s => <a key={s.id} href={s.url} target="_blank" rel="noreferrer" className="block rounded bg-white/5 px-2 py-1 text-[11px] text-[#9fb4ff] hover:bg-white/10"><T s={s.publisher} /> · <MachineText text={s.title} />（<T s={s.published_on} />）</a>)}</div>}
      {!verified && <p className="mt-3 text-[11px] text-[#d6c8ff]/80"><T s={"AI 推断，待核验。"} /></p>}
    </Glass>}
  </div>;
}
