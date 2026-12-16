/**
 * Pure stock logic: receipt line checks and receiving progress per PO line, lot availability and expiry, FEFO
 * allocation suggestions, stock summaries by product, and the certificate-of-analysis verdict (spec vs results).
 * Receiving rules are the backend's (ADR 0139); the checks here only give early feedback in the form.
 */
import { add, cmp, dec, max, min, mul, sub, sum, toPlain, tryDec, type Dec, type DecInput } from "@/lib/api/products/decimal";
import { isApiError } from "@/lib/api/core/errors";
import type { Issue } from "@/lib/api/products/logic";
import type { ProductSpec } from "@/lib/api/products/types";
import type { SpecParameter, SpecRevision } from "@/lib/api/products/types";
import type { CoaResult, Disposition, GoodsReceiptCreate, GoodsReceiptDetail, InspectionOutcome, InspectionResultIn, Lot, LotCoa, ReceiptLineForm, StockRow } from "./types";

/** Over-receipt tolerance on the ordered quantity (a supplier may ship a little more; beyond this it's refused). */
export const OVER_RECEIPT_TOLERANCE_PCT = "5";
/** Lots expiring within this many days are flagged. */
export const EXPIRY_WARN_DAYS = 90;


/* ================================================================ receiving */

export interface ReceiptLineContext {
  ordered: string;
  /** Accepted so far on posted receipts for this PO line. */
  acceptedSoFar: string;
  tolerancePct?: string;
}

/** Checks one receipt line (GRN-01): received > 0, accepted + rejected = received, a reason for rejects, within tolerance, dates in order. */
export function checkReceiptLine(l: ReceiptLineForm, ctx: ReceiptLineContext, i = 0): Issue[] {
  const issues: Issue[] = [];
  const f = (k: string) => `lines.${i}.${k}`;
  const rec = tryDec(l.received_qty);
  const acc = tryDec(l.accepted_qty);
  const rej = tryDec(l.rejected_qty || "0");
  if (!rec || cmp(rec, 0) <= 0) issues.push({ code: "received_positive", field: f("received_qty") });
  if (!acc || cmp(acc, 0) < 0) issues.push({ code: "number_invalid", field: f("accepted_qty") });
  if (!rej || cmp(rej, 0) < 0) issues.push({ code: "number_invalid", field: f("rejected_qty") });
  if (rec && acc && rej && cmp(add(acc, rej), rec) !== 0) issues.push({ code: "qty_mismatch", field: f("accepted_qty"), params: { received: toPlain(rec) } });
  if (rej && cmp(rej, 0) > 0 && !l.rejection_reason?.trim()) issues.push({ code: "rejection_reason_required", field: f("rejection_reason") });
  if (acc) {
    const limit = mul(ctx.ordered, add(1, mul(ctx.tolerancePct ?? OVER_RECEIPT_TOLERANCE_PCT, "0.01")));
    const after = add(ctx.acceptedSoFar, acc);
    if (cmp(after, limit) > 0) issues.push({ code: "over_receipt", field: f("accepted_qty"), params: { ordered: toPlain(ctx.ordered), left: toPlain(max(sub(limit, ctx.acceptedSoFar), 0)) } });
  }
  if (l.mfg_date && l.expiry_date && l.expiry_date < l.mfg_date) issues.push({ code: "expiry_before_mfg", field: f("expiry_date") });
  return issues;
}

export type ReceiptState = "none" | "partial" | "complete" | "over";

export interface LineProgress {
  purchase_order_line_id: string;
  ordered: string;
  received: string;
  accepted: string;
  rejected: string;
  /** Ordered − accepted, never negative. */
  outstanding: string;
  state: ReceiptState;
}

