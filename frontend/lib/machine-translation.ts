/**
 * 动态内容机器翻译客户端（只用于显示）。
 * 同一时刻页面上要翻的句子合并成一次请求；结果按句缓存；失败时记住原因，界面显示中文原文。
 */
export type MtStatus = "pending" | "done" | "failed";
export type MtEntry = { status: MtStatus; translation: string | null; note: string | null };
export type MtResponse = {
  status: "ready" | "partial" | "unavailable";
  items: { text: string; translation: string | null }[];
  note?: string | null;
};
export type MtSender = (texts: string[]) => Promise<MtResponse>;

// 一批太大时，模型偶尔返回条数对不上，整批都算失败；小一点更稳，失败影响面也小
const BATCH = 12;
const WAIT_MS = 30;
const RETRY_AFTER_MS = 60_000;

export function createMachineTranslator(send: MtSender, { retryAfterMs = RETRY_AFTER_MS } = {}) {
  const entries = new Map<string, MtEntry & { failedAt?: number }>();
  const listeners = new Set<() => void>();
  const queue: string[] = [];
  let timer: ReturnType<typeof setTimeout> | null = null;

  const notify = () => { for (const fn of listeners) fn(); };
  // 失败后到了重试时间主动通知一次：界面重画时会重新读取，失败的句子就自动重发（不用用户刷新页面）
  let retryTimer: ReturnType<typeof setTimeout> | null = null;
  const scheduleRetry = () => {
    if (retryTimer) return;
    retryTimer = setTimeout(() => { retryTimer = null; notify(); }, retryAfterMs + 50);
    // Node 里（测试）不要因为这个计时器让进程多等一分钟
    if (typeof retryTimer === "object" && retryTimer && "unref" in retryTimer) retryTimer.unref();
  };

  async function flush() {
    timer = null;
    const texts = queue.splice(0, BATCH);
    if (queue.length) timer = setTimeout(flush, 0);
    if (!texts.length) return;
    try {
      const result = await send(texts);
      const byText = new Map(result.items.map(item => [item.text, item.translation]));
      for (const text of texts) {
        const translation = byText.get(text) ?? null;
        entries.set(text, translation === null
          ? { status: "failed", translation: null, note: result.note ?? null, failedAt: Date.now() }
          : { status: "done", translation, note: null });
      }
    } catch {
      for (const text of texts) entries.set(text, { status: "failed", translation: null, note: null, failedAt: Date.now() });
    }
    if (texts.some(text => entries.get(text)?.status === "failed")) scheduleRetry();
    notify();
  }

  return {
    /** 读取一句话的翻译状态；第一次读取（或失败超过 1 分钟后）会排队请求。 */
    get(text: string): MtEntry {
      const hit = entries.get(text);
      const retry = hit?.status === "failed" && Date.now() - (hit.failedAt ?? 0) > retryAfterMs;
      if (!hit || retry) {
        const pending: MtEntry = { status: "pending", translation: null, note: null };
        entries.set(text, pending);
        queue.push(text);
        timer ??= setTimeout(flush, WAIT_MS);
        return pending;
      }
      return hit;
    },
    subscribe(fn: () => void) { listeners.add(fn); return () => { listeners.delete(fn); }; },
  };
}
