import { trimDecimal } from "@/lib/api/setup/decimal";
/**
 * Pure price-list logic (ports of the backend's price_list_math.py, price_lookup.py and the grid checks in
 * price_list_service.py), so the grid editor, bulk-change preview and clone dialog say what the API will say.
 * Unit prices keep 4 decimals and are never rounded to the currency's minor unit (ADR 0023 §1).
 */
import { add, cmp, dec, divToInteger, mul, quantize, sub, toFixed, toPlain, tryDec, type Dec, type DecInput, type RoundingMode as DecMode } from "@/lib/api/products/decimal";
import { has, PERM, type Issue, type Permissions, type UnitConverter } from "@/lib/api/products/logic";
import type { BulkUpdate, CandidateOutcome, PriceListDetail, PriceListLineRead, PriceListLineWrite, PriceListRead, PriceListStatus, PriceScope, RoundingMode } from "./types";

export const PRICE_PLACES = 4;
export const MAX_PRICE = "99999999999999.9999";

/** Backend RoundingMode → Python rounding: half_up, up = ceiling, down = floor. */
const MODE: Record<RoundingMode, DecMode> = { half_up: "half_up", up: "up", down: "down" };

/** `price` on a multiple of `step` (or to 4 decimals), rounded by `mode`. */
export function roundPrice(price: DecInput, step?: DecInput | null, mode: RoundingMode = "half_up"): Dec {
  if (step === undefined || step === null || step === "") return quantize(price, PRICE_PLACES, MODE[mode]);
  const s = dec(step);
  if (cmp(s, 0) <= 0) throw new Error("step must be positive");
  return quantize(mul(s, divToInteger(price, s, MODE[mode])), PRICE_PLACES, "half_up");
}

/** A bulk change: `value` percent (+5 raises by 5%) or `value` currency units (-0.25). */
export function adjustPrice(price: DecInput, method: "percent" | "amount", value: DecInput, step?: DecInput | null, mode: RoundingMode = "half_up"): Dec {
  const changed = method === "percent" ? mul(price, add(100, value)) : add(price, value);
  const scaled = method === "percent" ? { c: changed.c, s: changed.s + 2 } : changed; // ÷100 exactly
  return roundPrice(scaled, step, mode);
}

/** A price in another currency: 1 unit of the old currency = `rate` units of the new one. */
export function convertPrice(price: DecInput, rate: DecInput, step?: DecInput | null, mode: RoundingMode = "half_up"): Dec {
  if (cmp(rate, 0) <= 0) throw new Error("rate must be positive");
  return roundPrice(mul(price, rate), step, mode);
}

/** Text for a stored price: at least 2 decimals, up to the 4 stored, never rounded. */
export function priceText(price: DecInput): string {
  const plain = toPlain(price);
  const places = plain.includes(".") ? plain.length - plain.indexOf(".") - 1 : 0;
  return places >= 2 ? plain : toFixed(price, 2);
}

/* ================================================================ bulk change (PRL-03) */

export interface BulkLine {
  id: string;
  product_id: string;
  sku: string;
  category?: string | null;
  unit_price: string;
  breaks: { min_quantity: string; unit_price: string }[];
}

export interface BulkChange {
  line_id: string;
  product_id: string;
  sku: string;
  break_min_quantity: string | null;
  old_price: string;
  new_price: string;
}

export type BulkPreview = { ok: true; changes: BulkChange[]; lines: number } | { ok: false; issue: Issue };

function selected(l: BulkLine, req: Pick<BulkUpdate, "line_ids" | "product_ids" | "category">): boolean {
  if (req.line_ids && !req.line_ids.includes(l.id)) return false;
  if (req.product_ids && !req.product_ids.includes(l.product_id)) return false;
  return !req.category || l.category === req.category;
}

