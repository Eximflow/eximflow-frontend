/**
 * Pure logic for the sales-order and proforma screens: the action menu, fulfilment summaries,
 * amendment diffs with the server's quantity floors, cancel/short-close previews, shipment picks,
 * the supplier PO split, the proforma view model and the credit check.
 */
import type { Money, Tone } from "@/lib/api/core/types";
import { Dec, dec, sum } from "@/lib/api/sales/decimal";
import { trimDecimal } from "@/lib/api/setup/decimal";
import { isTaxRate } from "@/lib/api/core/tax-rate";

export { isTaxRate, taxRateText } from "@/lib/api/core/tax-rate";
import { minorUnits } from "@/lib/api/sales/currency";
import { validateIncoterm } from "@/lib/api/sales/incoterms";
import { missingText } from "@/lib/api/sales/pricing";
import {
  AMENDABLE,
  CANCELLABLE,
  canTransition,
  PURCHASABLE,
  SALES_ORDER_OPEN,
  SALES_ORDER_PRICES_EDITABLE,
  SALES_ORDER_TRANSITIONS,
  statusLabel,
  statusTone,
} from "@/lib/api/sales/states";
import type {
  Fulfilment,
  FulfilmentLine,
  LineCancelRequest,
  PaymentMethod,
  SalesOrder,
  SalesOrderAmend,
  SalesOrderAmendChanges,
  SalesOrderAmendLine,
  SalesOrderLine,
  SalesOrderRow,
  SalesOrderUpdate,
} from "@/lib/api/sales/types";
import type { CreditExposure, ShipmentPick } from "./api";

const digits = (currency: string) => minorUnits(currency) ?? 2;

export function salesOrderStatus(so: Pick<SalesOrderRow, "status">): { label: string; tone: Tone } {
  return { label: statusLabel(so.status), tone: statusTone(so.status) };
}

export const PAYMENT_METHOD_LABELS: Readonly<Record<PaymentMethod, string>> = {
  advance: "Advance payment",
  lc_sight: "LC at sight",
  lc_usance: "LC usance",
  cad: "Cash against documents",
  dp: "Documents against payment",
  da: "Documents against acceptance",
  open_account: "Open account",
  mixed: "Advance + balance",
};

export const isLc = (m: PaymentMethod | null | undefined) => m === "lc_sight" || m === "lc_usance";

/* ------------------------------------------------------------------ actions (SO-02 header) */

export interface ActionState {
  allowed: boolean;
  reason?: string;
}

export interface SalesOrderActions {
  edit: ActionState;
  editPrices: ActionState;
  issuePi: ActionState;
  confirm: ActionState;
  amend: ActionState;
  cancelOrder: ActionState;
  cancelLines: ActionState;
  createShipment: ActionState;
  createPurchaseOrders: ActionState;
  markShipped: ActionState;
  close: ActionState;
  archive: ActionState;
  restore: ActionState;
  attachPo: ActionState;
  draftPiWithAi: ActionState;
}

export interface SalesOrderActionContext {
  canWrite: boolean;
  canRestore: boolean;
  aiEnabled: boolean;
}

export function proformaReadiness(so: Pick<SalesOrder, "status" | "pi_number" | "pricing_status" | "pricing_missing" | "incoterm" | "incoterm_place" | "archived_at">): { ready: boolean; problems: { code: string; message: string }[] } {
  const problems: { code: string; message: string }[] = [];
  if (so.archived_at) problems.push({ code: "archived", message: "This sales order is archived. Restore it first." });
  if (so.pi_number) problems.push({ code: "pi_already_issued", message: `Proforma invoice ${so.pi_number} is already issued.` });
  else if (!canTransition(SALES_ORDER_TRANSITIONS, so.status, "pi_issued")) problems.push({ code: "bad_transition", message: `A sales order can't move from ${statusLabel(so.status)} to PI issued.` });
  if (so.pricing_status !== "complete") problems.push({ code: "pi_needs_lines", message: `Add priced lines before issuing a proforma invoice. Still missing: ${missingText(so.pricing_missing)}.` });
  const place = so.incoterm ? validateIncoterm(so.incoterm, so.incoterm_place)[0] : undefined;
  if (place) problems.push({ code: place.code, message: place.message });
  return { ready: problems.length === 0, problems };
}

