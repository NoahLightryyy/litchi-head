// 导出前端全部中文界面文字（字符串、JSX 文字、模板字符串→{0} 句式），写入 scripts/i18n/strings.json。
//   node scripts/i18n/extract.mjs
import ts from "typescript";
import fs from "node:fs";
import path from "node:path";

const CJK = /[一-鿿]/;
const SKIP = new Set(["lib/messages/en.ts", "lib/locale.ts"]);
const out = new Set();
function walk(d) {
  for (const e of fs.readdirSync(d, { withFileTypes: true })) {
    const p = path.join(d, e.name);
    if (e.isDirectory()) { if (!["node_modules", ".next"].includes(e.name)) walk(p); }
    else if (/\.(tsx?|mts)$/.test(e.name) && !e.name.endsWith(".d.ts") && !SKIP.has(p)) scan(p);
  }
}
const EDGE = /^[\s·•\-–—:：、|]+|[\s·•:：、|]+$/g; // 与 lib/locale.ts 一致：词典键不含前后分隔符
function add(s) {
  const core = s.replace(EDGE, "");
  if (CJK.test(core) && core.length <= 400) out.add(core);
}
function scan(file) {
  const src = ts.createSourceFile(file, fs.readFileSync(file, "utf8"), ts.ScriptTarget.Latest, true, file.endsWith("x") ? ts.ScriptKind.TSX : ts.ScriptKind.TS);
  (function visit(n) {
    if (ts.isImportDeclaration(n) || ts.isExportDeclaration(n)) return;
    if (ts.isStringLiteral(n) || ts.isNoSubstitutionTemplateLiteral(n)) add(n.text);
    else if (ts.isJsxText(n)) add(n.text.replace(/\s+/g, " "));
    else if (ts.isTemplateExpression(n)) {
      let s = n.head.text;
      n.templateSpans.forEach((span, i) => { s += `{${i}}` + span.literal.text; });
      add(s);
      // 只要模板整体；里面的子表达式另行遍历
      n.templateSpans.forEach(span => visit(span.expression));
      return;
    }
    ts.forEachChild(n, visit);
  })(src);
}
for (const d of ["app", "components", "lib"]) walk(d);
const list = [...out].sort();
fs.writeFileSync("scripts/i18n/strings.json", JSON.stringify(list, null, 1) + "\n");
console.log(list.length);
