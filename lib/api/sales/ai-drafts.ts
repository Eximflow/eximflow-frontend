/**
 * "Draft with AI" for the quotation and proforma editors (plan §6.3, API_PLAN `POST /ai/drafts`
 * {kind, subject}): the AI returns a filled form payload and a field-by-field summary; nothing is
 * saved. The person accepts all or per field (ghost values), then saves as usual.
 *
 * Mock mode only: in http mode these reject without a request (real drafts: lib/api/ai-drafts/form-drafts.ts).
 */
import { draftKindUnavailable } from "@/lib/api/ai-drafts";
import { getApiMode } from "@/lib/api/core/config";
import { dec } from "./decimal";
import { mocked } from "./adapter";
import { chargeRules } from "./incoterms";
import { reprice } from "./pricing";
import { customerById, productById, USD_PER } from "./fixtures/directory";
import { addDaysIso, nowIso, newId, salesDb } from "./mock/db";
import { conflict } from "./mock/errors";
import { requireQuotation, requireSalesOrder } from "./mock/records";
import type { PaymentMethod, QuotationUpdate, SalesOrderUpdate } from "./types";

export type AiDraftKind = "quotation" | "proforma";

export interface AiDraftRequest {
  kind: AiDraftKind;
  subject: { type: "quotation" | "sales_order"; id: string };
  /** Optional instruction from the person ("match last year's packing"). */
  instructions?: string | null;
}

export interface AiDraftSource {
  label: string;
  quote?: string | null;
  /** A record the value came from (an enquiry, an earlier order). */
  ref?: string | null;
}

export interface AiDraftField {
  /** Body path: "payment_terms", "lines.1.unit_price". */
  path: string;
  label: string;
  value: unknown;
  current: unknown;
  /** "0.92" → "92% confident". */
  confidence: string;
  /** One sentence: why this value (the "Why?" popover). */
  reason: string;
  sources: AiDraftSource[];
}

export interface AiDraft<P> {
  id: string;
  kind: AiDraftKind;
  subject: AiDraftRequest["subject"];
  payload: P;
  fields: AiDraftField[];
  summary: string;
  model: string;
  prompt_version: string;
  created_at: string;
}

export type QuotationDraftPayload = QuotationUpdate;
export type ProformaDraftPayload = Pick<SalesOrderUpdate, "advance_pct" | "payment_method" | "payment_terms" | "latest_ship_date" | "partial_shipment_allowed" | "transhipment_allowed" | "notes">;

/* ------------------------------------------------------------------ mock drafting */

function ensureAi() {
  if (!salesDb().settings.aiEnabled) throw conflict("This AI feature is switched off for your workspace.", { code: "ai_feature_disabled" });
}

