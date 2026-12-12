import { beforeEach, describe, expect, it } from "vitest";
import type { ApiError } from "@/lib/api/core/errors";
import { resetProductsMock, setMockPermissions } from "@/lib/api/products";
import { specFixtures } from "@/lib/api/products/fixtures";
import { mockPurchasingApi, resetPurchasingMock } from "@/lib/api/purchasing";
import { poId } from "@/lib/api/purchasing/fixtures";
import { resetSalesMock, salesDb } from "@/lib/api/sales/mock/db";
import { allRecords } from "@/lib/api/shipments/mock/state";
import { dayFromNow } from "@/lib/api/core/mock";
import { fixtureId } from "@/lib/api/products/mock-kit";
import {
  allocationIssue,
  checkReceiptLine,
  coaRows,
  expiryState,
  mockStockApi as api,
  qcChangeIssue,
  receiptDraft,
  receiptProgress,
  resetStockMock,
  stockByProduct,
  suggestFefo,
  type Lot,
} from "../index";
import { coaResultFixtures, grnId, lotFixtures, lotId, whId } from "../fixtures";

async function err(p: Promise<unknown>): Promise<ApiError> {
  try {
    await p;
  } catch (e) {
    return e as ApiError;
  }
  throw new Error("expected an error");
}

const TODAY = "2026-12-02";
/** The lot fixtures expire relative to the real day, so the FEFO test reads "today" from the same clock. */
const FIXTURE_TODAY = dayFromNow(0);
const poLine = (n: number) => fixtureId(0x42, n);
/** The order line for isopropyl alcohol on the open order SO-26-0061 (6,000 KGM). */
const orderLine = async () => salesDb().salesOrders.all().find((o) => o.ref === "SO-26-0061")!.lines[0];

beforeEach(() => {
  resetProductsMock();
  resetPurchasingMock();
  resetStockMock();
  resetSalesMock();
  setMockPermissions(null);
});

