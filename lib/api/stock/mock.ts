/**
 * Mock adapter for goods receipts, lots, allocations and inspections. Lots and stock rows have the backend's shapes
 * (`LotRead`, `LotDetail`, `StockRowRead`). Rules (API_PLAN §6 + ADR 0140): receipts only against issued, open
 * purchase orders, accepted + rejected = received, over-receipt beyond tolerance refused, accepted quantities become
 * available lots numbered LOT-yy-nnnn (a QC hold is a separate action); reversing needs a reason and untouched lots; only available (not on hold, unexpired) free
 * stock can be reserved; holding a reserved lot is refused; inspections are judged by ./judge and never change a lot (ADR 0135). Available quantity is 0 for held, reversed and expired lots.
 */
import { mockResponse } from "@/lib/api/core/mock";
import type { Schema } from "@/lib/api/core/typed";
import { add, cmp, mul, sub, sum, toPlain, tryDec, type Dec } from "@/lib/api/products/decimal";
import { checkVersion, conflict, fieldError, matchesQuery, newId, notFound, nowIso, pageOf, requirePermission, todayIso, unprocessable } from "@/lib/api/products/mock-kit";
import { mockActor } from "@/lib/api/setup/mock-kit";
import { mockProduct, mockProductsApi } from "@/lib/api/products/mock";
import { partyById } from "@/lib/api/products/parties";
import { mockPurchaseOrder, registerPurchaseOrderDependents } from "@/lib/api/purchasing/mock";
import { salesDb } from "@/lib/api/sales/mock/db";
import { allRecords as shipmentRecords } from "@/lib/api/shipments/mock/state";
import { locationNames } from "./real";
import { defaultSpec, expiryState, OVER_RECEIPT_TOLERANCE_PCT, stockByProduct, suggestFefo } from "./logic";
import { blankResult, summaryOf, withOutcome, withResult } from "./inspections";
import { INSPECTION_STATUS_LABELS } from "./judge";
import { coaResultFixtures, deriveLot, inspectionFixtures, lotFixtures, movementLabel, receiptFixtures, ST, warehouseFixtures } from "./fixtures";
import type { StockApi } from "./api";
import type { AllocationCreate, CoaResult, GoodsReceiptCreate, GoodsReceiptDetail, GoodsReceiptLine, Inspection, Lot, LotCoa, LotCreate, LotDetail, LotMovement, LotUpdate } from "./types";

const RECEIVABLE = new Set(["issued", "acknowledged", "in_production", "ready", "dispatched"]);

let warehouses = warehouseFixtures();
let receipts: GoodsReceiptDetail[] = receiptFixtures();
let lots: LotDetail[] = lotFixtures();
// TRANSITIONAL: removed by the QC-02 follow-up. CoA results and document by lot id (the backend keeps them on inspections).
let coaByLot: Record<string, { results: CoaResult[]; coa_document_id: string | null }> = seedCoa();
let inspections: Inspection[] = inspectionFixtures();
let grnSeq = 100;
let lotSeq = 100;
let insSeq = 100;

// TRANSITIONAL: removed by the QC-02 follow-up
function seedCoa(): Record<string, { results: CoaResult[]; coa_document_id: string | null }> {
  return Object.fromEntries(Object.entries(coaResultFixtures()).map(([id, results]) => [id, { results, coa_document_id: null }]));
}

export function resetStockMock(): void {
  warehouses = warehouseFixtures();
  receipts = receiptFixtures();
  lots = lotFixtures();
  coaByLot = seedCoa();
  inspections = inspectionFixtures();
  grnSeq = 100;
  lotSeq = 100;
  insSeq = 100;
}

registerPurchaseOrderDependents((poId) => {
  const refs = receipts.filter((r) => r.purchase_order_id === poId && r.status === "posted").map((r) => r.ref);
  return refs.length ? [{ subject_type: "goods_receipt", label: "Goods receipts", count: refs.length, refs }] : [];
});

function summary(l: LotDetail): Lot {
  const { movements: _m, allocations: _a, ...rest } = deriveLot(l, todayIso());
  void _m;
  void _a;
  return rest;
}

function requireLot(id: string): LotDetail {
  const l = lots.find((x) => x.id === id);
  if (!l) throw notFound("Lot");
  return l;
}

function saveLot(next: LotDetail): LotDetail {
  const derived = deriveLot(next, todayIso());
  lots = lots.map((x) => (x.id === next.id ? derived : x));
  return derived;
}

/** A ledger line; on-hand changes only (allocations and QC changes are not movements, ADR 0140). */
function movement(kind: LotMovement["kind"], quantity: string, balanceAfter: string, unit: string, reference: string | null, reason: string | null = null, goodsReceiptId: string | null = null): LotMovement {
  const now = nowIso();
  return { id: newId(ST.movement), kind, kind_label: movementLabel(kind), quantity, unit, balance_after: balanceAfter, allocation_id: null, goods_receipt_id: goodsReceiptId, occurred_on: now.slice(0, 10), reference, reason, created_at: now, created_by: null };
}

/** Statuses of an order or shipment that no longer take stock (the backend's `CLOSED_ORDERS` and `TERMINAL_STATUSES`). */
const CLOSED_ORDERS = new Set(["shipped", "closed", "cancelled"]);
const CLOSED_SHIPMENTS = new Set(["closed", "cancelled"]);

/** The order or shipment line a reservation is for, as the backend's `_Target`. */
interface Target {
  kind: "sales_order_line" | "shipment_line";
  ref: string;
  product_id: string;
  needed: string;
  unit: string;
  sales_order_id: string | null;
  sales_order_line_id: string | null;
  shipment_id: string | null;
  shipment_line_id: string | null;
}