/** Receiving progress of each PO line over posted receipts (the PO record's Receipts tab). */
export function receiptProgress(poLines: readonly { id: string; quantity: string }[], receipts: readonly Pick<GoodsReceiptDetail, "status" | "lines">[]): LineProgress[] {
  const posted = receipts.filter((r) => r.status === "posted").flatMap((r) => r.lines);
  return poLines.map((pl) => {
    const mine = posted.filter((l) => l.purchase_order_line_id === pl.id);
    const received = sum(mine.map((l) => l.received_qty));
    const accepted = sum(mine.map((l) => l.accepted_qty));
    const rejected = sum(mine.map((l) => l.rejected_qty));
    const c = cmp(accepted, pl.quantity);
    const state: ReceiptState = cmp(accepted, 0) === 0 ? "none" : c < 0 ? "partial" : c === 0 ? "complete" : "over";
    return { purchase_order_line_id: pl.id, ordered: pl.quantity, received: toPlain(received), accepted: toPlain(accepted), rejected: toPlain(rejected), outstanding: toPlain(max(sub(pl.quantity, accepted), 0)), state };
  });
}

/** The receipt form's defaults: what's still outstanding per line, all accepted. */
export function receiptDraft(progress: readonly LineProgress[]): ReceiptLineForm[] {
  return progress
    .filter((p) => cmp(p.outstanding, 0) > 0)
    .map((p) => ({ purchase_order_line_id: p.purchase_order_line_id, received_qty: p.outstanding, accepted_qty: p.outstanding, rejected_qty: "0", rejection_reason: null, batch_no: null, mfg_date: null, expiry_date: null }));
}

export interface ReceiptHeader {
  purchase_order_id: string;
  received_on: string;
  /** The warehouse (a location) the goods arrived in. */
  location_id: string;
  /** Bin or bay, free text. */
  location_label?: string | null;
  delivery_reference?: string | null;
  notes?: string | null;
}

const blank = (v: string | null | undefined): string | null => (v && v.trim() ? v.trim() : null);

/**
 * The `GoodsReceiptCreate` body from the form: receives into a warehouse, quantities in the PO line's unit (`unit`
 * omitted), and a lot `{batch_number, manufactured_on, expires_on}` or null when all three are empty. No lot number
 * is sent: the backend numbers lots.
 */
export function toReceiptCreate(header: ReceiptHeader, lines: readonly ReceiptLineForm[]): GoodsReceiptCreate {
  return {
    purchase_order_id: header.purchase_order_id,
    received_on: header.received_on,
    destination: "warehouse",
    location_id: header.location_id,
    ...(blank(header.location_label) ? { location_label: blank(header.location_label) } : {}),
    ...(blank(header.delivery_reference) ? { delivery_reference: blank(header.delivery_reference) } : {}),
    ...(blank(header.notes) ? { notes: blank(header.notes) } : {}),
    lines: lines.map((l) => {
      const batch = blank(l.batch_no);
      const mfg = blank(l.mfg_date);
      const exp = blank(l.expiry_date);
      return {
        purchase_order_line_id: l.purchase_order_line_id,
        received_qty: l.received_qty,
        accepted_qty: l.accepted_qty,
        rejected_qty: l.rejected_qty || "0",
        rejection_reason: blank(l.rejection_reason),
        lot: batch || mfg || exp ? { batch_number: batch, manufactured_on: mfg, expires_on: exp } : null,
      };
    }),
  };
}

/** Business errors that name a line (`details.line`, 1-based) and carry a sentence written for that line. */
const LINE_CODES: ReadonlySet<string> = new Set(["po_line_not_found", "quantities_dont_add_up", "rejection_reason", "expired_on_receipt", "over_receipt"]);

export interface ReceiptLineError {
  /** The form field the message belongs to, when the backend named one (`lines.N.<field>`). */
  field?: string;
  message: string;
}

/**
 * Problems of a failed post, by line index (0-based). Request-validation errors arrive as `errors[]` and
 * `fieldErrors` keys `lines.N.<field>`; the backend's business errors carry `details.line` (1-based) and a sentence
 * (`detail`) that is already localised, so it is shown as is. `translate` maps a message that is an issue code.
 */
