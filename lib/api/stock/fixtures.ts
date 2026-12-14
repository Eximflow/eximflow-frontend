/**
 * Synthetic warehouses, receipts, lots, allocations and inspections. Lots of IPA (one close to expiry), pepper,
 * cardamom (part reserved to SO-26-0055), poplin (received against PO-26-0033), rice (expired), acetic acid on
 * hold and dyed poplin waiting for QC. Dates relative to today.
 */
import { DAY, dayFromNow, fromNow } from "@/lib/api/core/mock";
import { fixtureId } from "@/lib/api/products/mock-kit";
import { SUPPLIERS } from "@/lib/api/products/parties";
import { poId, SALES_ORDERS, SHIPMENTS } from "@/lib/api/purchasing/fixtures";
import { cmp, max, sub, toPlain } from "@/lib/api/products/decimal";
import { pid, specRevisionFixtures } from "@/lib/api/products/fixtures";
import { expiryState } from "./logic";
import { blankResult, countsOf, withOutcome, withResult } from "./inspections";
import type { CoaResult, GoodsReceiptDetail, Inspection, LotAllocation, LotDetail, LotMovement, LotStatus, Warehouse } from "./types";

export const ST = { warehouse: 0x61, receipt: 0x62, receiptLine: 0x63, lot: 0x64, movement: 0x65, allocation: 0x66, inspection: 0x67 } as const;
export const lotId = (n: number) => fixtureId(ST.lot, n);
export const whId = (n: number) => fixtureId(ST.warehouse, n);
export const grnId = (n: number) => fixtureId(ST.receipt, n);

export function warehouseFixtures(): Warehouse[] {
  return [
    { id: whId(1), code: "BHW", name: "Bhiwandi warehouse", kind: "warehouse", country: "IN", city: "Bhiwandi" },
    { id: whId(2), code: "KOC", name: "Kochi spice store", kind: "warehouse", country: "IN", city: "Kochi" },
    { id: whId(3), code: "JAFZ", name: "Jebel Ali FZ (3PL)", kind: "warehouse", country: "AE", city: "Dubai" },
    { id: whId(4), code: "MRB-F", name: "Morbi factory (stuffing)", kind: "factory", country: "IN", city: "Morbi" },
  ];
}

// PO line ids follow purchasing/fixtures.ts line order: 1 IPA, 2 pepper, 3 poplin navy, 4 poplin white, 5 tiles,
// 6 pumps, 7 dyes, 8 cardamom, 9 flanges, 10 towels, 11 acetic, 12 flanges (archived).
const poLine = (n: number) => fixtureId(0x42, n);

export function receiptFixtures(): GoodsReceiptDetail[] {
  const [, kerala, coimbatore] = SUPPLIERS;
  return [
    {
      id: grnId(1),
      ref: "GRN-26-0011",
      purchase_order_id: poId(7),
      purchase_order_ref: "PO-26-0037",
      supplier_id: kerala.id,
      supplier_name: kerala.name,
      destination: "warehouse",
      location_id: whId(2),
      location_label: null,
      container_id: null,
      container_number: null,
      delivery_reference: null,
      reversed_at: null,
      reversed_by: null,
      received_on: dayFromNow(-62),
      status: "posted",
      reversal_reason: null,
      notes: "20 kg rejected: moisture above 12% in four cartons.",
      lines: [
        { id: fixtureId(ST.receiptLine, 1), line_no: 1, purchase_order_line_id: poLine(8), product_id: pid(5), product_sku: "SPC-CRD-8MM", product_name: "Green cardamom 8 mm bold", unit: "KGM", received_qty: "2000", accepted_qty: "1980", rejected_qty: "20", rejection_reason: "Moisture above 12%", lot_id: lotId(3), lot_ref: "CRD-2611-A", po_unit: "KGM", po_received_qty: "2000", po_accepted_qty: "1980", po_rejected_qty: "20" },
      ],
      version: 1,
      created_at: fromNow(-62 * DAY),
      updated_at: fromNow(-62 * DAY),
    },
    {
      id: grnId(2),
      ref: "GRN-26-0014",
      purchase_order_id: poId(3),
      purchase_order_ref: "PO-26-0033",
      supplier_id: coimbatore.id,
      supplier_name: coimbatore.name,
      destination: "warehouse",
      location_id: whId(1),
      location_label: null,
      container_id: null,
      container_number: null,
      delivery_reference: null,
      reversed_at: null,
      reversed_by: null,
      received_on: dayFromNow(-1),
      status: "posted",
      reversal_reason: null,
      notes: "Part delivery: white only.",
      lines: [
        { id: fixtureId(ST.receiptLine, 2), line_no: 1, purchase_order_line_id: poLine(4), product_id: pid(7), product_sku: "TEX-CPW-58", product_name: "Cotton poplin, dyed, 58\"", unit: "MTR", received_qty: "5000", accepted_qty: "4900", rejected_qty: "100", rejection_reason: "Shade variation on two rolls", lot_id: lotId(6), lot_ref: "CPW-W-2612", po_unit: "MTR", po_received_qty: "5000", po_accepted_qty: "4900", po_rejected_qty: "100" },
      ],
      version: 1,
      created_at: fromNow(-1 * DAY),
      updated_at: fromNow(-1 * DAY),
    },
  ];
}