describe("stock logic", () => {
  it("checks a receipt line", () => {
    const ctx = { ordered: "1000", acceptedSoFar: "900" };
    expect(checkReceiptLine({ purchase_order_line_id: "l", received_qty: "100", accepted_qty: "100", rejected_qty: "0" }, ctx)).toEqual([]);
    expect(checkReceiptLine({ purchase_order_line_id: "l", received_qty: "100", accepted_qty: "90", rejected_qty: "5" }, ctx).map((i) => i.code)).toEqual(["qty_mismatch", "rejection_reason_required"]);
    // 5% tolerance: up to 1050 in total.
    expect(checkReceiptLine({ purchase_order_line_id: "l", received_qty: "160", accepted_qty: "160", rejected_qty: "0" }, ctx)).toEqual([expect.objectContaining({ code: "over_receipt", params: { ordered: "1000", left: "150" } })]);
    expect(checkReceiptLine({ purchase_order_line_id: "l", received_qty: "0", accepted_qty: "0", rejected_qty: "0", mfg_date: "2026-02-01", expiry_date: "2026-01-01" }, ctx).map((i) => i.code)).toEqual(["received_positive", "expiry_before_mfg"]);
  });

  it("tracks receiving progress per PO line and drafts the outstanding", () => {
    const progress = receiptProgress(
      [
        { id: "a", quantity: "100" },
        { id: "b", quantity: "50" },
        { id: "c", quantity: "10" },
      ],
      [
        { status: "posted", lines: [{ purchase_order_line_id: "a", received_qty: "60", accepted_qty: "55", rejected_qty: "5" } as never, { purchase_order_line_id: "b", received_qty: "52", accepted_qty: "52", rejected_qty: "0" } as never] },
        { status: "reversed", lines: [{ purchase_order_line_id: "c", received_qty: "10", accepted_qty: "10", rejected_qty: "0" } as never] },
      ],
    );
    expect(progress.map((p) => [p.purchase_order_line_id, p.accepted, p.outstanding, p.state])).toEqual([
      ["a", "55", "45", "partial"],
      ["b", "52", "0", "over"],
      ["c", "0", "10", "none"],
    ]);
    expect(receiptDraft(progress).map((d) => [d.purchase_order_line_id, d.received_qty])).toEqual([
      ["a", "45"],
      ["c", "10"],
    ]);
  });

  it("knows expiry and what can be reserved", () => {
    expect([expiryState(null, TODAY), expiryState("2026-12-01", TODAY), expiryState("2027-01-15", TODAY), expiryState("2027-12-01", TODAY)]).toEqual(["none", "expired", "expiring", "ok"]);
    const lot = { status: "available" as const, expires_on: "2027-06-01", on_hand_qty: "100", allocated_qty: "40" };
    expect(allocationIssue(lot, "60", TODAY)).toBeNull();
    expect(allocationIssue(lot, "61", TODAY)).toMatchObject({ code: "insufficient_stock", params: { available: "60", unit: "" } });
    expect(allocationIssue({ ...lot, status: "on_hold" }, "1", TODAY)).toMatchObject({ code: "lot_on_hold" });
    expect(allocationIssue({ ...lot, expires_on: "2026-01-01" }, "1", TODAY)).toMatchObject({ code: "lot_expired" });
    expect(qcChangeIssue({ allocated_qty: "1" }, "failed")).toMatchObject({ code: "lot_allocated" });
    expect(qcChangeIssue({ allocated_qty: "0" }, "failed")).toBeNull();
  });

  it("suggests first-expiry-first-out picks with a shortfall", () => {
    const lots = lotFixtures() as Lot[];
    const ipa = lots[0].product_id;
    const r = suggestFefo(lots, ipa, "5000", FIXTURE_TODAY);
    // Lot 1 (expires in 25 days, 3200 free) first, then lot 7 (3200 free of 6400).
    expect(r).toEqual({ picks: [{ lot_id: lotId(1), lot_no: "IPA-2609-01", quantity: "3200" }, { lot_id: lotId(7), lot_no: "IPA-2611-02", quantity: "1800" }], shortfall: "0" });
    expect(suggestFefo(lots, ipa, "7000", FIXTURE_TODAY).shortfall).toBe("600");
    // Expired rice is never picked.
    expect(suggestFefo(lots, lots[3].product_id, "10", FIXTURE_TODAY).shortfall).toBe("10");
  });

  it("summarises stock by product", () => {
    const rows = stockByProduct(lotFixtures(), new Date().toISOString().slice(0, 10));
    const ipa = rows.find((r) => r.product_sku === "CHM-IPA-99")!;
    expect(ipa).toMatchObject({ on_hand: "9600", allocated: "3200", available: "6400", lots: 2 });
    expect(rows.find((r) => r.product_sku === "RCE-1121-SLA")).toMatchObject({ blocked: "2500" });
    expect(rows.find((r) => r.product_sku === "CHM-AA-GL")).toMatchObject({ blocked: "4000" });
    expect(rows.some((r) => r.product_sku === "TEX-TWL-500")).toBe(false);
  });

  it("checks a certificate of analysis against the spec", () => {
    const specs = specFixtures().filter((s) => s.product_id === lotFixtures()[0].product_id);
    const ok = coaRows(specs, coaResultFixtures()[lotId(1)]);
    expect(ok.verdict).toBe("pass");
    expect(ok.rows.map((r) => r.verdict)).toEqual(["check", "pass", "pass", "pass", "pass"]);
    expect(ok.canGenerate).toBe(true);
    const bad = coaRows(specs, [{ spec_id: specs[1].id, value: "99.5", text_value: null }]);
    expect(bad.verdict).toBe("fail");
    expect(bad.rows.map((r) => r.verdict)).toEqual(["missing", "fail", "missing", "missing", "missing"]);
    expect(bad.canGenerate).toBe(false);
  });
});

