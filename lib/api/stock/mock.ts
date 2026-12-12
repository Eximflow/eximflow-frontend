/**
 * Mock adapter for goods receipts, lots, allocations and inspections. Lots and stock rows have the backend's shapes
 * (`LotRead`, `LotDetail`, `StockRowRead`). Rules (API_PLAN §6 + ADR 0140): receipts only against issued, open
 * purchase orders, accepted + rejected = received, over-receipt beyond tolerance refused, accepted quantities become
 * available lots numbered LOT-yy-nnnn (a QC hold is a separate action); reversing needs a reason and untouched lots; only available (not on hold, unexpired) free
 * stock can be reserved; holding a reserved lot is refused; inspections set lots' status (the old QC verdict becomes
 * the lot status here, in the mock only). Available quantity is 0 for held, reversed and expired lots.
 */
import { mockResponse } from "@/lib/api/core/mock";
import { add, cmp, mul, sub, sum, toPlain, tryDec, type Dec } from "@/lib/api/products/decimal";
import { checkVersion, conflict, fieldError, matchesQuery, newId, notFound, nowIso, pageOf, requirePermission, todayIso, unprocessable } from "@/lib/api/products/mock-kit";
import { mockActor } from "@/lib/api/setup/mock-kit";
import { mockProduct } from "@/lib/api/products/mock";
import { partyById } from "@/lib/api/products/parties";
import { mockPurchaseOrder, registerPurchaseOrderDependents } from "@/lib/api/purchasing/mock";
import { SALES_ORDERS, SHIPMENTS } from "@/lib/api/purchasing/fixtures";
import { locationNames } from "./real";
import { allocationIssue, expiryState, OVER_RECEIPT_TOLERANCE_PCT, qcChangeIssue, qcFromInspection, stockByProduct } from "./logic";
import { coaResultFixtures, deriveLot, inspectionFixtures, lotFixtures, lotStatusFromQc, movementLabel, receiptFixtures, ST, warehouseFixtures } from "./fixtures";
import type { StockApi } from "./api";
import type { CoaResult, GoodsReceiptCreate, GoodsReceiptDetail, GoodsReceiptLine, Inspection, Lot, LotCoa, LotDetail, LotMovement } from "./types";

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

function warehouseName(id: string): string {
  const w = warehouses.find((x) => x.id === id);
  if (!w) throw unprocessable("warehouse_unknown", "Choose a warehouse in this workspace.");
  return w.name;
}

