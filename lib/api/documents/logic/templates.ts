/**
 * Document templates (TPL-01, TPL-02, TPL-03) and the language a buyer's documents print in.
 *
 * - `renderTemplate` / `validateTemplate`: a small, strict Jinja-style renderer (`{{ path }}`, `{% for x in path %}`,
 *   `{% if path %}…{% else %}…{% endif %}`) so the settings screen can flag a broken template while typing and the
 *   mock can serve `preview_template`. The backend renders with its own engine; errors use the same codes
 *   (`template_invalid` with a line, `template_disagrees` with the keys a document must print).
 * - `pickTemplate`: the backend's `_pick_template` (ComposeService): an explicit template wins; else the workspace's
 *   active templates for the type in the buyer's language (default first), a variant if asked; else the built-in.
 * - `documentLocale`: per document → buyer variant → buyer's language → workspace locale → "en".
 */
import type { BuiltinTemplate, ComposeDocType, DocumentTemplate, TemplateVariant, VariantOptions } from "../types";

/* ---------------- renderer ---------------- */

export class TemplateError extends Error {
  constructor(
    readonly kind: "syntax" | "unknown_variable" | "unclosed" | "unexpected" | "agreement",
    readonly line: number | null,
    message: string,
    readonly fields: string[] = [],
  ) {
    super(message);
    this.name = "TemplateError";
  }
}

type Scope = Record<string, unknown>;

type Node =
  | { t: "text"; v: string }
  | { t: "var"; path: string; line: number }
  | { t: "for"; item: string; path: string; body: Node[]; line: number }
  | { t: "if"; path: string; negate: boolean; then: Node[]; else: Node[]; line: number };

const TOKEN = /\{\{\s*([^}]*?)\s*\}\}|\{%\s*([^%]*?)\s*%\}/g;
const PATH = /^[A-Za-z_][A-Za-z0-9_]*(\.[A-Za-z0-9_]+)*$/;

function lineAt(src: string, index: number): number {
  let n = 1;
  for (let i = 0; i < index; i++) if (src.charCodeAt(i) === 10) n++;
  return n;
}

export function parseTemplate(src: string): Node[] {
  const root: Node[] = [];
  const stack: { node: Extract<Node, { t: "for" | "if" }>; target: Node[]; inElse?: boolean }[] = [];
  const target = () => {
    const top = stack[stack.length - 1];
    if (!top) return root;
    if (top.node.t === "for") return top.node.body;
    return top.inElse ? top.node.else : top.node.then;
  };
  let last = 0;
  for (const m of src.matchAll(TOKEN)) {
    const at = m.index ?? 0;
    if (at > last) target().push({ t: "text", v: src.slice(last, at) });
    last = at + m[0].length;
    const line = lineAt(src, at);
    if (m[1] !== undefined) {
      const path = m[1];
      if (!PATH.test(path)) throw new TemplateError("syntax", line, `Not a value: "{{ ${path} }}"`);
      target().push({ t: "var", path, line });
      continue;
    }
    const tag = (m[2] ?? "").trim();
    let mm: RegExpExecArray | null;
    if ((mm = /^for\s+([A-Za-z_][A-Za-z0-9_]*)\s+in\s+(\S+)$/.exec(tag))) {
      if (!PATH.test(mm[2])) throw new TemplateError("syntax", line, `Not a list: "${mm[2]}"`);
      const node: Node = { t: "for", item: mm[1], path: mm[2], body: [], line };
      target().push(node);
      stack.push({ node, target: target() });
    } else if ((mm = /^if\s+(not\s+)?(\S+)$/.exec(tag))) {
      if (!PATH.test(mm[2])) throw new TemplateError("syntax", line, `Not a value: "${mm[2]}"`);
      const node: Node = { t: "if", path: mm[2], negate: !!mm[1], then: [], else: [], line };
      target().push(node);
      stack.push({ node, target: target() });
    } else if (tag === "else") {
      const top = stack[stack.length - 1];
      if (!top || top.node.t !== "if" || top.inElse) throw new TemplateError("unexpected", line, "“else” without an open “if”");
      top.inElse = true;
    } else if (tag === "endfor" || tag === "endif") {
      const top = stack.pop();
      const want = tag === "endfor" ? "for" : "if";
      if (!top || top.node.t !== want) throw new TemplateError("unexpected", line, `“${tag}” without an open “${want}”`);
    } else {
      throw new TemplateError("syntax", line, `Unknown tag: "{% ${tag} %}"`);
    }
  }
  if (last < src.length) target().push({ t: "text", v: src.slice(last) });
  if (stack.length) {
    const open = stack[stack.length - 1].node;
    throw new TemplateError("unclosed", open.line, `“${open.t}” on line ${open.line} is never closed`);
  }
  return root;
}

