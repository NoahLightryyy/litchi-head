import test from "node:test";
import assert from "node:assert/strict";
import { api } from "../lib/api/client.ts";
import * as subs from "../lib/subscribers.ts";

const sub = {
  id: 1, email: "mum@qq.com", name: "妈妈", status: "pending", stop_reason: null,
  created_at: "2026-12-11T10:00:00+08:00", confirm_sent_at: "2026-12-11T10:00:01+08:00",
  confirmed_at: null, stopped_at: null, last_sent_at: null, last_result: null,
};
const list = { data: [sub], mail_ready: true, links_enabled: false, schedule_enabled: true, schedule_time: "18:00", max_subscribers: 50 };

test("名单校验：状态与停用原因必须一致，邮箱必须合法", () => {
  assert.equal(subs.isSubscriberList(list), true);
  assert.equal(subs.isSubscriber({ ...sub, status: "stopped" }), false); // 停用却没有原因
  assert.equal(subs.isSubscriber({ ...sub, stop_reason: "owner" }), false); // 有原因却没停用
  assert.equal(subs.isSubscriber({ ...sub, status: "stopped", stop_reason: "unsubscribed" }), true);
  assert.equal(subs.isSubscriber({ ...sub, email: "not-an-email" }), false);
  assert.equal(subs.isSubscriber({ ...sub, status: "maybe" }), false);
  assert.equal(subs.isSubscriberList({ ...list, mail_ready: "yes" }), false);
  assert.equal(subs.isSubscriberList({ ...list, data: [{ ...sub, token: undefined, id: "1" }] }), false);
});

test("状态文案区分待确认、确认邮件未发出、已订阅、退订与停用", () => {
  assert.equal(subs.statusLabel(sub as subs.Subscriber), "待确认");
  assert.equal(subs.statusLabel({ ...sub, confirm_sent_at: null } as subs.Subscriber), "待确认（确认邮件未发出）");
  assert.equal(subs.statusLabel({ ...sub, status: "active" } as subs.Subscriber), "已订阅");
  assert.equal(subs.statusLabel({ ...sub, status: "stopped", stop_reason: "unsubscribed" } as subs.Subscriber), "对方已退订");
  assert.equal(subs.statusLabel({ ...sub, status: "stopped", stop_reason: "owner" } as subs.Subscriber), "已停用");
});

test("填写校验在发请求前拦下错误邮箱和过长称呼", () => {
  assert.equal(subs.validateDraft(" mum@qq.com ", "妈妈"), null);
  assert.match(subs.validateDraft("mum@qq", "") ?? "", /邮箱格式不对/);
  assert.match(subs.validateDraft("a b@qq.com", "") ?? "", /邮箱格式不对/);
  assert.match(subs.validateDraft("mum@qq.com", "一".repeat(21)) ?? "", /最多 20 个字/);
});

test("时间显示：缺失或无效显示破折号", () => {
  assert.equal(subs.shortTime(null), "—");
  assert.equal(subs.shortTime("garbage"), "—");
  assert.match(subs.shortTime("2026-12-11T18:05:00+08:00"), /^\d{2}-\d{2} \d{2}:\d{2}$/);
});

test("读取名单：不完整的数据被拒绝，不会显示半截名单", async () => {
  const old = api.getRaw;
  try {
    api.getRaw = async () => list as never;
    assert.equal((await subs.readSubscribers()).data[0].email, "mum@qq.com");
    api.getRaw = async () => ({ ...list, data: [{ ...sub, status: "stopped" }] }) as never;
    await assert.rejects(subs.readSubscribers(), /不完整/);
  } finally { api.getRaw = old; }
});

test("添加：去掉首尾空格后提交，结果不完整时报错", async () => {
  const old = api.postRaw;
  try {
    let sent: unknown;
    api.postRaw = (async (_p: string, body: unknown) => { sent = body; return { subscriber: sub, email_status: "确认邮件已发送，等对方确认" }; }) as never;
    const r = await subs.addSubscriber("  mum@qq.com ", " 妈妈 ");
    assert.deepEqual(sent, { email: "mum@qq.com", name: "妈妈" });
    assert.equal(r.email_status, "确认邮件已发送，等对方确认");
    api.postRaw = (async () => ({ subscriber: sub })) as never;
    await assert.rejects(subs.addSubscriber("mum@qq.com", ""), /不完整/);
  } finally { api.postRaw = old; }
});