/** The backend's `_target`: 422 when the line isn't there, 409 when its order or shipment no longer takes stock. */
function resolveTarget(body: AllocationCreate): Target {
  if (body.sales_order_line_id) {
    for (const o of salesDb().salesOrders.all()) {
      const line = o.lines.find((x) => x.id === body.sales_order_line_id);
      if (!line) continue;
      if (o.archived_at || CLOSED_ORDERS.has(o.status)) throw conflict("order_not_open", "Stock is allocated to open orders (not shipped, closed or cancelled).", { status: o.status });
      return { kind: "sales_order_line", ref: `${o.ref} · line ${line.line_no}`, product_id: line.product_id, needed: toPlain(sub(line.quantity, line.cancelled_qty)), unit: line.unit, sales_order_id: o.id, sales_order_line_id: line.id, shipment_id: null, shipment_line_id: null };
    }
    throw unprocessable("order_line_not_found", "Choose a line of a sales order in this workspace.");
  }
  for (const r of shipmentRecords()) {
    const line = r.lines.find((x) => x.id === body.shipment_line_id);
    if (!line) continue;
    if (CLOSED_SHIPMENTS.has(String(r.row.status))) throw conflict("shipment_not_open", "Stock is allocated to live shipments (not closed or cancelled).", { status: r.row.status });
    return { kind: "shipment_line", ref: `${r.row.ref} · line ${line.line_no}`, product_id: line.product_id ?? "", needed: line.quantity, unit: line.quantity_unit, sales_order_id: null, sales_order_line_id: null, shipment_id: r.row.id, shipment_line_id: line.id };
  }
  throw unprocessable("shipment_line_not_found", "Choose a line of a live shipment in this workspace.");
}

/** Hold or release: the backend's `update_lot`. */
function holdFields(l: LotDetail, body: LotUpdate): { status: LotDetail["status"]; hold_reason: string | null } {
  const next = body.status ?? l.status;
  if (next === "on_hold") {
    const reason = body.hold_reason ?? (l.status === "on_hold" ? l.hold_reason : null);
    if (!reason) throw unprocessable("hold_reason", "Say why the lot is on hold.");
    return { status: "on_hold", hold_reason: reason };
  }
  return { status: next, hold_reason: null };
}

function requireReceipt(id: string): GoodsReceiptDetail {
  const r = receipts.find((x) => x.id === id);
  if (!r) throw notFound("Goods receipt");
  return r;
}

/** Request validation (the backend's 422 with `errors[]`): the shapes `GoodsReceiptCreate` allows. */
function validateReceiptBody(body: GoodsReceiptCreate): void {
  if (body.destination !== "container" && !body.location_id) throw fieldError([], "A warehouse is required.", "value_error");
  if (!body.lines.length) throw fieldError("lines", "List should have at least 1 item.", "too_short");
  body.lines.forEach((l, i) => {
    const q = (k: "received_qty" | "accepted_qty" | "rejected_qty") => tryDec(String(l[k] ?? "0"));
    const received = q("received_qty");
    const accepted = q("accepted_qty");
    const rejected = q("rejected_qty");
    if (!received || cmp(received, 0) <= 0) throw fieldError(["lines", i, "received_qty"], "Input should be greater than 0", "greater_than");
    if (!accepted || cmp(accepted, 0) < 0) throw fieldError(["lines", i, "accepted_qty"], "Input should be greater than or equal to 0", "greater_than_equal");
    if (!rejected || cmp(rejected, 0) < 0) throw fieldError(["lines", i, "rejected_qty"], "Input should be greater than or equal to 0", "greater_than_equal");
    if (l.lot?.manufactured_on && l.lot.expires_on && l.lot.expires_on < l.lot.manufactured_on) throw fieldError(["lines", i, "lot"], "Manufactured date must not be after the expiry date.", "value_error");
  });
}

/** A new lot with its first movement; the checks are the callers'. */
function insertLot(body: LotCreate, source: LotDetail["source"], kind: LotMovement["kind"], reference: string | null): LotDetail {
  const product = mockProduct(body.product_id)!;
  const now = nowIso();
  const qty = toPlain(tryDec(String(body.quantity))!);
  const supplier = body.supplier_id ? partyById(body.supplier_id) : null;
  lotSeq += 1;
  const ref = `LOT-${todayIso().slice(2, 4)}-${String(lotSeq).padStart(4, "0")}`;
  const l: LotDetail = deriveLot(
    {
      id: newId(ST.lot),
      ref,
      batch_number: body.batch_number ?? null,
      product_id: product.id,
      product_sku: product.sku,
      product_name: product.name,
      unit: product.unit,
      received_qty: qty,
      on_hand_qty: qty,
      allocated_qty: "0",
      available_qty: "0",
      manufactured_on: body.manufactured_on ?? null,
      expires_on: body.expires_on ?? null,
      expiry_state: "no_expiry",
      expiry_state_label: "",
      status: "available",
      hold_reason: null,
      status_label: "",
      supplier_id: body.supplier_id ?? null,
      supplier_name: supplier?.name ?? null,
      goods_receipt_id: null,
      goods_receipt_ref: null,
      job_work_order_id: null,
      job_work_receipt_id: null,
      purchase_order_line_id: null,
      location_id: body.location_id ?? null,
      location_label: body.location_label ?? null,
      container_id: null,
      destination: "warehouse",
      origin_country: body.origin_country ?? null,
      source,
      notes: body.notes ?? null,
      costs_visible: true,
      unit_cost: body.unit_cost != null ? String(body.unit_cost) : null,
      cost_currency: body.cost_currency ?? null,
      version: 1,
      created_at: now,
      updated_at: now,
      movements: [movement(kind, qty, qty, product.unit, reference, body.reason.trim())],
      allocations: [],
    },
    todayIso(),
  );
  lots = [l, ...lots];
  return l;
}


/** Job work output (the backend's `receive_from_job_work`): a lot of source `job_work` in the product's own unit, with a `receipt` movement. */
export function addJobWorkLot(args: { orderId: string; receiptId: string; product_id: string; location_id: string; batch_number: string | null; quantity: string; reference: string }): LotDetail {
  const lot = insertLot({ product_id: args.product_id, destination: "warehouse", location_id: args.location_id, batch_number: args.batch_number, quantity: args.quantity, reason: "Output of job work" }, "job_work", "receipt", args.reference);
  lot.job_work_order_id = args.orderId;
  lot.job_work_receipt_id = args.receiptId;
  return lot;
}

