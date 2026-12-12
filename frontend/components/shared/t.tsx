"use client";

import { translate } from "@/lib/locale";
import { useOptionalLocale } from "./locale-provider";
import { CJK, MtMark, MtPending, useMachineTranslations } from "./machine-text";

/**
 * 界面文字：s 是中文原文（也是词典的键），v 依次填入 {0}、{1}…。
 * s 也可以是运行时的字符串变量；空值、false 不显示（与 React 直接渲染时一致）。
 *
 * 英文界面下先查界面词典；词典没有、译完仍带中文的（多半是数据：股票名、新闻、AI 正文），
 * 交给机器翻译并标 MT。填进句子里的中文数据（比如「{0} 的战绩」里的股票名）也逐个机器翻译。
 */
export function T({ s, v }: { s: string | null | undefined | false; v?: readonly unknown[] }) {
  const { locale, t } = useOptionalLocale();
  const lookup = useMachineTranslations();
  if (s === null || s === undefined || s === false) return null;
  const out = t(s, v);
  if (locale !== "en" || !CJK.test(out)) return <>{out}</>;
  const template = t(s);
  if (CJK.test(template) || !v?.length) {
    // 句子本身词典里没有：整句（填好数据后的中文）交给机器翻译
    const zh = translate("zh-CN", s, v);
    const entry = lookup(zh);
    if (entry.status === "done" && entry.translation) return <MtMark original={zh}>{entry.translation}</MtMark>;
    return <MtPending text={out} entry={entry} />;
  }
  // 句子有译文，只是填进去的数据是中文：逐个翻数据
  const parts = v.map(value => {
    const shown = value === undefined || value === null ? "" : String(value);
    const ui = t(shown);
    if (!CJK.test(ui)) return { text: ui, machine: false };
    const entry = lookup(shown);
    return entry.status === "done" && entry.translation ? { text: entry.translation, machine: true } : { text: ui, machine: false };
  });
  const filled = parts.map(p => p.text);
  const machine = parts.some(p => p.machine);
  const text = t(s, filled);
  return machine ? <MtMark original={translate("zh-CN", s, v)}>{text}</MtMark> : <>{text}</>;
}
