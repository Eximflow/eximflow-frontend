/**
 * The mock server's side of #333: the layout the designer sends is checked the way the backend checks it (shape,
 * then the allow-list), stored normalised, and the source is written from it. Error codes, reasons and wording are
 * the backend's (`app/core/copy/template_layouts.py`, `layout_renderer.normalise`), so the designer meets in the demo
 * what it meets for real.
 */
import { apiErrorFrom, type ApiError } from "@/lib/api/core/errors";
import { catalogueOf, defaultCatalogue, normalizeLayout, staticLayoutSchema, type BlockKind } from "../logic/layout";
import { generateSource } from "../logic/layout-source";
import type { TemplateLayoutSchema, TemplateLayoutWire } from "../types";

type Block = TemplateLayoutWire["blocks"][number];
type Issue = { loc: (string | number)[]; msg: string; type: string };

const COPY = {
  layout_and_source: "Send either a layout or a template source, not both: a layout writes the source itself.",
  layout_or_source: "Send a layout or a template source.",
  layout_invalid: "The layout can't be used: {reason}",
  reason_duplicate_block: "block id '{id}' is used twice",
  reason_duplicate_kind: "there can be only one {kind} block",
  reason_duplicate_item: "the {kind} block lists '{key}' twice",
  reason_no_items: "the {kind} block takes no items",
  reason_no_option: "the {kind} block takes no '{option}' option",
  reason_no_align: "the {kind} block can't be aligned",
} as const;

const fill = (text: string, values: Record<string, string>) => text.replace(/\{(\w+)\}/g, (_, k: string) => values[k] ?? "");

export const mockLayoutSchema = (): TemplateLayoutSchema => structuredClone(staticLayoutSchema());

function unprocessable(detail: string | null, details: Record<string, unknown> | null, errors: Issue[] | null = null): ApiError {
  return apiErrorFrom({ type: "https://eximflow.online/problems/validation", title: "Validation failed", status: 422, detail, details, errors });
}

export const layoutAndSource = () => unprocessable(COPY.layout_and_source, { code: "layout_and_source" });
export const layoutOrSource = () => unprocessable(COPY.layout_or_source, { code: "layout_or_source" });

function invalid(reason: keyof typeof COPY, values: Record<string, string>): ApiError {
  return unprocessable(fill(COPY.layout_invalid, { reason: fill(COPY[reason], values) }), { code: "layout_invalid", reason });
}

const KINDS = new Set(staticLayoutSchema().blocks.map((b) => b.kind));
const OPTIONS = ["heading", "text", "stamp", "columns"];
const isObject = (x: unknown): x is Record<string, unknown> => !!x && typeof x === "object" && !Array.isArray(x);

/** The request-shape errors pydantic gives (`StrictModel`: unknown fields are refused), with `loc` from the request root. */
function shapeIssues(layout: unknown): Issue[] {
  const at = ["body", "layout"];
  const out: Issue[] = [];
  const extra = (loc: (string | number)[]) => out.push({ loc, msg: "Extra inputs are not permitted", type: "extra_forbidden" });
  if (!isObject(layout)) return [{ loc: at, msg: "Input should be a valid dictionary or object to extract fields from", type: "model_attributes_type" }];
  for (const k of Object.keys(layout)) if (!["version", "page", "blocks"].includes(k)) extra([...at, k]);
  if (layout.version !== undefined && layout.version !== 1) out.push({ loc: [...at, "version"], msg: "Input should be 1", type: "literal_error" });
  if (isObject(layout.page)) {
    for (const k of Object.keys(layout.page)) if (!["size", "margins_mm"].includes(k)) extra([...at, "page", k]);
    if (layout.page.size !== undefined && layout.page.size !== "A4" && layout.page.size !== "Letter") out.push({ loc: [...at, "page", "size"], msg: "Input should be 'A4' or 'Letter'", type: "literal_error" });
    const m = layout.page.margins_mm;
    if (m !== undefined && (typeof m !== "number" || m < 5 || m > 40)) out.push({ loc: [...at, "page", "margins_mm"], msg: "Input should be between 5 and 40", type: "less_than_equal" });
  }
  const blocks = layout.blocks;
  if (!Array.isArray(blocks) || blocks.length < 1) return [...out, { loc: [...at, "blocks"], msg: "List should have at least 1 item after validation, not 0", type: "too_short" }];
  if (blocks.length > 40) out.push({ loc: [...at, "blocks"], msg: "List should have at most 40 items after validation", type: "too_long" });
  blocks.forEach((b, i) => {
    const here = [...at, "blocks", i];
    if (!isObject(b)) return void out.push({ loc: here, msg: "Input should be a valid dictionary or object to extract fields from", type: "model_attributes_type" });
    for (const k of Object.keys(b)) if (!["id", "kind", "align", "items", "options"].includes(k)) extra([...here, k]);
    if (typeof b.id !== "string" || !/^[A-Za-z0-9_-]{1,40}$/.test(b.id)) out.push({ loc: [...here, "id"], msg: "String should match pattern '^[A-Za-z0-9_-]{1,40}$'", type: "string_pattern_mismatch" });
    if (typeof b.kind !== "string" || !KINDS.has(b.kind as BlockKind)) out.push({ loc: [...here, "kind"], msg: "Input should be 'letterhead', 'title', 'meta', 'parties', 'references', 'route', 'goods', 'lines', 'totals', 'packing', 'terms', 'declaration', 'note', 'signature' or 'footer'", type: "enum" });
    if (b.align != null && !["start", "center", "end"].includes(b.align as string)) out.push({ loc: [...here, "align"], msg: "Input should be 'start', 'center' or 'end'", type: "enum" });
    if (b.items !== undefined) {
      if (!Array.isArray(b.items)) out.push({ loc: [...here, "items"], msg: "Input should be a valid list", type: "list_type" });
      else
        b.items.forEach((it: unknown, n: number) => {
          const item = [...here, "items", n];
          if (!isObject(it)) return void out.push({ loc: item, msg: "Input should be a valid dictionary or object to extract fields from", type: "model_attributes_type" });
          for (const k of Object.keys(it)) if (!["key", "label", "on"].includes(k)) extra([...item, k]);
          if (typeof it.key !== "string" || !it.key.trim()) out.push({ loc: [...item, "key"], msg: "String should have at least 1 character", type: "string_too_short" });
          if (typeof it.label !== "string") out.push({ loc: [...item, "label"], msg: "Field required", type: "missing" });
          else if (it.label.length > 200) out.push({ loc: [...item, "label"], msg: "String should have at most 200 characters", type: "string_too_long" });
        });
    }
    if (b.options !== undefined) {
      if (!isObject(b.options)) out.push({ loc: [...here, "options"], msg: "Input should be a valid dictionary or object to extract fields from", type: "model_attributes_type" });
      else {
        for (const k of Object.keys(b.options)) if (!OPTIONS.includes(k)) extra([...here, "options", k]);
        const o = b.options;
        if (o.text != null && (typeof o.text !== "string" || o.text.length > 4000)) out.push({ loc: [...here, "options", "text"], msg: "String should have at most 4000 characters", type: "string_too_long" });
        if (o.heading != null && (typeof o.heading !== "string" || o.heading.length > 200)) out.push({ loc: [...here, "options", "heading"], msg: "String should have at most 200 characters", type: "string_too_long" });
        if (o.columns != null && o.columns !== 2 && o.columns !== 4) out.push({ loc: [...here, "options", "columns"], msg: "Input should be 2 or 4", type: "literal_error" });
      }
    }
  });
  return out;
}

