"use client";

import { useSyncExternalStore } from "react";
import { api } from "@/lib/api/client";
import { createMachineTranslator, type MtResponse } from "@/lib/machine-translation";
import { useOptionalLocale } from "./locale-provider";

export const CJK = /[一-鿿]/;
const translator = createMachineTranslator(texts => api.postRaw<MtResponse>("/translate", { texts, target: "en" }));
let version = 0;
translator.subscribe(() => { version++; });

/** 订阅机器翻译结果：译好一批，用到的组件就重画一次。返回查询函数。 */
export function useMachineTranslations() {
  useSyncExternalStore(translator.subscribe, () => version, () => 0);
  return translator.get;
}

/**
 * 给属性（aria-label、title）和下拉框选项用的纯文字版本：词典优先，再用机器翻译；没译好时返回原文。
 * 这些地方不能放组件，也就没有 MT 标注。
 */
export function useMachineString(): (text: string) => string {
  const { locale, t } = useOptionalLocale();
  const lookup = useMachineTranslations();
  return text => {
    if (locale !== "en" || !CJK.test(text)) return text;
    const ui = t(text);
    if (!CJK.test(ui)) return ui;
    const entry = lookup(text);
    return entry.status === "done" && entry.translation ? entry.translation : text;
  };
}

/** 机器翻译的标注：鼠标停留显示中文原文，右上角一个小小的 MT。 */
export function MtMark({ original, children }: { original: string; children: React.ReactNode }) {
  const { t } = useOptionalLocale();
  return <span title={`${t("机器翻译，以中文原文为准")}：${original}`}>{children}<sup className="ml-0.5 text-[0.65em] text-text-muted" aria-label={t("机器翻译")}>MT</sup></span>;
}

/** 还没译好（或翻译不可用）时显示中文原文，鼠标停留说明原因。 */
export function MtPending({ text, entry }: { text: string; entry: ReturnType<typeof translator.get> }) {
  const { t } = useOptionalLocale();
  const hint = entry.status === "pending" ? t("正在翻译…") : (entry.note ? t(entry.note) : t("翻译暂不可用，显示中文原文"));
  return <span title={hint}>{text}</span>;
}

/**
 * 新闻、公告、政策标题和 AI 分析正文这类动态内容：英文界面下显示机器翻译并标明；
 * 翻译未完成或不可用时显示中文原文。中文界面原样显示。原文、证据和计算都不受影响。
 */
export function MachineText({ text }: { text: string | null | undefined }) {
  const { locale, t } = useOptionalLocale();
  const lookup = useMachineTranslations();
  if (!text) return null;
  if (locale !== "en" || !CJK.test(text)) return <>{text}</>;
  const ui = t(text); // 固定提示语在界面词典里有译文，直接用，不算机器翻译
  if (ui !== text && !CJK.test(ui)) return <>{ui}</>;
  const entry = lookup(text);
  if (entry.status === "done" && entry.translation) return <MtMark original={text}>{entry.translation}</MtMark>;
  return <MtPending text={text} entry={entry} />;
}