export function receiptLineErrors(err: unknown, translate: (message: string) => string = (m) => m): Record<number, ReceiptLineError> {
  const out: Record<number, ReceiptLineError> = {};
  if (!isApiError(err)) return out;
  for (const [key, message] of Object.entries(err.fieldErrors)) {
    const m = /^lines\.(\d+)\.(.+)$/.exec(key);
    if (m) out[Number(m[1])] ??= { field: m[2], message: translate(message) };
  }
  const line = err.problem.details?.line;
  if (typeof line === "number" && line >= 1 && err.code && LINE_CODES.has(err.code)) out[line - 1] ??= { message: err.message };
  return out;
}

/* ================================================================ lots */

export function freeOf(lot: Pick<Lot, "on_hand_qty" | "allocated_qty">): Dec {
  return max(sub(lot.on_hand_qty, lot.allocated_qty), 0);
}

export type ExpiryState = "none" | "ok" | "expiring" | "expired";

export function expiryState(expiry: string | null | undefined, today: string, warnDays = EXPIRY_WARN_DAYS): ExpiryState {
  if (!expiry) return "none";
  if (expiry < today) return "expired";
  const days = Math.round((Date.parse(`${expiry}T00:00:00Z`) - Date.parse(`${today}T00:00:00Z`)) / 86_400_000);
  return days <= warnDays ? "expiring" : "ok";
}

/** Only available lots can be reserved: not on hold or reversed, not expired, enough free. */
export function allocationIssue(lot: Pick<Lot, "status" | "expires_on" | "on_hand_qty" | "allocated_qty"> & { unit?: string }, quantity: DecInput, today: string): Issue | null {
  const q = tryDec(quantity);
  if (!q || cmp(q, 0) <= 0) return { code: "quantity_positive", field: "quantity" };
  if (lot.status !== "available") return { code: "lot_on_hold", params: { status: lot.status } };
  if (expiryState(lot.expires_on, today) === "expired") return { code: "lot_expired" };
  const free = freeOf(lot);
  if (cmp(q, free) > 0) return { code: "insufficient_stock", field: "quantity", params: { available: toPlain(free), unit: lot.unit ?? "" } };
  return null;
}

export interface FefoPick {
  lot_id: string;
  lot_no: string;
  quantity: string;
}

/**
 * First-expiry-first-out suggestion for STK-03: available, unexpired lots of the product in expiry order (no
 * expiry last, then oldest receipt), taking what's free until `quantity` is covered. `shortfall` > 0 when stock
 * isn't enough.
 */
export function suggestFefo(lots: readonly Lot[], productId: string, quantity: DecInput, today: string, locationId?: string | null): { picks: FefoPick[]; shortfall: string } {
  const eligible = lots
    .filter((l) => l.product_id === productId && (!locationId || l.location_id === locationId) && l.status === "available" && expiryState(l.expires_on, today) !== "expired" && cmp(freeOf(l), 0) > 0)
    .sort((a, b) => (a.expires_on ?? "9999-12-31").localeCompare(b.expires_on ?? "9999-12-31") || a.created_at.localeCompare(b.created_at));
  let left = dec(quantity);
  const picks: FefoPick[] = [];
  for (const l of eligible) {
    if (cmp(left, 0) <= 0) break;
    const take = min(freeOf(l), left);
    picks.push({ lot_id: l.id, lot_no: l.ref, quantity: toPlain(take) });
    left = sub(left, take);
  }
  return { picks, shortfall: toPlain(max(left, 0)) };
}

