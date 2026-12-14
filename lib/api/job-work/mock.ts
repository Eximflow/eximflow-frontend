/**
 * Job work in mock mode, with the backend's rules (`job_work_service.py`, ADR 0414): 404 → 409 → 412 → 422 in that
 * order, `lot_insufficient` with the lot's free quantity, `issue_balance_exceeded` with what is open, the status
 * machine, and the material balance computed by `./logic` (the same functions the screens use).
 *
 * Linked records point at ids other fixtures define: job workers are suppliers in products/parties.ts (or the
 * picker parties), material comes from the stock lots, vendor bills from the supplier-bills mock, the sales order
 * from the sales mock. Dates are relative to today.
 */
import { defineMockOp } from "@/lib/api/core/ops";
import { DAY, dayFromNow, fromNow, mockResponse } from "@/lib/api/core/mock";
import { add, cmp, sub, sum, toPlain, tryDec } from "@/lib/api/products/decimal";
import { checkVersion, conflict, fieldError, fixtureId, mockCostsVisible, newId, notFound, nowIso, pageOf, requirePermission, unprocessable } from "@/lib/api/products/mock-kit";
import { pid } from "@/lib/api/products/fixtures";
import { mockProduct } from "@/lib/api/products/mock";
import { partyById, SUPPLIERS } from "@/lib/api/products/parties";
import { PICKER_PARTIES, PICKER_PRODUCTS } from "@/lib/api/reference/fixtures";
import { salesOrdersApi } from "@/lib/api/sales-orders/mock";
import { sid } from "@/lib/api/sales/fixtures/directory";
import { lotId, whId } from "@/lib/api/stock/fixtures";
import { dayKey } from "@/lib/dates";
import { addJobWorkLot, mockStockApi } from "@/lib/api/stock/mock";
import { registerSupplierBillMockOps } from "@/lib/api/supplier-bills/mock";
import { callOp } from "@/lib/api/core/ops";
import { balanceOf, canEditJobWork, canIssueMaterial, canReceive, issueTotals, JOB_WORK_TRANSITIONS, statusAfterReceipt, type IssueFact, type Settlement } from "./logic";
import type { JobWorkBill, JobWorkChargeBasis, JobWorkConsumption, JobWorkCreate, JobWorkIssue, JobWorkIssueCreate, JobWorkOrder, JobWorkQuery, JobWorkReceipt, JobWorkReceiptCreate, JobWorkStatus, JobWorkTransitionTarget, JobWorkUpdate } from "./types";

const K = 0x7a;
const jwId = (n: number) => fixtureId(K, n);

/** The stored order: everything the read derives from (balance, totals, names) is left out. */
interface Rec {
  id: string;
  ref: string;
  status: JobWorkStatus;
  status_reason: string | null;
  job_worker_id: string;
  process: string;
  sales_order_id: string | null;
  output_product_id: string;
  output_quantity: string;
  output_unit: string;
  allowed_loss_pct: string;
  charge_amount: string | null;
  charge_basis: JobWorkChargeBasis | null;
  currency: string | null;
  due_on: string | null;
  issues: StoredIssue[];
  receipts: JobWorkReceipt[];
  bill_ids: string[];
  version: number;
  created_at: string;
  updated_at: string;
}

type StoredIssue = Omit<JobWorkIssue, "consumed_quantity" | "scrap_quantity" | "returned_quantity" | "loss_quantity" | "open_quantity" | "product_name" | "lot_ref">;

const PICKER_WORKER = PICKER_PARTIES.find((p) => p.id === "pty_meridian_sp")!;

const productName = (id: string): string | null => PICKER_PRODUCTS.find((p) => p.id === id)?.name ?? mockProduct(id)?.name ?? null;
const productUnit = (id: string): string | null => PICKER_PRODUCTS.find((p) => p.id === id)?.unit ?? mockProduct(id)?.unit ?? null;
const workerName = (id: string): string | null => partyById(id)?.name ?? null;

