/**
 * Sales orders and proforma invoices in mock mode, with the backend's rules
 * (sales_order_service.py, shipment_order_service.py, ADRs 0024/0088/0089): price fields only on a
 * draft, amendments with quantity floors and versions, cancel/short-close of the open balance, the
 * PI as the one way to number a proforma, one PO per supplier, shipments only once confirmed.
 */
import { defineMockOp } from "@/lib/api/core/ops";
import { mockEnsureOrderClear } from "@/lib/api/export-controls/decisions-mock";
import { dec, Dec, sum } from "@/lib/api/sales/decimal";
import { mocked, switchable } from "@/lib/api/sales/adapter";
import { registerSalesStream, withEvents } from "@/lib/api/sales/stream";
import { customerById, productById, supplierById, USD_PER } from "@/lib/api/sales/fixtures/directory";
import {
  board,
  customerName,
  matchesText,
  newId,
  nextNumber,
  nowIso,
  page,
  salesDb,
  salesOrderDetail,
  salesOrderRow,
  todayIso,
} from "@/lib/api/sales/mock/db";
import { badRequest, checkVersion, conflict, ensureLive, ensureNoDependents, notFound, requireIfMatch, unprocessable } from "@/lib/api/sales/mock/errors";
import { decText } from "@/lib/api/sales/mock/priced";
import {
  applyAdvance,
  buildSalesOrderLines,
  checkLineCurrency,
  digitsOf,
  ensureCustomer,
  ensureNotTerminal,
  ensureProducts,
  ensureSuppliers,
  insertSalesOrder,
  issueProforma,
  repriceSalesOrder,
  requireSalesOrder,
} from "@/lib/api/sales/mock/records";
import {
  AMENDABLE,
  CANCELLABLE,
  PURCHASABLE,
  SALES_ORDER_OPEN,
  SALES_ORDER_PRICES_EDITABLE,
  SALES_ORDER_TRANSITIONS,
  transitionRefusal,
  type SalesOrderStatus,
} from "@/lib/api/sales/states";
import type {
  Fulfilment,
  LineCancelRequest,
  OrderRequirements,
  PurchaseOrderDetail,
  PurchaseOrderSplit,
  PurchaseOrderSplitRequest,
  SalesOrder,
  SalesOrderAmend,
  SalesOrderCreate,
  SalesOrderLine,
  SalesOrderUpdate,
  SalesOrderVersions,
  ShipmentFromOrder,
  ShipmentRead,
  TransportMode,
} from "@/lib/api/sales/types";
import type { CreditExposure, OrderInvoice, OrderLc, OrderPayments, SalesOrdersApi, ShipmentPick } from "./api";
import { salesOrdersHttp } from "./http";
import { defaultPicks, pickValue, purchaseLine } from "./logic";
import { isTaxRate } from "@/lib/api/core/tax-rate";
import { adoptShipmentFromOrder, nextShipmentRef } from "@/lib/api/shipments/mock/adapter";

const ALL_STATUSES: SalesOrderStatus[] = ["draft", "pi_issued", "confirmed", "partially_shipped", "shipped", "closed", "cancelled"];
const W = (v: number | undefined) => (v === undefined ? undefined : `W/"${v}"`);
const SHIPPED_OPS = new Set(["sailed", "arrived", "delivered"]);
const PRICE_FIELDS = new Set(["currency", "incoterm", "incoterm_place", "insurance_cover_pct", "freight_amount", "insurance_amount", "insurance_rate_pct", "discount_pct", "discount_amount", "payment_terms", "advance_pct", "advance_amount", "lines"]);
const MONEY_FIELDS = new Set(["freight_amount", "insurance_amount", "insurance_rate_pct", "insurance_cover_pct", "discount_pct", "discount_amount", "advance_pct", "advance_amount"]);

function filtered(q: { status?: readonly SalesOrderStatus[] | null; customer_id?: string | null; q?: string | null }): SalesOrder[] {
  return salesDb()
    .salesOrders.list({
      filter: (s) =>
        (!q.status?.length || q.status.includes(s.status)) &&
        (!q.customer_id || s.customer_id === q.customer_id) &&
        matchesText(q.q, s.ref, s.pi_number, s.customer_po_number, customerName(s.customer_id), ...s.lines.map((l) => l.description)),
    })
    .sort((a, b) => b.created_at.localeCompare(a.created_at));
}

function headerFrom(body: Record<string, unknown>): Partial<SalesOrder> {
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(body)) {
    if (v === undefined || k === "lines" || k === "advance_pct" || k === "advance_amount") continue;
    out[k] = MONEY_FIELDS.has(k) ? decText(v as string) : v;
  }
  if ("insurance_cover_pct" in out && out.insurance_cover_pct === null) out.insurance_cover_pct = "110";
  return out as Partial<SalesOrder>;
}

/** Quantities on live shipments per order line (shipment lines in the line's unit). */
function allocatedByLine(lineIds: readonly string[]): Map<string, Dec> {
  const out = new Map<string, Dec>();
  for (const f of salesDb().shipmentLines) {
    if (!lineIds.includes(f.sales_order_line_id) || f.shipment_status === "cancelled") continue;
    out.set(f.sales_order_line_id, (out.get(f.sales_order_line_id) ?? Dec.ZERO).add(f.quantity));
  }
  return out;
}

function onPurchaseOrder(lineIds: readonly string[]): Set<string> {
  return new Set(salesDb().purchased.filter((p) => lineIds.includes(p.sales_order_line_id)).map((p) => p.sales_order_line_id));
}

/* ------------------------------------------------------------------ writes */

function create(body: SalesOrderCreate): SalesOrder {
  ensureCustomer(body.customer_id);
  ensureProducts(body.lines.map((l) => l.product_id));
  ensureSuppliers(body.lines.map((l) => l.supplier_id));
  checkLineCurrency(body.currency, body.lines);
  if (body.advance_pct !== null && body.advance_pct !== undefined && body.advance_amount !== null && body.advance_amount !== undefined) {
    throw unprocessable("Give the advance as a percentage or an amount, not both.", "advance_both");
  }
  const header = headerFrom(body as unknown as Record<string, unknown>);
  if (!header.payment_terms && !header.payment_term_id) header.payment_terms = customerById(body.customer_id)?.payment_terms ?? null;
  return insertSalesOrder({ ...header, customer_id: body.customer_id, currency: body.currency, advance_pct: decText(body.advance_pct), advance_amount: decText(body.advance_amount) }, buildSalesOrderLines(body.lines));
}