const STATUS_LABEL: Record<LotStatus, string> = { available: "Available", on_hold: "On hold", reversed: "Reversed" };
const EXPIRY_LABEL = { no_expiry: "No expiry", ok: "OK", expiring: "Expiring soon", expired: "Expired" } as const;
const MOVEMENT_LABEL = { receipt: "Receipt", receipt_reversal: "Receipt reversed", issue: "Issue", issue_job_work: "Issued to job work", opening: "Opening stock", adjustment: "Adjustment", write_off: "Write-off" } as const;
export const movementLabel = (kind: LotMovement["kind"]): string => MOVEMENT_LABEL[kind];

/**
 * The backend's derived lot fields (`lot_available`, ADR 0140 §4): available is on hand less allocated, and 0 when the
 * lot is on hold, reversed or expired; the expiry state and the labels follow the dates and status.
 */
export function deriveLot<T extends Omit<LotDetail, "movements" | "allocations">>(l: T, today: string = dayFromNow(0)): T {
  const state = expiryState(l.expires_on, today);
  const expiry_state = state === "none" ? "no_expiry" : state;
  const blocked = l.status !== "available" || expiry_state === "expired";
  const free = max(sub(l.on_hand_qty, l.allocated_qty), 0);
  return { ...l, status_label: STATUS_LABEL[l.status], expiry_state, expiry_state_label: EXPIRY_LABEL[expiry_state], available_qty: blocked || cmp(free, 0) <= 0 ? "0" : toPlain(free) };
}

type LotSeed = Pick<LotDetail, "ref" | "batch_number" | "product_id" | "product_sku" | "product_name" | "unit" | "received_qty" | "on_hand_qty" | "allocated_qty" | "manufactured_on" | "expires_on" | "goods_receipt_id" | "goods_receipt_ref" | "supplier_name" | "location_id" | "unit_cost"> & { status: LotStatus; hold_reason?: string };

function lot(n: number, seed: LotSeed, ageDays: number): LotDetail {
  const { hold_reason, ...rest } = seed;
  const opening = !seed.goods_receipt_id;
  const created = fromNow(-ageDays * DAY);
  return deriveLot({
    id: lotId(n),
    ...rest,
    hold_reason: hold_reason ?? null,
    status_label: "",
    expiry_state: "no_expiry",
    expiry_state_label: "",
    available_qty: "0",
    supplier_id: null,
    purchase_order_line_id: null,
    location_label: null,
    container_id: null,
    destination: "warehouse",
    origin_country: "IN",
    job_work_order_id: null,
    job_work_receipt_id: null,
    source: opening ? "opening" : "receipt",
    notes: null,
    costs_visible: true,
    cost_currency: "INR",
    version: 1,
    created_at: created,
    updated_at: fromNow(-Math.max(1, ageDays / 3) * DAY),
    movements: [{ id: fixtureId(ST.movement, n * 10), kind: opening ? "opening" : "receipt", kind_label: movementLabel(opening ? "opening" : "receipt"), quantity: seed.received_qty, unit: seed.unit, balance_after: seed.received_qty, allocation_id: null, goods_receipt_id: seed.goods_receipt_id, occurred_on: created.slice(0, 10), reference: seed.goods_receipt_ref ?? "Opening stock", reason: null, created_at: created, created_by: null }],
    allocations: [],
  } satisfies LotDetail);
}

function alloc(n: number, subject: "sales_order" | "shipment", idx: number, quantity: string, unit: string, ageDays: number): LotAllocation {
  const s = subject === "sales_order" ? SALES_ORDERS[idx] : SHIPMENTS[idx];
  return {
    id: fixtureId(ST.allocation, n),
    target: subject === "sales_order" ? "sales_order_line" : "shipment_line",
    target_ref: s.ref,
    sales_order_id: subject === "sales_order" ? s.id : null,
    sales_order_line_id: subject === "sales_order" ? fixtureId(0x6a, n) : null,
    shipment_id: subject === "shipment" ? s.id : null,
    shipment_line_id: subject === "shipment" ? fixtureId(0x6b, n) : null,
    status: "active",
    quantity,
    issued_qty: "0",
    remaining_qty: quantity,
    entered_qty: quantity,
    entered_unit: unit,
    unit,
    note: null,
    release_reason: null,
    released_at: null,
    released_by: null,
    created_at: fromNow(-ageDays * DAY),
    created_by: null,
  };
}