const issue = (n: number, o: { product: string; lot: number | null; lot_unit?: string; quantity: string; unit: string; issued_on: number; dispatch_ref: string; due_back: number | null }): StoredIssue => ({
  id: fixtureId(K + 1, n),
  product_id: o.product,
  lot_id: o.lot === null ? null : lotId(o.lot),
  lot_quantity: o.lot === null ? null : o.quantity,
  lot_unit: o.lot === null ? null : o.unit,
  quantity: o.quantity,
  unit: o.unit,
  goods_class: "input",
  goods_class_label: "Inputs",
  issued_on: dayFromNow(o.issued_on),
  dispatch_ref: o.dispatch_ref,
  due_back_on: o.due_back === null ? null : dayFromNow(o.due_back),
  created_at: fromNow(o.issued_on * DAY),
});

function consumption(n: number, issueN: number, quantity: string, unit: string, loss: string): JobWorkConsumption {
  return { id: fixtureId(K + 4, n), issue_id: fixtureId(K + 1, issueN), quantity, unit, loss_quantity: loss, issue_quantity: quantity, issue_loss: loss };
}

function fixtures(): Rec[] {
  const kerala = SUPPLIERS[1];
  const coimbatore = SUPPLIERS[2];
  const base = { status_reason: null, charge_amount: null, charge_basis: null, currency: null, bill_ids: [] as string[], version: 1, updated_at: fromNow(-2 * DAY) };
  const lineBase = { cost_currency: null, cost_incomplete: false, unit_cost: null, lot_id: null, lot_ref: null };
  return [
    {
      ...base,
      id: jwId(1),
      ref: "JW-26-0001",
      status: "draft",
      job_worker_id: PICKER_WORKER.id,
      process: "Reactive dyeing, navy",
      sales_order_id: null,
      output_product_id: "prd_denim",
      output_quantity: "3000",
      output_unit: "MTR",
      allowed_loss_pct: "3",
      charge_amount: "42",
      charge_basis: "per_unit",
      currency: "INR",
      due_on: dayFromNow(25),
      issues: [],
      receipts: [],
      created_at: fromNow(-3 * DAY),
    },
    {
      ...base,
      id: jwId(2),
      ref: "JW-26-0002",
      status: "partly_received",
      job_worker_id: kerala.id,
      process: "Steam sterilisation and re-cleaning, black pepper",
      sales_order_id: sid("so", 2),
      output_product_id: pid(4),
      output_quantity: "4800",
      output_unit: "KGM",
      allowed_loss_pct: "3",
      charge_amount: "6.5",
      charge_basis: "per_unit",
      currency: "INR",
      due_on: dayFromNow(6),
      issues: [issue(1, { product: pid(4), lot: 2, quantity: "5000", unit: "KGM", issued_on: -14, dispatch_ref: "CH-2611/041", due_back: 166 })],
      receipts: [
        {
          id: fixtureId(K + 2, 1),
          received_on: dayFromNow(-4),
          return_ref: "KSG/RET/118",
          return_date: dayFromNow(-4),
          location_id: whId(2),
          notes: "Delivered in two lots; the second is still being cleaned.",
          created_at: fromNow(-4 * DAY),
          lines: [
            { ...lineBase, id: fixtureId(K + 3, 1), line_no: 1, kind: "output", kind_label: "Processed goods", product_id: pid(4), product_name: "Black pepper 550 GL", quantity: "4750", unit: "KGM", batch_number: "KSG/26/131", consumptions: [consumption(1, 1, "4750", "KGM", "190")] },
            { ...lineBase, id: fixtureId(K + 3, 2), line_no: 2, kind: "scrap", kind_label: "Scrap", product_id: pid(4), product_name: "Black pepper 550 GL", quantity: "60", unit: "KGM", batch_number: null, consumptions: [consumption(2, 1, "60", "KGM", "0")] },
          ],
        },
      ],
      bill_ids: ["vb_mock_4"],
      created_at: fromNow(-16 * DAY),
    },
    {
      ...base,
      id: jwId(3),
      ref: "JW-26-0003",
      status: "issued",
      job_worker_id: coimbatore.id,
      process: "Calendering and finishing, dyed poplin",
      sales_order_id: null,
      output_product_id: pid(7),
      output_quantity: "4800",
      output_unit: "MTR",
      allowed_loss_pct: "2",
      due_on: dayFromNow(14),
      issues: [issue(2, { product: pid(7), lot: 6, quantity: "4900", unit: "MTR", issued_on: -2, dispatch_ref: "CH-2612/007", due_back: 178 })],
      receipts: [],
      created_at: fromNow(-3 * DAY),
    },
  ];
}