export function shipmentReadiness(so: Pick<SalesOrder, "status" | "payment_method" | "incoterm">): { ready: boolean; problems: { code: string; message: string }[] } {
  const problems: { code: string; message: string }[] = [];
  if (so.status !== "confirmed" && so.status !== "partially_shipped") problems.push({ code: "sales_order_not_confirmed", message: "Only a confirmed or partly shipped sales order can be shipped." });
  if (!so.payment_method) problems.push({ code: "payment_method_missing", message: "Set the sales order's payment method before creating its shipment." });
  if (!so.incoterm) problems.push({ code: "incoterm_missing", message: "Set the sales order's Incoterm before creating its shipment." });
  return { ready: problems.length === 0, problems };
}

export function salesOrderActions(so: SalesOrder, ctx: SalesOrderActionContext): SalesOrderActions {
  const no = (reason: string): ActionState => ({ allowed: false, reason });
  const ok: ActionState = { allowed: true };
  if (so.archived_at) {
    const a = no("This sales order is archived. Restore it first.");
    return { edit: a, editPrices: a, issuePi: a, confirm: a, amend: a, cancelOrder: a, cancelLines: a, createShipment: a, createPurchaseOrders: a, markShipped: a, close: a, archive: a, restore: ctx.canRestore ? ok : no("Only owners and admins can restore."), attachPo: a, draftPiWithAi: a };
  }
  const ro = no("Your role can view sales orders but not change them.");
  const w = (s: ActionState) => (ctx.canWrite ? s : ro);
  const can = (to: SalesOrder["status"]) => canTransition(SALES_ORDER_TRANSITIONS, so.status, to);
  const pi = proformaReadiness(so);
  const ship = shipmentReadiness(so);
  const label = statusLabel(so.status).toLowerCase();
  return {
    edit: w(SALES_ORDER_OPEN.has(so.status) ? ok : no(`This sales order can't be changed once it is ${label}.`)),
    editPrices: w(SALES_ORDER_PRICES_EDITABLE.has(so.status) ? ok : AMENDABLE.has(so.status) ? no("Prices change through an amendment once the PI is issued.") : no(`This sales order can't be changed once it is ${label}.`)),
    issuePi: w(pi.ready ? ok : no(pi.problems[0].message)),
    confirm: w(can("confirmed") ? ok : no(`A ${label} sales order can't be confirmed.`)),
    amend: w(AMENDABLE.has(so.status) ? ok : no("Only an open sales order can be amended.")),
    cancelOrder: w(can("cancelled") ? ok : no(`A ${label} sales order can't be cancelled. Short-close its lines instead.`)),
    cancelLines: w(CANCELLABLE.has(so.status) ? ok : so.status === "draft" ? no("Edit the draft's lines instead.") : no("Lines can be cancelled on open orders only.")),
    createShipment: w(ship.ready ? ok : no(ship.problems[0].message)),
    createPurchaseOrders: w(PURCHASABLE.has(so.status) ? ok : no("Confirm the sales order before ordering from suppliers.")),
    markShipped: w(can("shipped") ? ok : no(`A ${label} sales order can't be marked shipped.`)),
    close: w(can("closed") ? ok : no("Only a shipped sales order can be closed.")),
    archive: w(so.status === "draft" && !so.quotation_id ? ok : so.quotation_id ? no("This sales order came from an accepted quotation. Cancel it instead, with a reason.") : no("Only a draft sales order can be archived. Cancel it instead, with a reason.")),
    restore: no("This sales order isn't archived."),
    attachPo: w(SALES_ORDER_OPEN.has(so.status) ? ok : no(`This sales order can't be changed once it is ${label}.`)),
    draftPiWithAi: w(!ctx.aiEnabled ? no("Draft with AI is switched off for your workspace.") : so.status === "draft" || so.status === "pi_issued" ? ok : no("Only an order before confirmation takes a proforma draft.")),
  };
}

/* ------------------------------------------------------------------ fulfilment (SO-02b, SO-01) */

export interface FulfilmentSummary {
  /** Value shipped vs ordered (exact, in the order currency) — mixes units safely. */
  shippedValue: Money | null;
  balanceValue: Money | null;
  /** 0..1 by value, null when lines aren't priced. */
  shippedShare: number | null;
  linesOpen: number;
  linesDone: number;
  fullyShipped: boolean;
  hasUnconverted: boolean;
  tone: Tone;
}