function update(id: string, body: SalesOrderUpdate, ifMatch: string | undefined): SalesOrder {
  const d = salesDb();
  const so = requireSalesOrder(id);
  ensureLive(so);
  requireIfMatch(ifMatch);
  checkVersion(so.version, ifMatch);
  const touched = Object.keys(body).filter((k) => (body as Record<string, unknown>)[k] !== undefined);
  if (touched.some((k) => PRICE_FIELDS.has(k))) ensureNotTerminal("sales order", so.status, SALES_ORDER_PRICES_EDITABLE);
  else ensureNotTerminal("sales order", so.status, SALES_ORDER_OPEN);
  let next: SalesOrder = { ...so, ...headerFrom(body as unknown as Record<string, unknown>) };
  if (body.lines) {
    ensureProducts(body.lines.map((l) => l.product_id));
    ensureSuppliers(body.lines.map((l) => l.supplier_id));
    checkLineCurrency(next.currency, body.lines);
    next.lines = buildSalesOrderLines(body.lines);
  }
  next = repriceSalesOrder(next);
  if (touched.includes("advance_pct") || touched.includes("advance_amount")) {
    if (body.advance_pct !== null && body.advance_pct !== undefined && body.advance_amount !== null && body.advance_amount !== undefined) {
      throw unprocessable("Give the advance as a percentage or an amount, not both.", "advance_both");
    }
    next = applyAdvance(next, decText(body.advance_pct), decText(body.advance_amount));
  }
  return d.salesOrders.update(id, next);
}

function transition(id: string, to: SalesOrderStatus, reason: string | null | undefined, ifMatch?: string): SalesOrder {
  const d = salesDb();
  const so = requireSalesOrder(id);
  ensureLive(so);
  checkVersion(so.version, ifMatch);
  if (to === "pi_issued") return issueProforma(so, null);
  if (to === "confirmed" && so.status !== "confirmed") {
    mockEnsureOrderClear(id); // 409 export_control_unresolved while a controlled line has no decision (BE #116)
    const held = creditHold(so);
    if (held) return d.salesOrders.update(id, { credit_hold: held } as Partial<SalesOrder>);
  }
  const refusal = transitionRefusal("sales order", SALES_ORDER_TRANSITIONS, so.status, to, reason);
  if (refusal) throw conflict(refusal.message, refusal.code === "bad_transition" ? { from: so.status, to } : { to });
  return d.salesOrders.update(id, {
    status: to,
    confirmed_at: to === "confirmed" ? nowIso() : so.confirmed_at,
    status_reason: reason ?? so.status_reason,
  });
}

/**
 * Confirming over the buyer's limit doesn't confirm: the order stays as it is with a pending `credit_hold`, and the
 * backend answers 202 (ADR 0132). Only orders in the buyer's base currency count here.
 */
function creditHold(so: SalesOrder): SalesOrder["credit_hold"] {
  if (so.credit_hold?.status === "pending") return so.credit_hold;
  const x = creditExposure(so.customer_id);
  const limit = x.limits.find((l) => l.id === x.binding_limit_id)?.base_amount;
  if (!limit || !so.total_amount || so.currency !== x.base_currency) return null;
  // The exposure already counts this order once it is open (proforma issued), so don't add it a second time.
  const own = SALES_ORDER_OPEN.has(so.status) && so.status !== "draft" ? dec(so.total_amount) : Dec.ZERO;
  const exposure = dec(x.total).sub(own);
  const after = exposure.add(so.total_amount);
  if (!after.gt(limit)) return null;
  return {
    amounts_visible: true,
    currency: x.base_currency,
    decided_at: null,
    decided_by: null,
    decision_note: null,
    exposure_amount: exposure.toFixed(digitsOf(x.base_currency)),
    id: `hold-${so.id}`,
    limit_amount: limit,
    limit_id: x.binding_limit_id,
    order_amount: so.total_amount,
    over_by: after.sub(limit).toFixed(digitsOf(x.base_currency)),
    reason: "over_limit",
    requested_at: nowIso(),
    requested_by: null,
    status: "pending",
    status_label: "Waiting for credit approval",
  };
}

function issuePi(id: string, piDate: string | null | undefined, ifMatch?: string): SalesOrder {
  const so = requireSalesOrder(id);
  ensureLive(so);
  checkVersion(so.version, ifMatch);
  return issueProforma(so, piDate);
}

function archive(id: string, ifMatch: string | undefined): void {
  const d = salesDb();
  const so = requireSalesOrder(id);
  ensureLive(so);
  if (so.quotation_id) throw conflict("This sales order came from an accepted quotation. Cancel it instead, with a reason.", { code: "not_a_draft", status: so.status });
  if (so.status !== "draft") throw conflict("Only a draft sales order can be archived. Cancel it instead, with a reason.", { code: "not_a_draft", status: so.status });
  ensureNoDependents([
    { subject_type: "purchase_order", label: "Purchase orders", refs: so.purchase_orders.filter((p) => p.status !== "cancelled").map((p) => p.ref) },
    { subject_type: "shipment", label: "Shipments", refs: [...new Set(d.shipmentLines.filter((f) => so.lines.some((l) => l.id === f.sales_order_line_id) && f.shipment_status !== "cancelled").map((f) => f.shipment_ref))] },
  ]);
  requireIfMatch(ifMatch);
  checkVersion(so.version, ifMatch);
  d.salesOrders.archive(id);
}

function restore(id: string): SalesOrder {
  const so = requireSalesOrder(id);
  if (!so.archived_at) throw badRequest("This record isn't archived.");
  return salesDb().salesOrders.restore(id);
}

/* ------------------------------------------------------------------ amendments (SO-04) */

