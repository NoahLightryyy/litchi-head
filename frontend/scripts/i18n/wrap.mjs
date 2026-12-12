// 把 JSX 里的中文文字自动改写成可翻译的形式（幂等，可重复运行）。
//   node scripts/i18n/wrap.mjs [--dry] <文件或目录…>
// - JSX 文字（含夹在中间的简单变量）→ <T s="共 {0} 条" v={[n]} />
// - placeholder / title / aria-label / alt / label 属性 → {tr("…")}（只在 "use client" 文件的大写组件函数里）
// - 跳过 <option>/<title>/<textarea>/<style>/<script> 内的文字，以及无法安全处理的位置，并打印清单。
import ts from "typescript";
import fs from "node:fs";
import path from "node:path";

const CJK = /[一-鿿]/;
const ATTRS = new Set(["placeholder", "title", "aria-label", "alt", "label", "aria-description"]);
const SKIP_PARENTS = new Set(["option", "title", "textarea", "style", "script", "T"]);
const args = process.argv.slice(2);
const dry = args.includes("--dry");
const targets = args.filter(a => a !== "--dry");
const skipped = [];
let changedFiles = 0, textCount = 0, attrCount = 0;

function listFiles(p) {
  const st = fs.statSync(p);
  if (st.isFile()) return p.endsWith(".tsx") ? [p] : [];
  return fs.readdirSync(p, { withFileTypes: true }).flatMap(e =>
    e.name === "node_modules" || e.name.startsWith(".") ? [] : listFiles(path.join(p, e.name)));
}

/** React 的 JSX 文字空白规则（与 Babel cleanJSXElementLiteralChild 一致）。 */
function cleanJsxText(raw) {
  const lines = raw.split(/\r\n|\n|\r/);
  let lastNonEmpty = 0;
  lines.forEach((l, i) => { if (/[^ \t]/.test(l)) lastNonEmpty = i; });
  let out = "";
  lines.forEach((line, i) => {
    const first = i === 0, last = i === lines.length - 1, isLastNonEmpty = i === lastNonEmpty;
    let t = line.replace(/\t/g, " ");
    if (!first) t = t.replace(/^[ ]+/, "");
    if (!last) t = t.replace(/[ ]+$/, "");
    if (t) { if (!isLastNonEmpty) t += " "; out += t; }
  });
  return out;
}

function tagName(el) {
  const open = ts.isJsxElement(el) ? el.openingElement : null;
  return open ? open.tagName.getText() : "";
}

function isSimple(expr) {
  if (!expr) return false;
  if (ts.isParenthesizedExpression(expr) || ts.isNonNullExpression(expr)) return isSimple(expr.expression);
  if (ts.isIdentifier(expr) || ts.isNumericLiteral(expr) || ts.isStringLiteral(expr)) return true;
  if (ts.isPropertyAccessExpression(expr)) return isSimple(expr.expression);
  if (ts.isElementAccessExpression(expr)) return isSimple(expr.expression) && isSimple(expr.argumentExpression);
  if (ts.isCallExpression(expr)) return isSimple(expr.expression) && expr.arguments.every(a => isSimple(a) || ts.isPropertyAccessExpression(a));
  return false;
}

function componentFunction(node) {
  for (let p = node.parent; p; p = p.parent) {
    if (ts.isFunctionDeclaration(p)) return p.name && /^[A-Z]/.test(p.name.text) ? p : null;
    if (ts.isArrowFunction(p) || ts.isFunctionExpression(p)) {
      let q = p.parent;
      while (q && ts.isCallExpression(q)) q = q.parent; // memo(...)/forwardRef(...)
      if (q && ts.isVariableDeclaration(q) && ts.isIdentifier(q.name)) return /^[A-Z]/.test(q.name.text) ? p : null; // 小写命名的辅助函数：不能放 hook
      if (q && (ts.isPropertyAssignment(q) || ts.isMethodDeclaration(q))) return null;
      // map/filter 等回调：继续往外找所属组件，hook 放在组件顶层，回调里闭包使用 tr
    }
  }
  return null;
}

/** 函数体里是否已有别的名为 tr 的标识符（JSX 的 <tr> 标签不算；我们自己插入的 hook 不算）。 */
function hasOwnTr(fn) {
  if (/const \{ t: tr \} = useLocale\(\)/.test(fn.body.getText())) return false;
  let found = false;
  (function v(n) {
    if (found) return;
    if (ts.isIdentifier(n) && n.text === "tr" && !(ts.isJsxOpeningElement(n.parent) || ts.isJsxClosingElement(n.parent) || ts.isJsxSelfClosingElement(n.parent))) found = true;
    ts.forEachChild(n, v);
  })(fn.body);
  return found;
}