/** One line's numbers for the lines tab: ordered, cancelled, shipped, allocated, open to ship. */
export function fulfilmentRow(l: FulfilmentLine): { ordered: Dec; cancelled: Dec; shipped: Dec; allocated: Dec; balance: Dec; unallocated: Dec; shippedShare: number } {
  const ordered = dec(l.ordered);
  const net = ordered.sub(l.cancelled);
  const share = net.isPositive() ? Number(dec(l.shipped).div(net).round(4).toString()) : 1;
  return { ordered, cancelled: dec(l.cancelled), shipped: dec(l.shipped), allocated: dec(l.allocated), balance: dec(l.balance), unallocated: dec(l.unallocated), shippedShare: Math.min(1, share) };
}

export function fulfilmentSummary(f: Fulfilment, so: Pick<SalesOrder, "lines" | "currency">): FulfilmentSummary {
  const d = digits(so.currency);
  let shipped = Dec.ZERO;
  let balance = Dec.ZERO;
  let priced = true;
  for (const fl of f.lines) {
    const line = so.lines.find((l) => l.id === fl.line_id);
    if (!line?.unit_price) {
      priced = false;
      continue;
    }
    const unitNet = dec(line.unit_price).mul(Dec.HUNDRED.sub(line.discount_pct)).div(100);
    shipped = shipped.add(unitNet.mul(fl.shipped));
    balance = balance.add(unitNet.mul(Dec.ZERO.gt(fl.balance) ? "0" : fl.balance));
  }
  const total = shipped.add(balance);
  const done = f.lines.filter((l) => dec(l.balance).lte(0)).length;
  return {
    shippedValue: priced ? { amount: shipped.round(d).toFixed(d), currency: so.currency } : null,
    balanceValue: priced ? { amount: balance.round(d).toFixed(d), currency: so.currency } : null,
    shippedShare: priced && total.isPositive() ? Number(shipped.div(total).round(4).toString()) : null,
    linesOpen: f.lines.length - done,
    linesDone: done,
    fullyShipped: f.fully_shipped,
    hasUnconverted: f.lines.some((l) => l.unconverted_units.length > 0),
    tone: f.fully_shipped ? "ok" : done > 0 || f.lines.some((l) => dec(l.shipped).isPositive()) ? "info" : "neutral",
  };
}

/** Value of `qty` of a line, net of its discount, at the currency's minor unit (shipment lines). */
export function pickValue(line: Pick<SalesOrderLine, "unit_price" | "discount_pct">, qty: string, currency: string): string | null {
  if (!line.unit_price) return null;
  const d = digits(currency);
  return dec(qty).mul(line.unit_price).mul(Dec.HUNDRED.sub(line.discount_pct)).div(100).round(d).toFixed(d);
}

/* ------------------------------------------------------------------ cancel / short-close (SO-05) */

export function openToCancel(line: Pick<SalesOrderLine, "quantity" | "cancelled_qty">, fl?: Pick<FulfilmentLine, "allocated"> & Partial<Pick<FulfilmentLine, "unallocated">>): Dec {
  // Rounded displayed allocations can hide a fraction smaller than the order precision.
  if (fl?.unallocated != null) return dec(fl.unallocated);
  return dec(line.quantity).sub(line.cancelled_qty ?? "0").sub(fl?.allocated ?? "0");
}

/** Validate an SO-05 request like the server: something open, not more than open, a reason. */
export function validateCancel(line: SalesOrderLine, fl: FulfilmentLine | undefined, mode: "cancel" | "short_close", qty: string, reason: string): { errors: Record<string, string>; body: LineCancelRequest | null; open: string } {
  const open = openToCancel(line, fl);
  const errors: Record<string, string> = {};
  if (!reason.trim()) errors.reason = "Give a reason.";
  if (!open.isPositive()) errors._ = `Nothing is left to cancel on line ${line.line_no}.`;
  if (mode === "cancel") {
    if (!qty.trim() || !Dec.isDecimal(qty) || !dec(qty).isPositive()) errors.qty = "Quantities must be more than zero.";
    else if (dec(qty).gt(open)) errors.qty = `Only ${open.toString()} ${line.unit} of line ${line.line_no} is open to cancel.`;
  }
  const body = Object.keys(errors).length ? null : { reason: reason.trim(), qty: mode === "cancel" ? dec(qty).toString() : null };
  return { errors, body, open: open.toString() };
}

