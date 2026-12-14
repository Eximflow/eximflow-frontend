/**
 * Mock handlers for supplier bills (ADR 0141): a bill against one issued purchase order, lines tied to PO lines,
 * the match re-run on every write, approval of a mismatch needing a reason, cancel needing one. The mock matches
 * price and quantity against the PO line; the real backend also checks goods receipts (3-way) and tolerances.
 */
import { defineMockOp } from "@/lib/api/core/ops";
import { createMockStore, dayFromNow, fromNow, DAY, mockResponse, type MockStore } from "@/lib/api/core/mock";
import { add, cmp, mul, quantize, sub, sum, toFixed, toPlain, tryDec } from "@/lib/api/products/decimal";
import { conflict, forbidden, fieldError, mockCostsVisible, nowIso } from "@/lib/api/products/mock-kit";
import { PARTIES } from "@/lib/api/products/parties";
import { poId } from "@/lib/api/purchasing/fixtures";
import { mockPurchaseOrder } from "@/lib/api/purchasing/mock";
import type { MatchIssue, MatchStatus, MatchType, SupplierBillCreate, SupplierBillDetail, SupplierBillLine, SupplierBillLineIn, SupplierBillStatus } from "./types";

const places = (currency: string) => (currency === "JPY" ? 0 : 2);
const money = (v: unknown, currency: string) => toFixed(quantize(tryDec(v as string) ?? "0", places(currency)), places(currency));
const MATCH_LABEL: Record<MatchStatus, string> = { matched: "Matched", within_tolerance: "Within tolerance", mismatch: "Mismatch", not_applicable: "Not applicable" };
const STATUS_LABEL: Record<SupplierBillStatus, string> = { draft: "Draft", approved: "Approved", partially_paid: "Partly paid", paid: "Paid", cancelled: "Cancelled" };

let seq = 0;

interface Input {
  purchase_order_id: string;
  supplier_bill_number: string;
  bill_date: string;
  due_date?: string | null;
  lines: SupplierBillLineIn[];
  tax_amount?: unknown;
  freight_amount?: unknown;
  other_charges_amount?: unknown;
  stated_total_amount?: unknown;
  match_type?: "two_way" | "three_way" | null;
  notes?: string | null;
}

function issue(code: string, label: string, severity: "mismatch" | "within_tolerance" | "info", detail: Record<string, string> = {}): MatchIssue {
  return { code, label, severity, detail };
}

