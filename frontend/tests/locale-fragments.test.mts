import test from "node:test";
import assert from "node:assert/strict";
import { translate } from "../lib/locale.ts";

test("金额按数值换算成英文单位", () => {
  assert.equal(translate("en", "76.3亿"), "7.63B");
  assert.equal(translate("en", "496.8万"), "4.97M");
  assert.equal(translate("en", "-5.07亿元"), "-507M CNY");
  assert.equal(translate("zh-CN", "76.3亿"), "76.3亿");
});

test("英文句子里的括注和次数换成英文；中文新闻标题不被改成中英混杂", () => {
  assert.equal(translate("en", "-3.99%（3 次）"), "-3.99% (×3)");
  assert.equal(translate("en", "2026/12/11 15:01:38（北京时间）"), "2026/12/11 15:01:38 (Beijing time)");
  const title = "贵州茅台王莉：国际化业务发展承受较大压力";
  assert.equal(translate("en", title), title);
  assert.equal(translate("en", "贵州茅台"), "贵州茅台");
});

test("一句话里只要还有中文就整句保留，不换算金额", () => {
  const title = "贵州茅台中期分红超320亿元创三年新高";
  assert.equal(translate("en", title), title);
});

test("用分号拼接的提示逐句翻译，变量里的提示也翻", () => {
  assert.equal(translate("en", "暂无数据；重试"), "No data; Retry");
  assert.equal(translate("en", "暂无数据 | 重试"), "No data | Retry");
});

test("用「·」拼起来的标签逐段翻译", () => {
  assert.equal(translate("en", "看空 · 18"), "Bearish · 18");
  assert.equal(translate("en", "沃伦·巴菲特"), "Warren Buffett"); // 人名中间的「·」没有空格，不拆
});