/* ------------------------------------------------------------------ amendments (SO-04) */

const HEADER_KEYS: (keyof SalesOrderAmendChanges & keyof SalesOrder)[] = [
  "customer_po_number",
  "customer_po_date",
  "incoterm",
  "incoterm_place",
  "payment_terms",
  "payment_term_id",
  "payment_method",
  "advance_pct",
  "advance_amount",
  "freight_amount",
  "insurance_amount",
  "insurance_rate_pct",
  "insurance_cover_pct",
  "discount_pct",
  "discount_amount",
  "latest_ship_date",
  "partial_shipment_allowed",
  "transhipment_allowed",
  "notes",
];

const LINE_KEYS = ["product_id", "description", "quantity", "unit", "packing", "unit_price", "discount_pct", "unit_cost", "supplier_id", "tax_rate_pct"] as const;

function sameValue(a: unknown, b: unknown): boolean {
  if ((a ?? null) === (b ?? null)) return true;
  if (typeof a === "string" && typeof b === "string" && Dec.isDecimal(a) && Dec.isDecimal(b)) return dec(a).eq(b);
  return false;
}

export interface AmendLineDraft extends Omit<SalesOrderAmendLine, "id"> {
  id?: string | null;
}

/**
 * The SO-04 body: only the header fields that changed, and the full line list when any line
 * changed (the API takes "the lines after the amendment"). Null when nothing changed (the server
 * would say "Nothing to amend").
 */
export function amendBody(so: SalesOrder, edited: { header: Partial<SalesOrderAmendChanges>; lines?: AmendLineDraft[] }, reason: string): SalesOrderAmend | null {
  const changes: SalesOrderAmendChanges = {};
  for (const k of HEADER_KEYS) {
    if (!(k in edited.header)) continue;
    const v = edited.header[k];
    if (!sameValue(v, so[k])) (changes as Record<string, unknown>)[k] = v;
  }
  if (edited.lines) {
    const byId = new Map(so.lines.map((l) => [l.id, l]));
    const changedLine = edited.lines.some((l) => {
      if (!l.id) return true;
      const before = byId.get(l.id);
      return !before || LINE_KEYS.some((k) => !sameValue(l[k], before[k]));
    });
    const removed = so.lines.some((l) => !edited.lines!.some((e) => e.id === l.id));
    if (changedLine || removed) changes.lines = edited.lines.map((l) => ({ ...l, id: l.id ?? null }));
  }
  if (!Object.keys(changes).length) return null;
  return { reason: reason.trim(), changes };
}

/** The lowest quantity each line may take (shipped, allocated or cancelled) and whether it's in use. */
export function amendFloors(so: SalesOrder, f: Fulfilment | undefined): Map<string, { floor: Dec; inUse: boolean }> {
  const out = new Map<string, { floor: Dec; inUse: boolean }>();
  for (const l of so.lines) {
    const fl = f?.lines.find((x) => x.line_id === l.id);
    const allocated = dec(fl?.allocated ?? "0");
    const inUse = allocated.isPositive() || dec(fl?.purchased ?? "0").isPositive() || (fl?.unconverted_units.length ?? 0) > 0;
    out.set(l.id, { floor: dec(l.cancelled_qty ?? "0").add(allocated), inUse });
  }
  return out;
}

/** Check an amendment against the floors before sending it (the server answers 409 otherwise). */
export function validateAmend(so: SalesOrder, f: Fulfilment | undefined, body: SalesOrderAmend | null): Record<string, string> {
  const e: Record<string, string> = {};
  if (!body) return { _: "Nothing to amend: the order already says that." };
  if (!body.reason.trim()) e.reason = "Give a reason.";
  if (!AMENDABLE.has(so.status)) e._ = "Only an open sales order can be amended.";
  const floors = amendFloors(so, f);
  const lines = body.changes.lines;
  if (lines) {
    lines.forEach((l, i) => {
      if (l.tax_rate_pct !== null && l.tax_rate_pct !== undefined && String(l.tax_rate_pct) !== "" && !isTaxRate(String(l.tax_rate_pct))) e[`lines.${i}.tax_rate_pct`] = "Enter a rate from 0 to 100 with up to 4 decimals.";
      if (!l.id) return;
      const before = so.lines.find((x) => x.id === l.id);
      const fl = floors.get(l.id);
      if (!before || !fl) return;
      if (fl.inUse && (l.product_id !== before.product_id || l.unit !== before.unit)) e[`lines.${i}.product_id`] = `Line ${before.line_no} is on a shipment or purchase order; its product can't change.`;
      if (dec(l.quantity).lt(fl.floor)) e[`lines.${i}.quantity`] = `Line ${before.line_no} can't go below ${fl.floor.toString()} ${before.unit} (shipped, allocated or cancelled).`;
    });
    for (const before of so.lines) {
      if (lines.some((l) => l.id === before.id)) continue;
      const fl = floors.get(before.id);
      if (fl?.inUse || dec(before.cancelled_qty ?? "0").isPositive()) e[`removed.${before.line_no}`] = `Line ${before.line_no} is on a shipment or purchase order and can't be removed.`;
    }
  }
  return e;
}

