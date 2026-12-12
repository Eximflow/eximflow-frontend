import { beforeEach, describe, expect, it } from "vitest";
import type { ApiError } from "@/lib/api/core/errors";
import { resetProductsMock, setMockPermissions } from "@/lib/api/products";
import { fixtureId, todayIso } from "@/lib/api/products/mock-kit";
import { resetPurchasingMock } from "@/lib/api/purchasing";
import { poId } from "@/lib/api/purchasing/fixtures";
import { mockStockApi as api, resetStockMock, type GoodsReceiptCreate } from "../index";
import { grnId, whId } from "../fixtures";

const poLine = (n: number) => fixtureId(0x42, n);
const today = todayIso();
const base = { destination: "warehouse", location_id: whId(1), received_on: today } as const;
const ok = (n: number, qty = "10", over: Record<string, unknown> = {}) => ({ purchase_order_line_id: poLine(n), received_qty: qty, accepted_qty: qty, rejected_qty: "0", ...over });
const post = (po: number, lines: GoodsReceiptCreate["lines"], head: Partial<GoodsReceiptCreate> = {}) => api.createReceipt({ ...base, purchase_order_id: poId(po), lines, ...head });

async function err(p: Promise<unknown>): Promise<ApiError> {
  try {
    await p;
  } catch (e) {
    return e as ApiError;
  }
  throw new Error("expected an error");
}

beforeEach(() => {
  resetProductsMock();
  resetPurchasingMock();
  resetStockMock();
  setMockPermissions(null);
});

