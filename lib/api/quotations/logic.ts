/**
 * Pure logic for the quotation screens (QUO-01…QUO-09): the grid editor's rows and live totals in
 * exact decimals, paste from Excel, send/accept readiness mirroring the server, the action menu,
 * validity and margin indicators, version compare, counter-offer preview and the convert form.
 */
import type { Money, Tone } from "@/lib/api/core/types";
import { Dec, dec, decOrNull } from "@/lib/api/sales/decimal";
import { minorUnits } from "@/lib/api/sales/currency";
import { chargeRules, isIncoterm, validateIncoterm, type IncotermCode } from "@/lib/api/sales/incoterms";
import { IncompletePricingError, missingText, PricingError, reprice, type PricedAmounts } from "@/lib/api/sales/pricing";
import { canTransition, MARGIN_STATUSES, QUOTATION_EDITABLE, QUOTATION_TRANSITIONS, REVISABLE, statusLabel, statusTone } from "@/lib/api/sales/states";
import type {
  PaymentMethod,
  Quotation,
  QuotationAccept,
  QuotationLine,
  QuotationLineIn,
  QuotationResponse,
  QuotationResponseCreate,
  QuotationRow,
  QuotationUpdate,
  ResponseDecision,
} from "@/lib/api/sales/types";

/* ------------------------------------------------------------------ grid rows (GridEditor, plan §5.6) */

/** One editable row of the quotation lines grid. Every value is the text in the cell. */
export interface QuoteGridRow {
  /** Stable React key (the saved line id, or a client id for new rows). */
  key: string;
  product_id: string | null;
  description: string;
  packing: string;
  quantity: string;
  unit: string;
  unit_price: string;
  discount_pct: string;
  /** Supplier cost per unit (hidden for roles that can't see costs). */
  unit_cost: string;
  supplier_id: string | null;
  /** Where the price came from ("Price list PL-26-003", "Last order price"); cleared when typed over. */
  price_source: "manual" | "price_list";
  price_source_ref: string | null;
  /** HS code shown in the grid (from the product); not sent with the line. */
  hs_code?: string;
}

export type GridColumn = "description" | "packing" | "quantity" | "unit" | "unit_price" | "discount_pct" | "unit_cost";

let rowSeq = 0;
export function newRowKey(): string {
  rowSeq += 1;
  return `new-${rowSeq}`;
}

export function emptyGridRow(): QuoteGridRow {
  return { key: newRowKey(), product_id: null, description: "", packing: "", quantity: "", unit: "", unit_price: "", discount_pct: "", unit_cost: "", supplier_id: null, price_source: "manual", price_source_ref: null };
}

// API fields include database scale padding. Preserve every significant decimal digit.
function editorDecimal(value: string | null | undefined): string {
  return decOrNull(value)?.toString() ?? "";
}

export function rowsFromLines(lines: readonly QuotationLine[]): QuoteGridRow[] {
  return lines.map((l) => ({
    key: l.id,
    product_id: l.product_id,
    description: l.description,
    packing: l.packing ?? "",
    quantity: editorDecimal(l.quantity),
    unit: l.unit,
    unit_price: editorDecimal(l.unit_price),
    discount_pct: dec(l.discount_pct).isZero() ? "" : editorDecimal(l.discount_pct),
    unit_cost: editorDecimal(l.unit_cost),
    supplier_id: l.supplier_id ?? null,
    price_source: l.price_source === "price_list" ? "price_list" : "manual",
    price_source_ref: l.price_source === "price_list" ? l.price_source_ref : null,
  }));
}

/** Is the row entirely empty (the trailing "new line" row)? */
export function isBlankRow(r: QuoteGridRow): boolean {
  return !r.product_id && !r.description.trim() && !r.quantity.trim() && !r.unit_price.trim();
}

/**
 * Turn a typed or pasted number into a plain decimal: "1,250.50" → "1250.50", "1 250,5" with a
 * comma decimal → "1250.5", "12%" → "12". Returns null when it isn't a number.
 */
