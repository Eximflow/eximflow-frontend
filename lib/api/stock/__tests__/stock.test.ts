import { beforeEach, describe, expect, it } from "vitest";
import type { ApiError } from "@/lib/api/core/errors";
import { resetProductsMock, setMockPermissions } from "@/lib/api/products";
import { specFixtures } from "@/lib/api/products/fixtures";
import { mockPurchasingApi, resetPurchasingMock } from "@/lib/api/purchasing";
import { poId, SALES_ORDERS, SHIPMENTS } from "@/lib/api/purchasing/fixtures";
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

beforeEach(() => {
  resetProductsMock();
  resetPurchasingMock();
  resetStockMock();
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
    expect(allocationIssue(lot, "61", TODAY)).toMatchObject({ code: "insufficient_stock", params: { free: "60" } });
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
    expect((await err(api.createReceipt({ ...base, purchase_order_id: poId(3), lines: [{ purchase_order_line_id: poLine(4), received_qty: "10", accepted_qty: "9", rejected_qty: "0" }] }))).code).toBe("quantities_dont_add_up");
    const mismatch = await err(api.createReceipt({ ...base, purchase_order_id: poId(3), lines: [{ purchase_order_line_id: poLine(4), received_qty: "10", accepted_qty: "9", rejected_qty: "0" }] }));
    expect(mismatch.problem.details?.line).toBe(1);
    expect((await err(api.createReceipt({ ...base, purchase_order_id: poId(3), lines: [{ purchase_order_line_id: poLine(1), received_qty: "1", accepted_qty: "1", rejected_qty: "0" }] }))).code).toBe("po_line_not_found");
    const unknown = await err(api.createReceipt({ ...base, purchase_order_id: poId(3), lines: [{ purchase_order_line_id: poLine(1), received_qty: "1", accepted_qty: "1", rejected_qty: "0" }] }));
    expect(unknown.problem.details?.line).toBe(1);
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

  it("reserves free released stock and releases it", async () => {
    const after = await api.allocate(lotId(3), { subject_type: "shipment", subject_id: SHIPMENTS[2].id, quantity: "500" });
    expect(after).toMatchObject({ allocated_qty: "1700", available_qty: "280" });
    expect(after.allocations.at(-1)).toMatchObject({ quantity: "500", target: "shipment_line", target_ref: "EXP-0433", status: "active" });
    expect((await err(api.allocate(lotId(3), { subject_type: "shipment", subject_id: SHIPMENTS[2].id, quantity: "281" }))).fieldErrors).toEqual({ quantity: "insufficient_stock" });
    expect((await err(api.allocate(lotId(4), { subject_type: "sales_order", subject_id: SALES_ORDERS[1].id, quantity: "1" }))).code).toBe("lot_expired");
    const released = await api.deallocate(lotId(3), after.allocations.at(-1)!.id);
    expect(released.allocated_qty).toBe("1200");
  });

  it("won't fail a reserved lot; an inspection sets QC on its lots", async () => {
    const crd = await api.lot(lotId(3));
    expect((await err(api.updateLot(crd.id, { qc_status: "failed" }, crd.version))).code).toBe("lot_allocated");
    const ins = await api.createInspection({ agency: "Bureau Tropical Inspections", inspected_on: "2026-11-30", lot_ids: [lotId(6)], result: "passed" });
    expect(ins.lot_nos).toEqual(["CPW-W-2612"]);
    expect((await api.lot(lotId(6))).status).toBe("available");
    expect((await err(api.createInspection({ agency: "X", inspected_on: "2026-11-30", lot_ids: [lotId(7)], result: "failed" }))).code).toBe("lot_allocated");
    expect((await api.inspections({ lot_id: lotId(6) })).map((i) => i.ref)).toEqual([ins.ref]);
  });

  it("creates opening stock and records CoA results with versions", async () => {
    const lot = await api.createLot({ product_id: fixtureId(0x11, 9), warehouse_id: whId(4), lot_no: "GVT-OPEN-1", quantity: "288" });
    expect(lot).toMatchObject({ unit: "MTK", status: "on_hold", on_hand_qty: "288", available_qty: "0" });
    expect((await err(api.createLot({ product_id: fixtureId(0x11, 9), warehouse_id: whId(4), lot_no: "GVT-OPEN-1", quantity: "1" }))).code).toBe("lot_no_taken");
    const next = await api.updateLot(lot.id, { results: [{ spec_id: "s", value: "1", text_value: null }], qc_status: "passed" }, lot.version);
    expect(next).toMatchObject({ version: 2, status: "available" });
    expect((await api.lotCoa(lot.id)).results).toHaveLength(1);
    expect((await err(api.updateLot(lot.id, { batch_no: "x" }, lot.version))).status).toBe(412);
  });

  it("needs trade:write to change stock", async () => {
    setMockPermissions(["trade:read"]);
    expect((await err(api.allocate(lotId(2), { subject_type: "sales_order", subject_id: SALES_ORDERS[0].id, quantity: "1" }))).status).toBe(403);
  });
});