/** Build a bill from its input and the PO it bills; the match is a pure function of both. */
function build(id: string, base: { ref: string; version: number; created_at: string; status: SupplierBillStatus; settled: string; kind?: "goods" | "service"; approval?: Partial<SupplierBillDetail> }, input: Input): SupplierBillDetail {
  const po = mockPurchaseOrder(input.purchase_order_id);
  if (!po) throw fieldError("purchase_order_id", "Choose a purchase order that exists.");
  const currency = po.currency;
  const matchType = (input.match_type ?? "three_way") as MatchType;
  const lines: SupplierBillLine[] = input.lines.map((l, i) => {
    const pl = po.lines.find((x) => x.id === l.purchase_order_line_id);
    if (!pl) throw fieldError(["lines", i, "purchase_order_line_id"], "That line isn't on this purchase order.");
    const amount = money(mul(l.quantity as string, l.unit_price as string), currency);
    const expected = pl.unit_price ? money(mul(pl.quantity, pl.unit_price), currency) : null;
    const issues: MatchIssue[] = [];
    if (matchType !== "none") {
      if (cmp(l.quantity as string, pl.quantity) > 0) issues.push(issue("qty_over_ordered", "More than ordered", "mismatch", { ordered: pl.quantity, billed: toPlain(l.quantity as string) }));
      if (pl.unit_price && cmp(l.unit_price as string, pl.unit_price) > 0) issues.push(issue("price_over", "Price above the order", "mismatch", { ordered: pl.unit_price, billed: toPlain(l.unit_price as string) }));
      else if (pl.unit_price && cmp(l.unit_price as string, pl.unit_price) < 0) issues.push(issue("price_under", "Price below the order", "info", { ordered: pl.unit_price, billed: toPlain(l.unit_price as string) }));
    }
    const status: MatchStatus = matchType === "none" ? "not_applicable" : issues.some((x) => x.severity === "mismatch") ? "mismatch" : issues.some((x) => x.severity === "within_tolerance") ? "within_tolerance" : "matched";
    return {
      id: `vbl_mock_${++seq}`,
      line_no: i + 1,
      purchase_order_line_id: pl.id,
      product_id: pl.product_id,
      description: l.description || pl.description,
      quantity: toPlain(l.quantity as string),
      unit: l.unit || pl.unit,
      unit_price: toPlain(l.unit_price as string),
      line_amount: amount,
      tax_amount: "0.0000",
      po_quantity: pl.quantity,
      po_unit: pl.unit,
      expected_amount: expected,
      match_status: status,
      match_status_label: MATCH_LABEL[status],
      issues,
      allocations: [],
      cost_category: null,
      cost_category_label: null,
    } as SupplierBillLine;
  });
  const subtotal = sum(lines.map((l) => l.line_amount));
  const freight = money(input.freight_amount ?? "0", currency);
  const other = money(input.other_charges_amount ?? "0", currency);
  const tax = money(input.tax_amount ?? "0", currency);
  const total = money(add(add(add(subtotal, freight), other), tax), currency);
  const issues: MatchIssue[] = [];
  if (matchType !== "none" && input.stated_total_amount != null && input.stated_total_amount !== "" && cmp(input.stated_total_amount as string, total) !== 0) {
    issues.push(issue("stated_total_differs", "The supplier's total differs from ours", "mismatch", { stated: toPlain(input.stated_total_amount as string), computed: total }));
  }
  const all = [...issues, ...lines.flatMap((l) => l.issues)];
  const match: MatchStatus = matchType === "none" ? "not_applicable" : all.some((x) => x.severity === "mismatch") ? "mismatch" : all.some((x) => x.severity === "within_tolerance") ? "within_tolerance" : "matched";
  const supplier = PARTIES.find((p) => p.id === po.supplier_id);
  return {
    id,
    ref: base.ref,
    kind: base.kind ?? "goods",
    status: base.status,
    status_label: STATUS_LABEL[base.status],
    supplier_id: po.supplier_id,
    supplier_name: supplier?.name ?? null,
    purchase_order_id: po.id,
    purchase_order_ref: po.ref,
    supplier_bill_number: input.supplier_bill_number,
    bill_date: input.bill_date,
    due_date: input.due_date ?? null,
    currency,
    minor_units: places(currency),
    match_type: matchType,
    match_status: match,
    match_status_label: MATCH_LABEL[match],
    issues: all,
    matched_at: nowIso(),
    subtotal_amount: money(subtotal, currency),
    freight_amount: freight,
    other_charges_amount: other,
    tax_amount: tax,
    total_amount: total,
    stated_total_amount: input.stated_total_amount == null || input.stated_total_amount === "" ? null : money(input.stated_total_amount, currency),
    settled_amount: base.settled,
    outstanding_amount: money(sub(total, base.settled), currency),
    status_reason: null,
    approved_at: null,
    approved_by: null,
    approval_note: null,
    notes: input.notes ?? null,
    version: base.version,
    archived_at: null,
    created_at: base.created_at,
    updated_at: nowIso(),
    lines,
    ...base.approval,
  } as SupplierBillDetail;
}