/** Amendment lines from the current order (the editor's starting point). */
export function amendLinesFrom(so: SalesOrder): AmendLineDraft[] {
  return so.lines.map((l) => ({ id: l.id, product_id: l.product_id, description: l.description, quantity: l.quantity, unit: l.unit, packing: l.packing, unit_price: l.unit_price, discount_pct: l.discount_pct, unit_cost: l.unit_cost ?? null, supplier_id: l.supplier_id ?? null, tax_rate_pct: l.tax_rate_pct ?? null }));
}

/* ------------------------------------------------------------------ shipments (SO-06) */

/** Validate picks: positive, not above what is still unallocated, all for one buyer. */
export function validatePicks(picks: readonly ShipmentPick[], orders: readonly Pick<SalesOrder, "id" | "customer_id" | "lines">[], fulfilments: ReadonlyMap<string, Fulfilment>): Record<string, string> {
  const e: Record<string, string> = {};
  if (!picks.length) e._ = "Pick at least one line.";
  const buyers = new Set(picks.map((p) => orders.find((o) => o.id === p.sales_order_id)?.customer_id));
  if (buyers.size > 1) e._ = "A shipment combines orders of one buyer only.";
  picks.forEach((p, i) => {
    const fl = fulfilments.get(p.sales_order_id)?.lines.find((l) => l.line_id === p.line_id);
    if (!Dec.isDecimal(p.quantity) || !dec(p.quantity).isPositive()) e[`${i}.quantity`] = "Quantities must be more than zero.";
    else if (fl && dec(p.quantity).gt(fl.unallocated)) e[`${i}.quantity`] = `Only ${dec(fl.unallocated).toString()} ${fl.unit} of line ${fl.line_no} is left to ship.`;
  });
  return e;
}

/** Default picks: every line's unallocated balance. */
export function defaultPicks(so: Pick<SalesOrder, "id">, f: Fulfilment): ShipmentPick[] {
  return f.lines.filter((l) => dec(l.unallocated).isPositive()).map((l) => ({ sales_order_id: so.id, line_id: l.line_id, quantity: dec(l.unallocated).toString() }));
}

/* ------------------------------------------------------------------ supplier POs (SO-07) */

export interface PoSplitPreview {
  groups: { supplier_id: string; lines: SalesOrderLine[]; total: Money | null; missingCost: number[] }[];
  skipped: { line_id: string; line_no: number; reason: "already_ordered" | "no_supplier" | "not_selected" }[];
  ready: boolean;
  problem: string | null;
}

/** Split only uncancelled demand, preserving the stored sales line. */
export function purchaseLine(line: SalesOrderLine): SalesOrderLine | null {
  const remaining = openToCancel(line);
  if (!remaining.isPositive()) return null;
  return dec(line.cancelled_qty ?? "0").isPositive() ? { ...line, quantity: remaining.toString() } : line;
}

