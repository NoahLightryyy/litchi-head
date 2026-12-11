"use client";
import { useEffect, useState } from "react";
import {
  addSubscriber, changeSubscriber, deleteSubscriber, previewUrl, readSubscribers, resendConfirmation,
  shortTime, statusLabel, validateDraft, type Subscriber, type SubscriberList,
} from "@/lib/subscribers";

const errorText = (e: unknown) => (e instanceof Error ? e.message : "操作失败，请稍后重试");
const badge: Record<Subscriber["status"], string> = {
  pending: "bg-accent-gold/15 text-accent-gold",
  active: "bg-accent-green/15 text-accent-green",
  stopped: "bg-bg-tertiary text-text-muted",
};

export function SubscriberPanel() {
  const [list, setList] = useState<SubscriberList | null>(null);
  const [loadError, setLoadError] = useState("");
  const [loading, setLoading] = useState(true);
  const [email, setEmail] = useState("");
  const [name, setName] = useState("");
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [isError, setIsError] = useState(false);

  const [reloadKey, setReloadKey] = useState(0);
  const load = () => { setLoading(true); setReloadKey(k => k + 1); };
  useEffect(() => {
    let alive = true;
    readSubscribers()
      .then(next => { if (alive) { setList(next); setLoadError(""); } })
      .catch(e => { if (alive) setLoadError(errorText(e)); })
      .finally(() => { if (alive) setLoading(false); });
    return () => { alive = false; };
  }, [reloadKey]);

  async function act(run: () => Promise<string>) {
    setBusy(true); setMessage("");
    try { setMessage(await run()); setIsError(false); }
    catch (e) { setMessage(errorText(e)); setIsError(true); }
    finally { setBusy(false); load(); }
  }

  function add(event: React.FormEvent) {
    event.preventDefault();
    const problem = validateDraft(email, name);
    if (problem) { setMessage(problem); setIsError(true); return; }
    void act(async () => {
      const r = await addSubscriber(email, name);
      setEmail(""); setName("");
      return `已添加 ${r.subscriber.email}。${r.email_status}`;
    });
  }

  const subs = list?.data ?? [];
  return <section className="rounded-lg border border-bg-tertiary bg-bg-secondary p-5 space-y-3" aria-labelledby="subscriber-title">
    <h2 id="subscriber-title" className="font-semibold">每日优选邮件订阅</h2>
    <p className="text-sm text-text-muted">把试用者的邮箱加进来，他们会先收到一封确认邮件，确认后每个工作日傍晚收到全市场漏斗筛出的研究候选。邮件写明「不是买入清单，不构成投资建议」，底部带退订方式；你自己的证伪笔记不会发给他们。每人单独一封，彼此看不到对方的邮箱。</p>

    {loading && !list && <p role="status" className="text-sm text-text-muted">正在读取订阅名单…</p>}
    {loadError && <div role="alert" className="rounded border border-accent-red/40 p-3 text-sm text-accent-red">
      订阅名单读取失败：{loadError}
      <button className="ml-3 underline" onClick={load}>重试</button>
    </div>}

    {list && <>
      {!list.mail_ready && <p role="alert" className="rounded border border-accent-gold/40 p-3 text-sm">
        还没配置发信邮箱，确认邮件和每日优选都发不出去。请在 .env 里填写 LITCHI_SMTP_HOST、LITCHI_SMTP_USER，并用 <code>python scripts/store-api-keys.py --set LITCHI_SMTP_PASSWORD</code> 保存邮箱授权码，然后重启。
      </p>}
      {!list.schedule_enabled && <p role="alert" className="rounded border border-accent-gold/40 p-3 text-sm">
        每日定时还没开启，到点不会自动发送。请在 .env 里设置 LITCHI_DAILY_DIGEST=1 后重启；发送时间是每个工作日 {list.schedule_time}（上海时间）。
      </p>}
      {list.schedule_enabled && <p className="text-sm text-text-muted">每个工作日 {list.schedule_time}（上海时间）发送；当天筛选没有成功完成时不发，不会把旧结果当成新的发出去。</p>}
      <p className="text-sm text-text-muted">{list.links_enabled
        ? "邮件里带确认和退订链接，对方点了就生效。"
        : "邮件里没有链接（对方访问不到这台电脑），会请对方回复邮件「确认」或「退订」。收到回复后，请在下面点「对方已回复确认」或「停用」。"}</p>

      <form onSubmit={add} className="flex flex-wrap items-end gap-2">
        <label className="text-sm">邮箱<input type="email" required value={email} onChange={e => setEmail(e.target.value)} placeholder="例如 mum@qq.com" className="mt-1 block w-60 rounded border border-bg-tertiary bg-bg-primary px-2 py-1" /></label>
        <label className="text-sm">称呼（可选）<input value={name} maxLength={20} onChange={e => setName(e.target.value)} placeholder="例如 妈妈" className="mt-1 block w-32 rounded border border-bg-tertiary bg-bg-primary px-2 py-1" /></label>
        <button disabled={busy || subs.filter(s => s.status !== "stopped").length >= list.max_subscribers} className="rounded bg-accent-blue px-4 py-1.5 text-white disabled:opacity-40">添加并发确认邮件</button>
        <a href={previewUrl()} target="_blank" rel="noreferrer" className="text-sm text-accent-blue underline">预览订阅者收到的邮件</a>
      </form>
      {message && <p role={isError ? "alert" : "status"} className={`text-sm ${isError ? "text-accent-red" : ""}`}>{message}</p>}

      {subs.length === 0
        ? <p className="text-sm text-text-muted">名单还是空的。添加第一位试用者后，这里会显示确认和发送情况。</p>
        : <table className="w-full text-sm"><thead><tr className="text-left text-text-muted">
            <th className="py-1">邮箱</th><th>状态</th><th>最近发送</th><th className="text-right">操作</th></tr></thead>
          <tbody>{subs.map(s => <tr key={s.id} className="border-t border-bg-tertiary align-top">
            <td className="py-2">{s.email}{s.name && <span className="block text-text-muted">{s.name}</span>}</td>
            <td className="py-2"><span className={`rounded px-2 py-0.5 ${badge[s.status]}`}>{statusLabel(s)}</span></td>
            <td className="py-2">{shortTime(s.last_sent_at)}{s.last_result && <span className="block text-text-muted">{s.last_result}</span>}</td>
            <td className="space-x-2 py-2 text-right whitespace-nowrap">
              {s.status === "pending" && <>
                <button disabled={busy} className="text-accent-blue disabled:opacity-40" onClick={() => void act(async () => (await resendConfirmation(s.id)).email_status)}>重发确认邮件</button>
                <button disabled={busy} className="text-accent-blue disabled:opacity-40" onClick={() => {
                  if (window.confirm(`确认 ${s.email} 已回复同意接收？确认后每天都会给 TA 发邮件。`)) void act(async () => { await changeSubscriber(s.id, "confirm"); return `${s.email} 已标记为已订阅`; });
                }}>对方已回复确认</button>
              </>}
              {s.status === "active" && <button disabled={busy} className="text-accent-blue disabled:opacity-40" onClick={() => void act(async () => { await changeSubscriber(s.id, "stop"); return `已停用 ${s.email}，不会再给 TA 发送`; })}>停用</button>}
              <button disabled={busy} className="text-accent-red disabled:opacity-40" onClick={() => {
                if (window.confirm(`从名单里删除 ${s.email}？发送记录也会一起删掉。`)) void act(async () => { await deleteSubscriber(s.id); return `已删除 ${s.email}`; });
              }}>删除</button>
            </td></tr>)}</tbody></table>}
    </>}
  </section>;
}