let store: Rec[] | null = null;
const rows = (): Rec[] => (store ??= fixtures());
export function resetJobWorkMock(): void {
  store = null;
  issuedFromLot.clear();
}
const find = (id: string): Rec => rows().find((r) => r.id === id) ?? (() => { throw notFound("Job work order"); })();
const save = (next: Rec): Rec => {
  store = rows().map((r) => (r.id === next.id ? next : r));
  return next;
};

/** Quantity issued from a lot in this session (the stock mock's lots are not reduced by job work). */
const issuedFromLot = new Map<string, string>();

async function bills(ids: readonly string[]): Promise<JobWorkBill[]> {
  if (!mockCostsVisible()) return [];
  registerSupplierBillMockOps();
  const out: JobWorkBill[] = [];
  for (const id of ids) {
    try {
      const b = await callOp("get_vendor_bill", { path: { vendor_bill_id: id } });
      out.push({ id: b.id, ref: b.ref, supplier_bill_number: b.supplier_bill_number, status: b.status, total_amount: b.total_amount ?? "0", currency: b.currency });
    } catch {
      /* a bill that can't be read is left out, like the API does for a role without finance:read */
    }
  }
  return out;
}

async function read(r: Rec): Promise<JobWorkOrder> {
  const costs = mockCostsVisible();
  const settlements: Settlement[] = r.receipts.flatMap((rc) => rc.lines.flatMap((l) => l.consumptions.map((c) => ({ issue_id: c.issue_id, kind: l.kind, quantity: c.issue_quantity, loss: c.issue_loss }))));
  const totals = issueTotals(settlements);
  const facts: IssueFact[] = r.issues.map((i) => ({ id: i.id, product_id: i.product_id, unit: i.unit, quantity: i.quantity }));
  const names = new Map(r.issues.map((i) => [i.product_id, productName(i.product_id) ?? ""]));
  const received = toPlain(sum(r.receipts.flatMap((rc) => rc.lines).filter((l) => l.kind === "output").map((l) => l.quantity)));
  const lotRefs = new Map<string, string>();
  for (const i of r.issues) {
    if (!i.lot_id) continue;
    try {
      lotRefs.set(i.lot_id, (await mockStockApi.lot(i.lot_id)).ref);
    } catch {
      /* the lot was removed from stock fixtures */
    }
  }
  const so = r.sales_order_id ? await salesOrdersApi.get(r.sales_order_id).then((s) => s.ref, () => null) : null;
  const billReads = await bills(r.bill_ids);
  return {
    id: r.id,
    ref: r.ref,
    status: r.status,
    status_label: STATUS_LABEL[r.status],
    status_reason: r.status_reason,
    allowed_transitions: [...JOB_WORK_TRANSITIONS[r.status]].sort(),
    job_worker_id: r.job_worker_id,
    job_worker_name: workerName(r.job_worker_id),
    process: r.process,
    sales_order_id: r.sales_order_id,
    sales_order_ref: so,
    output_product_id: r.output_product_id,
    output_product_name: productName(r.output_product_id),
    output_quantity: r.output_quantity,
    output_unit: r.output_unit,
    allowed_loss_pct: r.allowed_loss_pct,
    costs_visible: costs,
    charge_amount: costs ? r.charge_amount : null,
    charge_basis: costs ? r.charge_basis : null,
    currency: r.currency,
    due_on: r.due_on,
    issues: r.issues.map((i) => {
      const t = totals.get(i.id) ?? { consumed: "0", scrap: "0", returned: "0", loss: "0", settled: "0" };
      return { ...i, product_name: productName(i.product_id), lot_ref: i.lot_id ? (lotRefs.get(i.lot_id) ?? null) : null, consumed_quantity: t.consumed, scrap_quantity: t.scrap, returned_quantity: t.returned, loss_quantity: t.loss, open_quantity: toPlain(sub(i.quantity, t.settled)) };
    }),
    receipts: r.receipts,
    balance: balanceOf(facts, settlements, { allowedLossPct: r.allowed_loss_pct, receivedOutput: received, expectedOutput: r.output_quantity, outputUnit: r.output_unit, names }),
    vendor_bill_ids: r.bill_ids,
    bills: billReads,
    required_documents: ["Delivery challan (outward)", "Delivery challan (return)"],
    entity_id: fixtureId(0x7f, 1),
    created_at: r.created_at,
    updated_at: r.updated_at,
    version: r.version,
  };
}