export function parseNumberCell(text: string, decimalComma = false): string | null {
  let t = text.trim().replace(/[%\s  ']/g, "");
  if (!t) return null;
  t = t.replace(/^[^\d.,+-]+/, ""); // drop a leading currency symbol
  if (decimalComma) t = t.replace(/\./g, "").replace(",", ".");
  else if (/,\d{1,2}$/.test(t) && !t.includes(".") && (t.match(/,/g) ?? []).length === 1 && !/^\d{1,3},\d{3}$/.test(t)) t = t.replace(",", ".");
  else t = t.replace(/,/g, "");
  return Dec.isDecimal(t) ? dec(t).toString() : null;
}

export type CellErrors = Partial<Record<GridColumn | "product_id", string>>;

/** Per-cell validation, the same rules the server applies (pricing.py, ADR 0023). */
export function validateRow(r: QuoteGridRow): CellErrors {
  const e: CellErrors = {};
  if (!r.product_id && !r.description.trim()) e.description = "Choose a product or describe the line.";
  const qty = parseNumberCell(r.quantity);
  if (!r.quantity.trim()) e.quantity = "Enter a quantity.";
  else if (qty === null || !dec(qty).isPositive()) e.quantity = "Quantities must be more than zero.";
  if (!r.unit.trim()) e.unit = "Enter the unit.";
  if (r.unit_price.trim()) {
    const p = parseNumberCell(r.unit_price);
    if (p === null) e.unit_price = "Enter a number.";
    else if (dec(p).isNegative()) e.unit_price = "Prices can't be negative.";
    else if (dec(p).hasMoreDigitsThan(4)) e.unit_price = "Unit prices keep up to 4 decimals.";
  }
  if (r.discount_pct.trim()) {
    const p = parseNumberCell(r.discount_pct);
    if (p === null || dec(p).isNegative() || dec(p).gt(100)) e.discount_pct = "Percentages must be between 0 and 100.";
  }
  if (r.unit_cost.trim()) {
    const c = parseNumberCell(r.unit_cost);
    if (c === null) e.unit_cost = "Enter a number.";
    else if (dec(c).isNegative()) e.unit_cost = "Costs can't be negative.";
  }
  return e;
}

export function validateRows(rows: readonly QuoteGridRow[]): Record<string, CellErrors> {
  const out: Record<string, CellErrors> = {};
  for (const r of rows) {
    if (isBlankRow(r)) continue;
    const e = validateRow(r);
    if (Object.keys(e).length) out[r.key] = e;
  }
  return out;
}

/** Grid rows → `lines` for create/update (blank rows dropped; costs left out when hidden). */
export function linesFromRows(rows: readonly QuoteGridRow[], opts: { includeCosts: boolean }): QuotationLineIn[] {
  return rows
    .filter((r) => !isBlankRow(r))
    .map((r) => ({
      product_id: r.product_id,
      description: r.description.trim(),
      packing: r.packing.trim() || null,
      quantity: parseNumberCell(r.quantity) ?? r.quantity,
      unit: r.unit.trim(),
      unit_price: parseNumberCell(r.unit_price),
      discount_pct: parseNumberCell(r.discount_pct) ?? "0",
      price_source: r.price_source,
      price_source_ref: r.price_source === "price_list" ? r.price_source_ref : null,
      ...(opts.includeCosts ? { unit_cost: parseNumberCell(r.unit_cost), supplier_id: r.supplier_id } : {}),
    }));
}

/**
 * Paste from Excel (tab-separated rows) into the grid with a column mapping. A header row is
 * recognised and used for the mapping when `columns` isn't given.
 */
export function parsePaste(text: string, columns?: readonly (GridColumn | null)[]): { rows: QuoteGridRow[]; columns: (GridColumn | null)[] } {
  const lines = text.replace(/\r\n?/g, "\n").split("\n").filter((l) => l.trim().length);
  if (!lines.length) return { rows: [], columns: [...(columns ?? [])] };
  let cols = columns ? [...columns] : null;
  let body = lines;
  if (!cols) {
    const guess = lines[0].split("\t").map(guessColumn);
    if (guess.some((g) => g !== null)) {
      cols = guess;
      body = lines.slice(1);
    } else {
      cols = ["description", "quantity", "unit", "unit_price", "discount_pct"];
    }
  }
  const rows = body.map((line) => {
    const cells = line.split("\t");
    const row = emptyGridRow();
    cols!.forEach((c, i) => {
      if (!c) return;
      const v = (cells[i] ?? "").trim();
      row[c] = c === "quantity" || c === "unit_price" || c === "discount_pct" || c === "unit_cost" ? (parseNumberCell(v) ?? v) : v;
    });
    return row;
  });
  return { rows, columns: cols };
}

const HEADER_HINTS: [RegExp, GridColumn][] = [
  [/^(desc|item|product|goods|article)/i, "description"],
  [/^(pack)/i, "packing"],
  [/^(qty|quantity|qnty|pcs|amount of)/i, "quantity"],
  [/^(unit|uom|u\/m)$/i, "unit"],
  [/(unit ?price|rate|price)/i, "unit_price"],
  [/(disc)/i, "discount_pct"],
  [/(cost)/i, "unit_cost"],
];

function guessColumn(header: string): GridColumn | null {
  const h = header.trim();
  for (const [re, col] of HEADER_HINTS) if (re.test(h)) return col;
  return null;
}

/* ------------------------------------------------------------------ live totals */

export interface QuoteTerms {
  currency: string;
  incoterm: IncotermCode | null;
  freight_amount: string;
  insurance_amount: string;
  insurance_rate_pct: string;
  insurance_cover_pct: string;
  discount_pct: string;
  discount_amount: string;
}

export interface LiveTotals {
  amounts: PricedAmounts | null;
  /** The pricing error to show in the totals bar (the server would answer 422 with it). */
  error: string | null;
  /** What still blocks sending ("the price on line 2, freight"). */
  missingText: string | null;
  /** Which charges the Incoterm carries (the editor shows/hides the inputs). */
  charges: ReturnType<typeof chargeRules>;
}

/** The running total bar: exactly the amounts the server will store, as the person types. */
export function liveTotals(rows: readonly QuoteGridRow[], terms: QuoteTerms): LiveTotals {
  const charges = chargeRules(terms.incoterm);
  const lines = rows.filter((r) => !isBlankRow(r));
  if (!lines.length) return { amounts: null, error: null, missingText: "lines", charges };
  if (minorUnits(terms.currency) === null) return { amounts: null, error: `${terms.currency || "—"} isn't a currency we can price in.`, missingText: null, charges };
  try {
    const amounts = reprice({
      currency: terms.currency,
      incoterm: terms.incoterm,
      lines: lines.map((r) => ({
        quantity: parseNumberCell(r.quantity) ?? "0",
        unit_price: parseNumberCell(r.unit_price),
        discount_pct: parseNumberCell(r.discount_pct) ?? "0",
        unit_cost: parseNumberCell(r.unit_cost),
      })),
      freight: parseNumberCell(terms.freight_amount),
      insurance: parseNumberCell(terms.insurance_amount),
      insurance_rate_pct: parseNumberCell(terms.insurance_rate_pct),
      insurance_cover_pct: parseNumberCell(terms.insurance_cover_pct) ?? "110",
      discount_pct: parseNumberCell(terms.discount_pct),
      discount_amount: parseNumberCell(terms.discount_amount),
    });
    return { amounts, error: null, missingText: amounts.pricing_missing.length ? missingText(amounts.pricing_missing) : null, charges };
  } catch (err) {
    if (err instanceof IncompletePricingError) return { amounts: null, error: null, missingText: missingText(err.missing), charges };
    if (err instanceof PricingError) return { amounts: null, error: err.message, missingText: null, charges };
    throw err;
  }
}

/** Editor terms from a saved quotation. */
export function termsFrom(q: Pick<Quotation, "currency" | "incoterm" | "freight_amount" | "insurance_amount" | "insurance_rate_pct" | "insurance_cover_pct" | "discount_pct" | "discount_amount">): QuoteTerms {
  return {
    currency: q.currency,
    incoterm: q.incoterm,
    freight_amount: editorDecimal(q.freight_amount),
    insurance_amount: editorDecimal(q.insurance_amount),
    insurance_rate_pct: editorDecimal(q.insurance_rate_pct),
    insurance_cover_pct: editorDecimal(q.insurance_cover_pct ?? "110"),
    discount_pct: editorDecimal(q.discount_pct),
    discount_amount: editorDecimal(q.discount_amount),
  };
}

/** Editor state → PATCH body (only what the person may change on a draft). */
export function updateBody(rows: readonly QuoteGridRow[], terms: QuoteTerms, header: Partial<Pick<Quotation, "customer_id" | "incoterm_place" | "payment_terms" | "payment_term_id" | "valid_until" | "notes">>, opts: { includeCosts: boolean }): QuotationUpdate {
  const n = (v: string) => parseNumberCell(v);
  return {
    ...header,
    currency: terms.currency,
    incoterm: terms.incoterm,
    freight_amount: n(terms.freight_amount),
    insurance_amount: n(terms.insurance_amount),
    insurance_rate_pct: n(terms.insurance_rate_pct),
    insurance_cover_pct: n(terms.insurance_cover_pct) ?? "110",
    discount_pct: n(terms.discount_pct),
    discount_amount: n(terms.discount_amount),
    lines: linesFromRows(rows, opts),
  };
}

/* ------------------------------------------------------------------ readiness and actions */

export interface Problem {
  code: string;
  message: string;
}

/** Why "Send" would be refused — the server's `_send` checks, in its words. */
export function sendReadiness(q: Pick<Quotation, "status" | "archived_at" | "pricing_status" | "pricing_missing" | "incoterm" | "incoterm_place" | "valid_until" | "margin_approval">, today: string): { ready: boolean; problems: Problem[] } {
  const problems: Problem[] = [];
  if (q.archived_at) problems.push({ code: "archived", message: "This quotation is archived. Restore it first." });
  if (!canTransition(QUOTATION_TRANSITIONS, q.status, "sent")) problems.push({ code: "bad_transition", message: `A ${statusLabel(q.status).toLowerCase()} quotation can't be sent.` });
  if (q.pricing_status !== "complete") problems.push({ code: "pricing_incomplete", message: `Finish the pricing before sending. Still missing: ${missingText(q.pricing_missing)}.` });
  const place = validateIncoterm(q.incoterm ?? "", q.incoterm_place)[0];
  if (q.incoterm && place) problems.push({ code: place.code, message: place.message });
  if (!q.valid_until) problems.push({ code: "expiry_needs_date", message: "Set how long the quotation is valid before sending it." });
  else if (q.valid_until < today) problems.push({ code: "validity_past", message: "The validity date has already passed. Choose a later date." });
  if (q.margin_approval?.required) {
    problems.push({
      code: "below_margin_floor",
      message: q.margin_approval.status === "requested" ? "The margin is below the floor; approval is requested." : "The margin is below the floor. Ask an approver to approve it first.",
    });
  }
  return { ready: problems.length === 0, problems };
}

/** Why "Convert to sales order" (accept) would be refused. */
export function acceptReadiness(q: Pick<Quotation, "status" | "archived_at" | "valid_until" | "lines" | "margin_approval">, today: string): { ready: boolean; problems: (Problem & { lines?: number[] })[] } {
  const problems: (Problem & { lines?: number[] })[] = [];
  if (q.archived_at) problems.push({ code: "archived", message: "This quotation is archived. Restore it first." });
  if (q.status !== "sent") problems.push({ code: "bad_transition", message: "Only a sent quotation can be accepted." });
  if (q.valid_until && q.valid_until < today) problems.push({ code: "quotation_expired", message: `This quotation expired on ${q.valid_until}. Revise it before accepting.` });
  if (q.margin_approval?.required) problems.push({ code: "below_margin_floor", message: "The margin is below the floor. Ask an approver to approve it first." });
  const unmatched = q.lines.filter((l) => !l.product_id).map((l) => l.line_no);
  if (unmatched.length) problems.push({ code: "lines_need_products", message: "Match every line to a product before accepting.", lines: unmatched });
  return { ready: problems.length === 0, problems };
}

export interface ActionState {
  allowed: boolean;
  reason?: string;
}

export interface QuotationActions {
  edit: ActionState;
  send: ActionState;
  markExpired: ActionState;
  revise: ActionState;
  convert: ActionState;
  reject: ActionState;
  recordResponse: ActionState;
  requestMarginApproval: ActionState;
  decideMargin: ActionState;
  archive: ActionState;
  restore: ActionState;
  costSheet: ActionState;
  preview: ActionState;
  draftWithAi: ActionState;
}

export interface QuotationActionContext {
  canWrite: boolean;
  canDecideApprovals: boolean;
  canRestore: boolean;
  canSeeCosts: boolean;
  aiEnabled: boolean;
  today: string;
}

export function quotationActions(q: Quotation, ctx: QuotationActionContext): QuotationActions {
  const no = (reason: string): ActionState => ({ allowed: false, reason });
  const ok: ActionState = { allowed: true };
  const preview = ok;
  if (q.archived_at) {
    const a = no("This quotation is archived. Restore it first.");
    return { edit: a, send: a, markExpired: a, revise: a, convert: a, reject: a, recordResponse: a, requestMarginApproval: a, decideMargin: a, archive: a, restore: ctx.canRestore ? ok : no("Only owners and admins can restore."), costSheet: a, preview, draftWithAi: a };
  }
  const ro = no("Your role can view quotations but not change them.");
  const w = (s: ActionState) => (ctx.canWrite ? s : ro);
  const draft = QUOTATION_EDITABLE.has(q.status);
  const send = sendReadiness(q, ctx.today);
  const accept = acceptReadiness(q, ctx.today);
  const below = !!q.margin_approval?.below_floor;
  const requested = q.margin_approval?.status === "requested";
  return {
    edit: w(draft ? ok : no(`This quotation can't be changed once it is ${statusLabel(q.status).toLowerCase()}. Revise it instead.`)),
    send: w(send.ready ? ok : no(send.problems[0].message)),
    markExpired: w(q.status === "sent" ? ok : no("Only a sent quotation can expire.")),
    revise: w(REVISABLE.has(q.status) ? ok : no("Only a sent, rejected or expired quotation can be revised.")),
    convert: w(accept.ready ? ok : no(accept.problems[0].message)),
    reject: w(q.status === "sent" ? ok : no("Only a sent quotation can be rejected.")),
    recordResponse: w(q.status === "sent" ? ok : no("Record a buyer's response on a sent quotation.")),
    requestMarginApproval: w(
      !MARGIN_STATUSES.has(q.status)
        ? no("Margin approval applies to draft and sent quotations only.")
        : !below
          ? no("This quotation's margin isn't below the floor; no approval is needed.")
          : requested
            ? no("Approval is already requested.")
            : q.margin_approval?.required
              ? ok
              : no("This margin is already approved."),
    ),
    decideMargin: ctx.canDecideApprovals ? (requested ? ok : no("Request the approval before deciding on it.")) : no("Your role can't approve margins."),
    archive: w(draft ? ok : no("Only a draft quotation can be archived. Reject, expire or revise it instead.")),
    restore: no("This quotation isn't archived."),
    costSheet: ctx.canSeeCosts ? ok : no("Your role can't see supplier costs."),
    preview,
    draftWithAi: w(!ctx.aiEnabled ? no("Draft with AI is switched off for your workspace.") : draft ? ok : no("Only a draft can be filled by AI.")),
  };
}

/* ------------------------------------------------------------------ indicators */

export function quotationStatus(q: Pick<QuotationRow, "status">): { label: string; tone: Tone } {
  return { label: statusLabel(q.status), tone: statusTone(q.status) };
}

/** Whole days between two YYYY-MM-DD dates (b − a). */
export function daysBetween(a: string, b: string): number {
  return Math.round((Date.parse(`${b}T00:00:00Z`) - Date.parse(`${a}T00:00:00Z`)) / 86_400_000);
}

/** QUO-01 "expiring soon": valid for 3 days or less (a quotation is valid all of its last day). */
export const EXPIRING_SOON_DAYS = 3;

export function validity(q: Pick<Quotation, "status" | "valid_until">, today: string): { daysLeft: number | null; expiringSoon: boolean; expired: boolean; tone: Tone; label: string } {
  if (!q.valid_until) return { daysLeft: null, expiringSoon: false, expired: false, tone: "neutral", label: "No validity set" };
  const days = daysBetween(today, q.valid_until);
  const live = q.status === "sent" || q.status === "draft";
  const expired = days < 0;
  const soon = live && !expired && days <= EXPIRING_SOON_DAYS;
  const label = expired ? `Expired ${-days} ${-days === 1 ? "day" : "days"} ago` : days === 0 ? "Valid until today" : `Valid ${days} more ${days === 1 ? "day" : "days"}`;
  return { daysLeft: days, expiringSoon: soon, expired, tone: expired && live ? "block" : soon ? "warn" : "neutral", label };
}

export function marginIndicator(q: Pick<Quotation, "margin_pct" | "margin_amount" | "currency" | "costs_visible" | "margin_approval">): { visible: boolean; pct: string | null; amount: Money | null; tone: Tone; label: string } {
  if (q.costs_visible === false) return { visible: false, pct: null, amount: null, tone: "neutral", label: "Hidden for your role" };
  if (q.margin_pct === null || q.margin_pct === undefined) return { visible: true, pct: null, amount: null, tone: "neutral", label: "Add costs to see the margin" };
  const a = q.margin_approval;
  const tone: Tone = a?.required ? "block" : a?.below_floor ? "warn" : "ok";
  const label = a?.required ? (a.status === "requested" ? "Below floor · approval requested" : "Below floor") : a?.below_floor ? "Below floor · approved" : "Margin";
  return { visible: true, pct: q.margin_pct, amount: q.margin_amount ? { amount: q.margin_amount, currency: q.currency } : null, tone, label };
}

/* ------------------------------------------------------------------ version compare (QUO-06) */

export interface FieldChange {
  field: string;
  label: string;
  from: string | null;
  to: string | null;
}

export interface LineChange {
  kind: "added" | "removed" | "changed";
  line_no: number;
  description: string;
  changes: FieldChange[];
}

const HEADER_FIELDS: [keyof Quotation, string][] = [
  ["currency", "Currency"],
  ["incoterm", "Incoterm"],
  ["incoterm_place", "Named place"],
  ["payment_terms", "Payment terms"],
  ["valid_until", "Valid until"],
  ["freight_amount", "Freight"],
  ["insurance_amount", "Insurance"],
  ["insurance_rate_pct", "Insurance rate %"],
  ["discount_pct", "Discount %"],
  ["discount_amount", "Discount"],
  ["total_amount", "Total"],
  ["margin_pct", "Margin %"],
  ["notes", "Notes"],
];

const LINE_FIELDS: [keyof QuotationLine, string][] = [
  ["description", "Description"],
  ["packing", "Packing"],
  ["quantity", "Quantity"],
  ["unit", "Unit"],
  ["unit_price", "Unit price"],
  ["discount_pct", "Discount %"],
  ["line_total", "Line total"],
];

function same(a: unknown, b: unknown): boolean {
  if (a === b) return true;
  if (typeof a === "string" && typeof b === "string" && Dec.isDecimal(a) && Dec.isDecimal(b)) return dec(a).eq(b);
  return (a ?? null) === (b ?? null);
}

const txt = (v: unknown) => (v === null || v === undefined || v === "" ? null : String(v));

/** Side-by-side diff of two revisions: header fields, then lines matched by product (else line number). */
export function compareVersions(older: Quotation, newer: Quotation): { header: FieldChange[]; lines: LineChange[] } {
  const header = HEADER_FIELDS.filter(([k]) => !same(older[k], newer[k])).map(([k, label]) => ({ field: String(k), label, from: txt(older[k]), to: txt(newer[k]) }));
  const keyOf = (l: QuotationLine) => l.product_id ?? `#${l.line_no}`;
  const before = new Map(older.lines.map((l) => [keyOf(l), l]));
  const after = new Map(newer.lines.map((l) => [keyOf(l), l]));
  const lines: LineChange[] = [];
  for (const [k, n] of after) {
    const o = before.get(k);
    if (!o) {
      lines.push({ kind: "added", line_no: n.line_no, description: n.description, changes: [] });
      continue;
    }
    const changes = LINE_FIELDS.filter(([f]) => !same(o[f], n[f])).map(([f, label]) => ({ field: String(f), label, from: txt(o[f]), to: txt(n[f]) }));
    if (changes.length) lines.push({ kind: "changed", line_no: n.line_no, description: n.description, changes });
  }
  for (const [k, o] of before) if (!after.has(k)) lines.push({ kind: "removed", line_no: o.line_no, description: o.description, changes: [] });
  lines.sort((a, b) => a.line_no - b.line_no);
  return { header, lines };
}

/* ------------------------------------------------------------------ buyer responses (QUO-08) */

export interface ResponseFormLine {
  line_id: string;
  decision: ResponseDecision;
  counter_unit_price: string;
  counter_quantity: string;
  note: string;
}

export function emptyResponseForm(q: Pick<Quotation, "lines">): ResponseFormLine[] {
  return q.lines.map((l) => ({ line_id: l.id, decision: "accepted", counter_unit_price: "", counter_quantity: "", note: "" }));
}

/** Validate like the API (counter needs a price or a quantity; others carry neither). */
export function validateResponse(lines: readonly ResponseFormLine[]): Record<string, string> {
  const e: Record<string, string> = {};
  lines.forEach((l, i) => {
    const price = l.counter_unit_price.trim();
    const qty = l.counter_quantity.trim();
    if (l.decision === "counter") {
      if (!price && !qty) e[`lines.${i}`] = "A counter-offer needs a price or a quantity.";
      if (price && (parseNumberCell(price) === null || dec(parseNumberCell(price)!).isNegative())) e[`lines.${i}.counter_unit_price`] = "Enter a price of zero or more.";
      if (qty && (parseNumberCell(qty) === null || !dec(parseNumberCell(qty)!).isPositive())) e[`lines.${i}.counter_quantity`] = "Quantities must be more than zero.";
    }
  });
  return e;
}

export function responseBody(lines: readonly ResponseFormLine[], meta: Pick<QuotationResponseCreate, "channel" | "note" | "received_at"> = {}): QuotationResponseCreate {
  return {
    ...meta,
    lines: lines.map((l) => ({
      line_id: l.line_id,
      decision: l.decision,
      counter_unit_price: l.decision === "counter" ? parseNumberCell(l.counter_unit_price) : null,
      counter_quantity: l.decision === "counter" ? parseNumberCell(l.counter_quantity) : null,
      note: l.note.trim() || null,
    })),
  };
}

/** The outcome the server will compute from the per-line decisions. */
export function previewOutcome(decisions: readonly ResponseDecision[]): "accepted" | "rejected" | "countered" | "mixed" {
  const kinds = new Set(decisions);
  if (kinds.size === 1 && kinds.has("accepted")) return "accepted";
  if (kinds.size === 1 && kinds.has("rejected")) return "rejected";
  if (kinds.has("counter") && !kinds.has("accepted")) return "countered";
  return "mixed";
}

/** QUO-05 "Revise from counter-offer": the revision's lines and totals before creating it. */
export function counterOfferPreview(q: Quotation, response: QuotationResponse): { lines: { line_no: number; description: string; from: { quantity: string; unit_price: string | null }; to: { quantity: string; unit_price: string | null } }[]; total: PricedAmounts | null } {
  const lines = q.lines.map((l) => {
    const a = response.lines.find((x) => x.line_no === l.line_no && x.decision === "counter");
    return { line_no: l.line_no, description: l.description, from: { quantity: l.quantity, unit_price: l.unit_price }, to: { quantity: a?.counter_quantity ?? l.quantity, unit_price: a?.counter_unit_price ?? l.unit_price } };
  });
  let total: PricedAmounts | null = null;
  try {
    total = reprice({
      currency: q.currency,
      incoterm: q.incoterm,
      lines: lines.map((l, i) => ({ quantity: l.to.quantity, unit_price: l.to.unit_price, discount_pct: q.lines[i].discount_pct, unit_cost: q.lines[i].unit_cost ?? null })),
      freight: q.freight_amount,
      insurance: q.insurance_amount,
      insurance_rate_pct: q.insurance_rate_pct,
      insurance_cover_pct: q.insurance_cover_pct,
      discount_pct: q.discount_pct,
      discount_amount: q.discount_amount,
    });
  } catch {
    total = null;
  }
  return { lines, total };
}

/* ------------------------------------------------------------------ convert to sales order (QUO-09) */

export interface ConvertForm {
  customer_po_number: string;
  customer_po_date: string;
  payment_method: PaymentMethod | "";
  advance_mode: "none" | "pct" | "amount";
  advance_pct: string;
  advance_amount: string;
  latest_ship_date: string;
  issue_pi: boolean;
}

/** Defaults from the quotation's payment term ("30% advance…" → 30%). */
export function convertDefaults(q: Pick<Quotation, "payment_terms" | "payment_term_snapshot">): ConvertForm {
  const snapAdvance = q.payment_term_snapshot?.components.find((c) => c.kind === "advance")?.percent ?? null;
  const textAdvance = /(\d{1,3}(?:\.\d+)?)\s*%\s*advance/i.exec(q.payment_terms ?? "")?.[1] ?? null;
  const advance = snapAdvance ?? textAdvance;
  const lc = /\bLC\b|letter of credit/i.test(q.payment_terms ?? "");
  return {
    customer_po_number: "",
    customer_po_date: "",
    payment_method: lc ? "lc_sight" : advance ? (advance === "100" ? "advance" : "mixed") : "",
    advance_mode: advance ? "pct" : "none",
    advance_pct: advance ? dec(advance).toString() : "",
    advance_amount: "",
    latest_ship_date: "",
    issue_pi: false,
  };
}

export function validateConvert(f: ConvertForm, q: Pick<Quotation, "total_amount" | "currency">): Record<string, string> {
  const e: Record<string, string> = {};
  if (f.customer_po_date && !/^\d{4}-\d{2}-\d{2}$/.test(f.customer_po_date)) e.customer_po_date = "Choose a date.";
  if (f.advance_mode === "pct") {
    const p = parseNumberCell(f.advance_pct);
    if (p === null || dec(p).isNegative() || dec(p).gt(100)) e.advance_pct = "Percentages must be between 0 and 100.";
  }
  if (f.advance_mode === "amount") {
    const a = parseNumberCell(f.advance_amount);
    if (a === null || dec(a).isNegative()) e.advance_amount = "Enter an amount of zero or more.";
    else if (dec(a).hasMoreDigitsThan(minorUnits(q.currency) ?? 2)) e.advance_amount = `${q.currency} amounts can't have that many decimal places.`;
    else if (q.total_amount && dec(a).gt(q.total_amount)) e.advance_amount = "The advance can't be more than the order total.";
  }
  return e;
}

export function acceptBody(f: ConvertForm): QuotationAccept {
  return {
    customer_po_number: f.customer_po_number.trim() || null,
    customer_po_date: f.customer_po_date || null,
    payment_method: f.payment_method || null,
    advance_pct: f.advance_mode === "pct" ? parseNumberCell(f.advance_pct) : null,
    advance_amount: f.advance_mode === "amount" ? parseNumberCell(f.advance_amount) : null,
    latest_ship_date: f.latest_ship_date || null,
    issue_pi: f.issue_pi,
  };
}

export { isIncoterm };