function seedBills(): SupplierBillDetail[] {
  const out: SupplierBillDetail[] = [];
  const add1 = (n: number, no: string, status: SupplierBillStatus, qtyFactor: number, due: number, settled = "0", kind: "goods" | "service" = "goods") => {
    const po = mockPurchaseOrder(poId(n));
    if (!po) return;
    out.push(
      build(`vb_mock_${out.length + 1}`, { ref: `VB-26-${String(out.length + 1).padStart(4, "0")}`, version: 1, created_at: fromNow(-(10 - out.length) * DAY), status, settled, kind }, {
        purchase_order_id: po.id,
        supplier_bill_number: no,
        bill_date: dayFromNow((kind === "service" ? -30 : -8) + out.length),
        due_date: dayFromNow(due),
        lines: po.lines.map((l) => ({ purchase_order_line_id: l.id, quantity: toPlain(mul(l.quantity, qtyFactor)), unit: l.unit, unit_price: l.unit_price ?? "1" })),
      }),
    );
  };
  add1(6, "NB-8812", "approved", 1, 14);
  add1(3, "CW-2291", "draft", 1.05, 21);
  add1(2, "KS-0457", "draft", 1, 30);
  // Job workers bill their processing as service bills (job work, #148): one each for the Kerala and Coimbatore workers.
  add1(2, "KS-0462", "draft", 0.1, 30, "0", "service");
  add1(3, "CW-2307", "draft", 0.1, 30, "0", "service");
  return out;
}

let store: MockStore<SupplierBillDetail> | null = null;
const bills = () => (store ??= createMockStore<SupplierBillDetail>(seedBills, { idPrefix: "vb", label: "Vendor bill" }));

/** The cost register and job-work orders share the same service-bill identities. */
export function mockServiceBills(): SupplierBillDetail[] {
  return bills().all().filter((b) => b.kind === "service");
}

export function resetSupplierBillMock(): void {
  store = null;
  seq = 0;
}

const summary = ({ lines: _lines, ...rest }: SupplierBillDetail) => (void _lines, rest);

function requireCosts(): void {
  if (!mockCostsVisible()) throw forbidden("Your role can't see supplier costs.", "costs_hidden");
}

function inputOf(b: SupplierBillDetail): Input {
  return {
    purchase_order_id: b.purchase_order_id!,
    supplier_bill_number: b.supplier_bill_number,
    bill_date: b.bill_date,
    due_date: b.due_date,
    lines: b.lines.map((l) => ({ purchase_order_line_id: l.purchase_order_line_id!, quantity: l.quantity, unit: l.unit, unit_price: l.unit_price, description: l.description })),
    tax_amount: b.tax_amount,
    freight_amount: b.freight_amount,
    other_charges_amount: b.other_charges_amount,
    stated_total_amount: b.stated_total_amount,
    match_type: b.match_type === "none" ? null : b.match_type,
    notes: b.notes,
  };
}

/** Rewrite a stored bill from fresh input, keeping its identity and bumping the version through the store. */
function rewrite(old: SupplierBillDetail, input: Input, ifMatch: string | undefined, patch: Partial<SupplierBillDetail> = {}): SupplierBillDetail {
  const next = build(old.id, { ref: old.ref, version: old.version, created_at: old.created_at, status: old.status, settled: old.settled_amount, kind: old.kind, approval: { status_reason: old.status_reason, approved_at: old.approved_at, approved_by: old.approved_by, approval_note: old.approval_note } }, input);
  return bills().update(old.id, { ...next, ...patch } as Partial<SupplierBillDetail>, ifMatch);
}

let registered = false;