export function lotFixtures(): LotDetail[] {
  const l = (n: number, seed: Omit<LotSeed, "location_id">, whN: number, ageDays: number) => lot(n, { ...seed, location_id: whId(whN) }, ageDays);
  const lots: LotDetail[] = [
    l(1, { ref: "IPA-2609-01", batch_number: "NS/IPA/0919", product_id: pid(1), product_sku: "CHM-IPA-99", product_name: "Isopropyl alcohol 99.9%", unit: "KGM", received_qty: "3200", on_hand_qty: "3200", allocated_qty: "0", manufactured_on: dayFromNow(-340), expires_on: dayFromNow(25), status: "available", goods_receipt_id: null, goods_receipt_ref: null, supplier_name: "Narmada Solvents Pvt Ltd", unit_cost: "92.5000" }, 1, 120),
    l(2, { ref: "BP550-2610", batch_number: "KSG/26/098", product_id: pid(4), product_sku: "SPC-BP-550", product_name: "Black pepper 550 GL", unit: "KGM", received_qty: "6000", on_hand_qty: "6000", allocated_qty: "0", manufactured_on: dayFromNow(-50), expires_on: dayFromNow(680), status: "available", goods_receipt_id: null, goods_receipt_ref: null, supplier_name: "Kerala Spice Growers Co-op", unit_cost: "612.0000" }, 2, 48),
    l(3, { ref: "CRD-2611-A", batch_number: "KSG/26/114", product_id: pid(5), product_sku: "SPC-CRD-8MM", product_name: "Green cardamom 8 mm bold", unit: "KGM", received_qty: "1980", on_hand_qty: "1980", allocated_qty: "1200", manufactured_on: dayFromNow(-75), expires_on: dayFromNow(290), status: "available", goods_receipt_id: grnId(1), goods_receipt_ref: "GRN-26-0011", supplier_name: "Kerala Spice Growers Co-op", unit_cost: "2350.0000" }, 2, 62),
    l(4, { ref: "RCE-2512-07", batch_number: "PB-1121-77", product_id: pid(6), product_sku: "RCE-1121-SLA", product_name: "1121 Basmati rice, steam sella", unit: "KGM", received_qty: "25000", on_hand_qty: "2500", allocated_qty: "0", manufactured_on: dayFromNow(-400), expires_on: dayFromNow(-5), status: "available", goods_receipt_id: null, goods_receipt_ref: null, supplier_name: null, unit_cost: "68.0000" }, 3, 360),
    l(5, { ref: "AA-2611-IBC", batch_number: "NS/AA/1102", product_id: pid(2), product_sku: "CHM-AA-GL", product_name: "Glacial acetic acid", unit: "KGM", received_qty: "4000", on_hand_qty: "4000", allocated_qty: "0", manufactured_on: dayFromNow(-30), expires_on: dayFromNow(700), status: "on_hold", hold_reason: "Colour above limit; retest after filtration", goods_receipt_id: null, goods_receipt_ref: null, supplier_name: "Narmada Solvents Pvt Ltd", unit_cost: "58.0000" }, 1, 28),
    l(6, { ref: "CPW-W-2612", batch_number: "CWM-D-8812", product_id: pid(7), product_sku: "TEX-CPW-58", product_name: "Cotton poplin, dyed, 58\"", unit: "MTR", received_qty: "4900", on_hand_qty: "4900", allocated_qty: "0", manufactured_on: dayFromNow(-9), expires_on: null, status: "on_hold", hold_reason: "Waiting for QC", goods_receipt_id: grnId(2), goods_receipt_ref: "GRN-26-0014", supplier_name: "Coimbatore Weaving Mills", unit_cost: "61.5000" }, 1, 1),
    l(7, { ref: "IPA-2611-02", batch_number: "NS/IPA/1107", product_id: pid(1), product_sku: "CHM-IPA-99", product_name: "Isopropyl alcohol 99.9%", unit: "KGM", received_qty: "6400", on_hand_qty: "6400", allocated_qty: "3200", manufactured_on: dayFromNow(-20), expires_on: dayFromNow(345), status: "available", goods_receipt_id: null, goods_receipt_ref: null, supplier_name: "Narmada Solvents Pvt Ltd", unit_cost: "92.5000" }, 1, 18),
    l(8, { ref: "TWL-2610-B", batch_number: null, product_id: pid(8), product_sku: "TEX-TWL-500", product_name: "Terry kitchen towel 50×70", unit: "C62", received_qty: "1200", on_hand_qty: "0", allocated_qty: "0", manufactured_on: null, expires_on: null, status: "available", goods_receipt_id: null, goods_receipt_ref: null, supplier_name: "Coimbatore Weaving Mills", unit_cost: "118.0000" }, 1, 70),
  ];
  // Reservations (the ledger records on-hand changes only, so they are not movements).
  lots[2].allocations = [alloc(1, "sales_order", 1, "1200", "KGM", 50)];
  lots[6].allocations = [alloc(2, "shipment", 0, "3200", "KGM", 4)];
  const issue = (target: LotDetail, n: number, qty: string, balance: string, ref: string, ageDays: number) =>
    target.movements.push({ id: fixtureId(ST.movement, n), kind: "issue", kind_label: movementLabel("issue"), quantity: qty, unit: target.unit, balance_after: balance, allocation_id: null, goods_receipt_id: null, occurred_on: dayFromNow(-ageDays), reference: ref, reason: null, created_at: fromNow(-ageDays * DAY), created_by: null });
  issue(lots[3], 41, "-22500", "2500", "EXP-0388", 200);
  issue(lots[7], 81, "-1200", "0", "EXP-0402", 40);
  return lots;
}