const HEADER_SNAPSHOT_SKIP = new Set(["version", "created_at", "updated_at", "costs_visible", "amendment_no", "lines", "purchase_orders", "proforma_document", "customer_name"]);

function headerJson(so: SalesOrder): Record<string, unknown> {
  return Object.fromEntries(Object.entries(so).filter(([k]) => !HEADER_SNAPSHOT_SKIP.has(k)));
}

function diffValues(before: Record<string, unknown>, after: Record<string, unknown>, prefix = ""): Record<string, { from: unknown; to: unknown }> {
  const out: Record<string, { from: unknown; to: unknown }> = {};
  for (const k of new Set([...Object.keys(before), ...Object.keys(after)])) {
    const a = before[k] ?? null;
    const b = after[k] ?? null;
    const same =
      a === b ||
      (typeof a === "string" && typeof b === "string" && Dec.isDecimal(a) && Dec.isDecimal(b) && dec(a).eq(b)) ||
      (typeof a === "object" && typeof b === "object" && JSON.stringify(a) === JSON.stringify(b));
    if (!same) out[`${prefix}${k}`] = { from: a, to: b };
  }
  return out;
}

function amend(id: string, body: SalesOrderAmend, ifMatch: string | undefined): SalesOrder {
  const d = salesDb();
  const so = requireSalesOrder(id);
  ensureLive(so);
  requireIfMatch(ifMatch);
  checkVersion(so.version, ifMatch);
  if (!AMENDABLE.has(so.status)) throw conflict("Only an open sales order can be amended.", { code: "amend_status", status: so.status });
  if (!body.reason?.trim()) throw unprocessable("Give a reason.", "reason_required");
  const beforeHeader = headerJson(so);
  const c = body.changes;
  let next: SalesOrder = { ...so, ...headerFrom(c as unknown as Record<string, unknown>) };

  if (c.lines) {
    ensureProducts(c.lines.map((l) => l.product_id));
    ensureSuppliers(c.lines.map((l) => l.supplier_id));
    checkLineCurrency(so.currency, c.lines);
    const existing = new Map(so.lines.map((l) => [l.id, l]));
    const allocated = allocatedByLine([...existing.keys()]);
    const onPo = onPurchaseOrder([...existing.keys()]);
    const seen = new Set<string>();
    let nextNo = Math.max(0, ...so.lines.map((l) => l.line_no)) + 1;
    const out: SalesOrderLine[] = [];
    for (const item of c.lines) {
      if (item.tax_rate_pct !== null && item.tax_rate_pct !== undefined && item.tax_rate_pct !== "" && !isTaxRate(String(item.tax_rate_pct))) throw unprocessable("Enter a rate from 0 to 100 with up to 4 decimals.", "tax_rate_range");
      if (!item.id) {
        out.push({ ...buildSalesOrderLines([item])[0], line_no: nextNo++ });
        continue;
      }
      const line = existing.get(item.id);
      if (!line) throw unprocessable(`Line ${item.id} isn't on this sales order.`, "amend_line_unknown");
      if (seen.has(item.id)) throw unprocessable(`Line ${line.line_no} appears twice.`, "amend_line_twice");
      seen.add(item.id);
      const inUse = onPo.has(item.id) || allocated.has(item.id);
      if (inUse && (item.product_id !== line.product_id || item.unit !== line.unit)) {
        throw conflict(`Line ${line.line_no} is on a shipment or purchase order; its product can't change.`, { code: "line_in_use", line_no: line.line_no });
      }
      const floor = dec(line.cancelled_qty ?? "0").add(allocated.get(item.id) ?? Dec.ZERO);
      if (dec(item.quantity).lt(floor)) {
        throw conflict(`Line ${line.line_no} can't go below ${floor.toString()} ${line.unit} (shipped, allocated or cancelled).`, { code: "quantity_below_committed", line_no: line.line_no, minimum: floor.toString() });
      }
      const rebuilt = buildSalesOrderLines([item])[0];
      out.push({ ...line, ...rebuilt, tax_rate_pct: item.tax_rate_pct === undefined ? (line.tax_rate_pct ?? null) : rebuilt.tax_rate_pct, id: line.id, line_no: line.line_no, cancelled_qty: line.cancelled_qty, quotation_line_id: line.quotation_line_id, cost_source: item.unit_cost !== line.unit_cost ? rebuilt.cost_source : line.cost_source, cost_source_ref: item.unit_cost !== line.unit_cost ? null : line.cost_source_ref });
    }
    for (const [lineId, line] of existing) {
      if (seen.has(lineId)) continue;
      if (onPo.has(lineId) || allocated.has(lineId) || dec(line.cancelled_qty ?? "0").isPositive()) {
        throw conflict(`Line ${line.line_no} is on a shipment or purchase order and can't be removed.`, { code: "line_in_use", line_no: line.line_no });
      }
    }
    next.lines = out.sort((a, b) => a.line_no - b.line_no);
  }

  next = repriceSalesOrder(next);
  const advanceTouched = c.advance_pct !== undefined || c.advance_amount !== undefined;
  if (advanceTouched) next = applyAdvance(next, decText(c.advance_pct), decText(c.advance_amount));
  if (so.pi_number && next.pricing_status !== "complete") throw conflict("Add priced lines before issuing a proforma invoice.", { missing: next.pricing_missing });

  const diff = diffValues(beforeHeader, headerJson(next));
  const beforeLines = new Map(so.lines.map((l) => [l.id, l as unknown as Record<string, unknown>]));
  for (const l of next.lines) {
    const prev = beforeLines.get(l.id);
    if (!prev) diff[`lines.${l.line_no}`] = { from: null, to: l };
    else Object.assign(diff, diffValues(prev, l as unknown as Record<string, unknown>, `lines.${l.line_no}.`));
  }
  for (const [lineId, prev] of beforeLines) if (!next.lines.some((l) => l.id === lineId)) diff[`lines.${prev.line_no}`] = { from: prev, to: null };
  for (const k of Object.keys(diff)) if (/\.(line_amount|line_discount|line_total)$/.test(k)) delete diff[k];
  if (!Object.keys(diff).length) throw conflict("Nothing to amend: the order already says that.", { code: "amend_nothing" });

  const amendmentNo = (so.amendment_no ?? 0) + 1;
  const versions = d.soVersions.get(id) ?? [];
  if (amendmentNo === 1) versions.push({ version_no: 0, reason: null, changes: {}, snapshot: { order: beforeHeader, lines: so.lines }, created_at: so.created_at, created_by: d.settings.me });
  versions.push({ version_no: amendmentNo, reason: body.reason, changes: diff, snapshot: { order: headerJson(next), lines: next.lines }, created_at: nowIso(), created_by: d.settings.me });
  d.soVersions.set(id, versions);
  const doc = so.proforma_document ? { ...so.proforma_document, document_version: so.proforma_document.document_version + 1, status: "proposed" as const, created_at: nowIso() } : null;
  return d.salesOrders.update(id, { ...next, amendment_no: amendmentNo, proforma_document: doc });
}