function processFile(file) {
  const text = fs.readFileSync(file, "utf8");
  if (file.endsWith(path.join("shared", "t.tsx")) || file.endsWith("locale-provider.tsx") || file.endsWith("machine-text.tsx")) return;
  const src = ts.createSourceFile(file, text, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
  const isClient = /^\s*["']use client["']/.test(text);
  const edits = [];
  const needHook = new Set();
  let usesT = false;
  const rel = path.relative(process.cwd(), file);
  const where = n => `${rel}:${src.getLineAndCharacterOfPosition(n.getStart()).line + 1}`;

  function handleChildren(parent, children) {
    const name = ts.isJsxElement(parent) ? tagName(parent) : "";
    const list = [...children];
    let i = 0;
    while (i < list.length) {
      const c = list[i];
      const startsRun = (ts.isJsxText(c) && c.text.trim()) || (ts.isJsxExpression(c) && isSimple(c.expression));
      if (!startsRun) { i++; continue; }
      let j = i;
      while (j < list.length && ((ts.isJsxText(list[j])) || (ts.isJsxExpression(list[j]) && isSimple(list[j].expression)))) j++;
      const run = list.slice(i, j);
      i = j;
      if (!run.some(n => ts.isJsxText(n) && CJK.test(n.text))) continue;
      if (name === "option" && run.length === 1 && isClient) {
        const fn = componentFunction(run[0]);
        const core = cleanJsxText(run[0].text).trim();
        if (fn && fn.body && ts.isBlock(fn.body) && !hasOwnTr(fn) && !/[{}]/.test(core)) {
          const s0 = run[0].pos, e0 = run[0].getEnd(), raw = run[0].text;
          const lead = raw.match(/^\s*/)[0], trail = raw.match(/\s*$/)[0];
          edits.push([s0, e0, `${lead}{tr(${JSON.stringify(core)})}${trail}`]);
          needHook.add(fn); attrCount++;
          continue;
        }
      }
      if (SKIP_PARENTS.has(name)) { skipped.push(`${where(run[0])} <${name}> 内的文字`); continue; }
      const vars = [];
      let msg = "";
      for (const n of run) {
        if (ts.isJsxText(n)) msg += cleanJsxText(n.text);
        else { msg += `{${vars.length}}`; vars.push(n.expression.getText(src)); }
      }
      const lead = msg.match(/^\s*/)[0], trail = msg.match(/\s*$/)[0];
      const core = msg.trim();
      if (!CJK.test(core)) continue;
      if (/[{}]/.test(core.replace(/\{\d+\}/g, ""))) { skipped.push(`${where(run[0])} 文字里有花括号`); continue; }
      const start = run[0].getStart(src, false), end = run[run.length - 1].getEnd();
      // JsxText 的 getStart 会跳过前导空白，用 pos 保留原样
      const realStart = ts.isJsxText(run[0]) ? run[0].pos : start;
      let rep = "";
      if (lead) rep += `{${JSON.stringify(lead)}}`;
      rep += `<T s={${JSON.stringify(core)}}${vars.length ? ` v={[${vars.join(", ")}]}` : ""} />`;
      if (trail) rep += `{${JSON.stringify(trail)}}`;
      edits.push([realStart, end, rep]);
      usesT = true; textCount++;
    }
  }

  function visit(node) {
    if (ts.isJsxElement(node) || ts.isJsxFragment(node)) handleChildren(node, node.children);
    if (ts.isJsxAttribute(node) && node.initializer && ts.isStringLiteral(node.initializer) && CJK.test(node.initializer.text)) {
      const attr = node.name.getText(src);
      if (ATTRS.has(attr)) {
        const fn = isClient ? componentFunction(node) : null;
        if (!fn || !fn.body || !ts.isBlock(fn.body)) skipped.push(`${where(node)} 属性 ${attr}（不在客户端组件函数体内）`);
        else if (hasOwnTr(fn)) skipped.push(`${where(node)} 属性 ${attr}（函数里已有名为 tr 的变量）`);
        else {
          edits.push([node.initializer.getStart(src), node.initializer.getEnd(), `{tr(${JSON.stringify(node.initializer.text)})}`]);
          needHook.add(fn); attrCount++;
        }
      }
    }
    ts.forEachChild(node, visit);
  }
  visit(src);
  if (!edits.length) return;
  for (const fn of needHook) {
    if (/const \{ t: tr \} = useLocale\(\);/.test(fn.body.getText(src))) continue;
    edits.push([fn.body.getStart(src) + 1, fn.body.getStart(src) + 1, "\n  const { t: tr } = useLocale();"]);
  }
  edits.sort((a, b) => b[0] - a[0]);
  for (let k = 1; k < edits.length; k++) if (edits[k][1] > edits[k - 1][0] && edits[k][0] !== edits[k - 1][0]) throw new Error(`overlapping edits in ${rel}`);
  let out = text;
  for (const [s, e, r] of edits) out = out.slice(0, s) + r + out.slice(e);
  const imports = [];
  if (usesT && !/import \{ T \} from "@\/components\/shared\/t";/.test(out)) imports.push('import { T } from "@/components/shared/t";');
  if (needHook.size && !/import \{[^}]*\buseLocale\b[^}]*\} from "[^"]*locale-provider";/.test(out)) imports.push('import { useLocale } from "@/components/shared/locale-provider";');
  if (imports.length) {
    const firstImport = out.search(/^import /m);
    const at = firstImport >= 0 ? firstImport : (out.match(/^\s*["']use client["'];?\s*\n/)?.[0].length ?? 0);
    out = out.slice(0, at) + imports.join("\n") + "\n" + out.slice(at);
  }
  changedFiles++;
  if (!dry) fs.writeFileSync(file, out);
}

for (const t of targets) for (const f of listFiles(t)) processFile(f);
console.log(JSON.stringify({ changedFiles, textCount, attrCount, skipped: skipped.length }));
if (skipped.length) console.log(skipped.map(s => "  - " + s).join("\n"));