describe("stock mock: receipts", () => {
  it("posts a receipt against an issued order; accepted goods become an available lot", async () => {
    const r = await api.createReceipt({
      purchase_order_id: poId(2),
      destination: "warehouse",
      location_id: whId(2),
      received_on: new Date().toISOString().slice(0, 10),
      lines: [{ purchase_order_line_id: poLine(2), received_qty: "7000", accepted_qty: "6950", rejected_qty: "50", rejection_reason: "Torn bags", lot: { batch_number: "KSG/26/131" } }],
    });
    expect(r).toMatchObject({ status: "posted", purchase_order_ref: "PO-26-0032", supplier_name: "Kerala Spice Growers Co-op" });
    expect(r.lines[0]).toMatchObject({ accepted_qty: "6950", lot_ref: expect.stringMatching(/^LOT-/) });
    const lot = await api.lot(r.lines[0].lot_id!);
    expect(lot).toMatchObject({ status: "available", source: "receipt", on_hand_qty: "6950", available_qty: "6950", goods_receipt_ref: r.ref });
  });

  it("refuses drafts, over-receipts and mismatched quantities", async () => {
    const base = { destination: "warehouse", location_id: whId(1), received_on: "2026-11-01" } as const;
    expect((await err(api.createReceipt({ ...base, purchase_order_id: poId(1), lines: [{ purchase_order_line_id: poLine(1), received_qty: "1", accepted_qty: "1", rejected_qty: "0" }] }))).code).toBe("po_not_receivable");
    // PO-26-0033 white poplin: 8,000 ordered, 4,900 accepted already; 5% tolerance allows 3,500 more.
    expect((await err(api.createReceipt({ ...base, purchase_order_id: poId(3), lines: [{ purchase_order_line_id: poLine(4), received_qty: "3600", accepted_qty: "3600", rejected_qty: "0" }] }))).code).toBe("over_receipt");
    const mismatch = await err(api.createReceipt({ ...base, purchase_order_id: poId(3), lines: [{ purchase_order_line_id: poLine(4), received_qty: "10", accepted_qty: "9", rejected_qty: "0" }] }));
    expect([mismatch.code, mismatch.problem.details?.line]).toEqual(["quantities_dont_add_up", 1]);
    const unknown = await err(api.createReceipt({ ...base, purchase_order_id: poId(3), lines: [{ purchase_order_line_id: poLine(1), received_qty: "1", accepted_qty: "1", rejected_qty: "0" }] }));
    expect([unknown.code, unknown.problem.details?.line]).toEqual(["po_line_not_found", 1]);
  });

  it("reverses an untouched receipt; a used one is blocked", async () => {
    const used = await api.receipt(grnId(1));
    const blocked = await err(api.reverseReceipt(used.id, "Wrong PO", used.version));
    expect(blocked.code).toBe("lots_in_use");
    expect(blocked.problem.details?.refs).toContain("CRD-2611-A");
    const fresh = await api.receipt(grnId(2));
    expect((await err(api.reverseReceipt(fresh.id, " ", fresh.version))).fieldErrors).toHaveProperty("reason");
    const rev = await api.reverseReceipt(fresh.id, "Booked to the wrong warehouse", fresh.version);
    expect(rev.status).toBe("reversed");
    expect(rev.reversed_at).not.toBeNull();
    expect((await api.lot(lotId(6))).on_hand_qty).toBe("0");
  });

  it("lists the receipts of a purchase order once it's issued", async () => {
    const po = await mockPurchasingApi.get(poId(1));
    await mockPurchasingApi.transition(po.id, { to: "issued" }, po.version);
    await api.createReceipt({ purchase_order_id: po.id, destination: "warehouse", location_id: whId(1), received_on: "2026-11-01", lines: [{ purchase_order_line_id: poLine(1), received_qty: "100", accepted_qty: "100", rejected_qty: "0" }] });
    const list = await api.receipts({ purchase_order_id: po.id });
    expect(list.items).toHaveLength(1);
  });
});