/** The QC verdict a lot's status stands for (mock only): available is passed, any hold is on hold. */
function qcOf(l: Pick<LotDetail, "status">): "passed" | "on_hold" {
  return l.status === "available" ? "passed" : "on_hold";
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

  // MOCK: POST /lots not in openapi.json
  async createLot(body) {
    requirePermission("trade:write");
    const product = mockProduct(body.product_id);
    if (!product || product.archived_at) throw unprocessable("product_not_found", "Product not found.");
    warehouseName(body.warehouse_id);
    const q = tryDec(body.quantity);
    if (!q || cmp(q, 0) <= 0) throw fieldError("quantity", "quantity_positive", "quantity_positive");
    if (!body.lot_no?.trim()) throw fieldError("lot_no", "lot_no_required", "lot_no_required");
    if (lots.some((l) => l.product_id === body.product_id && l.ref === body.lot_no.trim())) throw conflict("lot_no_taken", `Lot ${body.lot_no} already exists for this product.`);
    if (body.mfg_date && body.expiry_date && body.expiry_date < body.mfg_date) throw fieldError("expiry_date", "expiry_before_mfg", "expiry_before_mfg");
    const now = nowIso();
    const qty = toPlain(q);
    const unit = body.unit || product.unit;
    const l: LotDetail = deriveLot(
      {
        id: newId(ST.lot),
        ref: body.lot_no.trim(),
        batch_number: body.batch_no ?? null,
        product_id: product.id,
        product_sku: product.sku,
        product_name: product.name,
        unit,
        received_qty: qty,
        on_hand_qty: qty,
        allocated_qty: "0",
        available_qty: "0",
        manufactured_on: body.mfg_date ?? null,
        expires_on: body.expiry_date ?? null,
        expiry_state: "no_expiry",
        expiry_state_label: "",
        ...lotStatusFromQc(body.qc_status ?? "pending"),
        status_label: "",
        supplier_id: null,
        supplier_name: null,
        goods_receipt_id: null,
        goods_receipt_ref: null,
        purchase_order_line_id: null,
        location_id: body.warehouse_id,
        location_label: null,
        container_id: null,
        destination: "warehouse",
        origin_country: null,
        source: "opening",
        notes: null,
        costs_visible: true,
        unit_cost: null,
        cost_currency: null,
        version: 1,
        created_at: now,
        updated_at: now,
        movements: [movement("opening", qty, qty, unit, "Opening stock")],
        allocations: [],
      },
      todayIso(),
    );
    lots = [l, ...lots];
    return mockResponse(l);
  },

  // MOCK: PATCH /lots/{id} not in openapi.json
  async updateLot(id, body, version) {
    requirePermission("trade:write");
    const l = requireLot(id);
    checkVersion(l.version, version);
    if (body.qc_status && body.qc_status !== qcOf(l)) {
      const issue = qcChangeIssue(l, body.qc_status);
      if (issue) throw conflict(issue.code, `This lot has ${issue.params?.reserved} ${l.unit} reserved. Release the reservations first.`);
    }
    const mfg = body.mfg_date !== undefined ? body.mfg_date : l.manufactured_on;
    const exp = body.expiry_date !== undefined ? body.expiry_date : l.expires_on;
    if (mfg && exp && exp < mfg) throw fieldError("expiry_date", "expiry_before_mfg", "expiry_before_mfg");
    // TRANSITIONAL: removed by the QC-02 follow-up. The CoA results and document live in a side map, not on the lot.
    if (body.results !== undefined || body.coa_document_id !== undefined) {
      const c = coaByLot[id] ?? { results: [], coa_document_id: null };
      coaByLot = { ...coaByLot, [id]: { results: body.results ?? c.results, coa_document_id: body.coa_document_id !== undefined ? body.coa_document_id : c.coa_document_id } };
    }
    const next: LotDetail = {
      ...l,
      batch_number: body.batch_no !== undefined ? body.batch_no : l.batch_number,
      manufactured_on: mfg,
      expires_on: exp,
      ...(body.qc_status && body.qc_status !== qcOf(l) ? lotStatusFromQc(body.qc_status) : {}),
      version: l.version + 1,
      updated_at: nowIso(),
    };
    return mockResponse(saveLot(next));
  },

  // MOCK: POST /lots/{id}/allocations not in openapi.json
  async allocate(lotId, body) {
    requirePermission("trade:write");
    const l = deriveLot(requireLot(lotId), todayIso());
    const issue = allocationIssue(l, body.quantity, todayIso());
    if (issue) {
      if (issue.field) throw fieldError(issue.field, issue.code, issue.code);
      throw conflict(issue.code, issue.code === "lot_expired" ? "This lot is past its expiry date." : "This lot is on hold, so it can't be reserved.");
    }
    const subjects = body.subject_type === "sales_order" ? SALES_ORDERS : SHIPMENTS;
    const subject = subjects.find((s) => s.id === body.subject_id);
    if (!subject) throw unprocessable("subject_unknown", "Choose an open sales order or shipment.");
    const qty = toPlain(tryDec(body.quantity)!);
    const so = body.subject_type === "sales_order";
    const next: LotDetail = {
      ...l,
      allocated_qty: toPlain(add(l.allocated_qty, qty)),
      allocations: [
        ...l.allocations,
        {
          id: newId(ST.allocation),
          target: so ? "sales_order_line" : "shipment_line",
          target_ref: subject.ref,
          sales_order_id: so ? subject.id : null,
          sales_order_line_id: so ? newId(0x6a) : null,
          shipment_id: so ? null : subject.id,
          shipment_line_id: so ? null : newId(0x6b),
          status: "active",
          quantity: qty,
          issued_qty: "0",
          remaining_qty: qty,
          entered_qty: qty,
          entered_unit: l.unit,
          unit: l.unit,
          note: null,
          release_reason: null,
          released_at: null,
          released_by: null,
          created_at: nowIso(),
          created_by: null,
        },
      ],
      version: l.version + 1,
      updated_at: nowIso(),
    };
    return mockResponse(saveLot(next));
  },

  // MOCK: DELETE /lots/{id}/allocations/{alloc_id} not in openapi.json
  async deallocate(lotId, allocationId) {
    requirePermission("trade:write");
    const l = requireLot(lotId);
    const a = l.allocations.find((x) => x.id === allocationId && x.status === "active");
    if (!a) throw notFound("Allocation");
    const next: LotDetail = {
      ...l,
      allocated_qty: toPlain(sub(l.allocated_qty, a.remaining_qty)),
      allocations: l.allocations.map((x) => (x.id === allocationId ? { ...x, status: "released", remaining_qty: "0", released_at: nowIso() } : x)),
      version: l.version + 1,
      updated_at: nowIso(),
    };
    return mockResponse(saveLot(next));
  },

  // MOCK: GET /inspections not in openapi.json
  async inspections(q = {}) {
    requirePermission("trade:read");
    return mockResponse(inspections.filter((i) => !q.lot_id || i.lot_ids.includes(q.lot_id)).sort((a, b) => b.inspected_on.localeCompare(a.inspected_on)));
  },

  // MOCK: POST /inspections not in openapi.json
  async createInspection(body) {
    requirePermission("trade:write");
    if (!body.agency?.trim()) throw fieldError("agency", "agency_required", "agency_required");
    if (!body.inspected_on || body.inspected_on > todayIso()) throw fieldError("inspected_on", "date_future", "date_future");
    if (!body.lot_ids.length) throw fieldError("lot_ids", "lots_required", "lots_required");
    const chosen = body.lot_ids.map((id) => requireLot(id));
    const qc = qcFromInspection(body.result);
    for (const l of chosen) {
      const issue = qcChangeIssue(l, qc);
      if (issue) throw conflict(issue.code, `Lot ${l.ref} has ${issue.params?.reserved} ${l.unit} reserved. Release the reservations first.`, { lot_id: l.id });
    }
    insSeq += 1;
    const ins: Inspection = {
      id: newId(ST.inspection),
      ref: `INS-26-${String(insSeq).padStart(4, "0")}`,
      agency: body.agency.trim(),
      inspected_on: body.inspected_on,
      lot_ids: chosen.map((l) => l.id),
      lot_nos: chosen.map((l) => l.ref),
      result: body.result,
      report_document_id: body.report_document_id ?? null,
      notes: body.notes ?? null,
      version: 1,
      created_at: nowIso(),
    };
    inspections = [ins, ...inspections];
    // The old QC verdict becomes the lot's status (mock only); QC changes are not ledger movements.
    for (const l of chosen) saveLot({ ...l, ...lotStatusFromQc(qc), version: l.version + 1, updated_at: nowIso() });
    return mockResponse(ins);
  },
};
