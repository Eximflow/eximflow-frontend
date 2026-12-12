/**
 * Write helpers shared by the sales mock adapters: the same checks, numbering and side effects as
 * the backend's OrderBase (app/services/order_support.py).
 */
import { dec } from "../decimal";
import { minorUnits } from "../currency";
import { validateIncoterm, type IncotermCode } from "../incoterms";
import { advanceAmount, roundMoney } from "../pricing";
import { canTransition, notEditableMessage, REQUIREMENT_TRANSITIONS, type RequirementStatus } from "../states";
import { customerById, productById, supplierById } from "../fixtures/directory";
import type { Quotation, QuotationLine, QuotationLineIn, Requirement, SalesOrder, SalesOrderLine, SalesOrderLineIn } from "../types";
import { addDaysIso, newId, nextNumber, nowIso, salesDb, todayIso } from "./db";
import { conflict, guarded, notFound, unprocessable } from "./errors";
import { applyPricing, decText } from "./priced";

export const DEFAULT_VALIDITY_DAYS = 30;

export function requireRequirement(id: string): Requirement {
  const d = salesDb();
  if (!d.requirements.has(id)) throw notFound("Requirement not found.");
  return d.requirements.get(id);
}

export function requireQuotation(id: string): Quotation {
  const d = salesDb();
  if (!d.quotations.has(id)) throw notFound("Quotation not found.");
  return d.quotations.get(id);
}

export function requireSalesOrder(id: string): SalesOrder {
  const d = salesDb();
  if (!d.salesOrders.has(id)) throw notFound("Sales order not found.");
  return d.salesOrders.get(id);
}

export function ensureCustomer(id: string | null | undefined): void {
  if (!id) return;
  if (!customerById(id)) throw unprocessable("Choose an existing customer.", "customer_not_found");
}

export function ensureProducts(ids: (string | null | undefined)[]): void {
  for (const id of ids) if (id && !productById(id)) throw unprocessable("One of the products doesn't exist.", "product_not_found");
}

export function ensureSuppliers(ids: (string | null | undefined)[]): void {
  for (const id of ids) if (id && !supplierById(id)) throw unprocessable("Choose an existing supplier.", "supplier_not_found");
}

export function checkLineCurrency(currency: string, lines: { currency?: string | null }[]): void {
  for (const l of lines) {
    if (l.currency && l.currency !== currency) throw unprocessable(`Every line must be in ${currency}; one is in ${l.currency}. Convert it first.`, "currency_mismatch");
  }
}

export function ensureNotTerminal(kind: string, status: string, allowed: ReadonlySet<string>): void {
  if (!allowed.has(status)) throw conflict(notEditableMessage(kind, status), { status });
}

/** Before a price leaves the company (quotation sent, PI issued) its Incoterm needs a named place. */
export function ensureNamedPlace(incoterm: IncotermCode | null | undefined, place: string | null | undefined): void {
  if (!incoterm) return;
  const issues = validateIncoterm(incoterm, place);
  if (issues.length) throw conflict(issues[0].message, { code: issues[0].code });
}

export function digitsOf(currency: string): number {
  return minorUnits(currency) ?? 2;
}

/** Move the linked enquiry along when its table allows it; otherwise leave it. */
export function advanceRequirement(id: string | null | undefined, target: RequirementStatus): void {
  if (!id) return;
  const d = salesDb();
  if (!d.requirements.has(id)) return;
  const r = d.requirements.get(id);
  if (!canTransition(REQUIREMENT_TRANSITIONS, r.status, target)) return;
  d.requirements.update(id, { status: target });
}

/* ------------------------------------------------------------------ quotations */

