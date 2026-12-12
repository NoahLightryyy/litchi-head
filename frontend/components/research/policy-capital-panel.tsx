"use client";
import { MachineText } from "@/components/shared/machine-text";
import { T } from "@/components/shared/t";
import { useLocale } from "@/components/shared/locale-provider";
import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { canSubmitResearch, decimal, jobStorageKey, packageId, positiveDecimal, parseJob, parseSaved, parsePackage, parsePreview, researchFetch, ResearchApiError, sampleSubjectHref, sampleSubjectLabel, VERIFIED_SAMPLE_SUBJECTS, type EvidencePackage, type Job, type Preview, type Subject } from "@/lib/policy-capital";
import { RelatedResearchPanel } from "./related-research-panel";

type Saved = { jobId?: string; key: string; budget: string };
const labels = { supported: "有证据支持", inferred: "推断待验证", insufficient: "证据不足", contradicted: "存在反证" };
const box = "rounded-lg border border-bg-tertiary p-4 space-y-3";
const button = "rounded border border-bg-tertiary px-3 py-2 text-accent-blue disabled:opacity-50";
const input = "w-full rounded border border-bg-tertiary bg-bg-primary p-2";
function ClaimList({ claims }: { claims: EvidencePackage["claims"] }) { return <ul className="space-y-3">{claims.map(c => <li key={c.id}><strong><T s={labels[c.assessment]} /></strong> · <MachineText text={c.text} /><p className="text-sm text-text-secondary"><T s={c.limitations.join("；")} /></p><p className="text-xs text-text-secondary"><T s={"引用："} /><T s={c.evidence_ids.join("、") || "无"} /></p></li>)}</ul>; }
export function PolicyCapitalPanel(props: Subject & { name: string }) {
  return <Panel key={`${props.kind}:${props.code}`} {...props} />;
}
function Panel({kind,code,name}: Subject & {name:string}) {
  const { t: tr } = useLocale();
  const [pkg,setPkg]=useState<EvidencePackage|null>(null), [loading,setLoading]=useState(true), [error,setError]=useState("");
  const [empty,setEmpty]=useState(false),[offline,setOffline]=useState(false),[revision,setRevision]=useState(0);
  const [restored,setRestored]=useState(false);
  const [budget,setBudget]=useState(""),[saved,setSaved]=useState<Saved|null>(null),[job,setJob]=useState<Job|null>(null),[busy,setBusy]=useState(false),[jobError,setJobError]=useState("");
  const [cash,setCash]=useState(""),[allocation,setAllocation]=useState(""),[price,setPrice]=useState(""),[quoteAt,setQuoteAt]=useState(""),[permission,setPermission]=useState(false),[market,setMarket]=useState<"SH"|"SZ"|"">("");
  const [preview,setPreview]=useState<Preview|null>(null),[previewBusy,setPreviewBusy]=useState(false),[previewError,setPreviewError]=useState("");
  const mutationAbort=useRef<AbortController|null>(null);
  useEffect(()=>{mutationAbort.current=new AbortController();return()=>mutationAbort.current?.abort();},[]);
  const storageKey=jobStorageKey({kind,code});
  useEffect(()=>{const sync=()=>setOffline(!navigator.onLine);sync();window.addEventListener("online",sync);window.addEventListener("offline",sync);return()=>{window.removeEventListener("online",sync);window.removeEventListener("offline",sync);};},[]);
  useEffect(()=>{
    const controller=new AbortController(); let alive=true;
    researchFetch(`/evidence/${encodeURIComponent(packageId({kind,code}))}`,{signal:controller.signal}).then(raw=>{if(alive)setPkg(parsePackage(raw,{kind,code}));}).catch(e=>{if(alive){if(e instanceof ResearchApiError && e.status===404)setEmpty(true);else setError(e instanceof Error?e.message:"证据读取失败");}}).finally(()=>{if(alive)setLoading(false);});
    const restoreTimer=setTimeout(()=>{if(!alive)return;try { const raw=localStorage.getItem(storageKey); if(raw){const s=parseSaved(raw);setSaved(s);setBudget(s.budget);} setRestored(true); } catch {setJobError("浏览器无法恢复任务记录；提交前需启用本地存储，以免重复请求。");}},0);
    return()=>{alive=false;controller.abort();clearTimeout(restoreTimer);};
  },[kind,code,storageKey,revision]);
  useEffect(()=>{
    if(!pkg||!saved?.jobId||offline)return;
    let alive=true;let timer:ReturnType<typeof setTimeout>|undefined;const controller=new AbortController();const jobId=saved.jobId;
    const poll=async()=>{try{const raw=await researchFetch(`/jobs/${encodeURIComponent(jobId)}`,{signal:controller.signal});const next=parseJob(raw,pkg);if(next.job_id!==jobId)throw new Error("任务身份不一致，已停止更新。");if(!alive)return;setJob(next);setJobError("");if(next.status==="queued"||next.status==="running")timer=setTimeout(poll,3000);}catch(e){if(alive)setJobError(e instanceof Error?e.message:"任务读取失败，请手动刷新。");}};void poll();
    return()=>{alive=false;controller.abort();if(timer)clearTimeout(timer);};
  },[pkg,saved,offline,revision]);
  async function submit(newAttempt=false){
    if(!pkg||busy||!canSubmitResearch(restored,saved,job))return;setJobError("");
    if(!positiveDecimal(budget)){setJobError("请输入大于零的研究费用上限（元）。");return;}
    const intent:Saved=!newAttempt&&saved&&!saved.jobId?saved:{key:crypto.randomUUID(),budget};
    try{localStorage.setItem(storageKey,JSON.stringify(intent));}catch{setJobError("无法保存幂等记录，已阻止付费研究提交。请启用浏览器本地存储。");return;}
    setSaved(intent);setBusy(true);
    try{const raw=await researchFetch("/jobs",{method:"POST",signal:mutationAbort.current?.signal,body:JSON.stringify({idempotency_key:intent.key,evidence_package_id:pkg.package_id,subject_kind:kind,subject_id:code,max_cost_cny:intent.budget})});const next=parseJob(raw,pkg);const record={...intent,jobId:next.job_id};localStorage.setItem(storageKey,JSON.stringify(record));setSaved(record);setJob(next);}catch(e){setJobError(`${e instanceof Error?e.message:"提交失败"}。可用同一请求标识重新确认，不会自动新建任务。`);}finally{setBusy(false);}
  }
  async function calculate(){
    if(!pkg||kind==="sector")return;
    if(!market){setPreviewError("请明确选择该证券的交易市场。");return;}setPreviewBusy(true);setPreviewError("");setPreview(null);
    const money=(value:string)=>value.trim()?value.trim():null;
    if([cash,allocation,price].some(v=>v&&!decimal(v))){setPreviewError("金额请填写非负十进制数。");setPreviewBusy(false);return;}
    try{const raw=await researchFetch("/execution-preview",{method:"POST",signal:mutationAbort.current?.signal,body:JSON.stringify({evidence_package_id:pkg.package_id,instrument_kind:kind,symbol:code,market,side:"buy",order_type:"limit",cash_available_cny:money(cash),user_budget_cny:money(allocation),limit_price_cny:money(price),quote_at:quoteAt?new Date(quoteAt).toISOString():null,permission_confirmed:permission?true:null,rules:null,fees:null})});setPreview(parsePreview(raw,pkg.package_id));}catch(e){setPreviewError(e instanceof Error?e.message:"试算失败");}finally{setPreviewBusy(false);}
  }
  const active=job?.status==="queued"||job?.status==="running";
  return <section aria-label={tr("政策与相关资料")} className="rounded-xl border border-bg-tertiary bg-bg-secondary p-5 space-y-4">
    <header><h2 className="font-semibold"><T s={"政策与相关资料"} /></h2></header>
    <RelatedResearchPanel kind={kind} code={code} name={name} />
    <details className="border-t border-bg-tertiary pt-4">
      <summary className="cursor-pointer text-sm font-medium"><T s={"已核验证据与 AI 深入研究"} /><T s={active ? " · 任务进行中" : ""} /></summary>
      <div className="mt-4 space-y-4">
    {offline&&<p role="alert"><T s={"当前离线。已暂停任务刷新；恢复网络后继续读取原任务，不会自动重新研究。"} /></p>}
    {loading&&<p role="status"><T s={"正在核验政策与标的证据…"} /></p>}
    {error&&<p role="alert"><T s={error} /></p>}
    {empty&&<div className="space-y-2 text-sm">
      <p><T s={"这个标的没有人工核验的证据包，所以这里的证据核验、AI 深入研究和本金预览不可用。这不是加载失败，重试不会改变结果；上方相关资料仍可正常浏览。"} /></p>
      <p><T s={"此功能目前只覆盖 {0} 个示例标的："} v={[VERIFIED_SAMPLE_SUBJECTS.length]} />{VERIFIED_SAMPLE_SUBJECTS.map((s,i)=><span key={s.code}><T s={i>0&&"、"} /><Link className="text-accent-blue underline" href={sampleSubjectHref(s)}><T s={sampleSubjectLabel(s)} /></Link></span>)}。</p>
    </div>}
    {error&&<button className={button} onClick={()=>{setError("");setEmpty(false);setLoading(true);setRevision(v=>v+1);}}><T s={"重新读取证据"} /></button>}
    {pkg&&<><article className={box}><h3 className="font-semibold"><T s={"央视报道与政策原文 ·"} /><T s={" "} /><T s={pkg.status==="partial"?"证据仍有缺口":"声明范围已核验"} /></h3><ClaimList claims={pkg.claims}/>
      {pkg.gaps.length>0&&<div><h4><T s={"待补证据"} /></h4><ul className="list-disc pl-5">{pkg.gaps.map((g,i)=><li key={i}><T s={g} /></li>)}</ul></div>}
      <details><summary className="cursor-pointer"><T s={"查看原始来源、定位与日期（{0}）"} v={[pkg.evidence.length]} /></summary><ul className="mt-3 space-y-4">{pkg.evidence.map(e=><li key={e.id}><a className="text-accent-blue underline" href={e.url} target="_blank" rel="noopener noreferrer"><MachineText text={e.title} /></a><p className="text-sm"><T s={"{0} · {1} · 发布 {2}"} v={[e.id, e.publisher, e.published_date]} /></p><p className="text-sm"><T s={"成文"} /><T s={" "} /><T s={e.authored_date||"未载明"} /><T s={" "} /><T s={"· 生效"} /><T s={" "} /><T s={e.effective_date||"未核实"} /><T s={" "} /><T s={"· 检索 {0}"} v={[e.retrieved_at]} /></p><p className="text-sm"><T s={"定位：{0}"} v={[e.locator]} /></p><p><MachineText text={e.summary} /></p></li>)}</ul></details>
      {pkg.holdings.map((h,i)=><details key={i}><summary className="cursor-pointer"><T s={"ETF {0} 历史持仓 · 截至 {1}"} v={[h.etf_symbol, h.as_of]} /></summary><p><T s={"披露 {0} ·"} v={[h.published_date]} /><T s={" "} /><T s={h.coverage==="top_ten"?"前十大持仓":h.coverage==="full_disclosure"?"完整披露":"部分持仓"} /><T s={"。历史数据不能代表当前持仓；未披露部分不能视为零。"} /></p><ul>{h.holdings.map(x=><li key={x.symbol}><T s={"{0} · 净值占比 {1}%"} v={[x.symbol, x.nav_weight_pct]} /></li>)}</ul></details>)}
    </article>
    <article className={box}><h3 className="font-semibold"><T s={"AI政策研究"} /></h3><p className="text-sm"><T s={"以本页证据包研究传导条件、反证与缺口。费用为估算；不会自动发起付费任务。"} /></p><label className="block"><T s={"本次研究费用上限（元）"} /><input className={input} inputMode="decimal" value={budget} onChange={e=>setBudget(e.target.value)} disabled={active||busy||!!saved&&!saved.jobId}/></label>
      {canSubmitResearch(restored,saved,job)&&!active&&(!job||job.status!=="failed")&&<button className={button} disabled={busy||offline} onClick={()=>void submit(job?.status==="succeeded")}><T s={busy?"正在提交…":saved&&!saved.jobId?"用原请求确认提交结果":job?.status==="succeeded"?"重新研究（新的费用预算）":"开始研究"} /></button>}
      {!restored&&<p role="status"><T s={"正在恢复本地任务记录…"} /></p>}
      {restored&&saved?.jobId&&!job&&<p role="status"><T s={"正在核验原任务状态，核验完成前不创建新任务。读取失败时请刷新原任务。"} /></p>}
      {job&&<p role="status"><T s={"任务状态："} /><T s={{queued:"排队中",running:"研究中，可离开页面后回来查看",succeeded:"已完成",failed:"失败"}[job.status]} /></p>}
      {job?.error&&<><p role="alert"><T s={job.error.message} /></p><button className={button} disabled={busy||offline||!job.error.retryable&&budget===saved?.budget} onClick={()=>void submit(true)}><T s={job.error.retryable?"手动重新研究（新任务）":"调整预算后重新研究"} /></button></>}
      {jobError&&<p role="alert"><T s={jobError} /></p>}{saved?.jobId&&<button className={button} onClick={()=>setRevision(v=>v+1)}><T s={"刷新原任务"} /></button>}
      {job?.result&&<div className="space-y-3"><ClaimList claims={job.result.claims}/>{([['成立条件',job.result.conditions],['反向证据与风险',job.result.counterarguments],['未解决缺口',job.result.gaps]] as const).map(([title,items])=><div key={title}><h4><T s={title} /></h4><ul className="list-disc pl-5">{items.map((x,i)=><li key={i}><T s={x} /></li>)}</ul></div>)}<p className="text-xs"><T s={"模型 {0} · 提示版本 {1} · {2} · 估算费用 ¥{3}"} v={[job.result.model, job.result.prompt_version, job.result.generated_at, job.result.estimated_cost_cny]} /></p></div>}
    </article></>}
      </div>
    </details>
    <details className="border-t border-bg-tertiary pt-4">
      <summary className="cursor-pointer text-sm font-medium"><T s={"本金执行约束 · 单笔限价买入"} /></summary>
    <article className="mt-4 space-y-3">{kind==="sector"?<p><T s={"板块不能直接交易。请选择相关股票或ETF，再核验账户权限、实际费用与交易规则。"} /></p>:<><p className="text-sm"><T s={"仅检查单笔资金是否足够，不代表适合持有。本页尚未接入已验证的客户费率与交易规则，缺项时只展示阻断原因，不生成可买数量。"} /></p>
      <div className="grid gap-3 sm:grid-cols-2">{([["可用现金（元）",cash,setCash],["本单预算（元）",allocation,setAllocation],["限价（元）",price,setPrice]] as const).map(([label,value,setter])=><label key={label}><T s={label} /><input className={input} disabled={previewBusy} inputMode="decimal" value={value} onChange={e=>{setter(e.target.value);setPreview(null);}}/></label>)}<label><T s={"实际报价时间（本机时区）"} /><input className={input} disabled={previewBusy} type="datetime-local" value={quoteAt} onChange={e=>{setQuoteAt(e.target.value);setPreview(null);}}/></label><label><T s={"交易市场"} /><select disabled={previewBusy} className={input} value={market} onChange={e=>{setMarket(e.target.value as "SH"|"SZ"|"");setPreview(null);}}><option value="">{tr("请选择市场")}</option><option value="SH">{tr("上海")}</option><option value="SZ">{tr("深圳")}</option></select></label></div>
      <label className="block"><input disabled={previewBusy} type="checkbox" checked={permission} onChange={e=>{setPermission(e.target.checked);setPreview(null);}}/><T s={" "} /><T s={"我声明已开通该品种交易权限（仍需服务端核验）"} /></label><button className={button} disabled={!pkg||previewBusy||offline} onClick={()=>void calculate()}><T s={previewBusy?"正在核验…":"核验资金与缺项"} /></button>{!pkg&&<p><T s={"需先取得当前标的证据包。"} /></p>}{previewError&&<p role="alert"><T s={previewError} /></p>}{preview&&<div role="status">{preview.status==="blocked"?<><strong><T s={"暂不能给出可买数量"} /></strong><ul className="list-disc pl-5">{preview.gaps.map((g,i)=><li key={i}><T s={g} /></li>)}</ul></>:<p><T s={"单笔预算计算：{0} 股／份 · 含费金额 ¥{1} · 现金余额 ¥{2}。仅为预算可负担性核验。"} v={[preview.quantity, preview.estimated_cost, preview.remaining_cash]} /></p>}</div>}</>}</article>
    </details>
  </section>;
}