function lookup(scope: Scope, path: string): { found: boolean; value: unknown } {
  let node: unknown = scope;
  for (const seg of path.split(".")) {
    if (node !== null && typeof node === "object" && seg in (node as Record<string, unknown>)) node = (node as Record<string, unknown>)[seg];
    else return { found: false, value: undefined };
  }
  return { found: true, value: node };
}

export function escapeHtml(s: string): string {
  return s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&#39;");
}

function show(v: unknown): string {
  if (v === null || v === undefined) return "";
  if (Array.isArray(v)) return v.map(show).join("<br>");
  if (typeof v === "object") return "";
  return escapeHtml(String(v));
}

function truthy(v: unknown): boolean {
  return Array.isArray(v) ? v.length > 0 : !!v;
}

function renderNodes(nodes: Node[], scope: Scope, used: Set<string>, strict: boolean): string {
  let out = "";
  for (const n of nodes) {
    if (n.t === "text") out += n.v;
    else if (n.t === "var") {
      const r = lookup(scope, n.path);
      if (!r.found && strict) throw new TemplateError("unknown_variable", n.line, `Unknown value "${n.path}"`);
      used.add(n.path);
      out += show(r.value);
    } else if (n.t === "if") {
      const r = lookup(scope, n.path);
      if (!r.found && strict) throw new TemplateError("unknown_variable", n.line, `Unknown value "${n.path}"`);
      const yes = truthy(r.value) !== n.negate;
      out += renderNodes(yes ? n.then : n.else, scope, used, strict);
    } else {
      const r = lookup(scope, n.path);
      if (!r.found && strict) throw new TemplateError("unknown_variable", n.line, `Unknown list "${n.path}"`);
      used.add(n.path);
      const items = Array.isArray(r.value) ? r.value : [];
      for (const [i, item] of items.entries()) out += renderNodes(n.body, { ...scope, [n.item]: item, loop: { index: i + 1, index0: i, first: i === 0, last: i === items.length - 1 } }, used, strict);
    }
  }
  return out;
}

/** Render `src` against `data`. Strict: an unknown value is an error (a typo must not print an empty box). */
export function renderTemplate(src: string, data: Scope, opts: { strict?: boolean } = {}): { html: string; used: string[] } {
  const used = new Set<string>();
  const html = renderNodes(parseTemplate(src), data, used, opts.strict ?? true);
  return { html, used: [...used].sort() };
}

/**
 * Values a template of these types must print, so documents agree with each other and with the records (the
 * backend's agreement check on CI, PL, PI and quotations).
 */
export const AGREEMENT_KEYS: Partial<Record<ComposeDocType, readonly string[]>> = {
  CI: ["doc.number", "doc.date", "buyer.name", "totals.amount", "terms.currency"],
  PI: ["doc.number", "doc.date", "buyer.name", "totals.amount", "terms.currency"],
  QUOTATION: ["doc.number", "buyer.name", "totals.amount", "terms.currency"],
  PL: ["doc.number", "doc.date", "buyer.name", "totals.packages"],
};

function mentions(src: string, key: string): boolean {
  const re = new RegExp(`\\{\\{\\s*${key.replace(/\./g, "\\.")}\\s*\\}\\}`);
  return re.test(src);
}