/** STK-01: one row per product over its lots (the mock's `GET /stock`). `blocked` is stock on hold or past expiry. */
export function stockByProduct(lots: readonly Lot[], today: string, includeEmpty = false): StockRow[] {
  const byProduct = new Map<string, Lot[]>();
  for (const l of lots) byProduct.set(l.product_id, [...(byProduct.get(l.product_id) ?? []), l]);
  const rows: StockRow[] = [];
  for (const [productId, ls] of byProduct) {
    const live = ls.filter((l) => cmp(l.on_hand_qty, 0) > 0);
    if (!live.length && !includeEmpty) continue;
    const expiries = live.map((l) => l.expires_on).filter((e): e is string => !!e).sort();
    const earliest = expiries[0] ?? null;
    rows.push({
      product_id: productId,
      product_sku: ls[0].product_sku,
      product_name: ls[0].product_name,
      unit: ls[0].unit,
      on_hand: toPlain(sum(live.map((l) => l.on_hand_qty))),
      allocated: toPlain(sum(live.map((l) => l.allocated_qty))),
      available: toPlain(sum(live.map((l) => l.available_qty))),
      blocked: toPlain(sum(live.filter((l) => l.status !== "available" || expiryState(l.expires_on, today) === "expired").map((l) => l.on_hand_qty))),
      lots: live.length,
      expires_on: earliest,
      expiry_state: earliest ? (expiryState(earliest, today) as "ok" | "expiring" | "expired") : "no_expiry",
    });
  }
  return rows.sort((a, b) => (a.product_name ?? "").localeCompare(b.product_name ?? ""));
}

/* ================================================================ certificate of analysis (QC-02) */

export type CoaVerdict = "pass" | "fail" | "missing" | "check";

export interface CoaRow {
  spec_id: string;
  parameter: string;
  method: string | null;
  unit: string | null;
  /** "0.785 – 0.7865", "≥ 99.9", "≤ 0.1", or the text requirement. */
  limit: { min: string | null; max: string | null; text: string | null };
  result: string | null;
  verdict: CoaVerdict;
}

/** A completed inspection is tied to its own spec revision. Never regrade it against today's limits. */
export function inspectedCoa(check: NonNullable<LotCoa["inspection"]>): ReturnType<typeof coaRows> {
  const rows = check.results.map<CoaRow>((r) => ({
    spec_id: r.spec_parameter_id,
    parameter: r.parameter,
    method: r.method,
    unit: null,
    limit: { min: null, max: null, text: r.specification },
    result: r.result && r.result_unit ? r.result + " " + r.result_unit : r.result,
    verdict: !r.result ? "missing" : r.outcome === "pass" || r.outcome === "fail" ? r.outcome : "check",
  }));
  return { rows, verdict: check.outcome, canGenerate: false };
}

/**
 * Spec vs results per parameter: numeric results inside [min, max] pass; outside fail; no result is missing;
 * a text requirement with a text result needs a person to check it. The certificate can be generated only when
 * nothing fails or is missing.
 */
export function coaRows(specs: readonly ProductSpec[], results: readonly CoaResult[]): { rows: CoaRow[]; verdict: "pass" | "fail" | "incomplete"; canGenerate: boolean } {
  const rows = [...specs]
    .sort((a, b) => a.position - b.position)
    .map<CoaRow>((s) => {
      const r = results.find((x) => x.spec_id === s.id);
      const limit = { min: s.min_value, max: s.max_value, text: s.text_limit };
      if (!r || (r.value === null && !r.text_value?.trim())) return { spec_id: s.id, parameter: s.parameter, method: s.method, unit: s.unit, limit, result: null, verdict: "missing" };
      if (r.value !== null) {
        const v = tryDec(r.value);
        if (!v) return { spec_id: s.id, parameter: s.parameter, method: s.method, unit: s.unit, limit, result: r.value, verdict: "fail" };
        const low = s.min_value ? cmp(v, s.min_value) >= 0 : true;
        const high = s.max_value ? cmp(v, s.max_value) <= 0 : true;
        const numeric = !!s.min_value || !!s.max_value;
        return { spec_id: s.id, parameter: s.parameter, method: s.method, unit: s.unit, limit, result: toPlain(v), verdict: !numeric ? "check" : low && high ? "pass" : "fail" };
      }
      return { spec_id: s.id, parameter: s.parameter, method: s.method, unit: s.unit, limit, result: r.text_value, verdict: s.min_value || s.max_value ? "fail" : "check" };
    });
  const anyFail = rows.some((r) => r.verdict === "fail");
  const anyMissing = rows.some((r) => r.verdict === "missing");
  return { rows, verdict: anyFail ? "fail" : anyMissing ? "incomplete" : "pass", canGenerate: rows.length > 0 && !anyFail && !anyMissing };
}