function quotationDraft(id: string): AiDraft<QuotationDraftPayload> {
  const d = salesDb();
  const q = requireQuotation(id);
  if (q.status !== "draft") throw conflict("Only a draft can be filled by AI.", { code: "not_a_draft" });
  const req = q.requirement_id && d.requirements.has(q.requirement_id) ? d.requirements.get(q.requirement_id) : null;
  const customer = customerById(q.customer_id);
  const fields: AiDraftField[] = [];
  const payload: QuotationDraftPayload = {};
  const fromEnquiry: AiDraftSource[] = req ? [{ label: `Enquiry ${req.ref}`, ref: req.ref, quote: req.notes }] : [];

  if (!q.incoterm_place && (req?.incoterm_place || customer)) {
    const value = req?.incoterm_place ?? customer?.port ?? null;
    payload.incoterm_place = value;
    fields.push({ path: "incoterm_place", label: "Named place", value, current: q.incoterm_place, confidence: req?.incoterm_place ? "0.95" : "0.72", reason: req?.incoterm_place ? "The buyer named it in the enquiry." : "The buyer's usual port of discharge.", sources: fromEnquiry });
  }
  if (!q.payment_terms && customer) {
    payload.payment_terms = customer.payment_terms;
    fields.push({ path: "payment_terms", label: "Payment terms", value: customer.payment_terms, current: q.payment_terms, confidence: "0.9", reason: "The terms this buyer agreed on their last orders.", sources: [{ label: `${customer.name}, party record` }] });
  }

  const lines = q.lines.map((l, i) => {
    if (l.unit_price) return { ...l };
    const p = productById(l.product_id);
    if (!p) return { ...l };
    const price = dec(p.price_usd).div(USD_PER[q.currency] ?? "1").round(4).toString();
    fields.push({ path: `lines.${i}.unit_price`, label: `Line ${l.line_no} unit price`, value: price, current: null, confidence: "0.84", reason: `Last price this buyer accepted for ${p.sku}, in ${q.currency}.`, sources: [{ label: "Price history", ref: p.sku }] });
    return { ...l, unit_price: price };
  });
  if (fields.some((f) => f.path.startsWith("lines."))) {
    payload.lines = lines.map((l) => ({ product_id: l.product_id, description: l.description, packing: l.packing, quantity: l.quantity, unit: l.unit, unit_price: l.unit_price, discount_pct: l.discount_pct, unit_cost: l.unit_cost ?? null, supplier_id: l.supplier_id ?? null }));
  }

  const rules = chargeRules(q.incoterm);
  if (rules.freight === "required" && !q.freight_amount) {
    const goods = reprice({ currency: q.currency, incoterm: "EXW", lines: lines.map((l) => ({ quantity: l.quantity, unit_price: l.unit_price ?? "0", discount_pct: l.discount_pct })) }).subtotal_amount ?? "0";
    const value = dec(goods).mul("0.045").round(q.currency === "JPY" ? 0 : 2).toFixed(q.currency === "JPY" ? 0 : q.currency === "KWD" ? 3 : 2);
    payload.freight_amount = value;
    fields.push({ path: "freight_amount", label: "Freight", value, current: q.freight_amount, confidence: "0.68", reason: `Estimated from recent freight quotes on this lane (about 4.5% of goods value). Check this before sending.`, sources: [{ label: "Freight quotes, last 90 days" }] });
  }
  if (rules.insurance === "required" && !q.insurance_amount && !q.insurance_rate_pct) {
    payload.insurance_rate_pct = "0.15";
    fields.push({ path: "insurance_rate_pct", label: "Insurance rate %", value: "0.15", current: null, confidence: "0.9", reason: "The rate on your open marine policy, on 110% of the CIF value.", sources: [{ label: "Open cover policy" }] });
  }
  if (!q.valid_until) {
    const value = addDaysIso(30);
    payload.valid_until = value;
    fields.push({ path: "valid_until", label: "Valid until", value, current: null, confidence: "0.95", reason: "Your usual 30-day validity.", sources: [] });
  }
  return {
    id: newId(),
    kind: "quotation",
    subject: { type: "quotation", id },
    payload,
    fields,
    summary: fields.length ? `Filled ${fields.length} ${fields.length === 1 ? "field" : "fields"} from the enquiry, price history and your usual terms.` : "Nothing to fill: the quotation already has everything.",
    model: "claude-sonnet",
    prompt_version: "quotation-draft@3",
    created_at: nowIso(),
  };
}

function advanceFromTerms(terms: string | null | undefined): { pct: string | null; method: PaymentMethod | null } {
  const t = terms ?? "";
  if (/\bLC\b/i.test(t)) return { pct: null, method: /\d+\s*days/i.test(t) ? "lc_usance" : "lc_sight" };
  const m = /(\d{1,3})\s*%\s*advance/i.exec(t);
  if (m) return { pct: m[1], method: m[1] === "100" ? "advance" : "mixed" };
  if (/CAD|documents through bank/i.test(t)) return { pct: null, method: "cad" };
  if (/net|days from|TT/i.test(t)) return { pct: null, method: "open_account" };
  return { pct: null, method: null };
}