/** Statement tags the backend's sandbox (Jinja2 `ImmutableSandboxedEnvironment`, no extensions) accepts. */
const JINJA_TAGS = new Set(["for", "if", "elif", "else", "endif", "endfor", "extends", "block", "endblock", "include", "import", "from", "macro", "endmacro", "call", "endcall", "set", "endset", "filter", "endfilter", "with", "endwith", "raw", "endraw", "autoescape", "endautoescape", "print"]);
const ANY_TAG = /\{%([-+]?)\s*([\s\S]*?)\s*([-+]?)%\}/g;
const ANY_VALUE = /\{\{([-+]?)\s*([\s\S]*?)\s*([-+]?)\}\}/g;
const COMMENT = /\{#[\s\S]*?#\}/g;
const RAW = /(\{%[-+]?\s*raw\s*[-+]?%\})([\s\S]*?)(\{%[-+]?\s*endraw\s*[-+]?%\})/g;
const MINI_FOR = /^for\s+[A-Za-z_][A-Za-z0-9_]*\s+in\s+(\S+)$/;
const MINI_IF = /^if\s+(?:not\s+)?(\S+)$/;

/** Blank out text the scanner must not read (comments, raw bodies), keeping every newline so line numbers hold. */
function blank(src: string): string {
  const keep = (m: string) => m.replace(/[^\n]/g, " ");
  return src.replace(COMMENT, keep).replace(RAW, (_m, open: string, body: string, close: string) => open + keep(body) + close);
}

/**
 * A source that uses Jinja beyond this file's small renderer (`extends`, `block`, `include`, macros, filters,
 * `-`/`+` whitespace markers, `for … else`, richer `if` conditions, as the built-in sources do) cannot be rendered
 * here. Returns "unknown" with the line of a tag the backend refuses, "full" when the backend must give the verdict
 * (via preview), or null when the small renderer can handle it.
 */
function beyondMini(raw: string): { kind: "full" } | { kind: "unknown"; line: number; tag: string } | null {
  const src = blank(raw);
  let full = /\{#/.test(raw);
  const open: ("for" | "if")[] = [];
  for (const m of src.matchAll(ANY_TAG)) {
    const body = m[2];
    const word = /^[A-Za-z_]+/.exec(body)?.[0] ?? "";
    if (!JINJA_TAGS.has(word)) return { kind: "unknown", line: lineAt(src, m.index ?? 0), tag: body };
    if (m[1] || m[3]) full = true;
    if (word === "for") {
      const g = MINI_FOR.exec(body);
      if (!g || !PATH.test(g[1])) full = true;
      open.push("for");
    } else if (word === "if") {
      const g = MINI_IF.exec(body);
      if (!g || !PATH.test(g[1])) full = true;
      open.push("if");
    } else if (word === "else") {
      if (body !== "else" || open[open.length - 1] !== "if") full = true;
    } else if (word === "endfor" || word === "endif") {
      if (body !== word) full = true;
      open.pop();
    } else full = true;
  }
  for (const m of src.matchAll(ANY_VALUE)) if (m[1] || m[3] || !PATH.test(m[2])) full = true;
  return full ? { kind: "full" } : null;
}

export interface TemplateCheck {
  ok: boolean;
  error?: { code: "template_invalid" | "template_disagrees"; kind: TemplateError["kind"]; line: number | null; message: string; fields: string[] };
  html?: string;
  /** Valid as far as this screen can tell, but uses Jinja it cannot render: only the backend preview gives the verdict. */
  deferred?: boolean;
}

/** The line the editor gutter marks: a save error, else the backend preview's error, else this screen's own check. */
export function templateErrorLine(check: TemplateCheck, serverLine: number | null, previewLine: number | null): number | null {
  return serverLine ?? previewLine ?? (check.ok ? null : check.error?.line ?? null);
}

/** What `create_template`/`update_template`/`preview_template` do before saving: render against sample data. */
export function validateTemplate(type: ComposeDocType, src: string, sample: Scope): TemplateCheck {
  if (!src.trim()) return { ok: false, error: { code: "template_invalid", kind: "syntax", line: 1, message: "The template is empty", fields: [] } };
  const beyond = beyondMini(src);
  if (beyond?.kind === "unknown") return { ok: false, error: { code: "template_invalid", kind: "syntax", line: beyond.line, message: `Unknown tag: "{% ${beyond.tag} %}"`, fields: [] } };
  // Valid Jinja this screen cannot render: the backend's preview checks it (syntax, undefined values, agreement).
  if (beyond) return { ok: true, deferred: true };
  let html: string;
  try {
    html = renderTemplate(src, sample).html;
  } catch (e) {
    if (e instanceof TemplateError) return { ok: false, error: { code: "template_invalid", kind: e.kind, line: e.line, message: e.message, fields: [] } };
    throw e;
  }
  const missing = (AGREEMENT_KEYS[type] ?? []).filter((k) => !mentions(src, k));
  if (missing.length) {
    return { ok: false, error: { code: "template_disagrees", kind: "agreement", line: null, message: `Must print ${missing.join(", ")}`, fields: missing } };
  }
  return { ok: true, html };
}

/* ---------------- letterhead ---------------- */

export const LETTERHEAD_MAX_LINES = 6;
export const LETTERHEAD_MAX_CHARS = 120;

/** Letterhead lines: at most 6, each at most 120 characters, no blank lines in the middle. Returns line errors. */
export function validateLetterhead(lines: readonly string[]): { index: number; problem: "too_long" | "blank" }[] | "too_many" | null {
  if (lines.length > LETTERHEAD_MAX_LINES) return "too_many";
  const out: { index: number; problem: "too_long" | "blank" }[] = [];
  lines.forEach((l, i) => {
    if (l.length > LETTERHEAD_MAX_CHARS) out.push({ index: i, problem: "too_long" });
    else if (!l.trim() && i < lines.length - 1) out.push({ index: i, problem: "blank" });
  });
  return out.length ? out : null;
}

/* ---------------- uniqueness, defaults, picking ---------------- */

/** Base language of a locale: "pt-BR" → "pt" (the backend matches templates on the first two letters). */
export function baseLanguage(locale: string | null | undefined): string {
  return (locale ?? "en").slice(0, 2).toLowerCase() || "en";
}

export function templateKey(t: Pick<DocumentTemplate, "document_type_code" | "variant" | "locale">): string {
  return `${t.document_type_code}|${t.variant}|${baseLanguage(t.locale)}`;
}

/** Another live template with this type, variant and language (409 `template_exists`). */
export function findKeyClash(templates: readonly DocumentTemplate[], t: Pick<DocumentTemplate, "document_type_code" | "variant" | "locale">, exceptId?: string): DocumentTemplate | undefined {
  const k = templateKey(t);
  return templates.find((x) => !x.archived_at && x.id !== exceptId && templateKey(x) === k);
}

/** Making one template the default clears the default of the others with the same type and language. */
export function applyDefault(templates: readonly DocumentTemplate[], id: string): DocumentTemplate[] {
  const chosen = templates.find((t) => t.id === id);
  if (!chosen) return [...templates];
  return templates.map((t) =>
    t.id === id ? { ...t, is_default: true } : t.document_type_code === chosen.document_type_code && baseLanguage(t.locale) === baseLanguage(chosen.locale) ? { ...t, is_default: false } : t,
  );
}

/** Candidates the backend would choose from: live, active, same type and language; default first, then by name. */
export function templateCandidates(templates: readonly DocumentTemplate[], type: ComposeDocType, locale: string): DocumentTemplate[] {
  const lang = baseLanguage(locale);
  return templates
    .filter((t) => !t.archived_at && t.is_active && t.document_type_code === type && baseLanguage(t.locale) === lang)
    .sort((a, b) => Number(b.is_default) - Number(a.is_default) || a.name.localeCompare(b.name));
}

export type PickedTemplate = { kind: "workspace"; template: DocumentTemplate } | { kind: "builtin"; template: BuiltinTemplate | null };

export function pickTemplate(
  templates: readonly DocumentTemplate[],
  builtins: readonly BuiltinTemplate[],
  type: ComposeDocType,
  opts: { locale: string; variant?: string | null; templateId?: string | null },
): PickedTemplate {
  if (opts.templateId) {
    const t = templates.find((x) => x.id === opts.templateId && !x.archived_at);
    if (t) return { kind: "workspace", template: t };
  }
  const candidates = templateCandidates(templates, type, opts.locale);
  if (opts.variant) {
    const v = candidates.find((c) => c.variant === opts.variant);
    if (v) return { kind: "workspace", template: v };
  }
  if (candidates.length) return { kind: "workspace", template: candidates[0] };
  return { kind: "builtin", template: builtins.find((b) => b.document_type_code === type && baseLanguage(b.locale) === baseLanguage(opts.locale)) ?? builtins.find((b) => b.document_type_code === type) ?? null };
}

/** Per document → the buyer's variant → the buyer's language → the workspace's → English. */
export function documentLocale(o: { document?: string | null; variant?: Pick<TemplateVariant, "locale"> | null; buyerLanguage?: string | null; workspaceLocale?: string | null }): string {
  return o.document || o.variant?.locale || o.buyerLanguage || o.workspaceLocale || "en";
}

/** Languages a buyer's documents can print in: those with a workspace template or a built-in for the type. */
export function availableLanguages(templates: readonly DocumentTemplate[], builtins: readonly BuiltinTemplate[], type: ComposeDocType): string[] {
  const langs = new Set<string>();
  for (const t of templates) if (!t.archived_at && t.is_active && t.document_type_code === type) langs.add(baseLanguage(t.locale));
  for (const b of builtins) if (b.document_type_code === type) langs.add(baseLanguage(b.locale));
  return [...langs].sort();
}

export const DEFAULT_VARIANT_OPTIONS: VariantOptions = {
  show_hs_codes: true,
  show_net_weight: true,
  show_origin_per_line: false,
  show_unit_prices: true,
  show_buyer_po: true,
  amount_in_words: false,
};

/** Sensible defaults per type: packing lists hide prices; invoices print amounts in words. */
export function defaultVariantOptions(type: ComposeDocType): VariantOptions {
  if (type === "PL") return { ...DEFAULT_VARIANT_OPTIONS, show_unit_prices: false };
  if (type === "CI" || type === "PI") return { ...DEFAULT_VARIANT_OPTIONS, amount_in_words: true };
  return { ...DEFAULT_VARIANT_OPTIONS };
}

/** The one live variant for a buyer and type (TPL-03), if any. */
export function variantFor(variants: readonly TemplateVariant[], type: ComposeDocType, partyId: string | null | undefined): TemplateVariant | undefined {
  return partyId ? variants.find((v) => !v.archived_at && v.document_type_code === type && v.party_id === partyId) : undefined;
}