export function registerSupplierBillMockOps(): void {
  if (registered) return;
  registered = true;
  defineMockOp("list_vendor_bills", ({ query }) => {
    requireCosts();
    const q = query ?? {};
    return mockResponse(
      bills().page({
        q: q.q,
        searchIn: ["ref", "supplier_bill_number", "supplier_name", "purchase_order_ref"],
        includeArchived: q.include_archived ?? false,
        cursor: q.cursor,
        limit: q.limit ?? undefined,
        filter: (b) =>
          (!q.kind || b.kind === q.kind) &&
          (!q.purchase_order_id || b.purchase_order_id === q.purchase_order_id) &&
          (!q.supplier_id || b.supplier_id === q.supplier_id) &&
          (!q.status?.length || q.status.includes(b.status)) &&
          (!q.match_status?.length || q.match_status.includes(b.match_status)) &&
          (!q.due_by || (!!b.due_date && b.due_date <= q.due_by)),
        sort: (a, b) => (a.bill_date < b.bill_date ? 1 : -1),
      }),
    ).then((p) => ({ ...p, items: p.items.map(summary) }));
  });
  defineMockOp("get_vendor_bill", ({ path }) => {
    requireCosts();
    return mockResponse(bills().get(path!.vendor_bill_id));
  });
  defineMockOp("create_vendor_bill", ({ body }) => {
    requireCosts();
    const b = body as SupplierBillCreate;
    const po = mockPurchaseOrder(b.purchase_order_id);
    if (po && !["issued", "acknowledged", "in_production", "ready", "dispatched", "closed"].includes(po.status)) throw conflict("po_not_billable", "Only an issued purchase order can be billed.");
    if (bills().all().some((x) => !x.archived_at && x.supplier_id === po?.supplier_id && x.supplier_bill_number.toLowerCase() === b.supplier_bill_number.trim().toLowerCase())) {
      throw conflict("duplicate_bill", "This supplier already has a bill with that number.");
    }
    const n = bills().all().length + 1;
    const built = build(`vb_mock_${Date.now().toString(36)}${n}`, { ref: `VB-26-${String(n).padStart(4, "0")}`, version: 1, created_at: nowIso(), status: "draft", settled: "0" }, { ...b, supplier_bill_number: b.supplier_bill_number.trim() });
    return mockResponse(bills().create(built as never));
  });
  defineMockOp("update_vendor_bill", ({ path, body, ifMatch }) => {
    requireCosts();
    const old = bills().get(path!.vendor_bill_id);
    if (old.status !== "draft") throw conflict("bill_not_editable", "Only a draft bill can be changed.");
    const patch = (body ?? {}) as Partial<Input>;
    const clean = Object.fromEntries(Object.entries(patch).filter(([, v]) => v !== undefined)) as Partial<Input>;
    return mockResponse(rewrite(old, { ...inputOf(old), ...clean }, ifMatch));
  });
  defineMockOp("match_vendor_bill", ({ path, ifMatch }) => {
    requireCosts();
    const old = bills().get(path!.vendor_bill_id);
    return mockResponse(rewrite(old, inputOf(old), ifMatch));
  });
  defineMockOp("transition_vendor_bill", ({ path, body, ifMatch }) => {
    requireCosts();
    const old = bills().get(path!.vendor_bill_id);
    const to = body!.to;
    const reason = body!.reason?.trim() || null;
    if (to === "cancelled") {
      if (!reason) throw fieldError("reason", "Give a reason to cancel a bill.");
      if (cmp(old.settled_amount, "0") > 0) throw conflict("bill_settled", "A bill with payments against it can't be cancelled.");
    } else if (to === "approved") {
      if (old.status !== "draft") throw conflict("invalid_transition", "Only a draft bill can be approved.");
      if (old.match_status === "mismatch" && !reason) throw conflict("bill_mismatch", "This bill doesn't match the order. Approving needs a reason.", { issues: old.issues });
    } else if (to === "draft" && !reason) throw fieldError("reason", "Give a reason to move a bill back to draft.");
    const patch: Partial<SupplierBillDetail> =
      to === "approved"
        ? { status: "approved", status_label: STATUS_LABEL.approved, approved_at: nowIso(), approved_by: "usr_mock_0001", approval_note: reason, status_reason: null }
        : { status: to, status_label: STATUS_LABEL[to], status_reason: reason, approved_at: null, approved_by: null, approval_note: null };
    return mockResponse(rewrite(old, inputOf(old), ifMatch, patch));
  });
  defineMockOp("delete_vendor_bill", ({ path, ifMatch }) => {
    requireCosts();
    bills().archive(path!.vendor_bill_id, ifMatch);
    return mockResponse(undefined as never);
  });
}