function versions(id: string): SalesOrderVersions {
  const d = salesDb();
  const so = requireSalesOrder(id);
  const COST = new Set(["unit_cost", "cost_source", "cost_source_ref", "supplier_id", "cost_total", "margin_amount", "margin_pct"]);
  const redact = (v: unknown): unknown => {
    if (Array.isArray(v)) return v.map(redact);
    if (v && typeof v === "object") return Object.fromEntries(Object.entries(v).filter(([k]) => !COST.has(k.split(".").pop()!)).map(([k, x]) => [k, redact(x)]));
    return v;
  };
  const visible = d.settings.costsVisible;
  return {
    sales_order_id: so.id,
    ref: so.ref,
    amendment_no: so.amendment_no ?? 0,
    versions: (d.soVersions.get(id) ?? []).map((v) => (visible ? v : { ...v, changes: redact(v.changes) as typeof v.changes, snapshot: redact(v.snapshot) as typeof v.snapshot })),
  };
}

/* ------------------------------------------------------------------ cancel / short-close (SO-05) */

function cancelLine(id: string, lineId: string, body: LineCancelRequest, ifMatch?: string): SalesOrder {
  const d = salesDb();
  const so = requireSalesOrder(id);
  ensureLive(so);
  checkVersion(so.version, ifMatch);
  if (!CANCELLABLE.has(so.status)) throw conflict("Lines can be cancelled on open orders only.", { code: "cancel_status", status: so.status });
  const line = so.lines.find((l) => l.id === lineId);
  if (!line) throw notFound("That line isn't on this sales order.");
  if (!body.reason?.trim()) throw unprocessable("Give a reason.", "reason_required");
  const open = dec(line.quantity).sub(line.cancelled_qty ?? "0").sub(allocatedByLine([line.id]).get(line.id) ?? Dec.ZERO);
  const kind = body.qty === null || body.qty === undefined ? "short_close" : "cancel";
  const qty = kind === "short_close" ? open : dec(body.qty as string);
  if (!open.isPositive()) throw conflict(`Nothing is left to cancel on line ${line.line_no}.`, { code: "nothing_to_cancel", line_no: line.line_no });
  if (qty.gt(open)) throw conflict(`Only ${open.toString()} ${line.unit} of line ${line.line_no} is open to cancel.`, { code: "cancel_too_much", line_no: line.line_no, open: open.toString() });
  d.cancellations.push({ id: newId(), sales_order_line_id: line.id, kind, quantity: qty.toString(), unit: line.unit, reason: body.reason, created_at: nowIso(), created_by: d.settings.me });
  return d.salesOrders.update(id, { lines: so.lines.map((l) => (l.id === line.id ? { ...l, cancelled_qty: dec(l.cancelled_qty ?? "0").add(qty).toString() } : l)) });
}

/* ------------------------------------------------------------------ fulfilment and documents */

function fulfilment(id: string): Fulfilment {
  const d = salesDb();
  const so = requireSalesOrder(id);
  const lines = so.lines.map((ln) => {
    const mine = d.shipmentLines.filter((f) => f.sales_order_line_id === ln.id && f.shipment_status !== "cancelled");
    let allocated = Dec.ZERO;
    let shipped = Dec.ZERO;
    const shipments = mine.map((f) => {
      const isShipped = SHIPPED_OPS.has(f.ops_state) || f.shipment_status === "closed";
      allocated = allocated.add(f.quantity);
      if (isShipped) shipped = shipped.add(f.quantity);
      return { shipment_id: f.shipment_id, ref: f.shipment_ref, status: f.shipment_status, ops_state: f.ops_state, quantity: f.quantity, unit: f.unit, shipped: isShipped };
    });
    const bought = sum(d.purchased.filter((p) => p.sales_order_line_id === ln.id).map((p) => p.quantity));
    const cancelled = dec(ln.cancelled_qty ?? "0");
    return {
      line_id: ln.id,
      line_no: ln.line_no,
      product_id: ln.product_id,
      description: ln.description,
      unit: ln.unit,
      ordered: ln.quantity,
      cancelled: cancelled.toString(),
      allocated: allocated.toString(),
      shipped: shipped.toString(),
      // Orders started here; an imported open order would carry what shipped before.
      opening_shipped: "0",
      balance: dec(ln.quantity).sub(cancelled).sub(shipped).toString(),
      unallocated: dec(ln.quantity).sub(cancelled).sub(allocated).toString(),
      purchased: bought.toString(),
      shipments,
      cancellations: d.cancellations.filter((c) => c.sales_order_line_id === ln.id),
      unconverted_units: [],
    };
  });
  return { sales_order_id: so.id, ref: so.ref, status: so.status, fully_shipped: lines.length > 0 && lines.every((l) => dec(l.balance).lte(0)), lines };
}

/* ------------------------------------------------------------------ payments (SO-02f) */

const LC_BANKS = ["Rhein Handelsbank AG", "Banco Atlântico Comercial", "Saigon Trade Commercial Bank", "Gulf Mercantile Bank"];
const ADVANCE_PAID = new Set(["confirmed", "partially_shipped", "shipped", "closed"]);

function isoDay(ms: number): string {
  return new Date(ms).toISOString().slice(0, 10);
}