/** What `POST …/purchase-orders` will create (backend `create_purchase_orders`), before confirming. */
export function poSplitPreview(so: SalesOrder, orderedLineIds: ReadonlySet<string>, supplierIds?: readonly string[] | null): PoSplitPreview {
  const wanted = supplierIds ? new Set(supplierIds) : null;
  const groups = new Map<string, SalesOrderLine[]>();
  const skipped: PoSplitPreview["skipped"] = [];
  for (const l of so.lines) {
    const reason = orderedLineIds.has(l.id) ? "already_ordered" : !l.supplier_id ? "no_supplier" : wanted && !wanted.has(l.supplier_id) ? "not_selected" : null;
    if (reason) {
      skipped.push({ line_id: l.id, line_no: l.line_no, reason });
      continue;
    }
    const active = purchaseLine(l);
    if (active) groups.set(l.supplier_id!, [...(groups.get(l.supplier_id!) ?? []), active]);
  }
  const d = digits(so.currency);
  const out = [...groups.entries()].map(([supplier_id, lines]) => {
    const missingCost = lines.filter((l) => !l.unit_cost).map((l) => l.line_no);
    const total = missingCost.length ? null : { amount: sum(lines.map((l) => dec(l.quantity).mul(l.unit_cost as string).round(d))).toFixed(d), currency: so.currency };
    return { supplier_id, lines, total, missingCost };
  });
  let problem: string | null = null;
  if (!PURCHASABLE.has(so.status)) problem = "Confirm the sales order before ordering from suppliers.";
  else if (!out.length) problem = "No lines are ready for purchase orders. Give each line a supplier and a cost.";
  else if (out.some((g) => g.missingCost.length)) problem = "Add a supplier cost to every line that has a supplier.";
  return { groups: out, skipped, ready: problem === null, problem };
}

/* ------------------------------------------------------------------ proforma invoice (PI-01/02) */

export interface ProformaView {
  number: string | null;
  date: string | null;
  /** Draft until the PI number is issued; Final once issued and not amended since. */
  state: "not_issued" | "draft" | "final";
  version: number | null;
  total: Money | null;
  advance: Money | null;
  advancePct: string | null;
  balance: Money | null;
  paymentMethod: string | null;
  /** An LC payment needs the beneficiary exactly as the bank will see it. */
  needsBeneficiary: boolean;
  /** How the PI editor saves: PATCH on a draft order, an amendment (with a reason) after the PI. */
  saveRoute: "update" | "amend" | "locked";
}

export function proformaView(so: SalesOrder): ProformaView {
  const money = (a: string | null | undefined): Money | null => (a ? { amount: a, currency: so.currency } : null);
  const doc = so.proforma_document;
  return {
    number: so.pi_number,
    date: so.pi_date,
    state: !so.pi_number ? "not_issued" : doc?.status === "issued" ? "final" : "draft",
    version: doc?.document_version ?? null,
    total: money(so.total_amount),
    advance: money(so.advance_amount),
    advancePct: so.advance_pct,
    balance: money(so.balance_amount ?? (so.total_amount && so.advance_amount ? dec(so.total_amount).sub(so.advance_amount).toFixed(digits(so.currency)) : so.total_amount)),
    paymentMethod: so.payment_method ? PAYMENT_METHOD_LABELS[so.payment_method] : null,
    needsBeneficiary: isLc(so.payment_method),
    saveRoute: so.status === "draft" ? "update" : AMENDABLE.has(so.status) ? "amend" : "locked",
  };
}

export interface ProformaForm {
  payment_method: PaymentMethod | "";
  advance_mode: "none" | "pct" | "amount";
  advance_pct: string;
  advance_amount: string;
  latest_ship_date: string;
  partial_shipment_allowed: boolean | null;
  transhipment_allowed: boolean | null;
  /** Beneficiary and bank details for an LC, and other PI notes. */
  notes: string;
}

export function proformaForm(so: SalesOrder): ProformaForm {
  return {
    payment_method: so.payment_method ?? "",
    advance_mode: so.advance_pct ? "pct" : so.advance_amount ? "amount" : "none",
    advance_pct: trimDecimal(so.advance_pct ?? ""),
    advance_amount: so.advance_pct ? "" : trimDecimal(so.advance_amount ?? ""),
    latest_ship_date: so.latest_ship_date ?? "",
    partial_shipment_allowed: so.partial_shipment_allowed,
    transhipment_allowed: so.transhipment_allowed,
    notes: so.notes ?? "",
  };
}