function proformaDraft(id: string): AiDraft<ProformaDraftPayload> {
  const d = salesDb();
  const so = requireSalesOrder(id);
  if (so.status !== "draft" && so.status !== "pi_issued") throw conflict("Only an order before confirmation takes a proforma draft.", { code: "not_a_draft" });
  const customer = customerById(so.customer_id);
  const req = so.requirement_id && d.requirements.has(so.requirement_id) ? d.requirements.get(so.requirement_id) : null;
  const fields: AiDraftField[] = [];
  const payload: ProformaDraftPayload = {};
  const terms = advanceFromTerms(so.payment_terms ?? customer?.payment_terms);
  if (!so.payment_method && terms.method) {
    payload.payment_method = terms.method;
    fields.push({ path: "payment_method", label: "Payment method", value: terms.method, current: so.payment_method, confidence: "0.88", reason: "Read from the agreed payment terms.", sources: [{ label: "Payment terms", quote: so.payment_terms ?? customer?.payment_terms ?? null }] });
  }
  if (!so.advance_pct && !so.advance_amount && terms.pct) {
    payload.advance_pct = terms.pct;
    fields.push({ path: "advance_pct", label: "Advance %", value: terms.pct, current: null, confidence: "0.93", reason: `The terms ask for ${terms.pct}% in advance.`, sources: [{ label: "Payment terms", quote: so.payment_terms ?? null }] });
  }
  if (!so.latest_ship_date) {
    const value = req?.delivery_to ? addDaysIso(-21, req.delivery_to) : addDaysIso(30);
    payload.latest_ship_date = value;
    fields.push({ path: "latest_ship_date", label: "Latest shipment date", value, current: null, confidence: req?.delivery_to ? "0.86" : "0.7", reason: req?.delivery_to ? "Three weeks before the buyer's required arrival date, for transit." : "Your usual 30-day production lead time.", sources: req ? [{ label: `Enquiry ${req.ref}`, ref: req.ref }] : [] });
  }
  if (so.partial_shipment_allowed === null) {
    payload.partial_shipment_allowed = true;
    fields.push({ path: "partial_shipment_allowed", label: "Partial shipments", value: true, current: null, confidence: "0.8", reason: "The order has more than one line and this buyer has accepted part shipments before.", sources: [] });
  }
  if (terms.method === "lc_sight" || terms.method === "lc_usance") {
    const value = "Beneficiary: Meridian Exports, as on the letterhead. Documents per LC terms; LC to be advised through our bank's correspondent.";
    payload.notes = so.notes ? `${so.notes}\n${value}` : value;
    fields.push({ path: "notes", label: "Beneficiary details for the LC", value: payload.notes, current: so.notes, confidence: "0.82", reason: "An LC needs the beneficiary exactly as the bank will see it.", sources: [{ label: "Company profile" }] });
  }
  return {
    id: newId(),
    kind: "proforma",
    subject: { type: "sales_order", id },
    payload,
    fields,
    summary: fields.length ? `Filled ${fields.length} ${fields.length === 1 ? "field" : "fields"} from the payment terms and the enquiry.` : "Nothing to fill: the proforma already has everything.",
    model: "claude-sonnet",
    prompt_version: "proforma-draft@2",
    created_at: nowIso(),
  };
}

/* ------------------------------------------------------------------ the call */

export function requestAiDraft(body: AiDraftRequest & { kind: "quotation" }): Promise<AiDraft<QuotationDraftPayload>>;
export function requestAiDraft(body: AiDraftRequest & { kind: "proforma" }): Promise<AiDraft<ProformaDraftPayload>>;
export function requestAiDraft(body: AiDraftRequest): Promise<AiDraft<QuotationDraftPayload | ProformaDraftPayload>> {
  if (getApiMode() === "http") {
    // The real quotation draft is `useFormDraft`; the proforma has no backend kind yet.
    return Promise.reject(draftKindUnavailable());
  }
  return mocked(() => {
    ensureAi();
    return body.kind === "quotation" ? quotationDraft(body.subject.id) : proformaDraft(body.subject.id);
  });
}

/* ------------------------------------------------------------------ accepting a draft */

/**
 * Merge the accepted fields of a draft into the form body. `accepted` lists field paths; "all"
 * takes every field. Line paths ("lines.1.unit_price") patch that line only.
 */
export function applyDraft<B extends Record<string, unknown>>(current: B, draft: AiDraft<Record<string, unknown>>, accepted: readonly string[] | "all"): B {
  const take = new Set(accepted === "all" ? draft.fields.map((f) => f.path) : accepted);
  const out: Record<string, unknown> = { ...current };
  for (const f of draft.fields) {
    if (!take.has(f.path)) continue;
    const m = /^lines\.(\d+)\.(\w+)$/.exec(f.path);
    if (m) {
      const lines = [...((out.lines as Record<string, unknown>[] | undefined) ?? [])];
      const i = Number(m[1]);
      if (lines[i]) lines[i] = { ...lines[i], [m[2]]: f.value };
      out.lines = lines;
    } else {
      out[f.path] = f.value;
    }
  }
  return out as B;
}

/** "92% confident" and the warn flag for "Check this" (plan §6.1). */
export function draftConfidence(f: Pick<AiDraftField, "confidence">, threshold = 0.85): { text: string; low: boolean } {
  const c = Number(f.confidence);
  return { text: `${Math.round(c * 100)}% confident`, low: c < threshold };
}
