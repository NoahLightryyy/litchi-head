// 统计前端中文出现位置：JSX 文字、JSX 属性、普通字符串、模板字符串（不含注释）
import ts from "typescript";
import fs from "node:fs";
import path from "node:path";
const root = process.argv[2];
const CJK = /[一-鿿]/;
const files = [];
(function walk(d) { for (const e of fs.readdirSync(d, { withFileTypes: true })) {
  const p = path.join(d, e.name);
  if (e.isDirectory()) { if (!["node_modules", ".next", "tests"].includes(e.name)) walk(p); }
  else if (/\.(tsx?|mts)$/.test(e.name) && !e.name.endsWith(".d.ts")) files.push(p);
} })(root);
const kinds = { jsxText: 0, jsxAttr: 0, string: 0, template: 0 };
const perFile = {};
for (const f of files) {
  const src = ts.createSourceFile(f, fs.readFileSync(f, "utf8"), ts.ScriptTarget.Latest, true, f.endsWith("x") ? ts.ScriptKind.TSX : ts.ScriptKind.TS);
  let n = 0;
  (function visit(node) {
    let k = null;
    if (ts.isJsxText(node) && CJK.test(node.text)) k = "jsxText";
    else if (ts.isStringLiteral(node) && CJK.test(node.text)) k = ts.isJsxAttribute(node.parent) ? "jsxAttr" : "string";
    else if ((ts.isNoSubstitutionTemplateLiteral(node) || ts.isTemplateHead(node) || ts.isTemplateMiddle(node) || ts.isTemplateTail(node)) && CJK.test(node.text)) k = "template";
    if (k) { kinds[k]++; n++; }
    ts.forEachChild(node, visit);
  })(src);
  if (n) perFile[path.relative(root, f)] = n;
}
console.log(JSON.stringify({ files: files.length, withChinese: Object.keys(perFile).length, kinds }, null, 1));
const top = Object.entries(perFile).sort((a, b) => b[1] - a[1]).slice(0, 15);
for (const [f, c] of top) console.log(String(c).padStart(5), f);