export function validateProforma(f: ProformaForm, so: Pick<SalesOrder, "currency" | "total_amount">): Record<string, string> {
  const e: Record<string, string> = {};
  if (f.advance_mode === "pct" && (!Dec.isDecimal(f.advance_pct) || dec(f.advance_pct).isNegative() || dec(f.advance_pct).gt(100))) e.advance_pct = "Percentages must be between 0 and 100.";
  if (f.advance_mode === "amount") {
    if (!Dec.isDecimal(f.advance_amount) || dec(f.advance_amount).isNegative()) e.advance_amount = "Enter an amount of zero or more.";
    else if (dec(f.advance_amount).hasMoreDigitsThan(digits(so.currency))) e.advance_amount = `${so.currency} amounts can't have that many decimal places.`;
    else if (so.total_amount && dec(f.advance_amount).gt(so.total_amount)) e.advance_amount = "The advance can't be more than the order total.";
  }
  if (isLc(f.payment_method || null) && !f.notes.trim()) e.notes = "Add the beneficiary details the LC must carry.";
  return e;
}

/** PI editor → PATCH body (draft order) or amendment changes (after the PI). */
export function proformaChanges(f: ProformaForm): SalesOrderUpdate & SalesOrderAmendChanges {
  return {
    payment_method: f.payment_method || null,
    advance_pct: f.advance_mode === "pct" ? dec(f.advance_pct).toString() : null,
    advance_amount: f.advance_mode === "amount" ? dec(f.advance_amount).toString() : null,
    latest_ship_date: f.latest_ship_date || null,
    partial_shipment_allowed: f.partial_shipment_allowed,
    transhipment_allowed: f.transhipment_allowed,
    notes: f.notes.trim() || null,
  };
}

/* ------------------------------------------------------------------ buyer PO (SO-03) and credit (SO-08) */

export function attachPoBody(number: string, date: string): { body: SalesOrderUpdate; errors: Record<string, string> } {
  const errors: Record<string, string> = {};
  if (!number.trim()) errors.customer_po_number = "Enter the buyer's PO number.";
  if (date && !/^\d{4}-\d{2}-\d{2}$/.test(date)) errors.customer_po_date = "Choose a date.";
  return { body: { customer_po_number: number.trim(), customer_po_date: date || null }, errors };
}

export interface CreditCheck {
  limit: Money | null;
  exposure: Money;
  /** Exposure plus this order (when not already counted). */
  after: Money;
  available: Money | null;
  overLimit: boolean;
  /** The share of the limit used after this order, 0..∞ (null without a limit). */
  utilisation: number | null;
  tone: Tone;
}

/**
 * SO-08: would confirming this order take the buyer over their binding limit? Figures are in the workspace base
 * currency; an order in another currency isn't added (the panel says so), and `unconverted` amounts never are.
 */
export function creditCheck(x: CreditExposure, order: Pick<SalesOrder, "id" | "total_amount" | "currency">): CreditCheck {
  const cur = x.base_currency;
  const d = digits(cur);
  const binding = x.limits.find((l) => l.id === x.binding_limit_id) ?? x.limits[0] ?? null;
  const limitAmount = binding ? (binding.base_amount ?? (binding.currency === cur ? binding.amount : null)) : null;
  const counted = x.order_id === order.id;
  const add = !counted && order.total_amount && order.currency === cur ? dec(order.total_amount) : Dec.ZERO;
  const exposure = dec(x.total);
  const after = exposure.add(add);
  const limit = limitAmount ? dec(limitAmount) : null;
  // Missing FX leaves the base comparison unknown. A single order can still
  // exceed a limit in its own currency, independently of any other exposure.
  const nativeLimit = binding && !limit ? { amount: dec(binding.amount).toFixed(digits(binding.currency)), currency: binding.currency } : null;
  const orderOver = !!order.total_amount && x.limits.some((l) => l.currency === order.currency && dec(order.total_amount!).gt(dec(l.amount)));
  const over = orderOver || (limit ? after.gt(limit) : false);
  const util = limit && limit.isPositive() ? Number(after.div(limit).round(4).toString()) : null;
  return {
    limit: limit ? { amount: limit.toFixed(d), currency: cur } : nativeLimit,
    exposure: { amount: exposure.toFixed(d), currency: cur },
    after: { amount: after.toFixed(d), currency: cur },
    available: limit ? { amount: limit.sub(after).toFixed(d), currency: cur } : null,
    overLimit: over,
    utilisation: util,
    tone: over ? "block" : nativeLimit || (util !== null && util >= 0.85) ? "warn" : "ok",
  };
}