describe("stock mock: lots, allocations, inspections", () => {
  it("lists lots by expiry and summarises stock", async () => {
    const page = await api.lots();
    expect(page.items[0].ref).toBe("RCE-2512-07");
    expect(page.items.some((l) => l.on_hand_qty === "0")).toBe(false);
    expect((await api.lots({ expiring_within_days: 30 })).items.map((l) => l.ref)).toEqual(["RCE-2512-07", "IPA-2609-01"]);
    expect((await api.lots({ status: "on_hold" })).items.map((l) => l.ref)).toEqual(["AA-2611-IBC", "CPW-W-2612"]);
    const stock = (await api.stock({ product_id: (await api.lot(lotId(3))).product_id })).items;
    expect(stock).toEqual([expect.objectContaining({ on_hand: "1980", allocated: "1200", available: "780" })]);
  });

  it("reserves free released stock to an order line and releases it", async () => {
    const line = await orderLine();
    const lot = await api.lot(lotId(7));
    const after = await api.allocate(lot.id, { sales_order_line_id: line.id, quantity: "500" }, lot.version);
    expect(after).toMatchObject({ allocated_qty: "3700", available_qty: "2700", version: lot.version + 1 });
    expect(after.allocations.at(-1)).toMatchObject({ quantity: "500", target: "sales_order_line", target_ref: "SO-26-0061 · line 1", sales_order_line_id: line.id, status: "active" });
    const released = await api.deallocate(lot.id, after.allocations.at(-1)!.id, "Buyer changed the order", after.version);
    expect(released).toMatchObject({ allocated_qty: "3200", version: after.version + 1 });
    expect(released.allocations.at(-1)).toMatchObject({ status: "released", release_reason: "Buyer changed the order", remaining_qty: "0" });
    // Releasing again: the allocation is no longer active.
    expect((await err(api.deallocate(lot.id, after.allocations.at(-1)!.id, null, released.version))).code).toBe("allocation_not_active");
  });

  it("reserves to a shipment line", async () => {
    const lot = await api.lot(lotId(7));
    const shipment = allRecords()[0];
    shipment.lines[0] = { ...shipment.lines[0], product_id: lot.product_id, quantity: "1000", quantity_unit: "KGM" };
    const after = await api.allocate(lot.id, { shipment_line_id: shipment.lines[0].id, quantity: "400" }, lot.version);
    expect(after.allocations.at(-1)).toMatchObject({ target: "shipment_line", target_ref: `${shipment.row.ref} · line 1`, shipment_id: shipment.row.id, shipment_line_id: shipment.lines[0].id, status: "active" });
  });

  it("refuses a reservation in the backend's order: version, lot state, target, product, stock, then what the line needs", async () => {
    const line = await orderLine();
    const lot = await api.lot(lotId(7));
    const put = (id: string, v: number, q = "1", target: Record<string, string> = { sales_order_line_id: line.id }) => err(api.allocate(id, { ...target, quantity: q }, v));
    // The body first (422), then the version (412), then the lot's state (409).
    expect((await err(api.allocate(lot.id, { quantity: "1" }, lot.version))).status).toBe(422);
    expect((await err(api.allocate(lot.id, { sales_order_line_id: line.id, shipment_line_id: line.id, quantity: "1" }, lot.version))).status).toBe(422);
    expect((await err(api.allocate(lot.id, { sales_order_line_id: line.id, quantity: "0" }, lot.version))).fieldErrors).toHaveProperty("quantity");
    expect((await put(lot.id, lot.version + 1)).status).toBe(412);
    expect((await put(lotId(5), 1)).code).toBe("lot_on_hold");
    expect((await put(lotId(4), 1)).code).toBe("lot_expired");
    // Lot checks come before the target's: an expired lot says so even for an unknown line.
    expect((await put(lotId(4), 1, "1", { sales_order_line_id: lotId(1) })).code).toBe("lot_expired");
    expect((await put(lot.id, lot.version, "1", { sales_order_line_id: lotId(1) })).code).toBe("order_line_not_found");
    expect((await put(lot.id, lot.version, "1", { shipment_line_id: lotId(1) })).code).toBe("shipment_line_not_found");
    // The line is for another product, then there isn't enough free, then the line wants less.
    const other = await api.lot(lotId(2));
    expect((await put(other.id, other.version)).code).toBe("product_mismatch");
    const tooMuch = await put(lot.id, lot.version, "3201");
    expect([tooMuch.code, tooMuch.problem.details?.available]).toEqual(["insufficient_stock", "3200"]);
    const first = await api.allocate(lot.id, { sales_order_line_id: line.id, quantity: "3000" }, lot.version);
    const wants = await put(lotId(1), 1, "3001");
    expect([wants.code, wants.problem.details?.needed, wants.problem.details?.allocated]).toEqual(["over_allocation", "6000", "3000"]);
    expect(first.allocated_qty).toBe("6200");
  });

  it("reads the quantity in the line's unit unless a unit is sent: a line in another unit never reserves the lot-unit quantity", async () => {
    const lot = await api.lot(lotId(7));
    const so = salesDb().salesOrders.all().find((o) => o.ref === "SO-26-0061")!;
    salesDb().salesOrders.update(so.id, { lines: [{ ...so.lines[0], unit: "MTS" }] } as never);
    const line = (await orderLine()).id;
    // No unit: MTS is read against KGM, which the mock can't convert.
    expect((await err(api.allocate(lot.id, { sales_order_line_id: line, quantity: "1000" }, lot.version))).code).toBe("unit_not_convertible");
    // In the lot's unit, the line's own unit still has to convert (checked after the free stock, like the backend).
    expect((await err(api.allocate(lot.id, { sales_order_line_id: line, quantity: "1000", unit: "KGM" }, lot.version))).code).toBe("target_unit");
    expect((await err(api.allocate(lot.id, { sales_order_line_id: line, quantity: "9999", unit: "KGM" }, lot.version))).code).toBe("insufficient_stock");
  });

  it("records the unit the quantity was entered in", async () => {
    const line = await orderLine();
    const lot = await api.lot(lotId(7));
    const after = await api.allocate(lot.id, { sales_order_line_id: line.id, quantity: "10", unit: "KGM" }, lot.version);
    expect(after.allocations.at(-1)).toMatchObject({ entered_unit: "KGM", unit: "KGM" });
  });

  it("an archived order is not open, like a closed one", async () => {
    const so = salesDb().salesOrders.all().find((o) => o.ref === "SO-26-0061")!;
    salesDb().salesOrders.update(so.id, { archived_at: new Date().toISOString() } as never);
    const lot = await api.lot(lotId(7));
    expect((await err(api.allocate(lot.id, { sales_order_line_id: so.lines[0].id, quantity: "1" }, lot.version))).code).toBe("order_not_open");
  });

  it("won't reserve to an order that is shipped, closed or cancelled", async () => {
    const closed = salesDb().salesOrders.all().find((o) => o.status === "closed")!;
    const lot = await api.lot(lotId(7));
    const e = await err(api.allocate(lot.id, { sales_order_line_id: closed.lines[0].id, quantity: "1" }, lot.version));
    expect([e.status, e.code]).toEqual([409, "order_not_open"]);
  });

  it("holds and releases a lot with If-Match; holding needs a reason", async () => {
    const crd = await api.lot(lotId(3));
    expect((await err(api.updateLot(crd.id, { status: "on_hold" }, crd.version))).code).toBe("hold_reason");
    expect((await err(api.updateLot(crd.id, { status: "on_hold", hold_reason: "Recount" }, crd.version + 1))).status).toBe(412);
    expect((await err(api.updateLot(crd.id, {}, crd.version))).status).toBe(422);
    expect((await err(api.updateLot(crd.id, { status: "reversed" }, crd.version))).status).toBe(422);
    // The backend allows holding a reserved lot: its reservations stay.
    const held = await api.updateLot(crd.id, { status: "on_hold", hold_reason: "Recount" }, crd.version);
    expect(held).toMatchObject({ status: "on_hold", hold_reason: "Recount", available_qty: "0", allocated_qty: "1200", version: crd.version + 1 });
    const freed = await api.updateLot(crd.id, { status: "available" }, held.version);
    expect(freed).toMatchObject({ status: "available", hold_reason: null, available_qty: "780" });
    expect((await err(api.updateLot(crd.id, { expires_on: "2020-01-01", manufactured_on: "2021-01-01" }, freed.version))).code).toBe("dates_in_order");
    const edited = await api.updateLot(crd.id, { batch_number: "KSG/26/115", location_label: "Bay 4", notes: "Recounted" }, freed.version);
    expect(edited).toMatchObject({ batch_number: "KSG/26/115", location_label: "Bay 4", notes: "Recounted", status: "available" });
  });

  it("an inspection sets QC on its lots", async () => {
    const crd = await api.lot(lotId(3));
    const ins = await api.createInspection({ agency: "Bureau Tropical Inspections", inspected_on: "2026-11-30", lot_ids: [lotId(6)], result: "passed" });
    expect(ins.lot_nos).toEqual(["CPW-W-2612"]);
    expect((await api.lot(lotId(6))).status).toBe("available");
    expect((await err(api.createInspection({ agency: "X", inspected_on: "2026-11-30", lot_ids: [crd.id], result: "failed" }))).code).toBe("lot_allocated");
    expect((await api.inspections({ lot_id: lotId(6) })).map((i) => i.ref)).toEqual([ins.ref]);
  });

  it("creates opening stock: numbered by the backend, available, with a reason on its opening movement", async () => {
    const body = { product_id: fixtureId(0x11, 9), destination: "warehouse", location_id: whId(4), quantity: "288", reason: "Moved from the old system" } as const;
    const lot = await api.createLot(body);
    expect(lot).toMatchObject({ ref: expect.stringMatching(/^LOT-\d\d-\d{4}$/), unit: "MTK", status: "available", source: "opening", on_hand_qty: "288", available_qty: "288", location_id: whId(4) });
    expect(lot.movements).toEqual([expect.objectContaining({ kind: "opening", quantity: "288", reason: "Moved from the old system" })]);
    expect((await api.createLot({ ...body, quantity: "1" })).ref).not.toBe(lot.ref);
    // 422s: a reason, a warehouse, a positive quantity, an existing product and location.
    expect((await err(api.createLot({ ...body, reason: " " }))).fieldErrors).toHaveProperty("reason");
    expect((await err(api.createLot({ ...body, location_id: null }))).status).toBe(422);
    expect((await err(api.createLot({ ...body, quantity: "0" }))).fieldErrors).toHaveProperty("quantity");
    expect((await err(api.createLot({ ...body, product_id: whId(1) }))).code).toBe("product_not_found");
    expect((await err(api.createLot({ ...body, location_id: lotId(1) }))).code).toBe("location_invalid");
    // CoA results are transitional: kept on the side, not on the lot.
    await api.saveLotCoa(lot.id, { results: [{ spec_id: "s", value: "1", text_value: null }] });
    expect((await api.lotCoa(lot.id)).results).toHaveLength(1);
    const next = await api.updateLot(lot.id, { batch_number: "x" }, lot.version);
    expect(next).toMatchObject({ version: 2, batch_number: "x" });
    expect((await err(api.updateLot(lot.id, { batch_number: "y" }, lot.version))).status).toBe(412);
  });

  it("suggests lots the way the backend does: oldest expiry first, with the reason for each skipped lot", async () => {
    const ipa = (await api.lot(lotId(1))).product_id;
    const r = await api.suggestFefo({ product_id: ipa, quantity: "5000" });
    expect(r).toMatchObject({ unit: "KGM", requested_quantity: "5000", covered: "5000", shortfall: "0", skipped: [] });
    expect(r.lots.map((l) => [l.ref, l.take, l.free])).toEqual([["IPA-2609-01", "3200", "3200"], ["IPA-2611-02", "1800", "3200"]]);
    expect((await api.suggestFefo({ product_id: ipa, quantity: "7000" })).shortfall).toBe("600");
    const rice = await api.suggestFefo({ product_id: (await api.lot(lotId(4))).product_id, quantity: "10" });
    expect([rice.shortfall, rice.skipped.map((s) => [s.ref, s.reason, s.reason_label])]).toEqual(["10", [["RCE-2512-07", "expired", "Expired"]]]);
    const acid = await api.suggestFefo({ product_id: (await api.lot(lotId(5))).product_id, quantity: "1" });
    expect(acid.skipped).toEqual([expect.objectContaining({ reason: "on_hold", reason_label: "On hold" })]);
    expect((await err(api.suggestFefo({ product_id: ipa, quantity: "0" }))).code).toBe("quantity");
    expect((await err(api.suggestFefo({ product_id: whId(1), quantity: "1" }))).code).toBe("product_not_found");
  });

  it("needs trade:write to change stock", async () => {
    setMockPermissions(["trade:read"]);
    expect((await err(api.allocate(lotId(2), { sales_order_line_id: lotId(1), quantity: "1" }, 1))).status).toBe(403);
    expect((await err(api.createLot({ product_id: lotId(1), location_id: whId(1), quantity: "1", reason: "x", destination: "warehouse" }))).status).toBe(403);
  });
});
