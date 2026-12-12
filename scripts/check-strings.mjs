// Gate: lists user-visible text in JSX that doesn't go through t() (plan §2 i18n, §12.5) and exits 1
// when any is left. Finds JSX text with letters and string literals in text-bearing attributes
// (aria-label, title, placeholder, alt, label…).
//
// Text that must never be translated is allowed in exactly two ways; keep both minimal:
//   1. ALLOW_TEXT below: exact strings (brand, units, codes, format samples). Add an entry only with a reason.
//   2. A comment on the line directly above the text/attribute:
//        // i18n-ignore: <reason>           (inside a JS expression or attribute list)
//        {/* i18n-ignore: <reason> */}      (between JSX children)
//      The reason is required; a bare "i18n-ignore" does not count.
//
//   pnpm check:strings                    # app/ and components/
//   pnpm check:strings components/sales   # one module
//   pnpm check:strings --summary          # counts per file only
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative } from "node:path";
import ts from "typescript";

const args = process.argv.slice(2);
const summary = args.includes("--summary");
const roots = args.filter((a) => !a.startsWith("--"));
const dirs = roots.length ? roots : ["app", "components"];
const TEXT_ATTRS = new Set(["aria-label", "aria-description", "aria-placeholder", "title", "placeholder", "alt", "label", "description", "emptyText", "hint", "helperText", "tooltip", "confirmLabel", "cancelLabel"]);
const LETTERS = /\p{L}{2,}/u;
const IGNORE_TEXT = /^(?:[\s·•—–\-:/|()[\],.%+×#@&*!?'"’‘“”…↑↓←→⌘⇧⌥⏎]|\d)*$/u;

/** Never translated: the brand wordmark, product name Tally, document codes and acronyms, the FX paste sample. */
const ALLOW_TEXT = new Set([
  "exim", // brand wordmark, first half
  "flow", // brand wordmark, second half
  "Tally", // third-party product name
  "UN", // UN number prefix on dangerous-goods documents
  "HS", // Harmonized System code prefix
  "SWIFT / BIC", // banking acronym, identical in every locale
  "SHA-256", // hash algorithm name
  "PDF", // file format name
  // Sample rows for the FX CSV paste box: a data format, not prose.
  "2026-12-01, USD, INR, 84.62\n2026-12-01, EUR, USD, 1.0563\n2026-12-01, USD, AED, 3.6725",
]);
const IGNORE_COMMENT = /^(?:\/\/|\{\/\*)\s*i18n-ignore:\s*\S/;

const findings = [];

function walk(dir) {
  let entries;
  try {
    entries = readdirSync(dir);
  } catch {
    return;
  }
  for (const name of entries) {
    const p = join(dir, name);
    if (statSync(p).isDirectory()) {
      if (name === "__tests__" || name === "node_modules" || name === "(dev)") continue;
      walk(p);
    } else if (name.endsWith(".tsx")) scan(p);
  }
}

function scan(file) {
  const src = readFileSync(file, "utf8");
  const sf = ts.createSourceFile(file, src, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
  const lines = src.split("\n");
  const add = (node, text, kind, raw = text) => {
    const { line } = sf.getLineAndCharacterOfPosition(node.getStart(sf));
    if (ALLOW_TEXT.has(raw.trim()) || ALLOW_TEXT.has(raw.trim().replace(/\s+/g, " "))) return;
    if (line > 0 && IGNORE_COMMENT.test(lines[line - 1].trim())) return;
    findings.push({ file: relative(process.cwd(), file), line: line + 1, kind, text: text.trim().replace(/\s+/g, " ").slice(0, 80) });
  };
  const visit = (node) => {
    if (ts.isJsxText(node)) {
      const text = node.getText(sf);
      if (LETTERS.test(text) && !IGNORE_TEXT.test(text)) add(node, text, "text", text);
    } else if (ts.isJsxAttribute(node) && node.initializer) {
      const name = node.name.getText(sf);
      if (TEXT_ATTRS.has(name)) {
        const init = node.initializer;
        const lit = ts.isStringLiteral(init) ? init : ts.isJsxExpression(init) && init.expression && (ts.isStringLiteral(init.expression) || ts.isNoSubstitutionTemplateLiteral(init.expression)) ? init.expression : null;
        if (lit && LETTERS.test(lit.text)) add(node, `${name}="${lit.text}"`, "attr", lit.text);
      }
    }
    ts.forEachChild(node, visit);
  };
  visit(sf);
}

dirs.forEach(walk);

const byFile = new Map();
for (const f of findings) byFile.set(f.file, (byFile.get(f.file) ?? 0) + 1);

if (summary) {
  for (const [file, n] of [...byFile].sort((a, b) => b[1] - a[1])) console.log(`${String(n).padStart(4)}  ${file}`);
} else {
  for (const f of findings) console.log(`${f.file}:${f.line}  [${f.kind}] ${f.text}`);
}
console.log(`\n${findings.length} untranslated string(s) in ${byFile.size} file(s). Route them through useT()/getT() (lib/i18n).`);
if (findings.length) process.exitCode = 1;
