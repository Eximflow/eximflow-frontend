import { describe, expect, it } from "vitest";
import { runningTotals, toPoGridRows, toPoLinesIn, validatePoGrid, type PoGridRow } from "../logic";

const row = (o: Partial<PoGridRow> = {}): PoGridRow => ({ key: "k", product_id: "p1", description: "Pepper", quantity: "100", unit: "KGM", packing: "", unit_price: "6.5", discount_pct: "0", sales_order_line_id: null, ...o });
const header = { currency: "USD", incoterm: "FOB" as const, freight_amount: null, insurance_amount: null, insurance_rate_pct: null, insurance_cover_pct: "110", discount_pct: null, discount_amount: null };

describe("purchase order lines grid", () => {
  it("maps lines to rows and back, keeping empty prices empty", () => {
    const rows = toPoGridRows([
      { id: "b", line_no: 2, product_id: "p2", description: "B", quantity: "5", unit: "C62", packing: null, unit_price: null, discount_pct: "0", line_amount: null, line_discount: null, line_total: null, sales_order_line_id: null, received_qty: "0", accepted_qty: "0", rejected_qty: "0", balance_qty: "5" },
      { id: "a", line_no: 1, product_id: "p1", description: "A", quantity: "10.000000", unit: "KGM", packing: "Bag", unit_price: "2.5", discount_pct: "5.0000", line_amount: "25.00", line_discount: "1.25", line_total: "23.75", sales_order_line_id: "s1", received_qty: "0", accepted_qty: "0", rejected_qty: "0", balance_qty: "10" },
    ]);
    expect(rows.map((r) => r.key)).toEqual(["a", "b"]);
    expect(toPoLinesIn([...rows, row({ product_id: null })])).toEqual([
      { product_id: "p1", description: "A", quantity: "10", unit: "KGM", packing: "Bag", unit_price: "2.5", discount_pct: "5" },
      { product_id: "p2", description: "B", quantity: "5", unit: "C62", packing: null, unit_price: null, discount_pct: "0" },
    ]);
  });

  it("flags bad cells", () => {
    const issues = validatePoGrid([row(), row({ product_id: null, description: " ", quantity: "0", unit: "", unit_price: "-1", discount_pct: "120" }), row({ unit_price: "1.23456" })], "USD");
    expect(issues.map((i) => [i.row, i.column, i.code])).toEqual([
      [1, "product", "product_required"],
      [1, "description", "description_required"],
      [1, "quantity", "quantity_not_positive"],
      [1, "unit", "unit_required"],
      [1, "unit_price", "negative_amount"],
      [1, "discount_pct", "percent_out_of_range"],
      [2, "unit_price", "price_too_precise"],
    ]);
  });

  it("keeps a running total, or says what's missing", () => {
    const r = runningTotals([row(), row({ key: "2", quantity: "50", unit_price: "7.25", discount_pct: "2" }), row({ key: "3", product_id: null })], header);
    expect(r.status === "complete" && r.totals.total).toBe("1005.25");
    const missing = runningTotals([row({ unit_price: "" })], { ...header, incoterm: "CFR" });
    expect(missing).toMatchObject({ status: "incomplete", missing: ["price:1", "freight"] });
  });
});