/** CoA results by lot id (the IPA lot's, against the specs in the products fixtures: appearance, purity, water, colour, density). */
// TRANSITIONAL: removed by the QC-02 follow-up
export function coaResultFixtures(): Record<string, CoaResult[]> {
  return {
    [lotId(1)]: [
      { spec_id: fixtureId(0x13, 1), value: null, text_value: "Clear, colourless liquid" },
      { spec_id: fixtureId(0x13, 2), value: "99.94", text_value: null },
      { spec_id: fixtureId(0x13, 3), value: "0.04", text_value: null },
      { spec_id: fixtureId(0x13, 4), value: "5", text_value: null },
      { spec_id: fixtureId(0x13, 5), value: "0.7858", text_value: null },
    ],
  };
}

/** A full quality check built over the product's spec version in force; `entered` maps parameter name to the typed result. */
function inspection(n: number, o: { lot: LotDetail; entered: Record<string, string>; ageDays: number; agency: string; disposition: Inspection["disposition"]; reason?: string; status?: Inspection["status"] }): Inspection {
  const spec = specRevisionFixtures().find((s) => s.product_id === o.lot.product_id && s.status === "active")!;
  const results = spec.parameters.map((p) => {
    const given = o.entered[p.name];
    return given === undefined ? blankResult(p) : withResult(blankResult(p), p, { spec_parameter_id: p.id, result: given, confirmed: false }, fromNow(-o.ageDays * DAY), null);
  });
  const done = (o.status ?? "completed") === "completed";
  return withOutcome({
    id: fixtureId(ST.inspection, n), ref: `INS-26-${String(6 + n).padStart(4, "0")}`, product_id: o.lot.product_id, product_sku: o.lot.product_sku ?? "", product_name: o.lot.product_name ?? "",
    spec_id: spec.id, spec_grade: spec.grade, spec_revision: spec.revision, inspection_type: "incoming", results_source: "internal_lab", status: o.status ?? "completed", status_label: "", outcome: "incomplete", outcome_label: "",
    disposition: o.disposition, inspected_on: dayFromNow(-o.ageDays), batch_number: o.lot.batch_number, purchase_order_id: null, shipment_id: null, lot_id: o.lot.id, goods_receipt_id: o.lot.goods_receipt_id,
    counts: countsOf(results), version: 1, created_at: fromNow(-o.ageDays * DAY), disposition_reason: o.reason ?? null, agency_party_id: null, agency_name: o.agency, inspector_name: null,
    manufactured_on: o.lot.manufactured_on, expires_on: o.lot.expires_on, quantity: null, quantity_unit: null, sample_reference: null, purchase_order_line_id: null, shipment_line_id: null,
    supplier_coa_document_id: null, notes: null, results, coa: null, completed_at: done ? fromNow(-o.ageDays * DAY) : null, completed_by: null, cancelled_at: null, cancel_reason: null, updated_at: fromNow(-o.ageDays * DAY),
  });
}

/** Two checks: the pepper lot passed and was accepted; the acetic acid lot failed on assay and is held for a retest. */
export function inspectionFixtures(): Inspection[] {
  const lots = lotFixtures();
  return [
    inspection(1, { lot: lots[1], ageDays: 20, agency: "Coastal Inspection Services", disposition: "accepted", entered: { "Bulk density": "560", Moisture: "10.5", "Light berries": "1.2" } }),
    inspection(2, { lot: lots[4], ageDays: 25, agency: "In-house lab", disposition: "on_hold", reason: "Retest after filtration", entered: { Assay: "99.5", "Freezing point": "16.4" } }),
  ];
}
