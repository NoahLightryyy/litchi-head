"use client";

import { useSyncExternalStore } from "react";
import { api } from "@/lib/api/client";
import { createMachineTranslator, type MtResponse } from "@/lib/machine-translation";
import { useOptionalLocale } from "./locale-provider";

const CJK = /[一-鿿]/;
const translator = createMachineTranslator(texts => api.postRaw<MtResponse>("/translate", { texts, target: "en" }));
let version = 0;
translator.subscribe(() => { version++; });

/**
 * 新闻、公告、政策标题和 AI 分析正文这类动态内容：英文界面下显示机器翻译并标明；
 * 翻译未完成或不可用时显示中文原文。中文界面原样显示。原文、证据和计算都不受影响。
 */
export function MachineText({ text }: { text: string | null | undefined }) {
  const { locale, t } = useOptionalLocale();
  useSyncExternalStore(translator.subscribe, () => version, () => 0);
  if (!text) return null;
  if (locale !== "en" || !CJK.test(text)) return <>{text}</>;
  const ui = t(text); // 固定提示语在界面词典里有译文，直接用，不算机器翻译
  if (ui !== text) return <>{ui}</>;
  const entry = translator.get(text);
  if (entry.status === "done" && entry.translation) {
    return <span title={`${t("机器翻译，以中文原文为准")}：${text}`}>{entry.translation}<sup className="ml-0.5 text-[0.65em] text-text-muted" aria-label={t("机器翻译")}>MT</sup></span>;
  }
  const hint = entry.status === "pending" ? t("正在翻译…") : (entry.note ? t(entry.note) : t("翻译暂不可用，显示中文原文"));
  return <span title={hint}>{text}</span>;
}
