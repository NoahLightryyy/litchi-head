// 第二遍改写（借助类型检查，幂等）：
//   node scripts/i18n/wrap-typed.mjs [--dry] [文件…]
// 1. JSX 子节点里「类型只可能是字符串/空值/false」的表达式 → <T s={…} />
//    运行时文字（常量表、条件表达式、模板字符串、后端返回的提示）都会过一遍词典；词典没有的原样显示。
// 2. 客户端组件函数里 placeholder/title/aria-label/alt/label 的字符串表达式 → tr(…)
import ts from "typescript";
import fs from "node:fs";
import path from "node:path";

const args = process.argv.slice(2);
const dry = args.includes("--dry");
const only = new Set(args.filter(a => a !== "--dry").map(a => path.resolve(a)));
const ATTRS = new Set(["placeholder", "title", "aria-label", "alt", "label", "aria-description"]);
const NO_TEXT_PARENTS = new Set(["style", "script", "textarea", "title", "T", "option"]);

const cfgPath = ts.findConfigFile(process.cwd(), ts.sys.fileExists, "tsconfig.json");
const cfg = ts.parseJsonConfigFileContent(ts.readConfigFile(cfgPath, ts.sys.readFile).config, ts.sys, path.dirname(cfgPath));
const program = ts.createProgram(cfg.fileNames, cfg.options);
const checker = program.getTypeChecker();
const stats = { files: 0, children: 0, attrs: 0, skippedAttrs: [] };

function stringish(type) {
  const parts = type.isUnion() ? type.types : [type];
  let sawString = false;
  for (const t of parts) {
    const f = t.flags;
    if (f & ts.TypeFlags.StringLike) { sawString = true; continue; }
    if (f & (ts.TypeFlags.Null | ts.TypeFlags.Undefined | ts.TypeFlags.Void)) continue;
    if (f & ts.TypeFlags.BooleanLiteral && checker.typeToString(t) === "false") continue;
    return false;
  }
  return sawString;
}

/** 类型一定是字符串（不可能是空值或 false）：可以直接 tr(x)。 */
function pureString(type) {
  const parts = type.isUnion() ? type.types : [type];
  return parts.every(t => t.flags & ts.TypeFlags.StringLike);
}

function alreadyTranslated(expr) {
  let e = expr;
  while (ts.isParenthesizedExpression(e)) e = e.expression;
  // 上一次运行生成的 tr(…) || undefined
  if (ts.isBinaryExpression(e) && e.operatorToken.kind === ts.SyntaxKind.BarBarToken && e.right.getText() === "undefined") return alreadyTranslated(e.left);
  if (ts.isCallExpression(e)) {
    const callee = e.expression.getText();
    return ["tr", "t", "translate"].includes(callee);
  }
  return false;
}

function componentFunction(node) {
  for (let p = node.parent; p; p = p.parent) {
    if (ts.isFunctionDeclaration(p)) return p.name && /^[A-Z]/.test(p.name.text) ? p : null;
    if (ts.isArrowFunction(p) || ts.isFunctionExpression(p)) {
      let q = p.parent;
      while (q && ts.isCallExpression(q)) q = q.parent;
      if (q && ts.isVariableDeclaration(q) && ts.isIdentifier(q.name)) return /^[A-Z]/.test(q.name.text) ? p : null;
      if (q && (ts.isPropertyAssignment(q) || ts.isMethodDeclaration(q))) return null;
    }
  }
  return null;
}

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

for (const src of program.getSourceFiles()) {
  const file = src.fileName;
  if (!file.endsWith(".tsx") || file.includes("node_modules")) continue;
  const rel = path.relative(process.cwd(), file);
  if (!/^(app|components)\//.test(rel) || ["components/shared/t.tsx", "components/shared/locale-provider.tsx", "components/shared/machine-text.tsx"].includes(rel)) continue;
  if (only.size && !only.has(path.resolve(file))) continue;
  const text = src.getFullText();
  const isClient = /^\s*["']use client["']/.test(text);
  const edits = [];
  const needHook = new Set();
  let usesT = false;

  (function visit(node) {
    if (ts.isJsxExpression(node) && node.expression && (ts.isJsxElement(node.parent) || ts.isJsxFragment(node.parent))) {
      const parentName = ts.isJsxElement(node.parent) ? node.parent.openingElement.tagName.getText() : "";
      const expr = node.expression;
      if (!NO_TEXT_PARENTS.has(parentName) && !alreadyTranslated(expr) && !ts.isJsxElement(expr) && stringish(checker.getTypeAtLocation(expr))) {
        edits.push([node.getStart(src), node.getEnd(), `<T s={${expr.getText(src)}} />`]);
        usesT = true; stats.children++;
        return; // 不再深入，避免嵌套改写
      }
    }
    if (ts.isJsxAttribute(node) && node.initializer && ts.isJsxExpression(node.initializer) && node.initializer.expression) {
      const attr = node.name.getText(src);
      const expr = node.initializer.expression;
      const owner = node.parent.parent; // JsxAttributes → 元素
      const ownerTag = ts.isJsxOpeningElement(owner) || ts.isJsxSelfClosingElement(owner) ? owner.tagName.getText(src) : "";
      // 自定义组件（大写开头）的属性不包：子组件渲染这段文字时会翻译，这里再包会翻两次、也会改变传入的值
      if (ATTRS.has(attr) && !/^[A-Z]/.test(ownerTag) && !alreadyTranslated(expr) && stringish(checker.getTypeAtLocation(expr))) {
        const fn = isClient ? componentFunction(node) : null;
        if (!fn || !fn.body || !ts.isBlock(fn.body) || hasOwnTr(fn)) stats.skippedAttrs.push(`${rel}:${src.getLineAndCharacterOfPosition(node.getStart(src)).line + 1} ${attr}`);
        else {
          const raw = expr.getText(src);
          const pure = pureString(checker.getTypeAtLocation(expr));
          edits.push([expr.getStart(src), expr.getEnd(), pure ? `tr(${raw})` : `tr(String((${raw}) || "")) || undefined`]);
          needHook.add(fn); stats.attrs++;
          return;
        }
      }
    }
    ts.forEachChild(node, visit);
  })(src);

  if (!edits.length) continue;
  for (const fn of needHook) {
    if (/const \{ t: tr \} = useLocale\(\);/.test(fn.body.getText(src))) continue;
    edits.push([fn.body.getStart(src) + 1, fn.body.getStart(src) + 1, "\n  const { t: tr } = useLocale();"]);
  }
  edits.sort((a, b) => b[0] - a[0]);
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
  stats.files++;
  if (!dry) fs.writeFileSync(file, out);
}
console.log(JSON.stringify({ ...stats, skippedAttrs: stats.skippedAttrs.length }));
for (const s of stats.skippedAttrs) console.log("  - " + s);