/* ================================================================ quality checks (QC-01) */

type SpecRev = Pick<SpecRevision, "id" | "grade" | "revision" | "status" | "effective_from" | "effective_to" | "archived_at">;

/** Versions whose period holds `day` (in force or superseded, never a draft or archived), newest revision first per grade (the backend's `applying_on`). */
export function specsOnDate<T extends SpecRev>(revisions: readonly T[], day: string): T[] {
  return revisions
    .filter((r) => (r.status === "active" || r.status === "superseded") && !r.archived_at && !!r.effective_from && r.effective_from <= day && (!r.effective_to || r.effective_to >= day))
    .sort((a, b) => a.grade.localeCompare(b.grade) || b.revision - a.revision);
}

/**
 * The version a check is judged against when none is chosen: the one in force on the inspection date. With versions
 * of several grades it is the product's own grade; with none of that grade the person must choose (`choose`).
 */
export function defaultSpec<T extends SpecRev>(revisions: readonly T[], day: string, productGrade?: string | null): { spec: T | null; choose: boolean } {
  let list = specsOnDate(revisions, day);
  if (new Set(list.map((r) => r.grade)).size > 1) {
    const own = list.filter((r) => r.grade === (productGrade || "Standard"));
    if (!own.length) return { spec: null, choose: true };
    list = own;
  }
  return { spec: list[0] ?? null, choose: false };
}

type InspectionEntry = { result: string; remarks: string };

export function needsInspectionResult(entry?: InspectionEntry): boolean {
  return !!entry?.remarks.trim() && !entry.result.trim();
}

/** A null result deletes the whole measurement, including remarks. Block the batch until the person resolves that conflict. */
export function resultsBody(typed: Readonly<Record<string, InspectionEntry>>, had: ReadonlySet<string> = new Set()): InspectionResultIn[] | null {
  const out: InspectionResultIn[] = [];
  for (const [spec_parameter_id, v] of Object.entries(typed)) {
    if (needsInspectionResult(v)) return null;
    const result = v.result.trim();
    if (result) out.push({ spec_parameter_id, result, remarks: v.remarks.trim() || null, confirmed: false });
    else if (had.has(spec_parameter_id)) out.push({ spec_parameter_id, result: null, confirmed: false });
  }
  return out;
}

/** Accepting goods whose outcome isn't a pass needs a reason (a concession): early feedback; the backend refuses with 422 `concession_reason_required`. */
export function concessionIssue(outcome: InspectionOutcome, disposition: Disposition | null, reason: string): Issue | null {
  return disposition === "accepted" && outcome !== "pass" && !reason.trim() ? { code: "concession_reason_required", field: "disposition_reason" } : null;
}

/** What a report-only parameter prints in `limitText` (the backend's own word; screens translate it). */
export const REPORT_ONLY = "Report";

/** How a parameter's limits print (the backend's `specification_text`): `99.5 to 100.5 %`, `>= 99.5 %`, `Complies`, or `Report`. */
export function limitText(p: Pick<SpecParameter, "kind" | "accepted_values" | "min_value" | "max_value" | "min_inclusive" | "max_inclusive" | "unit">): string {
  if (p.kind === "text") return p.accepted_values.length ? p.accepted_values.join(" / ") : REPORT_ONLY;
  const lo = tryDec(p.min_value);
  const hi = tryDec(p.max_value);
  if (!lo && !hi) return REPORT_ONLY;
  const unit = p.unit ? ` ${p.unit}` : "";
  if (lo && hi && p.min_inclusive && p.max_inclusive) return `${toPlain(lo)} to ${toPlain(hi)}${unit}`;
  const parts: string[] = [];
  if (lo) parts.push(`${p.min_inclusive ? ">=" : ">"} ${toPlain(lo)}`);
  if (hi) parts.push(`${p.max_inclusive ? "<=" : "<"} ${toPlain(hi)}`);
  return parts.join(" and ") + unit;
}