/** What the invoice and LC lists would hold for this order: the advance PI, one invoice per shipped shipment, the LC. */
function payments(id: string): OrderPayments {
  const so = requireSalesOrder(id);
  const digits = digitsOf(so.currency);
  const now = Date.now();
  const day = 86_400_000;
  const terms = Number(/(\d+)/.exec(so.payment_terms ?? "")?.[1] ?? 30);
  const invoices: OrderInvoice[] = [];
  const advance = so.advance_amount ? dec(so.advance_amount) : null;
  if (advance && advance.gt(0) && so.pi_number && so.status !== "cancelled") {
    const paid = ADVANCE_PAID.has(so.status);
    const issued = so.pi_date ?? isoDay(now - 20 * day);
    invoices.push({
      id: `inv-adv-${so.id}`,
      ref: so.pi_number,
      kind: "proforma",
      status: paid ? "paid" : "open",
      status_label: paid ? "Paid" : "Open",
      shipment_id: null,
      currency: so.currency,
      issue_date: issued,
      due_date: issued,
      days_overdue: 0,
      amounts_visible: true,
      total_amount: advance.toFixed(digits),
      settled_amount: paid ? advance.toFixed(digits) : Dec.ZERO.toFixed(digits),
      outstanding_amount: paid ? Dec.ZERO.toFixed(digits) : advance.toFixed(digits),
    });
  }
  const f = fulfilment(id);
  const shipped = new Map<string, { ref: string; value: Dec }>();
  for (const l of f.lines) {
    const line = so.lines.find((x) => x.id === l.line_id);
    for (const sh of l.shipments.filter((x) => x.shipped)) {
      const v = line ? pickValue(line, sh.quantity, so.currency) : null;
      const cur = shipped.get(sh.shipment_id) ?? { ref: sh.ref, value: Dec.ZERO };
      shipped.set(sh.shipment_id, { ref: sh.ref, value: v ? cur.value.add(v) : cur.value });
    }
  }
  [...shipped.entries()].forEach(([shipmentId, { ref, value }], i) => {
    const issuedMs = now - (18 + 11 * i) * day;
    const dueMs = issuedMs + terms * day;
    const paid = so.status === "closed";
    const outstanding = paid ? Dec.ZERO : value;
    const overdue = !paid && dueMs < now ? Math.floor((now - dueMs) / day) : 0;
    invoices.push({
      id: `inv-${shipmentId}`,
      ref: `INV-${ref.replace(/^[A-Z]+-/, "")}`,
      kind: "commercial",
      status: paid ? "paid" : "open",
      status_label: paid ? "Paid" : "Open",
      shipment_id: shipmentId,
      currency: so.currency,
      issue_date: isoDay(issuedMs),
      due_date: isoDay(dueMs),
      days_overdue: overdue,
      amounts_visible: true,
      total_amount: value.toFixed(digits),
      settled_amount: value.sub(outstanding).toFixed(digits),
      outstanding_amount: outstanding.toFixed(digits),
    });
  });
  const letters: OrderLc[] = [];
  if ((so.payment_method === "lc_sight" || so.payment_method === "lc_usance") && so.status !== "draft" && so.status !== "cancelled") {
    const drawn = sum(invoices.filter((i) => i.kind === "commercial").map((i) => i.total_amount ?? "0"));
    const amount = dec(so.total_amount ?? "0");
    letters.push({
      id: `lc-${so.id}`,
      lc_number: `ILC${so.ref.replace(/\D/g, "")}`,
      status: so.status === "closed" ? "utilized" : so.status === "pi_issued" ? "under_review" : "accepted",
      issuing_bank: LC_BANKS[so.ref.length % LC_BANKS.length] ?? LC_BANKS[0],
      currency: so.currency,
      amount: amount.toFixed(digits),
      balance: amount.sub(drawn).toFixed(digits),
      expiry_date: isoDay((so.latest_ship_date ? Date.parse(so.latest_ship_date) : now + 30 * day) + 21 * day),
      latest_shipment_date: so.latest_ship_date ?? isoDay(now + 30 * day),
    });
  }
  return { invoices, letters_of_credit: letters };
}

function requiredDocuments(id: string, mode: TransportMode = "sea"): OrderRequirements {
  const so = requireSalesOrder(id);
  const c = customerById(so.customer_id);
  const dest = c?.country ?? "ZZ";
  const hs = [...new Set(so.lines.map((l) => productById(l.product_id)?.hs_code).filter(Boolean) as string[])];
  const food = hs.some((h) => h.startsWith("09"));
  const lc = so.payment_method === "lc_sight" || so.payment_method === "lc_usance";
  const hit = (pack: string, key: string, name: string, level: "mandatory" | "conditional" = "mandatory", side: "origin" | "destination" | "any" = "origin") => ({ pack_code: pack, pack_version: 3, rule_key: key, rule_name: name, level, matched: [], side });
  const doc = (code: string, name: string, provider: OrderRequirements["documents"][number]["provider"], stage: OrderRequirements["documents"][number]["needed_by_stage"], reasons: ReturnType<typeof hit>[], level: "mandatory" | "conditional" = "mandatory", lead: number | null = null) => ({
    document_type_code: code,
    name,
    level,
    provider,
    needed_by_stage: stage,
    lead_time_days: lead,
    depends_on: [],
    document_id: null,
    notes: [],
    reasons,
    sources: reasons.map((r) => r.pack_code),
    status: "missing",
    requirement_kind: "document" as const,
  });
  const documents = [
    doc("CI", "Commercial invoice", "us", "docs", [hit("CORE", "always.ci", "Every export")]),
    doc("PL", "Packing list", "us", "docs", [hit("CORE", "always.pl", "Every export")]),
    doc("SB", "Export declaration", "broker", "customs", [hit("IN", "export.declaration", "Export clearance (origin pack)")]),
    doc("BL", mode === "air" ? "Air waybill" : "Bill of lading", "carrier", "at_sea", [hit("CORE", "transport.doc", "Transport document")]),
    doc("COO", "Certificate of origin", "authority", "docs", [hit(dest, "dest.coo", "Destination asks for origin proof", "conditional", "destination")], "conditional", 3),
    ...(food ? [doc("PHYTO", "Phytosanitary certificate", "authority", "customs", [hit(dest, "dest.plant", "Plant products", "mandatory", "destination")], "mandatory", 5)] : []),
    ...(lc ? [doc("BOE", "Bill of exchange", "us", "payment", [hit("CORE", "lc.draft", "Drafts under the LC", "mandatory", "any")])] : []),
    ...(so.incoterm === "CIF" || so.incoterm === "CIP" ? [doc("INS", "Insurance certificate", "insurer", "docs", [hit("CORE", "incoterm.insurance", `${so.incoterm} — seller insures`, "mandatory", "any")])] : []),
  ];
  return {
    sales_order_id: so.id,
    source: "rule_packs",
    packs: [
      { code: "CORE", jurisdiction: "global", version_no: 7 },
      { code: "IN", jurisdiction: "IN", version_no: 3 },
      { code: dest, jurisdiction: dest, version_no: 2 },
    ],
    facts: { origin_country: "IN", destination_country: dest, hs_codes: hs, incoterm: so.incoterm, lc_present: lc, payment_method: so.payment_method, product_categories: [], product_flags: food ? ["food"] : [], trade_direction: so.trade_direction, transport_mode: mode },
    documents,
  };
}

