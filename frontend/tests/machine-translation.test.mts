import test from "node:test";
import assert from "node:assert/strict";
import { createMachineTranslator, type MtResponse } from "../lib/machine-translation.ts";

const tick = (ms = 50) => new Promise(r => setTimeout(r, ms));

test("同一时刻的句子合并成一次请求，结果按句缓存", async () => {
  const calls: string[][] = [];
  const mt = createMachineTranslator(async texts => { calls.push(texts); return { status: "ready", items: texts.map(text => ({ text, translation: `EN ${text}` })) } satisfies MtResponse; });
  assert.equal(mt.get("公告一").status, "pending");
  mt.get("公告二"); mt.get("公告一");
  await tick();
  assert.deepEqual(calls, [["公告一", "公告二"]]);
  assert.deepEqual(mt.get("公告二"), { status: "done", translation: "EN 公告二", note: null });
  assert.equal(calls.length, 1);
});

test("翻译不可用时记下原因，不重复狂发请求", async () => {
  let n = 0;
  const mt = createMachineTranslator(async texts => { n++; return { status: "unavailable", items: texts.map(text => ({ text, translation: null })), note: "余额不足" }; });
  mt.get("标题"); await tick();
  const entry = mt.get("标题");
  assert.equal(entry.status, "failed"); assert.equal(entry.note, "余额不足"); assert.equal(n, 1);
});

test("网络错误也退回原文状态", async () => {
  const mt = createMachineTranslator(async () => { throw new Error("offline"); });
  mt.get("标题"); await tick();
  assert.equal(mt.get("标题").status, "failed");
});

test("失败的句子到了重试时间会自动通知界面，再读一次就重发", async () => {
  let ok = false; const sent: string[][] = [];
  const mt = createMachineTranslator(async texts => { sent.push(texts); return ok
    ? { status: "ready", items: texts.map(text => ({ text, translation: `EN ${text}` })) }
    : { status: "unavailable", items: texts.map(text => ({ text, translation: null })), note: "余额不足" }; }, { retryAfterMs: 100 });
  let notified = 0;
  mt.subscribe(() => { notified++; mt.get("论点"); }); // 模拟界面重画时再读一次
  mt.get("论点"); await tick(60);
  assert.equal(mt.get("论点").status, "failed");
  ok = true; // 比如用户充值了
  await tick(300);
  assert.ok(notified >= 2, "失败后到时间会再通知一次");
  assert.deepEqual(mt.get("论点"), { status: "done", translation: "EN 论点", note: null });
  assert.equal(sent.length, 2);
});