/** The request-shape check of a layout, run first like the backend's body validation (a no-op when there is none). */
export function checkLayoutShape(layout: unknown): void {
  if (layout == null) return;
  const issues = shapeIssues(layout);
  if (issues.length) throw unprocessable(null, null, issues);
}

/** The layout checked against the allow-list with defaults filled in (the backend's `normalise`). */
export function normaliseLayout(layout: TemplateLayoutWire): TemplateLayoutWire {
  checkLayoutShape(layout);
  const cat = defaultCatalogue();
  const ids = new Set<string>();
  const kinds = new Set<string>();
  const blocks = layout.blocks.map((block: Block): Block => {
    const kc = cat.kinds[block.kind as BlockKind]!;
    if (ids.has(block.id)) throw invalid("reason_duplicate_block", { id: block.id });
    ids.add(block.id);
    if (kc.unique && kinds.has(block.kind)) throw invalid("reason_duplicate_kind", { kind: block.kind });
    kinds.add(block.kind);
    if (block.align != null && !kc.defaultAlign) throw invalid("reason_no_align", { kind: block.kind });
    if (block.items?.length && !kc.items.length) throw invalid("reason_no_items", { kind: block.kind });
    const given = Object.fromEntries(Object.entries(block.options ?? {}).filter(([, v]) => v != null));
    for (const option of Object.keys(given)) if (!kc.options.includes(option)) throw invalid("reason_no_option", { kind: block.kind, option });
    const items: NonNullable<Block["items"]> = [];
    for (const item of block.items ?? []) {
      const found = kc.items.find((i) => i.key === item.key.trim() || i.short === item.key.trim());
      if (!found) throw unprocessable(`'${item.key.trim()}' is not a value the ${block.kind} block can print.`, { code: "layout_key_unknown", key: item.key.trim(), block: block.id, kind: block.kind });
      if (items.some((i) => i.key === found.key)) throw invalid("reason_duplicate_item", { kind: block.kind, key: found.key });
      items.push({ key: found.key, label: item.label, on: item.on ?? true });
    }
    // Stored and read back the way the backend does (`model_dump`): an unset align or option is null, not absent.
    return { id: block.id, kind: block.kind, align: block.align ?? kc.defaultAlign ?? null, items, options: { heading: null, text: null, stamp: null, columns: null, ...given } } as Block;
  });
  return { version: 1, page: { size: layout.page?.size ?? "A4", margins_mm: layout.page?.margins_mm ?? 15 }, blocks };
}

/** The normalised layout and the source it writes (for a template in `locale`). */
export function renderLayout(layout: TemplateLayoutWire, locale: string): { layout: TemplateLayoutWire; source: string } {
  const clean = normaliseLayout(layout);
  const model = normalizeLayout(clean, { cat: catalogueOf(staticLayoutSchema()), lang: locale });
  return { layout: clean, source: generateSource(model!) };
}