/** What `POST …/bulk-update {preview: true}` returns, computed locally (the dialog previews as you type). */
export function previewBulkUpdate(lines: readonly BulkLine[], req: Pick<BulkUpdate, "method" | "value" | "line_ids" | "product_ids" | "category" | "include_breaks" | "rounding">): BulkPreview {
  const value = tryDec(req.value as DecInput);
  if (!value) return { ok: false, issue: { code: "value_invalid", field: "value" } };
  const step = req.rounding?.step === undefined || req.rounding?.step === null || req.rounding?.step === "" ? null : tryDec(req.rounding.step as DecInput);
  if (req.rounding?.step && (!step || cmp(step, 0) <= 0)) return { ok: false, issue: { code: "step_positive", field: "rounding.step" } };
  const chosen = lines.filter((l) => selected(l, req));
  if (!chosen.length) return { ok: false, issue: { code: "nothing_matched" } };
  const mode = req.rounding?.mode ?? "half_up";
  const changes: BulkChange[] = [];
  for (const l of chosen) {
    const targets: [string, string | null][] = [[l.unit_price, null]];
    if (req.include_breaks !== false) for (const b of l.breaks) targets.push([b.unit_price, b.min_quantity]);
    for (const [price, minQ] of targets) {
      const next = adjustPrice(price, req.method, value, step, mode);
      changes.push({ line_id: l.id, product_id: l.product_id, sku: l.sku, break_min_quantity: minQ, old_price: price, new_price: toFixed(next) });
    }
  }
  const negative = changes.filter((c) => cmp(c.new_price, 0) < 0);
  if (negative.length) return { ok: false, issue: { code: "price_negative", params: { count: String(negative.length) } } };
  return { ok: true, changes, lines: chosen.length };
}

/** Clone into another currency (PRL-04): needs a rate iff the currency changes. */
export function checkClone(sourceCurrency: string, d: { name?: string; currency?: string | null; exchange_rate?: DecInput | null; valid_from?: string | null; valid_to?: string | null }): Issue[] {
  const issues: Issue[] = [];
  if (!d.name?.trim()) issues.push({ code: "name_required", field: "name" });
  const target = d.currency || sourceCurrency;
  const rate = d.exchange_rate === undefined || d.exchange_rate === null || d.exchange_rate === "" ? null : tryDec(d.exchange_rate);
  if (target !== sourceCurrency && !rate) issues.push({ code: "rate_required", field: "exchange_rate", params: { source: sourceCurrency, target } });
  if (target === sourceCurrency && rate) issues.push({ code: "rate_not_needed", field: "exchange_rate" });
  if (rate && cmp(rate, 0) <= 0) issues.push({ code: "rate_positive", field: "exchange_rate" });
  if (d.valid_from && d.valid_to && d.valid_from > d.valid_to) issues.push({ code: "validity_order", field: "valid_to" });
  return issues;
}

/* ================================================================ the grid (PRL-02) */

/** One editable row of the price-list grid. Strings as typed; the grid validates per cell. */
export interface GridRow {
  /** Stable key for React and paste mapping (the line id, or a client key for new rows). */
  key: string;
  product_id: string | null;
  sku: string;
  product_name: string;
  product_archived: boolean;
  packing_id: string | null;
  packing_name: string | null;
  unit: string;
  moq: string;
  unit_price: string;
  /** Quantity breaks, sorted by min quantity. */
  breaks: { min_quantity: string; unit_price: string }[];
  notes: string;
}

export function toGridRows(lines: readonly PriceListLineRead[]): GridRow[] {
  return [...lines]
    .sort((a, b) => a.position - b.position)
    .map((l) => ({
      key: l.id,
      product_id: l.product_id,
      sku: l.sku,
      product_name: l.product_name,
      product_archived: l.product_archived,
      packing_id: l.packing_id,
      packing_name: l.packing_name,
      unit: l.unit,
      moq: trimDecimal(l.moq ?? ""),
      unit_price: l.unit_price,
      breaks: l.breaks.map((b) => ({ min_quantity: b.min_quantity, unit_price: b.unit_price })),
      notes: l.notes ?? "",
    }));
}

/** The PUT …/lines body: every row in order (rows not sent are removed). Breaks sorted ascending. */
export function toLinesWrite(rows: readonly GridRow[]): PriceListLineWrite[] {
  return rows
    .filter((r) => r.product_id)
    .map((r) => ({
      product_id: r.product_id!,
      packing_id: r.packing_id,
      unit: r.unit || null,
      moq: r.moq.trim() ? r.moq.trim() : null,
      unit_price: r.unit_price.trim(),
      breaks: [...r.breaks].sort((a, b) => cmp(a.min_quantity, b.min_quantity)).map((b) => ({ min_quantity: b.min_quantity.trim(), unit_price: b.unit_price.trim() })),
      notes: r.notes.trim() ? r.notes.trim() : null,
    }));
}