export function buildQuotationLines(input: readonly QuotationLineIn[]): QuotationLine[] {
  return input.map((ln, i) => ({
    id: newId(),
    line_no: i + 1,
    product_id: ln.product_id ?? null,
    description: ln.description,
    packing: ln.packing ?? null,
    quantity: String(ln.quantity),
    unit: ln.unit,
    unit_price: decText(ln.unit_price),
    discount_pct: decText(ln.discount_pct) ?? "0",
    price_source: ln.price_source ?? (ln.unit_price === null || ln.unit_price === undefined ? "none" : "manual"),
    price_source_ref: ln.price_source_ref ?? null,
    unit_cost: decText(ln.unit_cost),
    cost_source: ln.unit_cost === null || ln.unit_cost === undefined ? null : "manual",
    cost_source_ref: null,
    supplier_id: ln.supplier_id ?? null,
    requirement_line_id: null,
    line_amount: null,
    line_discount: null,
    line_total: null,
  }));
}

type QuotationHeaderInput = Partial<Omit<Quotation, "lines">> & Pick<Quotation, "customer_id" | "currency">;

/** Insert a new quotation (any revision), priced, and return it as stored. */
export function insertQuotation(h: QuotationHeaderInput, lines: QuotationLine[]): Quotation {
  const d = salesDb();
  const id = h.id ?? newId();
  const now = nowIso();
  const base: Quotation = {
    id,
    ref: h.ref ?? nextNumber("quotation"),
    revision: h.revision ?? 1,
    status: h.status ?? "draft",
    requirement_id: h.requirement_id ?? null,
    customer_id: h.customer_id,
    customer_name: null,
    trade_direction: h.trade_direction ?? "export",
    currency: h.currency,
    incoterm: h.incoterm ?? null,
    incoterm_place: h.incoterm_place ?? null,
    payment_terms: h.payment_terms ?? null,
    payment_term_id: h.payment_term_id ?? null,
    payment_term_snapshot: h.payment_term_snapshot ?? null,
    notes: h.notes ?? null,
    freight_amount: h.freight_amount ?? null,
    insurance_amount: h.insurance_amount ?? null,
    insurance_rate_pct: h.insurance_rate_pct ?? null,
    insurance_cover_pct: h.insurance_cover_pct ?? "110",
    discount_pct: h.discount_pct ?? null,
    discount_amount: h.discount_amount ?? null,
    valid_until: h.valid_until ?? addDaysIso(DEFAULT_VALIDITY_DAYS),
    sent_at: null,
    decided_at: null,
    decision_reason: null,
    supersedes_id: h.supersedes_id ?? null,
    revision_reason: h.revision_reason ?? null,
    source_approval_id: h.source_approval_id ?? null,
    sales_order_id: null,
    margin_approval: null,
    margin_approval_status: null,
    document: null,
    costs_visible: true,
    minor_units: digitsOf(h.currency),
    revisions: [],
    responses: [],
    created_at: now,
    updated_at: now,
    archived_at: null,
    version: 1,
    pricing_status: "incomplete",
    pricing_missing: [],
    subtotal_amount: null,
    discount_total: null,
    goods_amount: null,
    insurance_total: null,
    total_amount: null,
    cost_total: null,
    margin_amount: null,
    margin_pct: null,
    lines: [],
  };
  const priced = applyPricing(base, lines);
  const row = d.quotations.create({ ...priced.header, lines: priced.lines, id });
  d.createdBy.set(row.id, d.settings.me);
  return row;
}

/** Reprice a stored quotation after its inputs changed and clear an approval the new margin outgrew. */
export function repriceQuotation(q: Quotation): Quotation {
  const priced = applyPricing(q, q.lines);
  const next: Quotation = { ...priced.header, lines: priced.lines };
  const a = next.margin_approval;
  if (a?.status === "approved" && a.approved_margin_pct && (next.margin_pct === null || next.margin_pct === undefined || dec(next.margin_pct).lt(a.approved_margin_pct))) {
    next.margin_approval = null;
    next.margin_approval_status = null;
  }
  return next;
}

/* ------------------------------------------------------------------ sales orders */