const STATUS_LABEL: Record<JobWorkStatus, string> = { draft: "Draft", issued: "Issued", in_process: "In process", partly_received: "Partly received", completed: "Completed", cancelled: "Cancelled" };

/* ------------------------------------------------------------------------------------ handlers */

const bump = (r: Rec, patch: Partial<Rec> = {}): Rec => save({ ...r, ...patch, version: r.version + 1, updated_at: nowIso() });

function checkWorker(id: string): void {
  const p = partyById(id);
  if (!p) throw unprocessable("job_worker_not_found", "That job worker doesn't exist.");
  if (!(p.roles?.includes("supplier") || p.role === "supplier")) throw unprocessable("party_role_mismatch", `${p.name} is not a supplier.`, { name: p.name });
}

function checkOutput(productId: string, unit: string): void {
  const base = productUnit(productId);
  if (!base) throw unprocessable("product_not_found", "That product doesn't exist.");
  if (unit !== base) throw unprocessable("unit_not_convertible", `${unit} can't be converted to ${base} for this product.`, { unit, product_unit: base });
}

async function checkSalesOrder(id: string): Promise<void> {
  await salesOrdersApi.get(id).catch(() => {
    throw unprocessable("sales_order_not_found", "That sales order doesn't exist.");
  });
}

function checkCharge(amount: string | null | undefined, basis: JobWorkChargeBasis | null | undefined, currency: string | null | undefined): string | null {
  const cur = (currency ?? "").trim().toUpperCase() || null;
  if (cur && !/^[A-Z]{3}$/.test(cur)) throw unprocessable("currency_invalid", "That currency isn't valid.");
  const has = amount !== null && amount !== undefined && amount !== "";
  if (has !== !!basis || (has && !cur)) throw unprocessable("charge_incomplete", "Give the amount, its basis and the currency together.");
  return cur;
}

function nextRef(): string {
  return `JW-26-${String(rows().length + 1).padStart(4, "0")}`;
}