describe("goods receipts mock follows the backend", () => {
  it("ac7_create_check_order", async () => {
    // 0. permission, 1. request validation.
    setMockPermissions(["trade:read"]);
    expect((await err(post(3, [ok(4)]))).status).toBe(403);
    setMockPermissions(null);
    expect((await err(post(3, [ok(4)], { location_id: null }))).fieldErrors).toHaveProperty("body");
    expect((await err(post(3, [ok(4, "0")]))).fieldErrors).toHaveProperty("lines.0.received_qty");
    expect((await err(post(3, [ok(4, "5", { accepted_qty: "-1" })]))).fieldErrors).toHaveProperty("lines.0.accepted_qty");
    // 1. the purchase order: missing or archived (PO-11), then 2. not receivable.
    expect((await err(post(11, [ok(1)]))).code).toBe("po_not_found");
    const draft = await err(post(1, [ok(1)]));
    expect([draft.status, draft.code, draft.problem.details?.status]).toEqual([409, "po_not_receivable", "draft"]);
    // 3. the date, 4. the location; both come before any line.
    const future = await err(post(3, [ok(99)], { received_on: "2999-01-01" }));
    expect([future.status, future.code]).toEqual([422, "future_date"]);
    const place = await err(post(3, [ok(99)], { location_id: fixtureId(0x61, 99) }));
    expect([place.status, place.code, place.problem.details?.location_id]).toEqual([422, "location_invalid", fixtureId(0x61, 99)]);
    // 5. per line, in order, stopping at the first failing line: a (not on the PO), b (adds up), c (reason), d (expired).
    const a = await err(post(3, [ok(4), ok(1, "5", { accepted_qty: "1" })]));
    expect([a.status, a.code, a.problem.details?.line]).toEqual([422, "po_line_not_found", 2]);
    const b = await err(post(3, [ok(4, "10", { accepted_qty: "9", rejected_qty: "0" })]));
    expect([b.code, b.problem.details?.line]).toEqual(["quantities_dont_add_up", 1]);
    const c = await err(post(3, [ok(4), ok(4, "10", { accepted_qty: "9", rejected_qty: "1" })]));
    expect([c.code, c.problem.details?.line]).toEqual(["rejection_reason", 2]);
    const d = await err(post(3, [ok(4, "10", { lot: { expires_on: "2020-01-01" } })]));
    expect([d.code, d.problem.details?.line]).toEqual(["expired_on_receipt", 1]);
    expect((await err(post(3, [ok(4, "10", { lot: { manufactured_on: "2026-02-01", expires_on: "2026-01-01" } })]))).fieldErrors).toHaveProperty("lines.0.lot");
    // 6. over-receipt is a 409 and is checked after every line passed step 5 (PO-26-0033 white poplin: 8,000 ordered, 4,900 accepted, up to 8,400).
    const over = await err(post(3, [ok(4, "3600"), ok(1, "1")]));
    expect(over.code).toBe("po_line_not_found");
    const o = await err(post(3, [ok(4, "3600")]));
    expect([o.status, o.code]).toEqual([409, "over_receipt"]);
    expect(o.problem.details).toMatchObject({ line: 1, received: "8500", ordered: "8000", unit: "MTR" });
    // Duplicate PO lines in one receipt are allowed and sum: 2 x 1,800 goes over, 2 x 1,000 posts.
    expect((await err(post(3, [ok(4, "1800"), ok(4, "1800")]))).code).toBe("over_receipt");
    const dup = await post(3, [ok(4, "1000"), ok(4, "1000")], { received_on: undefined });
    expect(dup).toMatchObject({ status: "posted", received_on: today, location_id: whId(1) });
    expect(dup.lines.map((l) => l.line_no)).toEqual([1, 2]);
    // Accepted goods become available lots numbered LOT-yy-nnnn; a rejected-only line has no lot.
    const rejOnly = await post(2, [ok(2, "50", { accepted_qty: "0", rejected_qty: "50", rejection_reason: "Wet" }), ok(2, "10", { lot: { batch_number: "B-1", expires_on: "2999-01-01" }, unit: undefined })]);
    expect(rejOnly.lines[0].lot_id).toBeNull();
    expect(rejOnly.lines[1].lot_ref).toBe(`LOT-${today.slice(2, 4)}-${rejOnly.lines[1].lot_ref!.slice(7)}`);
    expect(rejOnly.lines[1].lot_ref).toMatch(/^LOT-\d{2}-\d{4}$/);
    expect(await api.lot(rejOnly.lines[1].lot_id!)).toMatchObject({ status: "available", source: "receipt", batch_number: "B-1", on_hand_qty: "10", goods_receipt_id: rejOnly.id });
  });

  it("ac7_reverse_check_order", async () => {
    const used = await api.receipt(grnId(1));
    const fresh = await api.receipt(grnId(2));
    // 0. permission; 1. a blank reason is request validation (before anything is looked up).
    setMockPermissions(["trade:read"]);
    expect((await err(api.reverseReceipt(fresh.id, "x", fresh.version))).status).toBe(403);
    setMockPermissions(null);
    const blank = await err(api.reverseReceipt("missing", "  ", 1));
    expect([blank.status, blank.fieldErrors]).toEqual([422, expect.objectContaining({ reason: expect.any(String) })]);
    // 2. not found, 3. a stale If-Match, 4. in-use lots.
    expect((await err(api.reverseReceipt(fixtureId(0x62, 99), "x", 1))).status).toBe(404);
    const stale = await err(api.reverseReceipt(fresh.id, "Wrong PO", 7));
    expect([stale.status, stale.problem.details?.current_version]).toEqual([412, 1]);
    const inUse = await err(api.reverseReceipt(used.id, "Wrong PO", used.version));
    expect([inUse.status, inUse.code, inUse.problem.details?.refs]).toEqual([409, "lots_in_use", ["CRD-2611-A"]]);
    // A reversal zeroes the lots and records when; reversing again is 409 already_reversed (after the version check).
    const rev = await api.reverseReceipt(fresh.id, " Wrong warehouse ", fresh.version);
    expect(rev).toMatchObject({ status: "reversed", reversal_reason: "Wrong warehouse", version: 2 });
    expect(rev.reversed_at).not.toBeNull();
    expect(rev.reversed_by).toEqual(expect.any(String));
    expect((await api.lot(fresh.lines[0].lot_id!)).status).toBe("reversed");
    expect((await err(api.reverseReceipt(fresh.id, "again", 1))).status).toBe(412);
    expect((await err(api.reverseReceipt(fresh.id, "again", 2))).code).toBe("already_reversed");
    // Update: reversed (409) comes before If-Match; then 412; an empty body is a 422.
    expect((await err(api.updateReceipt(fresh.id, { notes: "n" }, 99))).code).toBe("receipt_reversed");
    expect((await err(api.updateReceipt(used.id, { notes: "n" }, 99))).status).toBe(412);
    expect((await err(api.updateReceipt(used.id, {}, 1))).status).toBe(422);
    expect((await err(api.updateReceipt(used.id, {}, 1))).fieldErrors).toHaveProperty("body");
    expect(await api.updateReceipt(used.id, { delivery_reference: "DN-9", location_label: "Bay 2" }, 1)).toMatchObject({ delivery_reference: "DN-9", location_label: "Bay 2", version: 2, received_on: used.received_on });
  });

  it("ac7_list_rows_have_no_lines", async () => {
    const page = await api.receipts();
    expect(page.items.length).toBeGreaterThan(1);
    for (const r of page.items) expect(r).not.toHaveProperty("lines");
    expect(page.items.map((r) => r.ref)).toEqual(["GRN-26-0014", "GRN-26-0011"]);
    // Filters: status is an array, `q` matches the receipt number and the delivery reference only.
    expect((await api.receipts({ status: ["reversed"] })).items).toEqual([]);
    expect((await api.receipts({ status: ["posted", "reversed"] })).items).toHaveLength(2);
    expect((await api.receipts({ q: "0011" })).items.map((r) => r.ref)).toEqual(["GRN-26-0011"]);
    expect((await api.receipts({ q: "PO-26-0037" })).items).toEqual([]);
    await api.updateReceipt(grnId(2), { delivery_reference: "DN-77" }, 1);
    expect((await api.receipts({ q: "dn-77" })).items.map((r) => r.ref)).toEqual(["GRN-26-0014"]);
    expect((await api.receipts({ purchase_order_id: poId(7) })).items.map((r) => r.ref)).toEqual(["GRN-26-0011"]);
    expect((await api.receipt(grnId(2))).lines.length).toBe(1);
    expect((await err(api.receipt(fixtureId(0x62, 99)))).status).toBe(404);
  });
});
