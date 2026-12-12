"use client";

import { useOptionalLocale } from "./locale-provider";

/**
 * 界面文字：s 是中文原文（也是词典的键），v 依次填入 {0}、{1}…。只输出文字，不包额外元素。
 * s 也可以是运行时的字符串变量；空值、false 不显示（与 React 直接渲染时一致）。
 */
export function T({ s, v }: { s: string | null | undefined | false; v?: readonly unknown[] }) {
  const { t } = useOptionalLocale();
  if (s === null || s === undefined || s === false) return null;
  return <>{t(s, v)}</>;
}