export function buildSalesOrderLines(input: readonly SalesOrderLineIn[]): SalesOrderLine[] {
  return input.map((ln, i) => ({
    id: newId(),
    line_no: i + 1,
    product_id: ln.product_id,
    description: ln.description,
    packing: ln.packing ?? null,
    quantity: String(ln.quantity),
    unit: ln.unit,
    unit_price: decText(ln.unit_price),
    discount_pct: decText(ln.discount_pct) ?? "0",
    unit_cost: decText(ln.unit_cost),
    cost_source: ln.unit_cost === null || ln.unit_cost === undefined ? null : "manual",
    cost_source_ref: null,
    supplier_id: ln.supplier_id ?? null,
    tax_rate_pct: ln.tax_rate_pct === null || ln.tax_rate_pct === undefined ? null : dec(String(ln.tax_rate_pct)).toFixed(4),
    quotation_line_id: null,
    cancelled_qty: "0",
    opening_shipped_qty: "0",
    line_amount: null,
    line_discount: null,
    line_total: null,
  }));
}

/** Advance on the proforma: a percentage of the total, or a fixed amount up to it. */
export function applyAdvance(so: SalesOrder, pct: string | null, amount: string | null): SalesOrder {
  const out = { ...so, advance_pct: pct, advance_amount: amount };
  const digits = digitsOf(so.currency);
  if (pct !== null) {
    out.advance_amount = so.total_amount ? guarded(() => advanceAmount(so.total_amount as string, pct, so.currency)).toFixed(digits) : null;
  } else if (amount !== null) {
    if (!roundMoney(amount, so.currency).eq(amount)) throw unprocessable(`${so.currency} amounts can't have that many decimal places.`, "too_precise");
    if (so.total_amount && dec(amount).gt(so.total_amount)) throw unprocessable("The advance can't be more than the order total.", "advance_too_large");
  }
  out.balance_amount = out.total_amount && out.advance_amount ? dec(out.total_amount).sub(out.advance_amount).toFixed(digits) : out.total_amount;
  return out;
}

export function repriceSalesOrder(so: SalesOrder): SalesOrder {
  const priced = applyPricing(so, so.lines);
  return applyAdvance({ ...priced.header, lines: priced.lines }, priced.header.advance_pct, priced.header.advance_pct ? null : priced.header.advance_amount);
}

type SalesOrderHeaderInput = Partial<Omit<SalesOrder, "lines">> & Pick<SalesOrder, "customer_id" | "currency">;

export function insertSalesOrder(h: SalesOrderHeaderInput, lines: SalesOrderLine[]): SalesOrder {
  const d = salesDb();
  const id = h.id ?? newId();
  const now = nowIso();
  const base: SalesOrder = {
    id,
    ref: h.ref ?? nextNumber("sales_order"),
    status: h.status ?? "draft",
    status_reason: null,
    quotation_id: h.quotation_id ?? null,
    requirement_id: h.requirement_id ?? null,
    customer_id: h.customer_id,
    customer_name: null,
    customer_po_number: h.customer_po_number ?? null,
    customer_po_date: h.customer_po_date ?? null,
    trade_direction: h.trade_direction ?? "export",
    trade_flow: "direct",
    currency: h.currency,
    incoterm: h.incoterm ?? null,
    incoterm_place: h.incoterm_place ?? null,
    payment_terms: h.payment_terms ?? null,
    payment_method: h.payment_method ?? null,
    payment_term_id: h.payment_term_id ?? null,
    payment_term_snapshot: h.payment_term_snapshot ?? null,
    freight_amount: h.freight_amount ?? null,
    insurance_amount: h.insurance_amount ?? null,
    insurance_rate_pct: h.insurance_rate_pct ?? null,
    insurance_cover_pct: h.insurance_cover_pct ?? "110",
    discount_pct: h.discount_pct ?? null,
    discount_amount: h.discount_amount ?? null,
    notes: h.notes ?? null,
    latest_ship_date: h.latest_ship_date ?? null,
    partial_shipment_allowed: h.partial_shipment_allowed ?? null,
    transhipment_allowed: h.transhipment_allowed ?? null,
    pi_number: null,
    pi_date: null,
    proforma_document: null,
    confirmed_at: null,
    amendment_no: 0,
    purchase_orders: [],
    advance_pct: null,
    advance_amount: null,
    balance_amount: null,
    costs_visible: true,
    minor_units: digitsOf(h.currency),
    created_at: now,
    updated_at: now,
    archived_at: null,
    version: 1,
    pricing_status: "incomplete",
    pricing_missing: [],
    subtotal_amount: null,
    discount_total: null,
    goods_amount: null,
    insurance_total: null,
    total_amount: null,
    cost_total: null,
    margin_amount: null,
    margin_pct: null,
    lines: [],
  };
  const priced = applyPricing(base, lines);
  const withAdvance = applyAdvance({ ...priced.header, lines: priced.lines }, h.advance_pct ?? null, h.advance_pct ? null : (h.advance_amount ?? null));
  return d.salesOrders.create({ ...withAdvance, id });
}