export const mockStockApi: StockApi = {
  // MOCK: GET /warehouses not in openapi.json
  async warehouses() {
    requirePermission("trade:read");
    return mockResponse(warehouses);
  },

  async receipts(q = {}) {
    requirePermission("trade:read");
    const statuses = q.status ?? null;
    const rows = receipts
      .filter((r) => !q.purchase_order_id || r.purchase_order_id === q.purchase_order_id)
      .filter((r) => !q.supplier_id || r.supplier_id === q.supplier_id)
      .filter((r) => !statuses?.length || statuses.includes(r.status))
      // The backend's `q` matches the receipt number and the delivery reference only.
      .filter((r) => matchesQuery(q.q, r.ref, r.delivery_reference))
      .sort((a, b) => b.received_on.localeCompare(a.received_on) || b.ref.localeCompare(a.ref))
      .map(({ lines, ...row }) => {
        void lines;
        return row;
      });
    return mockResponse(pageOf(rows, q.cursor, q.limit));
  },

  async receipt(id) {
    requirePermission("trade:read");
    return mockResponse(requireReceipt(id));
  },

  // Check order of the backend's `GoodsReceiptService.create` (ADR 0139).
  async createReceipt(body) {
    requirePermission("trade:write");
    validateReceiptBody(body);
    const po = mockPurchaseOrder(body.purchase_order_id);
    if (!po || po.archived_at) throw unprocessable("po_not_found", "Choose an open purchase order in this workspace.");
    if (!RECEIVABLE.has(po.status)) throw conflict("po_not_receivable", "Goods can be received only against an issued, open purchase order.", { status: po.status });
    const receivedOn = body.received_on ?? todayIso();
    if (receivedOn > todayIso()) throw unprocessable("future_date", "The received date can't be in the future.");
    if (body.destination === "container") throw unprocessable("container_not_found", "Choose a live container.");
    if (body.location_id && !warehouses.some((w) => w.id === body.location_id)) throw unprocessable("location_invalid", "Choose a live warehouse of this purchase order's company.", { location_id: body.location_id });
    // Per line, in order; the first failing line stops the receipt.
    body.lines.forEach((l, i) => {
      const n = i + 1;
      const line = (code: string, detail: string) => unprocessable(code, `Line ${n}: ${detail}`, { line: n });
      if (!po.lines.some((x) => x.id === l.purchase_order_line_id)) throw line("po_line_not_found", "this line is not on the purchase order.");
      const received = tryDec(l.received_qty)!;
      const accepted = tryDec(l.accepted_qty)!;
      const rejected = tryDec(l.rejected_qty ?? "0")!;
      if (cmp(received, add(accepted, rejected)) !== 0) throw line("quantities_dont_add_up", "received must equal accepted plus rejected.");
      if (cmp(rejected, 0) > 0 && !l.rejection_reason?.trim()) throw line("rejection_reason", "say why the rejected goods were refused.");
      if (cmp(accepted, 0) > 0 && l.lot?.expires_on && l.lot.expires_on < receivedOn) throw line("expired_on_receipt", `the goods expired on ${l.lot.expires_on}.`);
    });
    // Accepted so far plus this receipt's accepted, summed per PO line, after every line passed (rejected goods are replaced).
    const posted = receipts.filter((r) => r.purchase_order_id === po.id && r.status === "posted").flatMap((r) => r.lines);
    const incoming = new Map<string, { total: Dec; n: number }>();
    body.lines.forEach((l, i) => {
      const prior = incoming.get(l.purchase_order_line_id);
      const base = prior?.total ?? sum(posted.filter((x) => x.purchase_order_line_id === l.purchase_order_line_id).map((x) => x.po_accepted_qty));
      incoming.set(l.purchase_order_line_id, { total: add(base, tryDec(l.accepted_qty)!), n: prior?.n ?? i + 1 });
    });
    for (const [lineId, { total, n }] of incoming) {
      const pl = po.lines.find((x) => x.id === lineId)!;
      const limit = mul(pl.quantity, add(1, mul(OVER_RECEIPT_TOLERANCE_PCT, "0.01")));
      if (cmp(total, limit) > 0) {
        throw conflict("over_receipt", `Line ${n}: ${toPlain(total)} ${pl.unit} would be accepted against ${toPlain(pl.quantity)} ordered (allowance ${OVER_RECEIPT_TOLERANCE_PCT}%).`, { line: n, received: toPlain(total), ordered: toPlain(pl.quantity), unit: pl.unit });
      }
    }
    grnSeq += 1;
    const ref = `GRN-26-${String(grnSeq).padStart(4, "0")}`;
    const now = nowIso();
    const receiptId = newId(ST.receipt);
    const supplier = partyById(po.supplier_id);
    const newLots: LotDetail[] = [];
    const lines = body.lines.map((l, i) => {
      const pl = po.lines.find((x) => x.id === l.purchase_order_line_id)!;
      const product = mockProduct(pl.product_id)!;
      const received = toPlain(tryDec(l.received_qty)!);
      const accepted = toPlain(tryDec(l.accepted_qty)!);
      const rejected = toPlain(tryDec(l.rejected_qty ?? "0")!);
      let lotIdValue: string | null = null;
      let lotRef: string | null = null;
      if (cmp(accepted, 0) > 0) {
        lotSeq += 1;
        lotRef = `LOT-${receivedOn.slice(2, 4)}-${String(lotSeq).padStart(4, "0")}`;
        lotIdValue = newId(ST.lot);
        newLots.push(
          deriveLot(
            {
              id: lotIdValue,
              ref: lotRef,
              batch_number: l.lot?.batch_number ?? null,
              product_id: product.id,
              product_sku: product.sku,
              product_name: product.name,
              unit: pl.unit,
              received_qty: accepted,
              on_hand_qty: accepted,
              allocated_qty: "0",
              available_qty: "0",
              manufactured_on: l.lot?.manufactured_on ?? null,
              expires_on: l.lot?.expires_on ?? null,
              expiry_state: "no_expiry",
              expiry_state_label: "",
              status: "available",
              hold_reason: null,
              status_label: "",
              supplier_id: po.supplier_id,
              supplier_name: supplier?.name ?? null,
              goods_receipt_id: receiptId,
              goods_receipt_ref: ref,
              job_work_order_id: null,
              job_work_receipt_id: null,
              purchase_order_line_id: pl.id,
              location_id: body.location_id ?? null,
              location_label: body.location_label ?? null,
              container_id: null,
              destination: "warehouse",
              origin_country: l.lot?.origin_country ?? null,
              source: "receipt",
              notes: null,
              costs_visible: true,
              unit_cost: null,
              cost_currency: null,
              version: 1,
              created_at: now,
              updated_at: now,
              movements: [movement("receipt", accepted, accepted, pl.unit, ref, null, receiptId)],
              allocations: [],
            },
            todayIso(),
          ),
        );
      }
      const line: GoodsReceiptLine = {
        id: newId(ST.receiptLine),
        line_no: i + 1,
        purchase_order_line_id: pl.id,
        product_id: product.id,
        product_sku: product.sku,
        product_name: product.name,
        unit: pl.unit,
        received_qty: received,
        accepted_qty: accepted,
        rejected_qty: rejected,
        rejection_reason: l.rejection_reason?.trim() || null,
        lot_id: lotIdValue,
        lot_ref: lotRef,
        po_unit: pl.unit,
        po_received_qty: received,
        po_accepted_qty: accepted,
        po_rejected_qty: rejected,
      };
      return line;
    });
    const r: GoodsReceiptDetail = {
      id: receiptId,
      ref,
      purchase_order_id: po.id,
      purchase_order_ref: po.ref,
      supplier_id: po.supplier_id,
      supplier_name: supplier?.name ?? null,
      received_on: receivedOn,
      status: "posted",
      destination: "warehouse",
      location_id: body.location_id ?? null,
      location_label: body.location_label ?? null,
      container_id: null,
      container_number: null,
      delivery_reference: body.delivery_reference ?? null,
      reversal_reason: null,
      reversed_at: null,
      reversed_by: null,
      notes: body.notes ?? null,
      lines,
      version: 1,
      created_at: now,
      updated_at: now,
    };
    receipts = [r, ...receipts];
    lots = [...newLots, ...lots];
    return mockResponse(r);
  },

  // 404, then reversed (409), then If-Match (428 / 412).
  async updateReceipt(id, body, version) {
    requirePermission("trade:write");
    if (!Object.values(body).some((v) => v !== undefined)) throw fieldError([], "Say what changes.", "value_error");
    const r = requireReceipt(id);
    if (r.status === "reversed") throw conflict("receipt_reversed", "This receipt was reversed.");
    checkVersion(r.version, version);
    const next: GoodsReceiptDetail = {
      ...r,
      notes: body.notes !== undefined ? body.notes : r.notes,
      delivery_reference: body.delivery_reference !== undefined ? body.delivery_reference : r.delivery_reference,
      location_label: body.location_label !== undefined ? body.location_label : r.location_label,
      version: r.version + 1,
      updated_at: nowIso(),
    };
    receipts = receipts.map((x) => (x.id === id ? next : x));
    return mockResponse(next);
  },

  // 404, If-Match (checked when sent), already reversed, lots in use, then an approved bill that needs the goods.
  async reverseReceipt(id, reason, version) {
    requirePermission("trade:write");
    if (!reason.trim()) throw fieldError("reason", "String should have at least 1 character", "string_too_short");
    const r = requireReceipt(id);
    checkVersion(r.version, version, false);
    if (r.status === "reversed") throw conflict("already_reversed", "This receipt was reversed already.");
    const mine = lots.filter((l) => l.goods_receipt_id === id);
    const used = mine.filter((l) => cmp(l.allocated_qty, 0) > 0 || cmp(l.on_hand_qty, l.received_qty) !== 0 || l.movements.some((m) => m.kind !== "receipt"));
    if (used.length) {
      const refs = used.map((l) => l.ref).slice(0, 5);
      throw conflict("lots_in_use", `Stock from this receipt is already reserved or used: ${refs.join(", ")}.`, { refs });
    }
    const now = nowIso();
    lots = lots.map((l) => (l.goods_receipt_id === id ? deriveLot({ ...l, on_hand_qty: "0", status: "reversed", hold_reason: null, movements: [...l.movements, movement("receipt_reversal", `-${l.on_hand_qty}`, "0", l.unit, r.ref, reason.trim(), id)], version: l.version + 1, updated_at: now }, todayIso()) : l));
    const next: GoodsReceiptDetail = { ...r, status: "reversed", reversal_reason: reason.trim(), reversed_at: now, reversed_by: mockActor().user_id, version: r.version + 1, updated_at: now };
    receipts = receipts.map((x) => (x.id === id ? next : x));
    return mockResponse(next);
  },

  // The location names the lots rows show (the warehouses are the locations).
  async locationNames() {
    requirePermission("trade:read");
    return mockResponse(locationNames(warehouses));
  },

  // GET /stock: the mock supports group_by=product only; any other grouping returns the product rows.
  async stock(q = {}) {
    requirePermission("trade:read");
    const today = todayIso();
    const rows = stockByProduct(
      lots
        .filter((l) => !q.location_id || l.location_id === q.location_id)
        .filter((l) => !q.product_id || l.product_id === q.product_id)
        .filter((l) => q.expiring_within_days === undefined || q.expiring_within_days === null || (!!l.expires_on && ["expired", "expiring"].includes(expiryState(l.expires_on, today, q.expiring_within_days))))
        .map((l) => deriveLot(l, today)),
      today,
      q.include_empty,
    );
    return mockResponse(pageOf(rows, q.cursor, q.limit));
  },

  // GET /lots
  async lots(q = {}) {
    requirePermission("trade:read");
    const today = todayIso();
    const rows = lots
      .filter((l) => q.include_empty || cmp(l.on_hand_qty, 0) > 0)
      .filter((l) => !q.product_id || l.product_id === q.product_id)
      .filter((l) => !q.location_id || l.location_id === q.location_id)
      .filter((l) => !q.status || l.status === q.status)
      .filter((l) => q.expiring_within_days === undefined || q.expiring_within_days === null || (!!l.expires_on && ["expired", "expiring"].includes(expiryState(l.expires_on, today, q.expiring_within_days))))
      .filter((l) => matchesQuery(q.q, l.ref, l.batch_number, l.product_sku, l.product_name))
      .sort((a, b) => (a.expires_on ?? "9999").localeCompare(b.expires_on ?? "9999") || a.ref.localeCompare(b.ref))
      .map(summary);
    return mockResponse(pageOf(rows, q.cursor, q.limit));
  },

  // GET /lots/{id}
  async lot(id) {
    requirePermission("trade:read");
    return mockResponse(deriveLot(requireLot(id), todayIso()));
  },

  // TRANSITIONAL: removed by the QC-02 follow-up
  async lotCoa(lotId): Promise<LotCoa> {
    requirePermission("trade:read");
    requireLot(lotId);
    const c = coaByLot[lotId];
    return mockResponse({ lot_id: lotId, results: c?.results ?? [], coa_document_id: c?.coa_document_id ?? null });
  },

  // POST /lots, in the backend's order (ADR 0140): the body's own rules (422), product, supplier, container, location.
  async createLot(body: LotCreate) {
    requirePermission("trade:write");
    const destination = body.destination ?? "warehouse";
    if (destination === "warehouse" && !body.location_id) throw fieldError([], "Choose the warehouse location the goods went to.", "value_error");
    if (destination === "container" && !body.container_id) throw fieldError([], "Choose the container the goods went into.", "value_error");
    if (destination === "container" && body.location_id) throw fieldError([], "Goods go into a container or a location, not both.", "value_error");
    if (destination === "warehouse" && body.container_id) throw fieldError([], "Goods go into a container or a location, not both.", "value_error");
    const q = tryDec(String(body.quantity));
    if (!q || cmp(q, 0) <= 0) throw fieldError("quantity", "Input should be greater than 0", "greater_than");
    if (!body.reason?.trim()) throw fieldError("reason", "String should have at least 1 character", "string_too_short");
    if (body.manufactured_on && body.expires_on && body.manufactured_on > body.expires_on) throw fieldError([], "The manufacture date can't be after the expiry date.", "value_error");
    if ((body.unit_cost == null) !== (body.cost_currency == null)) throw fieldError([], "A unit cost needs its currency (and a currency its cost).", "value_error");
    const product = mockProduct(body.product_id);
    if (!product || product.archived_at) throw unprocessable("product_not_found", "Choose a product from this workspace.");
    if (body.supplier_id && !partyById(body.supplier_id)) throw unprocessable("supplier_not_found", "Choose a supplier from this workspace.");
    if (destination === "container") throw unprocessable("container_not_found", "Choose a live container.");
    if (body.location_id && !warehouses.some((w) => w.id === body.location_id)) throw unprocessable("location_invalid", "That location can't be used here: it must be live and belong to the record's company.", { location_id: body.location_id });
    if (body.unit && body.unit !== product.unit) throw unprocessable("unit_not_convertible", `${body.unit} doesn't convert to ${product.unit}.`);
    return mockResponse(insertLot(body, "opening", "opening", null));
  },

  // PATCH /lots/{id}: 404, reversed (409), If-Match (428 / 412), dates in order, then the hold reason.
  async updateLot(id, body, version) {
    requirePermission("trade:write");
    if (!Object.keys(body).length) throw fieldError([], "Say what changes.", "value_error");
    if (body.status === "reversed") throw fieldError([], "A lot is reversed through its goods receipt.", "value_error");
    const l = requireLot(id);
    if (l.status === "reversed") throw conflict("lot_reversed", "This lot's receipt was reversed; it can't change.", { lot: l.ref });
    checkVersion(l.version, version);
    const mfg = body.manufactured_on !== undefined ? body.manufactured_on : l.manufactured_on;
    const exp = body.expires_on !== undefined ? body.expires_on : l.expires_on;
    if (mfg && exp && mfg > exp) throw unprocessable("dates_in_order", "The manufacture date can't be after the expiry date.");
    const hold = holdFields(l, body);
    const next: LotDetail = {
      ...l,
      batch_number: body.batch_number !== undefined ? body.batch_number : l.batch_number,
      manufactured_on: mfg,
      expires_on: exp,
      origin_country: body.origin_country !== undefined ? body.origin_country : l.origin_country,
      location_label: body.location_label !== undefined ? body.location_label : l.location_label,
      notes: body.notes !== undefined ? body.notes : l.notes,
      ...hold,
      version: l.version + 1,
      updated_at: nowIso(),
    };
    return mockResponse(saveLot(next));
  },

  // POST /lots/{id}/allocations. The backend's order: the body (one target, quantity > 0), 404, If-Match, lot usable
  // (reversed, on hold, expired), the target (422 / 409), product, free stock, then what the line still needs.
  async allocate(lotId, body, version) {
    requirePermission("trade:write");
    if (!!body.sales_order_line_id === !!body.shipment_line_id) throw fieldError([], "Allocate to one sales-order line or one shipment line.", "value_error");
    const q = tryDec(String(body.quantity));
    if (!q || cmp(q, 0) <= 0) throw fieldError("quantity", "Input should be greater than 0", "greater_than");
    const l = deriveLot(requireLot(lotId), todayIso());
    checkVersion(l.version, version);
    if (l.status === "reversed") throw conflict("lot_reversed", "This lot's receipt was reversed; it can't change.", { lot: l.ref });
    if (l.status === "on_hold") throw conflict("lot_on_hold", `Lot ${l.ref} is on hold: ${l.hold_reason ?? ""}`, { lot: l.ref });
    if (l.expires_on && todayIso() > l.expires_on) throw conflict("lot_expired", `Lot ${l.ref} expired on ${l.expires_on}.`, { lot: l.ref });
    const target = resolveTarget(body);
    if (target.product_id !== l.product_id) throw unprocessable("product_mismatch", `This lot is ${l.product_name ?? l.ref}; the line is for another product.`);
    // The quantity is read in `body.unit`, else in the line's unit (the backend converts; the mock has no converter).
    const unit = body.unit ?? target.unit;
    if (unit !== l.unit) throw unprocessable("unit_not_convertible", `${unit} doesn't convert to ${l.unit}.`);
    const qty = toPlain(q);
    if (cmp(qty, l.available_qty) > 0) throw conflict("insufficient_stock", `Lot ${l.ref} has ${l.available_qty} ${l.unit} free.`, { available: l.available_qty, unit: l.unit });
    if (target.unit !== l.unit) throw unprocessable("target_unit", `The line's unit ${target.unit} doesn't convert to the lot's unit ${l.unit}.`);
    const allocated = sum(
      lots
        .flatMap((x) => x.allocations)
        .filter((a) => a.status === "active" && (target.sales_order_line_id ? a.sales_order_line_id === target.sales_order_line_id : a.shipment_line_id === target.shipment_line_id))
        .map((a) => a.remaining_qty),
    );
    if (cmp(add(allocated, qty), target.needed) > 0) {
      throw conflict("over_allocation", `The line needs ${target.needed} ${l.unit}; ${toPlain(allocated)} ${l.unit} is allocated already.`, { needed: target.needed, allocated: toPlain(allocated), unit: l.unit });
    }
    const now = nowIso();
    const next: LotDetail = {
      ...l,
      allocated_qty: toPlain(add(l.allocated_qty, qty)),
      allocations: [
        ...l.allocations,
        {
          id: newId(ST.allocation),
          target: target.kind,
          target_ref: target.ref,
          sales_order_id: target.sales_order_id,
          sales_order_line_id: target.sales_order_line_id,
          shipment_id: target.shipment_id,
          shipment_line_id: target.shipment_line_id,
          status: "active",
          quantity: qty,
          issued_qty: "0",
          remaining_qty: qty,
          entered_qty: qty,
          entered_unit: unit,
          unit: l.unit,
          note: body.note ?? null,
          release_reason: null,
          released_at: null,
          released_by: null,
          created_at: now,
          created_by: null,
        },
      ],
      version: l.version + 1,
      updated_at: now,
    };
    return mockResponse(saveLot(next));
  },

  // DELETE /lots/{id}/allocations/{id}?reason=: 404 lot, If-Match, 404 allocation, 409 allocation_not_active.
  async deallocate(lotId, allocationId, reason, version) {
    requirePermission("trade:write");
    const l = requireLot(lotId);
    checkVersion(l.version, version);
    const a = l.allocations.find((x) => x.id === allocationId);
    if (!a) throw notFound("Allocation");
    if (a.status !== "active") throw conflict("allocation_not_active", "This allocation was released or used up already.");
    const now = nowIso();
    const next: LotDetail = {
      ...l,
      allocated_qty: toPlain(sub(l.allocated_qty, a.remaining_qty)),
      allocations: l.allocations.map((x) => (x.id === allocationId ? { ...x, status: "released", remaining_qty: "0", release_reason: reason?.trim() || null, released_at: now } : x)),
      version: l.version + 1,
      updated_at: now,
    };
    return mockResponse(saveLot(next));
  },

  // GET /stock/fefo-suggestion: the backend's `plan_fefo` (held, expired, too-soon and empty lots are skipped, with the reason).
  async suggestFefo(q) {
    requirePermission("trade:read");
    const product = mockProduct(q.product_id);
    if (!product) throw unprocessable("product_not_found", "Choose a product from this workspace.");
    const wanted = tryDec(String(q.quantity));
    if (!wanted || cmp(wanted, 0) <= 0) throw unprocessable("quantity", "Give the quantity to cover.");
    if (q.unit && q.unit !== product.unit) throw unprocessable("unit_not_convertible", `${q.unit} doesn't convert to ${product.unit}.`);
    const today = todayIso();
    const mine = lots.map((x) => deriveLot(x, today)).filter((x) => x.product_id === q.product_id && x.unit === product.unit && (!q.location_id || x.location_id === q.location_id) && cmp(x.on_hand_qty, 0) > 0);
    const skip = (x: LotDetail) => (x.status === "on_hold" ? "on_hold" : x.expires_on && today > x.expires_on ? "expired" : q.min_expiry && x.expires_on && x.expires_on < q.min_expiry ? "expires_too_soon" : cmp(sub(x.on_hand_qty, x.allocated_qty), 0) <= 0 ? "nothing_free" : null);
    const LABELS = { on_hold: "On hold", expired: "Expired", expires_too_soon: "Expires before the date needed", nothing_free: "Nothing free" } as const;
    const skipped = mine.flatMap((x) => {
      const reason = skip(x);
      return reason ? [{ lot_id: x.id, ref: x.ref, reason, reason_label: LABELS[reason] }] : [];
    });
    const plan = suggestFefo(mine.filter((x) => !skip(x)) as Lot[], q.product_id, toPlain(wanted), today);
    const byId = new Map(mine.map((x) => [x.id, x]));
    const covered = sub(wanted, plan.shortfall);
    return mockResponse({
      product_id: q.product_id,
      unit: product.unit,
      requested_quantity: toPlain(wanted),
      requested_unit: q.unit ?? product.unit,
      quantity: toPlain(wanted),
      covered: toPlain(covered),
      shortfall: plan.shortfall,
      lots: plan.picks.map((p) => {
        const x = byId.get(p.lot_id)!;
        return { lot_id: p.lot_id, ref: p.lot_no, batch_number: x.batch_number, expires_on: x.expires_on, manufactured_on: x.manufactured_on, free: toPlain(sub(x.on_hand_qty, x.allocated_qty)), take: p.quantity };
      }),
      skipped,
    });
  },

  // TRANSITIONAL: removed by the QC-02 follow-up. CoA results and document live in a side map, not on the lot.
  async saveLotCoa(lotId, body): Promise<LotCoa> {
    requirePermission("trade:write");
    requireLot(lotId);
    const c = coaByLot[lotId] ?? { results: [], coa_document_id: null };
    coaByLot = { ...coaByLot, [lotId]: { results: body.results ?? c.results, coa_document_id: body.coa_document_id !== undefined ? body.coa_document_id : c.coa_document_id } };
    return mockResponse({ lot_id: lotId, ...coaByLot[lotId] });
  },

  // GET /inspections: newest first, filtered like the backend (status, outcome, product, spec, lot, receipt, dates, `q` on number or batch).
  async inspections(q = {}) {
    requirePermission("trade:read");
    const rows = inspections
      .filter((i) => (!q.status || i.status === q.status) && (!q.outcome || i.outcome === q.outcome) && (!q.product_id || i.product_id === q.product_id) && (!q.spec_id || i.spec_id === q.spec_id))
      .filter((i) => (!q.lot_id || i.lot_id === q.lot_id) && (!q.goods_receipt_id || i.goods_receipt_id === q.goods_receipt_id) && (!q.purchase_order_id || i.purchase_order_id === q.purchase_order_id) && (!q.shipment_id || i.shipment_id === q.shipment_id))
      .filter((i) => (!q.inspected_from || i.inspected_on >= q.inspected_from) && (!q.inspected_to || i.inspected_on <= q.inspected_to) && matchesQuery(q.q, i.ref, i.batch_number))
      .sort((a, b) => b.inspected_on.localeCompare(a.inspected_on) || b.created_at.localeCompare(a.created_at));
    return mockResponse(pageOf(rows.map(summaryOf), q.cursor, q.limit));
  },

  async inspection(id) {
    requirePermission("trade:read");
    return mockResponse(structuredClone(requireInspection(id)));
  },

  // POST /inspections, in the backend's order (ADR 0135): the body's own rules (422), product, spec, links, parameters. The
  // outcome is judged here (./judge), never taken from the body. The lot is not changed.
  async createInspection(body) {
    requirePermission("trade:write");
    if ((body.quantity == null) !== (body.quantity_unit == null)) throw fieldError([], "Give the quantity with its unit.", "value_error");
    if (body.manufactured_on && body.expires_on && body.manufactured_on > body.expires_on) throw fieldError([], "The batch can't expire before it was made.", "value_error");
    const product = mockProduct(body.product_id);
    if (!product) throw notFound("Product");
    if (product.archived_at) throw unprocessable("subject_archived", "This record is archived. Restore it to change it.");
    const on = body.inspected_on ?? todayIso();
    const revisions = (await mockProductsApi.specs(product.id, { limit: 200 })).items;
    const spec = body.spec_id ? givenSpec(revisions, product.id, body.spec_id) : onDateSpec(revisions, on, product.grade);
    if (body.agency_party_id && !partyById(body.agency_party_id)) throw unprocessable("agency_not_found", "Choose the laboratory or inspection agency from your parties.");
    insSeq += 1;
    const now = nowIso();
    const agency = body.agency_party_id ? partyById(body.agency_party_id) : null;
    const base = withOutcome({
      id: newId(ST.inspection), ref: `INS-${todayIso().slice(2, 4)}-${String(insSeq).padStart(4, "0")}`, product_id: product.id, product_sku: product.sku, product_name: product.name,
      spec_id: spec.id, spec_grade: spec.grade, spec_revision: spec.revision, inspection_type: body.inspection_type, results_source: body.results_source ?? "internal_lab",
      status: "draft", status_label: "", outcome: "incomplete", outcome_label: "", disposition: null, inspected_on: on, batch_number: body.batch_number ?? null,
      purchase_order_id: body.purchase_order_id ?? null, shipment_id: body.shipment_id ?? null, lot_id: body.lot_id ?? null, goods_receipt_id: body.goods_receipt_id ?? null,
      counts: { parameters: 0, passed: 0, failed: 0, reported: 0, not_evaluated: 0, missing: 0, needs_review: 0 }, version: 1, created_at: now, disposition_reason: null,
      agency_party_id: body.agency_party_id ?? null, agency_name: agency?.name ?? null, inspector_name: body.inspector_name ?? null, manufactured_on: body.manufactured_on ?? null,
      expires_on: body.expires_on ?? null, quantity: body.quantity == null ? null : String(body.quantity), quantity_unit: body.quantity_unit ?? null, sample_reference: body.sample_reference ?? null,
      purchase_order_line_id: body.purchase_order_line_id ?? null, shipment_line_id: body.shipment_line_id ?? null, supplier_coa_document_id: body.supplier_coa_document_id ?? null,
      notes: body.notes ?? null, results: spec.parameters.map(blankResult), coa: null, completed_at: null, completed_by: null, cancelled_at: null, cancel_reason: null, updated_at: now,
    } satisfies Inspection);
    const created = withOutcome({ ...base, results: applyResults(spec, base.results, body.results ?? []) });
    inspections = [created, ...inspections];
    return mockResponse(structuredClone(created));
  },

  // PATCH /inspections/{id}: 404, If-Match (428 / 412), closed (409), spec, header, results, disposition, then status.
  async updateInspection(id, body, version) {
    requirePermission("trade:write");
    const cur = requireInspection(id);
    checkVersion(cur.version, version);
    const sent = Object.entries(body).filter(([, v]) => v !== undefined).map(([k]) => k);
    const closed = () => conflict("inspection_closed", `This quality check is ${INSPECTION_STATUS_LABELS[cur.status].toLowerCase()}; it can't change.`);
    if (cur.status === "cancelled") throw closed();
    if (cur.status === "completed") {
      const allowed = new Set(["disposition", "disposition_reason", "notes", ...(body.status === "cancelled" ? ["status", "cancel_reason"] : [])]);
      if (sent.some((k) => !allowed.has(k))) throw closed();
    }
    let next: Inspection = { ...cur };
    const revisions = (await mockProductsApi.specs(cur.product_id, { limit: 200 })).items;
    let spec = revisions.find((r) => r.id === cur.spec_id)!;
    if (sent.includes("spec_id") && body.spec_id !== cur.spec_id) {
      if (!body.spec_id) throw unprocessable("spec_required", "This specification version isn't in force.");
      if (cur.results.some((r) => r.result !== null)) throw conflict("inspection_spec_change", "The specification can only change while no results are entered.");
      spec = givenSpec(revisions, cur.product_id, body.spec_id);
      next = { ...next, spec_id: spec.id, spec_grade: spec.grade, spec_revision: spec.revision, results: spec.parameters.map(blankResult) };
    }
    const pick = <T,>(key: string, v: T | undefined, cur: T): T => (sent.includes(key) ? (v as T) : cur);
    const qty = sent.includes("quantity") ? (body.quantity == null ? null : String(body.quantity)) : next.quantity;
    const unit = pick("quantity_unit", body.quantity_unit, next.quantity_unit);
    if ((qty === null) !== (unit === null)) throw unprocessable("quantity_unit", "Give the quantity with its unit.");
    const mfg = pick("manufactured_on", body.manufactured_on, next.manufactured_on);
    const exp = pick("expires_on", body.expires_on, next.expires_on);
    if (mfg && exp && mfg > exp) throw unprocessable("shelf_life_order", "The batch can't expire before it was made.");
    if (body.agency_party_id && !partyById(body.agency_party_id)) throw unprocessable("agency_not_found", "Choose the laboratory or inspection agency from your parties.");
    next = {
      ...next,
      inspection_type: body.inspection_type ?? next.inspection_type,
      results_source: body.results_source ?? next.results_source,
      inspected_on: body.inspected_on ?? next.inspected_on,
      agency_party_id: pick("agency_party_id", body.agency_party_id, next.agency_party_id),
      agency_name: sent.includes("agency_party_id") ? (body.agency_party_id ? (partyById(body.agency_party_id)?.name ?? null) : null) : next.agency_name,
      inspector_name: pick("inspector_name", body.inspector_name, next.inspector_name),
      batch_number: pick("batch_number", body.batch_number, next.batch_number),
      manufactured_on: mfg,
      expires_on: exp,
      quantity: qty,
      quantity_unit: unit,
      sample_reference: pick("sample_reference", body.sample_reference, next.sample_reference),
      lot_id: pick("lot_id", body.lot_id, next.lot_id),
      goods_receipt_id: pick("goods_receipt_id", body.goods_receipt_id, next.goods_receipt_id),
      notes: pick("notes", body.notes, next.notes),
    };
    if (body.results) next = { ...next, results: applyResults(spec, next.results, body.results) };
    if (next.status === "draft") next = withOutcome(next);
    if (sent.includes("disposition") || sent.includes("disposition_reason")) {
      const disposition = sent.includes("disposition") ? (body.disposition ?? null) : next.disposition;
      const reason = disposition === null ? null : sent.includes("disposition_reason") ? (body.disposition_reason ?? null) : next.disposition_reason;
      next = { ...next, disposition, disposition_reason: reason };
      concession(next);
    }
    if (body.status === "completed") {
      if (cur.status !== "draft") throw conflict("inspection_status_change", "A quality check moves from in progress to completed or cancelled.");
      if (!next.results.some((r) => r.result !== null)) throw conflict("inspection_no_results", "Enter the results before completing the quality check.");
      const waiting = next.results.filter((r) => r.needs_review).length;
      if (waiting) throw conflict("results_need_review", `${waiting} result(s) read by AI still need a person to check them before completing.`);
      concession(next);
      next = { ...next, status: "completed", completed_at: nowIso(), completed_by: mockActor().user_id };
    } else if (body.status === "cancelled") {
      if (!body.cancel_reason) throw unprocessable("cancel_reason_required", "Give a reason.");
      next = { ...next, status: "cancelled", cancelled_at: nowIso(), cancel_reason: body.cancel_reason };
    }
    next = withOutcome({ ...next, version: cur.version + 1, updated_at: nowIso() });
    inspections = inspections.map((i) => (i.id === id ? next : i));
    return mockResponse(structuredClone(next));
  },
};

