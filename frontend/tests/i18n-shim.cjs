/* eslint-disable @typescript-eslint/no-require-imports -- CommonJS 预加载脚本只能用 require */
// 测试预加载：组件测试用 createRequire 逐个编译 .tsx，解析不了 "@/" 别名。
// 这里把两个界面翻译模块替换成等价的轻量实现（按中文显示），其余模块照常加载。
const Module = require("node:module");
const path = require("node:path");
const { translate } = require(path.join(__dirname, "..", "lib", "locale.ts"));
const { Fragment, createElement } = require("react");
const t = (text, vars) => translate("zh-CN", text, vars);
const shims = {
  "@/components/shared/t": { T: ({ s, v }) => (s === null || s === undefined || s === false ? null : createElement(Fragment, null, t(s, v))) },
  "@/components/shared/machine-text": { MachineText: ({ text }) => (text ? createElement(Fragment, null, text) : null), useMachineString: () => text => text },
  "@/components/shared/locale-provider": {
    useLocale: () => ({ locale: "zh-CN", t, setLocale() {}, saved: true }),
    useOptionalLocale: () => ({ locale: "zh-CN", t }),
    LocaleProvider: ({ children }) => children,
    LanguageSelect: () => null,
  },
};
const load = Module._load;
Module._load = function (request, parent, isMain) {
  return Object.hasOwn(shims, request) ? shims[request] : load.call(this, request, parent, isMain);
};