export interface GridContext {
  /** Product facts by id: archived flag, base unit and a converter. */
  product: (id: string) => { archived: boolean; converter: UnitConverter; sku: string } | undefined;
  /** Packing facts by id: its product and whether it's archived. */
  packing: (id: string) => { product_id: string; archived: boolean } | undefined;
}

export interface CellIssue extends Issue {
  row: number;
  /** Column key: product, packing, unit, moq, unit_price, breaks.<i>.min_quantity, breaks.<i>.unit_price, notes. */
  column: string;
}

function positive(raw: string): Dec | null {
  const d = tryDec(raw.trim());
  return d && cmp(d, 0) >= 0 ? d : null;
}

/**
 * Per-cell checks for the whole grid, like PUT …/lines would answer (and a few it would refuse later):
 * product present and live, packing belongs to it, unit converts, no two lines for one product/packing/unit,
 * prices ≥ 0 with at most 4 decimals, MOQ ≥ 0, breaks strictly ascending and above zero.
 */
export function validateGrid(rows: readonly GridRow[], ctx: GridContext): CellIssue[] {
  const out: CellIssue[] = [];
  const seen = new Map<string, number>();
  rows.forEach((r, row) => {
    const push = (column: string, code: string, params?: Record<string, string>) => out.push({ row, column, code, field: column, params });
    if (!r.product_id) return void push("product", "product_required");
    const p = ctx.product(r.product_id);
    if (!p) return void push("product", "product_unknown");
    if (p.archived) push("product", "product_archived");
    if (r.packing_id) {
      const k = ctx.packing(r.packing_id);
      if (!k || k.product_id !== r.product_id || k.archived) push("packing", "packing_unknown");
    }
    const unit = r.unit || p.converter.base;
    if (!p.converter.convertible(unit)) push("unit", "unit_not_convertible", { unit, sku: p.sku, base: p.converter.base });
    const key = `${r.product_id}|${r.packing_id ?? ""}|${unit}`;
    if (seen.has(key)) push("product", "line_duplicate", { other: String(seen.get(key)! + 1) });
    else seen.set(key, row);
    priceIssue(r.unit_price, "unit_price", push);
    if (r.moq.trim() && !positive(r.moq)) push("moq", "number_invalid");
    let prev: Dec | null = null;
    r.breaks.forEach((b, i) => {
      const q = tryDec(b.min_quantity.trim());
      if (!q || cmp(q, 0) <= 0) push(`breaks.${i}.min_quantity`, "break_quantity_positive");
      else {
        if (prev && cmp(q, prev) <= 0) push(`breaks.${i}.min_quantity`, "breaks_ascending");
        prev = q;
      }
      priceIssue(b.unit_price, `breaks.${i}.unit_price`, push);
    });
  });
  return out;
}

function priceIssue(raw: string, column: string, push: (c: string, code: string, params?: Record<string, string>) => void) {
  const v = raw.trim();
  if (!v) return push(column, "price_required");
  const d = tryDec(v);
  if (!d) return push(column, "number_invalid");
  if (cmp(d, 0) < 0) return push(column, "price_negative_one");
  if (cmp(d, MAX_PRICE) > 0) return push(column, "price_too_large");
  if (cmp(quantize(d, PRICE_PLACES, "down"), d) !== 0) push(column, "price_too_precise", { places: String(PRICE_PLACES) });
}

/**
 * Paste from Excel: tab-separated rows into grid columns, starting at `columns`. Returns the parsed cells;
 * numbers accept the person's locale grouping ("1,234.50" or "1.234,50") and become plain decimals.
 */
export function parsePastedTable(text: string): string[][] {
  return text
    .replace(/\r\n?/g, "\n")
    .replace(/\n$/, "")
    .split("\n")
    .map((line) => line.split("\t").map((c) => c.trim()));
}