/** Confirming an order over the limit answers 202 with the order unchanged and a pending `credit_hold` (ADR 0132). */
export function creditHeld(order: { status?: string; credit_hold?: { status: string } | null }): boolean {
  return order.status !== "confirmed" && order.credit_hold?.status === "pending";
}

/* ------------------------------------------------------------------ payments (SO-02f) */

export interface OrderPaymentsSummary {
  /** Commercial invoices raised so far. */
  invoiced: string;
  /** Order value not invoiced yet (never below zero). */
  toInvoice: string;
  /** Settled on every invoice of the order, advance included. */
  received: string;
  outstanding: string;
  overdue: string;
  /** The advance PI, when the order asks for one: paid or still due. */
  advance: { amount: string; received: boolean } | null;
}

/** Totals for the Payments tab, in the order's currency, rounded to its minor unit. Hidden amounts count as zero. */
export function orderPaymentsSummary(so: Pick<SalesOrder, "total_amount" | "currency" | "advance_amount">, p: { invoices: readonly { kind: string; status: string; total_amount: string | null; settled_amount: string | null; outstanding_amount: string | null; days_overdue: number | null }[] }): OrderPaymentsSummary {
  const d = digits(so.currency);
  const live = p.invoices.filter((i) => i.status !== "cancelled" && i.status !== "draft");
  const commercial = live.filter((i) => i.kind === "commercial");
  const add = (xs: readonly (string | null)[]) => xs.reduce((a, x) => (x ? a.add(x) : a), Dec.ZERO);
  const invoiced = add(commercial.map((i) => i.total_amount));
  const left = dec(so.total_amount ?? "0").sub(invoiced);
  const pi = live.find((i) => i.kind === "proforma");
  return {
    invoiced: invoiced.toFixed(d),
    toInvoice: (left.gt(0) ? left : Dec.ZERO).toFixed(d),
    received: add(live.map((i) => i.settled_amount)).toFixed(d),
    outstanding: add(live.map((i) => i.outstanding_amount)).toFixed(d),
    overdue: add(live.filter((i) => (i.days_overdue ?? 0) > 0).map((i) => i.outstanding_amount)).toFixed(d),
    advance: so.advance_amount && dec(so.advance_amount).gt(0) ? { amount: dec(so.advance_amount).toFixed(d), received: pi?.status === "paid" } : null,
  };
}

/* ------------------------------------------------------------------ bank details on the PI (PI-01) */

export interface BankDetailsLabels {
  heading: string;
  bank: string;
  holder: string;
  account: string;
  iban: string;
  swift: string;
  routing: (type: string) => string;
  intermediary: string;
}

/**
 * The remittance block printed on a proforma, as lines of text: what the buyer's bank needs to pay. A masked
 * account (the reader can't see the number) prints only its last four digits.
 */
export function bankDetailsText(
  a: { bank_name: string; bank_address?: string | null; account_holder: string; account_number?: string | null; account_last4?: string | null; masked?: boolean; iban?: string | null; swift_bic?: string | null; routing_type?: string | null; routing_code?: string | null; intermediary_bank?: string | null; intermediary_swift?: string | null; currency: string },
  l: BankDetailsLabels,
): string {
  const account = a.masked || !a.account_number ? (a.account_last4 ? `•••• ${a.account_last4}` : null) : a.account_number;
  return [
    `${l.heading} (${a.currency})`,
    `${l.bank}: ${[a.bank_name, a.bank_address].filter(Boolean).join(", ")}`,
    `${l.holder}: ${a.account_holder}`,
    a.iban ? `${l.iban}: ${a.iban}` : account ? `${l.account}: ${account}` : null,
    a.swift_bic ? `${l.swift}: ${a.swift_bic}` : null,
    a.routing_code ? `${l.routing(a.routing_type || "")}: ${a.routing_code}` : null,
    a.intermediary_bank ? `${l.intermediary}: ${a.intermediary_bank}${a.intermediary_swift ? ` (${a.intermediary_swift})` : ""}` : null,
  ]
    .filter(Boolean)
    .join("\n");
}

/** Put the bank block into the PI notes, replacing an earlier block so inserting twice doesn't repeat it. */
export function withBankDetails(notes: string, block: string, heading: string): string {
  const parts = notes.split(/\n{2,}/).filter((p) => p.trim() && !p.startsWith(`${heading} (`));
  return [...parts, block].join("\n\n");
}
