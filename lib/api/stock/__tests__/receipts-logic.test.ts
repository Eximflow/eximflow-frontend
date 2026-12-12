import { describe, expect, it } from "vitest";
import { apiErrorFrom } from "@/lib/api/core/errors";
import { receiptLineErrors, receiptProgress, toReceiptCreate, type ReceiptLineForm } from "../index";

const header = { purchase_order_id: "po-1", received_on: "2026-12-03", location_id: "w-1", location_label: " Bay 4 " };
const line = (over: Partial<ReceiptLineForm> = {}): ReceiptLineForm => ({ purchase_order_line_id: "pl-1", received_qty: "10", accepted_qty: "10", rejected_qty: "0", ...over });

describe("receipt logic", () => {
  it("to_receipt_create_builds_lot_or_null", () => {
    const body = toReceiptCreate(header, [
      line({ batch_no: "B-1", expiry_date: "2028-11-19", mfg_date: "" }),
      line({ purchase_order_line_id: "pl-2", batch_no: " ", mfg_date: "", expiry_date: null }),
      line({ purchase_order_line_id: "pl-3", received_qty: "5", accepted_qty: "4", rejected_qty: "1", rejection_reason: "Torn" }),
    ]);
    expect(body).toMatchObject({ purchase_order_id: "po-1", destination: "warehouse", location_id: "w-1", location_label: "Bay 4", received_on: "2026-12-03" });
    expect(body.lines[0].lot).toEqual({ batch_number: "B-1", manufactured_on: null, expires_on: "2028-11-19" });
    expect(body.lines[1].lot).toBeNull();
    expect(body.lines[2]).toMatchObject({ rejected_qty: "1", rejection_reason: "Torn", lot: null });
    // No lot number and no unit: the backend numbers lots and quantities are in the PO line's unit.
    expect(JSON.stringify(body)).not.toMatch(/lot_no|"unit"/);
  });

  it("receipt_line_errors_maps_both_shapes", () => {
    // Request validation: errors[] keyed lines.N.<field>.
    const validation = apiErrorFrom({ title: "Validation error", status: 422, detail: "Invalid", details: null, errors: [{ loc: ["body", "lines", 1, "accepted_qty"], msg: "Input should be greater than or equal to 0", type: "x" }] });
    expect(receiptLineErrors(validation)).toEqual({ 1: { field: "accepted_qty", message: "Input should be greater than or equal to 0" } });
    // Business errors: details.line is 1-based and the sentence is the problem's detail.
    for (const code of ["po_line_not_found", "quantities_dont_add_up", "rejection_reason", "expired_on_receipt", "over_receipt"]) {
      const e = apiErrorFrom({ title: "x", status: code === "over_receipt" ? 409 : 422, detail: `Line 2: ${code}`, details: { code, line: 2 } });
      expect(receiptLineErrors(e)).toEqual({ 1: { message: `Line 2: ${code}` } });
    }
    // Errors that are not about a line stay out; so does anything that isn't an API error.
    expect(receiptLineErrors(apiErrorFrom({ title: "x", status: 409, detail: "d", details: { code: "po_not_receivable", status: "draft" } }))).toEqual({});
    expect(receiptLineErrors(new Error("boom"))).toEqual({});
  });

  it("progress_sums_decimal4_details", () => {
    const d = (qty: string) => ({ purchase_order_line_id: "a", received_qty: qty, accepted_qty: qty, rejected_qty: "0.0000" }) as never;
    const p = receiptProgress([{ id: "a", quantity: "16000.0000" }], [{ status: "posted", lines: [d("15950.0000")] }]);
    expect(p[0]).toMatchObject({ accepted: "15950", outstanding: "50", state: "partial" });
    const none = receiptProgress([{ id: "a", quantity: "10.0000" }], [{ status: "posted", lines: [d("0.0000")] }]);
    expect(none[0].state).toBe("none");
  });
});