/** "1,234.50" / "1.234,50" / "1 234,5" → "1234.50"; null when it isn't a number. */
export function normalizePastedNumber(raw: string, decimalSeparator: "." | "," = "."): string | null {
  let s = raw.replace(/[\s  ']/g, "").replace(/^[A-Z]{3}|[A-Z]{3}$/g, "").replace(/[$€£₹¥]/g, "");
  if (!s) return null;
  if (decimalSeparator === ",") s = s.replace(/\./g, "").replace(",", ".");
  else s = s.replace(/,/g, "");
  return tryDec(s) ? s : null;
}

/* ================================================================ lookup (QUO-02 pre-fill) */

export interface ListFacts {
  id: string;
  ref: string;
  name: string;
  status: PriceListStatus | string;
  currency: string;
  incoterm: string | null;
  incoterm_place: string | null;
  valid_from: string | null;
  valid_to: string | null;
  buyer_ids: readonly string[];
  countries: readonly string[];
  created_at: string;
}

export interface LineFacts {
  id: string;
  price_list_id: string;
  packing_id: string | null;
  unit: string;
  moq: string | null;
  unit_price: string;
  breaks: readonly { min_quantity: string; unit_price: string }[];
}

export interface LookupInput {
  on: string;
  unit: string;
  quantity?: string | null;
  buyer_id?: string | null;
  buyer_country?: string | null;
  packing_id?: string | null;
  currency?: string | null;
  incoterm?: string | null;
}

export type Convert = (quantity: DecInput, from: string, to: string) => Dec | null;

export interface Candidate {
  list: ListFacts;
  line: LineFacts;
  outcome: CandidateOutcome;
  scope: PriceScope | null;
  quantity_in_line_unit: string | null;
  unit_price: string | null;
  break_min_quantity: string | null;
  unit_price_per_asked_unit: string | null;
}

const SCOPE_RANK: Record<PriceScope, number> = { buyer: 3, country: 2, general: 1 };
export const OUTCOME_ORDER: CandidateOutcome[] = ["matched", "outranked", "not_active", "not_valid_on_date", "buyer_not_covered", "currency_mismatch", "incoterm_mismatch", "packing_mismatch", "unit_not_convertible", "below_moq"];

export function scopeFor(f: ListFacts, q: LookupInput): PriceScope | null {
  if (q.buyer_id && f.buyer_ids.includes(q.buyer_id)) return "buyer";
  if (q.buyer_country && f.countries.includes(q.buyer_country)) return "country";
  if (!f.buyer_ids.length && !f.countries.length) return "general";
  return null;
}

/** The line's break with the largest min quantity not above `quantity`, else the base price. */
export function priceFor(line: Pick<LineFacts, "unit_price" | "breaks">, quantity: DecInput | null | undefined): { price: string; min_quantity: string | null } {
  if (quantity === null || quantity === undefined || quantity === "") return { price: line.unit_price, min_quantity: null };
  const reached = line.breaks.filter((b) => cmp(b.min_quantity, quantity) <= 0);
  if (!reached.length) return { price: line.unit_price, min_quantity: null };
  const best = reached.reduce((a, b) => (cmp(b.min_quantity, a.min_quantity) > 0 ? b : a));
  return { price: best.unit_price, min_quantity: best.min_quantity };
}

export function validOn(f: Pick<ListFacts, "valid_from" | "valid_to">, on: string): boolean {
  return (!f.valid_from || f.valid_from <= on) && (!f.valid_to || on <= f.valid_to);
}

function assess(f: ListFacts, line: LineFacts, q: LookupInput, convert: Convert): Candidate {
  const refuse = (outcome: CandidateOutcome, scope: PriceScope | null = null, quantity: string | null = null): Candidate => ({ list: f, line, outcome, scope, quantity_in_line_unit: quantity, unit_price: null, break_min_quantity: null, unit_price_per_asked_unit: null });
  if (f.status !== "active") return refuse("not_active");
  if (!validOn(f, q.on)) return refuse("not_valid_on_date");
  const scope = scopeFor(f, q);
  if (!scope) return refuse("buyer_not_covered");
  if (q.currency && f.currency !== q.currency) return refuse("currency_mismatch", scope);
  if (q.incoterm && f.incoterm !== q.incoterm) return refuse("incoterm_mismatch", scope);
  if (q.packing_id && line.packing_id !== null && line.packing_id !== q.packing_id) return refuse("packing_mismatch", scope);
  const perAsked = convert("1", q.unit, line.unit);
  if (!perAsked) return refuse("unit_not_convertible", scope);
  const quantity = q.quantity ? convert(q.quantity, q.unit, line.unit) : null;
  const qText = quantity ? toPlain(quantity) : null;
  if (quantity && line.moq && cmp(quantity, line.moq) < 0) return refuse("below_moq", scope, qText);
  const { price, min_quantity } = priceFor(line, quantity ? toPlain(quantity) : null);
  const asked = line.unit !== q.unit ? toFixed(quantize(mul(price, perAsked), PRICE_PLACES, "half_up")) : null;
  return { list: f, line, outcome: "matched", scope, quantity_in_line_unit: qText, unit_price: price, break_min_quantity: min_quantity, unit_price_per_asked_unit: asked };
}

function rankKey(c: Candidate, q: LookupInput): (string | number)[] {
  return [c.scope ? SCOPE_RANK[c.scope] : 0, Number(c.line.packing_id === (q.packing_id ?? null)), Number(c.line.unit === q.unit), c.list.valid_from ?? "0000-00-00", c.list.created_at, c.list.id];
}

function compareKeys(a: (string | number)[], b: (string | number)[]): number {
  for (let i = 0; i < a.length; i++) {
    if (a[i] < b[i]) return -1;
    if (a[i] > b[i]) return 1;
  }
  return 0;
}

/**
 * Which list prices a product for a buyer, date and quantity (ADR 0083): the eligible candidate with the highest
 * (scope, packing exact, unit exact, valid_from, created_at, id) wins; price never breaks a tie. Returns the match
 * and every candidate with its outcome (matched, then outranked, then refused by reason).
 */
export function evaluateLookup(q: LookupInput, lists: readonly ListFacts[], lines: readonly LineFacts[], convert: Convert): { match: Candidate | null; candidates: Candidate[] } {
  const byId = new Map(lists.map((l) => [l.id, l]));
  const assessed = lines.filter((l) => byId.has(l.price_list_id)).map((l) => assess(byId.get(l.price_list_id)!, l, q, convert));
  const refusedOrder = (a: Candidate, b: Candidate) => OUTCOME_ORDER.indexOf(a.outcome) - OUTCOME_ORDER.indexOf(b.outcome) || a.list.ref.localeCompare(b.list.ref);
  const eligible = assessed.filter((c) => c.outcome === "matched").sort((a, b) => compareKeys(rankKey(b, q), rankKey(a, q)));
  const refused = assessed.filter((c) => c.outcome !== "matched").sort(refusedOrder);
  if (!eligible.length) return { match: null, candidates: refused };
  const [best, ...rest] = eligible;
  return { match: best, candidates: [best, ...rest.map((c) => ({ ...c, outcome: "outranked" as const })), ...refused] };
}

/* ================================================================ guards and view models */

export type ValidityState = "open" | "upcoming" | "current" | "expired";

/** Where `today` falls in the list's validity (both ends inclusive, open ends allowed). */
export function validityState(pl: Pick<PriceListRead, "valid_from" | "valid_to">, today: string): ValidityState {
  if (!pl.valid_from && !pl.valid_to) return "open";
  if (pl.valid_from && today < pl.valid_from) return "upcoming";
  if (pl.valid_to && today > pl.valid_to) return "expired";
  return "current";
}

/** Days until the list stops being valid (negative once expired); null when open-ended. */
export function daysToExpiry(pl: Pick<PriceListRead, "valid_to">, today: string): number | null {
  if (!pl.valid_to) return null;
  return Math.round((Date.parse(`${pl.valid_to}T00:00:00Z`) - Date.parse(`${today}T00:00:00Z`)) / 86_400_000);
}

export interface PriceListGuards {
  canEdit: boolean;
  canActivate: boolean;
  canDeactivate: boolean;
  canChangeCurrency: boolean;
  canClone: boolean;
  canArchive: boolean;
  canRestore: boolean;
  /** Why activating isn't offered (catalogue key). */
  activateBlocked: "empty" | null;
  readOnlyReason: "archived" | "no_permission" | null;
}

export function priceListGuards(pl: Pick<PriceListRead, "status" | "archived_at" | "line_count">, perms: Permissions): PriceListGuards {
  const write = has(perms, PERM.masterWrite);
  const archived = !!pl.archived_at;
  const editable = write && !archived;
  return {
    canEdit: editable,
    canActivate: editable && pl.status !== "active" && pl.line_count > 0,
    canDeactivate: editable && pl.status === "active",
    canChangeCurrency: editable && pl.line_count === 0,
    canClone: write,
    canArchive: editable,
    canRestore: archived && has(perms, PERM.recordsArchived),
    activateBlocked: pl.status !== "active" && pl.line_count === 0 ? "empty" : null,
    readOnlyReason: archived ? "archived" : write ? null : "no_permission",
  };
}

/** The header form's own checks before PATCH (validity order, a name). */
export function checkHeader(d: { name?: string | null; valid_from?: string | null; valid_to?: string | null; incoterm?: string | null; incoterm_place?: string | null }): Issue[] {
  const issues: Issue[] = [];
  if (d.name !== undefined && !d.name?.trim()) issues.push({ code: "name_required", field: "name" });
  if (d.valid_from && d.valid_to && d.valid_from > d.valid_to) issues.push({ code: "validity_order", field: "valid_to" });
  if (d.incoterm_place && !d.incoterm) issues.push({ code: "incoterm_place_without_incoterm", field: "incoterm" });
  return issues;
}

/** A row of the price lists page (PRL-01). */
export interface PriceListRow {
  id: string;
  ref: string;
  name: string;
  status: PriceListStatus;
  statusKey: `status.${PriceListStatus}`;
  currency: string;
  basis: string | null;
  validity: ValidityState;
  validFrom: string | null;
  validTo: string | null;
  scope: PriceScope;
  appliesTo: string[];
  lines: number;
  archived: boolean;
}

export function listScope(pl: Pick<PriceListRead, "buyers" | "countries">): PriceScope {
  return pl.buyers.length ? "buyer" : pl.countries.length ? "country" : "general";
}

export function toPriceListRow(pl: PriceListRead, today: string): PriceListRow {
  return {
    id: pl.id,
    ref: pl.ref,
    name: pl.name,
    status: pl.status,
    statusKey: `status.${pl.status}`,
    currency: pl.currency,
    basis: pl.incoterm ? [pl.incoterm, pl.incoterm_place].filter(Boolean).join(" ") : null,
    validity: validityState(pl, today),
    validFrom: pl.valid_from,
    validTo: pl.valid_to,
    scope: listScope(pl),
    appliesTo: [...pl.buyers.map((b) => b.name), ...pl.countries],
    lines: pl.line_count,
    archived: !!pl.archived_at,
  };
}

/** The lines of a detail as lookup facts (the mock and the "preview what a buyer pays" panel use them). */
export function factsOf(pl: PriceListDetail): { list: ListFacts; lines: LineFacts[] } {
  return {
    list: { id: pl.id, ref: pl.ref, name: pl.name, status: pl.status, currency: pl.currency, incoterm: pl.incoterm, incoterm_place: pl.incoterm_place, valid_from: pl.valid_from, valid_to: pl.valid_to, buyer_ids: pl.buyers.map((b) => b.id), countries: pl.countries, created_at: pl.created_at },
    lines: pl.lines.map((l) => ({ id: l.id, price_list_id: pl.id, packing_id: l.packing_id, unit: l.unit, moq: l.moq, unit_price: l.unit_price, breaks: l.breaks })),
  };
}

/** The difference a bulk change makes, for the preview's summary line ("+4.8% on 12 prices"). */
export function changeSummary(changes: readonly Pick<BulkChange, "old_price" | "new_price">[]): { count: number; oldTotal: string; newTotal: string } {
  const oldTotal = changes.reduce<Dec>((a, c) => add(a, c.old_price), dec(0));
  const newTotal = changes.reduce<Dec>((a, c) => add(a, c.new_price), dec(0));
  return { count: changes.length, oldTotal: toPlain(oldTotal), newTotal: toPlain(newTotal) };
}

export function difference(a: DecInput, b: DecInput): string {
  return toPlain(sub(b, a));
}