function requireInspection(id: string): Inspection {
  const i = inspections.find((x) => x.id === id);
  if (!i) throw notFound("Quality check");
  return i;
}

type Revision = Awaited<ReturnType<typeof mockProductsApi.specs>>["items"][number];

/** A chosen spec version: this product's, in force or superseded, not archived. */
function givenSpec(revisions: readonly Revision[], productId: string, specId: string): Revision {
  const spec = revisions.find((r) => r.id === specId);
  if (!spec || spec.product_id !== productId) throw unprocessable("spec_other_product", "The specification is for another product.");
  if (spec.status === "draft") throw unprocessable("spec_not_in_force", "This specification version isn't in force.");
  if (spec.archived_at) throw unprocessable("subject_archived", "This record is archived. Restore it to change it.");
  return spec;
}

/** No spec given: the version in force on the date (the product's own grade when there are several). */
function onDateSpec(revisions: readonly Revision[], day: string, grade: string | null | undefined): Revision {
  const { spec, choose } = defaultSpec(revisions, day, grade);
  if (choose) throw unprocessable("spec_choose", "Several grades apply on this date: choose the specification.");
  if (!spec) throw unprocessable("spec_none_on_date", `No specification of this product applied on ${day}.`);
  return spec;
}

/** Each parameter once, from this version; a result of `null` removes it. */
function applyResults(spec: Revision, rows: readonly Inspection["results"][number][], inputs: readonly Schema<"ResultIn">[]): Inspection["results"] {
  const seen = new Set<string>();
  for (const x of inputs) {
    if (!spec.parameters.some((p) => p.id === x.spec_parameter_id)) throw unprocessable("parameter_unknown", "That parameter isn't in the specification version used.");
    if (seen.has(x.spec_parameter_id)) throw unprocessable("parameter_twice", "Give each parameter's result once.");
    seen.add(x.spec_parameter_id);
  }
  return rows.map((row) => {
    const input = inputs.find((x) => x.spec_parameter_id === row.spec_parameter_id);
    return input ? withResult(row, spec.parameters.find((p) => p.id === row.spec_parameter_id)!, input, nowIso(), mockActor().user_id) : row;
  });
}

/** Accepting goods that didn't pass needs a reason (a concession). */
function concession(i: Inspection): void {
  if (i.disposition === "accepted" && i.outcome !== "pass" && !i.disposition_reason) throw unprocessable("concession_reason_required", "Accepting goods that failed the specification needs a reason (a concession).");
}