/** A sales order from an accepted quotation: the order keeps what the buyer accepted. */
export function salesOrderFromQuotation(q: Quotation): SalesOrder {
  const lines: SalesOrderLine[] = q.lines.map((l) => ({
    id: newId(),
    line_no: l.line_no,
    product_id: l.product_id as string,
    description: l.description,
    packing: l.packing,
    quantity: l.quantity,
    unit: l.unit,
    unit_price: l.unit_price,
    discount_pct: l.discount_pct,
    unit_cost: l.unit_cost ?? null,
    cost_source: l.cost_source ?? null,
    cost_source_ref: l.cost_source_ref ?? null,
    supplier_id: l.supplier_id ?? null,
    quotation_line_id: l.id,
    cancelled_qty: "0",
    opening_shipped_qty: "0",
    line_amount: null,
    line_discount: null,
    line_total: null,
  }));
  return insertSalesOrder(
    {
      quotation_id: q.id,
      requirement_id: q.requirement_id,
      customer_id: q.customer_id,
      trade_direction: q.trade_direction,
      currency: q.currency,
      incoterm: q.incoterm,
      incoterm_place: q.incoterm_place,
      payment_terms: q.payment_terms,
      payment_term_id: q.payment_term_id,
      payment_term_snapshot: q.payment_term_snapshot,
      freight_amount: q.freight_amount,
      insurance_amount: q.insurance_amount,
      insurance_rate_pct: q.insurance_rate_pct,
      insurance_cover_pct: q.insurance_cover_pct,
      discount_pct: q.discount_pct,
      discount_amount: q.discount_amount,
      notes: q.notes,
    },
    lines,
  );
}

/**
 * The one way a PI is issued (issue-proforma, and accepting with `issue_pi`): checks, the PI
 * number, the status, and the PI document drafted through the document engine.
 */
export function issueProforma(so: SalesOrder, piDate: string | null | undefined): SalesOrder {
  if (so.pi_number) throw conflict(`Proforma invoice ${so.pi_number} is already issued.`);
  if (so.status !== "draft") throw conflict(`A sales order can't move from ${so.status === "pi_issued" ? "PI issued" : so.status} to PI issued.`, { from: so.status, to: "pi_issued" });
  if (so.pricing_status !== "complete") {
    throw conflict("Add priced lines before issuing a proforma invoice.", { missing: so.pricing_missing });
  }
  ensureNamedPlace(so.incoterm, so.incoterm_place);
  const d = salesDb();
  const number = nextNumber("proforma");
  const date = piDate ?? todayIso();
  return d.salesOrders.update(so.id, {
    pi_number: number,
    pi_date: date,
    status: "pi_issued",
    proforma_document: {
      generated_document_id: newId(),
      document_id: newId(),
      document_type_code: "PI",
      doc_number: number,
      document_version: 1,
      status: "proposed",
      created_at: nowIso(),
    },
  });
}

