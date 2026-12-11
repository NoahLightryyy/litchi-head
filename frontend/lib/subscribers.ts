/* 每日优选邮件订阅：后端契约的前端读取与校验 */
import { api } from "./api/client.ts";

export type SubscriberStatus = "pending" | "active" | "stopped";
export type Subscriber = {
  id: number; email: string; name: string; status: SubscriberStatus;
  stop_reason: "owner" | "unsubscribed" | null; created_at: string;
  confirm_sent_at: string | null; confirmed_at: string | null; stopped_at: string | null;
  last_sent_at: string | null; last_result: string | null;
};
export type SubscriberList = {
  data: Subscriber[]; mail_ready: boolean; links_enabled: boolean;
  schedule_enabled: boolean; schedule_time: string; max_subscribers: number;
};
export type ActionResult = { subscriber: Subscriber; email_status: string };

export const EMAIL_PATTERN = /^[^@\s]{1,64}@[^@\s]+\.[A-Za-z]{2,24}$/;

const isText = (v: unknown) => typeof v === "string";
const isTextOrNull = (v: unknown) => v === null || typeof v === "string";

export function isSubscriber(v: unknown): v is Subscriber {
  if (!v || typeof v !== "object") return false;
  const s = v as Record<string, unknown>;
  return Number.isInteger(s.id) && isText(s.email) && EMAIL_PATTERN.test(s.email as string)
    && isText(s.name) && ["pending", "active", "stopped"].includes(s.status as string)
    && (s.stop_reason === null || s.stop_reason === "owner" || s.stop_reason === "unsubscribed")
    && (s.status === "stopped") === (s.stop_reason !== null)
    && isText(s.created_at) && isTextOrNull(s.confirm_sent_at) && isTextOrNull(s.confirmed_at)
    && isTextOrNull(s.stopped_at) && isTextOrNull(s.last_sent_at) && isTextOrNull(s.last_result);
}

export function isSubscriberList(v: unknown): v is SubscriberList {
  if (!v || typeof v !== "object") return false;
  const l = v as Record<string, unknown>;
  return Array.isArray(l.data) && l.data.every(isSubscriber)
    && typeof l.mail_ready === "boolean" && typeof l.links_enabled === "boolean"
    && typeof l.schedule_enabled === "boolean" && isText(l.schedule_time)
    && Number.isInteger(l.max_subscribers);
}

export function statusLabel(s: Subscriber): string {
  if (s.status === "pending") return s.confirm_sent_at ? "待确认" : "待确认（确认邮件未发出）";
  if (s.status === "active") return "已订阅";
  return s.stop_reason === "unsubscribed" ? "对方已退订" : "已停用";
}

/** 校验填写内容；返回错误文案，合格时返回 null。 */
export function validateDraft(email: string, name: string): string | null {
  if (!EMAIL_PATTERN.test(email.trim())) return "邮箱格式不对，请检查后再添加";
  if (name.trim().length > 20) return "称呼最多 20 个字";
  return null;
}

export function shortTime(iso: string | null): string {
  if (!iso) return "—";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "—";
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

export async function readSubscribers(): Promise<SubscriberList> {
  const raw = await api.getRaw<unknown>("/subscribers");
  if (!isSubscriberList(raw)) throw new Error("订阅名单数据不完整，请刷新");
  return raw;
}

export async function addSubscriber(email: string, name: string): Promise<ActionResult> {
  const raw = await api.postRaw<ActionResult>("/subscribers", { email: email.trim(), name: name.trim() });
  if (!raw || !isSubscriber(raw.subscriber) || !isText(raw.email_status)) throw new Error("添加结果不完整，请刷新名单核对");
  return raw;
}

export async function resendConfirmation(id: number): Promise<ActionResult> {
  const raw = await api.postRaw<ActionResult>(`/subscribers/${id}/resend-confirmation`, {});
  if (!raw || !isSubscriber(raw.subscriber) || !isText(raw.email_status)) throw new Error("重发结果不完整，请刷新名单核对");
  return raw;
}

export async function changeSubscriber(id: number, action: "confirm" | "stop"): Promise<Subscriber> {
  const raw = await api.postRaw<unknown>(`/subscribers/${id}/${action}`, {});
  if (!isSubscriber(raw)) throw new Error("操作结果不完整，请刷新名单核对");
  return raw;
}

export async function deleteSubscriber(id: number): Promise<void> {
  const base = process.env.NEXT_PUBLIC_API_URL || "http://localhost:8000/api";
  let res: Response;
  try { res = await fetch(`${base}/subscribers/${id}`, { method: "DELETE" }); }
  catch { throw new Error("网络请求失败，请检查后端服务是否运行"); }
  if (res.status !== 204 && res.status !== 404) throw new Error(`删除失败（HTTP ${res.status}），请刷新名单核对`);
}

export function previewUrl(): string {
  const base = process.env.NEXT_PUBLIC_API_URL || "http://localhost:8000/api";
  return `${base}/subscribers/preview/html`;
}