/* ------------------------------------------------------------------ supplier POs (SO-07) */

function createPurchaseOrders(id: string, body: PurchaseOrderSplitRequest | null | undefined): PurchaseOrderSplit {
  const d = salesDb();
  const so = requireSalesOrder(id);
  ensureLive(so);
  if (!PURCHASABLE.has(so.status)) throw conflict("Confirm the sales order before ordering from suppliers.", { status: so.status });
  const ordered = onPurchaseOrder(so.lines.map((l) => l.id));
  const wanted = body?.supplier_ids?.length ? new Set(body.supplier_ids) : null;
  const groups = new Map<string, SalesOrderLine[]>();
  const skipped: PurchaseOrderSplit["skipped"] = [];
  for (const ln of so.lines) {
    const reason = ordered.has(ln.id) ? "already_ordered" : !ln.supplier_id ? "no_supplier" : wanted && !wanted.has(ln.supplier_id) ? "not_selected" : null;
    if (reason) {
      skipped.push({ line_id: ln.id, line_no: ln.line_no, reason });
      continue;
    }
    const active = purchaseLine(ln);
    if (!active) {
      skipped.push({ line_id: ln.id, line_no: ln.line_no, reason: "cancelled" });
      continue;
    }
    groups.set(ln.supplier_id!, [...(groups.get(ln.supplier_id!) ?? []), active]);
  }
  if (!groups.size) throw conflict("No lines are ready for purchase orders. Give each line a supplier and a cost.");
  const noCost = [...groups.values()].flat().filter((l) => !l.unit_cost).map((l) => l.line_no);
  if (noCost.length) throw conflict("Add a supplier cost to every line that has a supplier.", { lines: noCost });
  const digits = digitsOf(so.currency);
  const created: PurchaseOrderDetail[] = [...groups.entries()]
    .sort(([a], [b]) => (supplierById(a)?.name ?? "").localeCompare(supplierById(b)?.name ?? ""))
    .map(([supplierId, lines]) => {
      const now = nowIso();
      const poLines = lines.map((l, i) => {
        const amount = dec(l.quantity).mul(l.unit_cost as string).round(digits).toFixed(digits);
        return { id: newId(), line_no: i + 1, sales_order_line_id: l.id, product_id: l.product_id, description: l.description, quantity: l.quantity, unit: l.unit, packing: l.packing, unit_price: l.unit_cost ?? null, discount_pct: "0", line_amount: amount, line_discount: Dec.ZERO.toFixed(digits), line_total: amount, received_qty: "0", accepted_qty: "0", rejected_qty: "0", balance_qty: l.quantity };
      });
      const total = sum(poLines.map((l) => l.line_total)).toFixed(digits);
      const po: PurchaseOrderDetail = {
        id: newId(),
        ref: nextNumber("purchase_order"),
        status: "draft",
        status_reason: null,
        supplier_id: supplierId,
        supplier_name: supplierById(supplierId)?.name ?? null,
        sales_order_id: so.id,
        trade_direction: so.trade_direction,
        trade_flow: so.trade_flow,
        currency: so.currency,
        incoterm: body?.incoterm ?? null,
        incoterm_place: body?.incoterm_place ?? null,
        payment_terms: body?.payment_terms ?? null,
        order_date: todayIso(),
        cargo_ready_date: body?.cargo_ready_date ?? null,
        acknowledged_on: null,
        notes: null,
        lines: poLines,
        document: null,
        receipt_status: "not_received",
        freight_amount: null,
        insurance_amount: null,
        insurance_rate_pct: null,
        insurance_cover_pct: "110",
        insurance_total: Dec.ZERO.toFixed(digits),
        discount_pct: null,
        discount_amount: null,
        discount_total: Dec.ZERO.toFixed(digits),
        subtotal_amount: total,
        goods_amount: total,
        total_amount: total,
        cost_total: null,
        margin_amount: null,
        margin_pct: null,
        pricing_status: "complete",
        pricing_missing: [],
        costs_visible: d.settings.costsVisible,
        minor_units: digits,
        created_at: now,
        updated_at: now,
        archived_at: null,
        version: 1,
      };
      return po;
    });
  d.purchaseOrders.push(...created);
  for (const po of created) for (const l of po.lines) d.purchased.push({ sales_order_line_id: l.sales_order_line_id as string, quantity: l.quantity, unit: l.unit });
  d.salesOrders.update(id, { purchase_orders: [...so.purchase_orders, ...created.map((p) => ({ id: p.id, ref: p.ref, status: p.status, supplier_id: p.supplier_id }))] });
  return { purchase_orders: created, skipped };
}

/* ------------------------------------------------------------------ shipments (SO-06) */

