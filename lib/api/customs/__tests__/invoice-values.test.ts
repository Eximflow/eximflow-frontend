import { expect, it } from "vitest";
import { invoiceValues } from "../invoice-values";

const ci = (master: Record<string, unknown>) => invoiceValues({
  document_type_code: "CI", status: "proposed", data: { master: { currency: "USD", incoterm: "CIF", ...master } },
});

it.each([
  [null, "14900.00"], ["4470.0000", "10430.00"], ["15000", "0.00"],
])("uses the saved CIF total and only its actual advance of %s for drawing", (advance, drawn) => {
  expect(ci({ totals: { total: "14900.00", freight: "550", insurance: "50" }, lines: [{ amount: "14300" }], advance_received: advance }))
    .toEqual({ currency: "USD", incoterm: "CIF", gross: "14900.00", drawn });
});

it("mirrors line-by-line currency rounding and never sums an incomplete invoice", () => {
  expect(ci({ lines: [{ amount: "1.005" }, { amount: "2.005" }] })?.gross).toBe("3.02");
  expect(ci({ lines: [{ amount: "1" }, { amount: null }] })).toBeNull();
  expect(ci({ totals: { total: "invalid" }, lines: [{ amount: "1" }] })).toBeNull();
  expect(ci({ totals: { total: "1" }, advance_received: "unknown" })).toBeNull();
});