const mock = {
  list: async (q: JobWorkQuery = {}) => {
    requirePermission("trade:read");
    const out = rows().filter((r) => (!q.status || r.status === q.status) && (!q.job_worker_id || r.job_worker_id === q.job_worker_id));
    const page = pageOf(out, q.cursor, q.limit);
    return mockResponse({ items: await Promise.all(page.items.map(read)), next_cursor: page.next_cursor });
  },
  get: async (id: string) => {
    requirePermission("trade:read");
    return mockResponse(await read(find(id)));
  },
  create: async (b: JobWorkCreate) => {
    requirePermission("trade:write");
    checkWorker(b.job_worker_id);
    checkOutput(b.output_product_id, b.output_unit);
    if (b.sales_order_id) await checkSalesOrder(b.sales_order_id);
    const currency = checkCharge(b.charge_amount === undefined || b.charge_amount === null ? null : String(b.charge_amount), b.charge_basis, b.currency);
    const now = nowIso();
    const rec: Rec = {
      id: newId(K),
      ref: nextRef(),
      status: "draft",
      status_reason: null,
      job_worker_id: b.job_worker_id,
      process: b.process,
      sales_order_id: b.sales_order_id ?? null,
      output_product_id: b.output_product_id,
      output_quantity: String(b.output_quantity),
      output_unit: b.output_unit,
      allowed_loss_pct: String(b.allowed_loss_pct ?? "0"),
      charge_amount: b.charge_amount === undefined || b.charge_amount === null ? null : String(b.charge_amount),
      charge_basis: b.charge_basis ?? null,
      currency,
      due_on: b.due_on ?? null,
      issues: [],
      receipts: [],
      bill_ids: [],
      version: 1,
      created_at: now,
      updated_at: now,
    };
    store = [rec, ...rows()];
    return mockResponse(await read(rec));
  },
  update: async (id: string, b: JobWorkUpdate, ifMatch: string | undefined) => {
    requirePermission("trade:write");
    const r = find(id);
    if (!canEditJobWork(r.status)) throw conflict("not_editable", `A ${STATUS_LABEL[r.status].toLowerCase()} job work order can't be edited.`, { status: r.status });
    checkVersion(r.version, ifMatch, true);
    const has = (k: keyof JobWorkUpdate) => k in b;
    const next: Rec = { ...r };
    if (has("job_worker_id") && b.job_worker_id) {
      checkWorker(b.job_worker_id);
      next.job_worker_id = b.job_worker_id;
    }
    if (has("process") && b.process) next.process = b.process;
    if (has("sales_order_id")) {
      if (b.sales_order_id) await checkSalesOrder(b.sales_order_id);
      next.sales_order_id = b.sales_order_id ?? null;
    }
    if (has("output_product_id") && b.output_product_id) next.output_product_id = b.output_product_id;
    if (has("output_quantity") && b.output_quantity !== null && b.output_quantity !== undefined) next.output_quantity = String(b.output_quantity);
    if (has("output_unit") && b.output_unit) next.output_unit = b.output_unit;
    if (has("allowed_loss_pct") && b.allowed_loss_pct !== null && b.allowed_loss_pct !== undefined) next.allowed_loss_pct = String(b.allowed_loss_pct);
    checkOutput(next.output_product_id, next.output_unit);
    if (has("charge_amount")) next.charge_amount = b.charge_amount === null || b.charge_amount === undefined ? null : String(b.charge_amount);
    if (has("charge_basis")) next.charge_basis = b.charge_basis ?? null;
    if (has("currency")) next.currency = b.currency || null;
    if (has("due_on")) next.due_on = b.due_on ?? null;
    next.currency = checkCharge(next.charge_amount, next.charge_basis, next.currency);
    return mockResponse(await read(bump(r, next)));
  },
  addIssue: async (id: string, b: JobWorkIssueCreate, ifMatch: string | undefined) => {
    requirePermission("trade:write");
    const r = find(id);
    if (!canIssueMaterial(r.status)) throw conflict("not_editable", "This job work order can't take more material.", { status: r.status });
    checkVersion(r.version, ifMatch, false);
    if (b.issued_on > dayKey(Date.now())) throw unprocessable("future_date", "The date can't be in the future.");
    if (!productUnit(b.product_id)) throw unprocessable("product_not_found", "That product doesn't exist.");
    const qty = tryDec(String(b.quantity));
    if (!qty || cmp(qty, 0) <= 0) throw fieldError("quantity", "quantity_positive", "quantity_positive");
    let lotQuantity: string | null = null;
    let lotUnit: string | null = null;
    if (b.lot_id) {
      const lot = await mockStockApi.lot(b.lot_id);
      const used = issuedFromLot.get(lot.id) ?? "0";
      const free = toPlain(sub(lot.available_qty, used));
      if (b.unit !== lot.unit) throw unprocessable("unit_not_convertible", `${b.unit} can't be converted to ${lot.unit}.`, { unit: b.unit, product_unit: lot.unit });
      if (cmp(qty, free) > 0) throw unprocessable("lot_insufficient", `Lot ${lot.ref} has only ${free} ${lot.unit} free.`, { lot: lot.ref, available: free, unit: lot.unit });
      issuedFromLot.set(lot.id, toPlain(add(used, qty)));
      lotQuantity = toPlain(qty);
      lotUnit = lot.unit;
    }
    const stored: StoredIssue = {
      id: newId(K + 1),
      product_id: b.product_id,
      lot_id: b.lot_id ?? null,
      lot_quantity: lotQuantity,
      lot_unit: lotUnit,
      quantity: toPlain(qty),
      unit: b.unit,
      goods_class: b.goods_class ?? "input",
      goods_class_label: { input: "Inputs", capital_goods: "Capital goods", tools: "Moulds, dies and tools" }[b.goods_class ?? "input"],
      issued_on: b.issued_on,
      dispatch_ref: b.dispatch_ref ?? null,
      due_back_on: null,
      created_at: nowIso(),
    };
    return mockResponse(await read(bump(r, { issues: [...r.issues, stored], status: r.status === "draft" ? "issued" : r.status })));
  },
  addReceipt: async (id: string, b: JobWorkReceiptCreate, ifMatch: string | undefined) => {
    requirePermission("trade:write");
    const r = find(id);
    if (!canReceive(r.status)) throw conflict("not_editable", "This job work order can't take receipts.", { status: r.status });
    checkVersion(r.version, ifMatch, false);
    if (b.received_on > dayKey(Date.now())) throw unprocessable("future_date", "The date can't be in the future.");
    const settlements: Settlement[] = r.receipts.flatMap((rc) => rc.lines.flatMap((l) => l.consumptions.map((c) => ({ issue_id: c.issue_id, kind: l.kind, quantity: c.issue_quantity, loss: c.issue_loss }))));
    const used = new Map<string, string>([...issueTotals(settlements)].map(([k, t]) => [k, t.settled]));
    const lines: JobWorkReceipt["lines"] = [];
    const pending: { n: number; kind: string; product_id: string; quantity: string; unit: string; batch: string | null; consumptions: JobWorkConsumption[] }[] = [];
    let receivedNow = "0";
    for (const [n, x] of b.lines.entries()) {
      if (!productUnit(x.product_id)) throw unprocessable("product_not_found", "That product doesn't exist.");
      const qty = tryDec(String(x.quantity));
      if (!qty || cmp(qty, 0) <= 0) throw fieldError(`lines.${n}.quantity`, "quantity_positive", "quantity_positive");
      if (x.kind === "output") {
        if (x.product_id !== r.output_product_id) throw unprocessable("output_product_mismatch", `Output must be ${productName(r.output_product_id) ?? "the ordered product"}.`, { product: productName(r.output_product_id) ?? "" });
        if (x.unit !== r.output_unit) throw unprocessable("unit_not_convertible", `${x.unit} can't be converted to ${r.output_unit}.`, { unit: x.unit, product_unit: r.output_unit });
        receivedNow = toPlain(add(receivedNow, qty));
      }
      let returned = "0";
      const consumptions: JobWorkConsumption[] = [];
      for (const [m, c] of x.consumptions.entries()) {
        const cq = tryDec(String(c.quantity));
        if (!cq || cmp(cq, 0) <= 0) throw fieldError(`lines.${n}.consumptions.${m}.quantity`, "quantity_positive", "quantity_positive");
        const cl = tryDec(String(c.loss_quantity ?? "0"));
        if (!cl || cmp(cl, 0) < 0) throw fieldError(`lines.${n}.consumptions.${m}.loss_quantity`, "quantity_positive", "quantity_positive");
        const issue = r.issues.find((i) => i.id === c.issue_id);
        if (!issue) throw unprocessable("issue_not_found", "That issue doesn't belong to this order.");
        if (x.kind === "returned_material") {
          if (issue.product_id !== x.product_id) throw unprocessable("returned_product_mismatch", `Returned material must be ${productName(issue.product_id) ?? "the issued product"}.`, { product: productName(issue.product_id) ?? "" });
          returned = toPlain(add(returned, String(c.quantity)));
        }
        if (c.unit !== issue.unit) throw unprocessable("unit_not_convertible", `${c.unit} can't be converted to ${issue.unit}.`, { unit: c.unit, product_unit: issue.unit });
        const loss = String(c.loss_quantity ?? "0");
        const asked = toPlain(add(String(c.quantity), loss));
        const open = toPlain(sub(issue.quantity, used.get(issue.id) ?? "0"));
        if (cmp(asked, open) > 0) throw unprocessable("issue_balance_exceeded", `Only ${open} ${issue.unit} is still open on the material issued on ${issue.issued_on}; ${asked} was asked.`, { issue_id: issue.id, open, asked, unit: issue.unit });
        used.set(issue.id, toPlain(add(used.get(issue.id) ?? "0", asked)));
        consumptions.push({ id: newId(K + 4), issue_id: issue.id, quantity: String(c.quantity), unit: c.unit, loss_quantity: loss, issue_quantity: String(c.quantity), issue_loss: loss });
      }
      if (x.kind === "returned_material" && cmp(returned, String(x.quantity)) !== 0) throw unprocessable("returned_quantity_mismatch", "Returned material must settle exactly its quantity.", { quantity: String(x.quantity), unit: x.unit });
      // Output always becomes a lot; returned material only when it was sent from a lot; scrap when its product is stocked.
      const fromLot = consumptions.some((c) => r.issues.find((i) => i.id === c.issue_id)?.lot_id);
      const makesLot = x.kind === "output" || (x.kind === "returned_material" ? fromLot : !!mockProduct(x.product_id));
      if (makesLot) pending.push({ n, kind: x.kind, product_id: x.product_id, quantity: toPlain(qty), unit: x.unit, batch: x.batch_number ?? null, consumptions });
      lines.push({
        id: newId(K + 3),
        line_no: n + 1,
        kind: x.kind,
        kind_label: x.kind === "output" ? "Processed goods" : x.kind === "scrap" ? "Scrap" : "Returned material",
        product_id: x.product_id,
        product_name: productName(x.product_id),
        quantity: toPlain(qty),
        unit: x.unit,
        batch_number: x.batch_number ?? null,
        lot_id: null,
        lot_ref: null,
        unit_cost: null,
        cost_currency: null,
        cost_incomplete: false,
        consumptions,
      });
    }
    // Where the lots go: the location given, else the warehouse the consumed material left from; 422 when neither is known.
    let location: string | null = b.location_id ?? null;
    if (pending.length && !location) {
      for (const p of pending) {
        for (const c of p.consumptions) {
          const lotId = r.issues.find((i) => i.id === c.issue_id)?.lot_id;
          if (lotId && !location) location = (await mockStockApi.lot(lotId).catch(() => null))?.location_id ?? null;
        }
      }
      if (!location) throw unprocessable("location_required", "Choose where the goods are received.");
    }
    const receiptId = newId(K + 2);
    for (const p of pending) {
      if (!mockProduct(p.product_id)) continue;
      const created = addJobWorkLot({ orderId: r.id, receiptId, product_id: p.product_id, location_id: location!, batch_number: p.batch, quantity: p.quantity, reference: r.ref });
      const line = lines[p.n];
      line.lot_id = created.id;
      line.lot_ref = created.ref;
    }
    const receipt: JobWorkReceipt = { id: receiptId, received_on: b.received_on, return_ref: b.return_ref ?? null, return_date: b.return_date ?? null, location_id: location, notes: b.notes ?? null, lines, created_at: nowIso() };
    const receivedBefore = sum(r.receipts.flatMap((rc) => rc.lines).filter((l) => l.kind === "output").map((l) => l.quantity));
    const materialOpen = r.issues.some((i) => cmp(sub(i.quantity, used.get(i.id) ?? "0"), 0) > 0);
    const status = statusAfterReceipt(r.status, toPlain(add(receivedBefore, receivedNow)), r.output_quantity, materialOpen);
    return mockResponse(await read(bump(r, { receipts: [...r.receipts, receipt], status })));
  },
  transition: async (id: string, b: { to: JobWorkTransitionTarget; reason?: string | null }, ifMatch: string | undefined) => {
    requirePermission("trade:write");
    const r = find(id);
    const to = b.to;
    if (!JOB_WORK_TRANSITIONS[r.status].includes(to)) throw conflict("transition_not_allowed", `A ${STATUS_LABEL[r.status].toLowerCase()} order can't be moved to ${STATUS_LABEL[to].toLowerCase()}.`, { status: r.status, to });
    if (to === "issued" && !r.issues.length) throw conflict("transition_not_allowed", "Issue material before marking the order issued.");
    if (to === "cancelled" || to === "completed") {
      const settlements: Settlement[] = r.receipts.flatMap((rc) => rc.lines.flatMap((l) => l.consumptions.map((c) => ({ issue_id: c.issue_id, kind: l.kind, quantity: c.issue_quantity, loss: c.issue_loss }))));
      const totals = issueTotals(settlements);
      const open = r.issues.map((i) => ({ i, left: sub(i.quantity, totals.get(i.id)?.settled ?? "0") })).filter((x) => cmp(x.left, 0) > 0).map((x) => `${toPlain(x.left)} ${x.i.unit}`);
      if (open.length) throw conflict("transition_not_allowed", `Material is still at the job worker: ${open.join(", ")}.`, { open: open.join(", ") });
    }
    checkVersion(r.version, ifMatch, true);
    const reason = (b.reason ?? "").trim() || null;
    if (to === "cancelled" && !reason) throw unprocessable("reason_required", "Give a reason for cancelling.");
    return mockResponse(await read(bump(r, { status: to, status_reason: reason ?? r.status_reason })));
  },
  linkBill: async (id: string, vendorBillId: string, ifMatch: string | undefined) => {
    requirePermission("trade:write");
    const r = find(id);
    if (r.status === "cancelled") throw conflict("not_editable", "A cancelled order's bills can't be changed.", { status: r.status });
    checkVersion(r.version, ifMatch, false);
    registerSupplierBillMockOps();
    // Like the API: the bill is read here without the viewer's costs permission (the bills read hides them for a role without it).
    const bill = await callOp("get_vendor_bill", { path: { vendor_bill_id: vendorBillId } }).catch(() => null);
    if (!bill) throw notFound("Vendor bill");
    if (bill.kind !== "service") throw unprocessable("bill_not_service", "Only a service bill can be linked.");
    if (bill.supplier_id !== r.job_worker_id) throw unprocessable("bill_supplier_mismatch", "That bill is from a different supplier.");
    if (bill.status === "cancelled") throw unprocessable("bill_cancelled", "A cancelled bill can't be linked.");
    if (r.bill_ids.includes(bill.id)) return mockResponse(await read(r));
    return mockResponse(await read(bump(r, { bill_ids: [...r.bill_ids, bill.id] })));
  },
  unlinkBill: async (id: string, vendorBillId: string, ifMatch: string | undefined) => {
    requirePermission("trade:write");
    const r = find(id);
    if (r.status === "cancelled") throw conflict("not_editable", "A cancelled order's bills can't be changed.", { status: r.status });
    checkVersion(r.version, ifMatch, false);
    if (!r.bill_ids.includes(vendorBillId)) throw notFound("Linked bill");
    return mockResponse(await read(bump(r, { bill_ids: r.bill_ids.filter((b) => b !== vendorBillId) })));
  },
};