function createShipment(id: string, body: ShipmentFromOrder, picks?: ShipmentPick[]): ShipmentRead {
  const d = salesDb();
  const so = requireSalesOrder(id);
  if (so.status !== "confirmed" && so.status !== "partially_shipped") throw unprocessable("Only a confirmed or partly shipped sales order can be shipped.", "sales_order_not_confirmed", { status: so.status });
  if (!so.payment_method) throw unprocessable("Set the sales order's payment method before creating its shipment.", "payment_method_missing");
  if (!so.incoterm) throw unprocessable("Set the sales order's Incoterm before creating its shipment.", "incoterm_missing");
  const customer = customerById(so.customer_id);
  const copyBalance = !picks && body.copy_lines !== false;
  const wanted = picks ?? (copyBalance ? defaultPicks(so, fulfilment(id)) : []);
  if (copyBalance && !wanted.length) {
    throw conflict("This order has no quantity left to allocate.", { code: "sales_order_fully_allocated" });
  }
  // Check every pick before anything is created (a refused shipment uses no number).
  const checked = wanted.map((p) => {
    const order = p.sales_order_id === so.id ? so : requireSalesOrder(p.sales_order_id);
    if (order.customer_id !== so.customer_id) throw unprocessable("A shipment combines orders of one buyer only.", "buyer_mismatch");
    const line = order.lines.find((l) => l.id === p.line_id);
    if (!line) throw unprocessable("That line isn't on this sales order.", "line_invalid");
    const allocated = allocatedByLine([line.id]).get(line.id) ?? Dec.ZERO;
    const left = dec(line.quantity).sub(line.cancelled_qty ?? "0").sub(allocated);
    if (!dec(p.quantity).isPositive()) throw unprocessable("Quantities must be more than zero.", "line_invalid");
    if (dec(p.quantity).gt(left)) throw conflict(`Only ${left.toString()} ${line.unit} of line ${line.line_no} is left to ship.`, { code: "quantity_exceeds_balance", line_no: line.line_no });
    return { p, order, line };
  });
  const shipmentId = newId();
  const ref = nextShipmentRef(so.trade_direction);
  let value = Dec.ZERO;
  for (const { p, order, line } of checked) {
    d.shipmentLines.push({ sales_order_line_id: line.id, shipment_id: shipmentId, shipment_ref: ref, shipment_status: "open", ops_state: "planning", quantity: dec(p.quantity).toString(), unit: line.unit });
    value = value.add(pickValue(line, p.quantity, order.currency) ?? "0");
  }
  const now = nowIso();
  const track = <S extends string>(state: S, label: string) => ({ state, label, complete: false, since: now });
  const shipment: ShipmentRead = {
    id: shipmentId,
    ref,
    version: 1,
    trade_direction: so.trade_direction,
    trade_flow: so.trade_flow,
    customer_id: so.customer_id,
    sales_order_id: so.id,
    mode: body.mode ?? "sea",
    origin_country: body.origin_country ?? "IN",
    destination_country: body.destination_country ?? customer?.country ?? "ZZ",
    pol: body.pol ?? null,
    pod: body.pod ?? customer?.port ?? null,
    incoterm: so.incoterm,
    incoterm_place: so.incoterm_place,
    payment_method: so.payment_method,
    payment_terms_days: null,
    packing_material: body.packing_material ?? null,
    owner_user_id: body.owner_user_id ?? d.settings.me,
    etd: body.etd ?? null,
    eta: body.eta ?? null,
    status: "open",
    status_since: now,
    phase: "planning",
    stage: "planning",
    tracks: { ops: track("planning", "Planning"), documents: track("not_started", "Not started"), regulatory: track("not_started", "Not started"), money: track("not_invoiced", "Not invoiced") },
    risk_level: "on_track",
    risk_reasons: [],
    risk_computed_at: null,
    value_amount: value.isZero() ? null : value.toFixed(digitsOf(so.currency)),
    value_currency: value.isZero() ? null : so.currency,
    is_fcl: true,
    lc_id: null,
    consignee_id: so.customer_id,
    consignee_text: null,
    notify_party_id: null,
    notify_text: null,
    shipper_id: null,
    cha_id: null,
    forwarder_id: null,
    freight_terms: null,
    insurance_responsibility: null,
    place_of_receipt: null,
    place_of_delivery: null,
    hold_reason: null,
    cancel_reason: null,
    notes: null,
    open_blocking_discrepancies: 0,
    payment_overdue: false,
    created_at: now,
    updated_at: now,
  };
  d.shipments.push(shipment);
  // The shipments module's mock keeps the shipment file: give it the same id, number and cargo.
  adoptShipmentFromOrder(
    shipment,
    checked.map(({ p, order, line }) => {
      const v = pickValue(line, p.quantity, order.currency);
      return { sales_order_line_id: line.id, description: line.description, quantity: dec(p.quantity).toString(), unit: line.unit, product_id: line.product_id ?? null, value_amount: v ?? null, value_currency: v ? order.currency : null, tax_rate_pct: line.tax_rate_pct ?? null };
    }),
  );
  return shipment;
}

/* ------------------------------------------------------------------ credit (SO-08) */

function creditExposure(partyId: string): CreditExposure {
  const c = customerById(partyId);
  if (!c) throw notFound("Party not found.");
  const d = salesDb();
  const open = d.salesOrders.list({ filter: (s) => s.customer_id === partyId && SALES_ORDER_OPEN.has(s.status) && s.status !== "draft" && !!s.total_amount });
  const digits = digitsOf(c.currency);
  const inCur = (amount: string, cur: string) => (cur === c.currency ? dec(amount) : dec(amount).mul(USD_PER[cur] ?? "1").div(USD_PER[c.currency] ?? "1")).round(digits);
  const ordersAmount = sum(open.map((s) => inCur(s.total_amount as string, s.currency)));
  const limit = c.credit_limit ? dec(c.credit_limit) : null;
  const headroom = limit ? limit.sub(ordersAmount) : null;
  const status = !limit ? "no_limit" : ordersAmount.gt(limit) ? "over_limit" : "within_limit";
  return {
    party_id: partyId,
    as_of: nowIso().slice(0, 10),
    base_currency: c.currency,
    binding_limit_id: limit ? `limit-${partyId}` : null,
    headroom: headroom ? headroom.toFixed(digits) : null,
    limits: limit
      ? [{ id: `limit-${partyId}`, amount: limit.toFixed(digits), currency: c.currency, base_amount: limit.toFixed(digits), headroom: (headroom as Dec).toFixed(digits), utilisation_pct: limit.isPositive() ? ordersAmount.div(limit).mul(100).round(2).toString() : null, source: "internal", valid_to: null }]
      : [],
    open_orders: open.length ? [{ amount: ordersAmount.toFixed(digits), currency: c.currency, count: open.length, base_amount: ordersAmount.toFixed(digits) }] : [],
    shipped_not_invoiced: [],
    unpaid_invoices: [],
    unconverted: [],
    unvalued_shipments: [],
    total: ordersAmount.toFixed(digits),
    status,
    status_label: status === "no_limit" ? "No credit limit set" : status === "over_limit" ? "Over the limit" : "Within the limit",
  };
}

/* ------------------------------------------------------------------ the adapter */

const salesOrdersBase: SalesOrdersApi = {
  list: (q) =>
    mocked(() => {
      const p = page(filtered(q), q);
      return { items: p.items.map(salesOrderRow), next_cursor: p.next_cursor };
    }),
  board: (q) => mocked(() => board(filtered(q).map(salesOrderRow), q.group_by, q.status?.length ? q.status : ALL_STATUSES, { showEmpty: q.show_empty, totalsVisible: true })),
  get: (id) => mocked(() => salesOrderDetail(requireSalesOrder(id))),
  create: (body) => mocked(() => salesOrderDetail(create(body))),
  update: (id, body, version) => mocked(() => salesOrderDetail(update(id, body, W(version)))),
  archive: (id, version) => mocked(() => archive(id, W(version))),
  restore: (id) => mocked(() => salesOrderDetail(restore(id))),
  transition: (id, body, version) => mocked(() => salesOrderDetail(transition(id, body.to, body.reason, W(version)))),
  amend: (id, body, version) => mocked(() => salesOrderDetail(amend(id, body, W(version)))),
  versions: (id) => mocked(() => versions(id)),
  cancelLine: (id, lineId, body, version) => mocked(() => salesOrderDetail(cancelLine(id, lineId, body, W(version)))),
  fulfilment: (id) => mocked(() => fulfilment(id)),
  requiredDocuments: (id, mode) => mocked(() => requiredDocuments(id, mode)),
  payments: (id) => mocked(() => payments(id)),
  issueProforma: (id, body, version) => mocked(() => salesOrderDetail(issuePi(id, body?.pi_date, W(version)))),
  createPurchaseOrders: (id, body) => mocked(() => createPurchaseOrders(id, body)),
  createShipment: (id, body, picks) => mocked(() => createShipment(id, body, picks)),
  creditExposure: (partyId) => mocked(() => creditExposure(partyId)),
};

const so = (type: string) => ([id]: [string]): [string, "sales_order", string][] => [[`sales_order.${type}`, "sales_order", id]];

/** The mock adapter; each write is announced on the mock stream like the backend's event bus does. */
export const salesOrdersMock: SalesOrdersApi = withEvents(salesOrdersBase, {
  create: (_a: unknown, r: SalesOrder) => [["sales_order.created", "sales_order", r.id]],
  update: so("updated"),
  archive: so("archived"),
  restore: so("restored"),
  transition: ([id, body]: [string, { to: string }]) => [[`sales_order.${body.to}`, "sales_order", id]],
  amend: so("amended"),
  cancelLine: so("line_cancelled"),
  issueProforma: so("pi_issued"),
  createPurchaseOrders: so("updated"),
  createShipment: so("updated"),
});

registerSalesStream();

export const salesOrdersApi: SalesOrdersApi = switchable({ mock: salesOrdersMock, http: salesOrdersHttp });

/* ------------------------------------------------------------------ generic `callOp` in mock mode */

let registered = false;

export function registerSalesOrderMockOps(): void {
  if (registered) return;
  registered = true;
  const id = (init: { path?: unknown }) => (init.path as { sales_order_id: string }).sales_order_id;
  defineMockOp("list_sales_orders", (init) => {
    const q = init.query ?? {};
    return q.group_by ? salesOrdersMock.board({ ...q, group_by: q.group_by }) : salesOrdersMock.list(q);
  });
  defineMockOp("get_sales_order", (init) => salesOrdersMock.get(id(init)));
  defineMockOp("create_sales_order", (init) => salesOrdersMock.create(init.body!));
  defineMockOp("update_sales_order", (init) => mocked(() => salesOrderDetail(update(id(init), init.body!, init.ifMatch))));
  defineMockOp("delete_sales_order", (init) =>
    mocked(() => {
      archive(id(init), init.ifMatch);
      return undefined;
    }),
  );
  defineMockOp("restore_sales_order", (init) => salesOrdersMock.restore(id(init)));
  defineMockOp("transition_sales_order", (init) => mocked(() => salesOrderDetail(transition(id(init), init.body!.to, init.body!.reason, init.ifMatch))));
  defineMockOp("amend_sales_order", (init) => mocked(() => salesOrderDetail(amend(id(init), init.body!, init.ifMatch))));
  defineMockOp("list_sales_order_versions", (init) => salesOrdersMock.versions(id(init)));
  defineMockOp("cancel_sales_order_line", (init) => mocked(() => salesOrderDetail(cancelLine(id(init), (init.path as { line_id: string }).line_id, init.body!, init.ifMatch))));
  defineMockOp("get_sales_order_fulfilment", (init) => salesOrdersMock.fulfilment(id(init)));
  defineMockOp("get_sales_order_requirements", (init) => salesOrdersMock.requiredDocuments(id(init), init.query?.mode));
  defineMockOp("issue_proforma", (init) => mocked(() => salesOrderDetail(issuePi(id(init), init.body?.pi_date, init.ifMatch))));
  defineMockOp("create_purchase_orders", (init) => salesOrdersMock.createPurchaseOrders(id(init), init.body ?? null));
  defineMockOp("create_shipment_from_order", (init) => salesOrdersMock.createShipment(id(init), init.body!));
}

registerSalesOrderMockOps();