/** Registers (or re-registers, after a test overrode an op) the job work mock handlers. */
export function registerJobWorkMockOps(): void {
  defineMockOp("list_job_work_orders", ({ query }) => mock.list(query ?? {}));
  defineMockOp("get_job_work_order", ({ path }) => mock.get(path!.order_id));
  defineMockOp("create_job_work_order", ({ body }) => mock.create(body!));
  defineMockOp("update_job_work_order", ({ path, body, ifMatch }) => mock.update(path!.order_id, body!, ifMatch));
  defineMockOp("add_job_work_issue", ({ path, body, ifMatch }) => mock.addIssue(path!.order_id, body!, ifMatch));
  defineMockOp("add_job_work_receipt", ({ path, body, ifMatch }) => mock.addReceipt(path!.order_id, body!, ifMatch));
  defineMockOp("transition_job_work_order", ({ path, body, ifMatch }) => mock.transition(path!.order_id, body!, ifMatch));
  defineMockOp("link_job_work_bill", ({ path, body, ifMatch }) => mock.linkBill(path!.order_id, body!.vendor_bill_id, ifMatch));
  defineMockOp("unlink_job_work_bill", ({ path, ifMatch }) => mock.unlinkBill(path!.order_id, path!.vendor_bill_id, ifMatch));
}
registerJobWorkMockOps();
