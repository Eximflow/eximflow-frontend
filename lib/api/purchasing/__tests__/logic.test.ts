import { describe, expect, it } from "vitest";
import {
  advanceIssue,
  advancesTotal,
  canTransition,
  cargoReadyTone,
  chargeRules,
  issueWarnings,
  minorUnits,
  nextActions,
  priceLine,
  priceOrder,
  purchaseOrderGuards,
  totalsByCurrency,
  transitionIssue,
  updateIssue,
} from "../logic";

describe("status machine (order_states.py)", () => {
  it("allows only the table's moves and wants a reason to cancel", () => {
    expect(canTransition("draft", "issued")).toBe(true);
    expect(canTransition("draft", "acknowledged")).toBe(false);
    expect(canTransition("issued", "dispatched")).toBe(true);
    expect(canTransition("dispatched", "cancelled")).toBe(false);
    expect(canTransition("closed", "draft")).toBe(false);
    expect(transitionIssue("ready", "issued")).toMatchObject({ code: "bad_transition", params: { current: "Ready", target: "Issued" } });
    expect(transitionIssue("issued", "cancelled", " ")).toMatchObject({ code: "reason_required" });
    expect(transitionIssue("issued", "cancelled", "Buyer cancelled")).toBeNull();
  });

  it("knows the next step per status", () => {
    expect(nextActions("draft").primary).toBe("issued");
    expect(nextActions("issued").primary).toBe("acknowledge");
    expect(nextActions("dispatched")).toEqual({ primary: "closed", others: [] });
    expect(nextActions("cancelled").primary).toBeNull();
  });

  it("guards edits like the API", () => {
    expect(updateIssue({ status: "issued", archived_at: null }, { cargo_ready_date: "2027-01-01" })).toBeNull();
    expect(updateIssue({ status: "issued", archived_at: null }, { payment_terms: "60 days" })).toMatchObject({ code: "not_editable" });
    expect(updateIssue({ status: "closed", archived_at: null }, { notes: "x" })).toMatchObject({ code: "not_editable" });
    expect(updateIssue({ status: "dispatched", archived_at: null }, { acknowledged_on: "2027-01-01" })).toMatchObject({ code: "ack_status" });
    expect(updateIssue({ status: "draft", archived_at: "x" }, { notes: "x" })).toMatchObject({ code: "subject_archived" });
    expect(updateIssue({ status: "draft", archived_at: null }, { payment_terms: "60 days", lines: [] })).toBeNull();
  });

  it("guards what the record page offers by role", () => {
    const trade = ["trade:read", "trade:write"];
    expect(purchaseOrderGuards({ status: "draft", archived_at: null, costs_visible: true }, trade)).toMatchObject({ canEditLines: true, canArchive: true, canRecordAdvance: false });
    expect(purchaseOrderGuards({ status: "issued", archived_at: null, costs_visible: true }, trade)).toMatchObject({ canEditLines: false, canEditDates: true, canAcknowledge: true, canArchive: false, canCancel: true, canRecordAdvance: false });
    expect(purchaseOrderGuards({ status: "closed", archived_at: null, costs_visible: true }, trade)).toMatchObject({ readOnlyReason: "closed", canEditDates: false });
    expect(purchaseOrderGuards({ status: "issued", archived_at: null, costs_visible: false }, ["trade:read"])).toMatchObject({ costsVisible: false, readOnlyReason: "no_permission" });
  });

  it("warns before issuing an unpriced order", () => {
    expect(issueWarnings({ pricing_status: "incomplete", pricing_missing: ["price:1"], cargo_ready_date: null }).map((i) => i.code)).toEqual(["pricing_incomplete", "cargo_ready_missing"]);
  });
});

describe("order arithmetic (pricing.py)", () => {
  it("knows minor units and Incoterm charge rules", () => {
    expect([minorUnits("USD"), minorUnits("JPY"), minorUnits("KWD"), minorUnits("XAU"), minorUnits("ZZZ")]).toEqual([2, 0, 3, null, null]);
    expect(chargeRules("FOB")).toEqual({ freight: "forbidden", insurance: "forbidden" });
    expect(chargeRules("CFR")).toEqual({ freight: "required", insurance: "forbidden" });
    expect(chargeRules("CIF")).toEqual({ freight: "required", insurance: "required" });
    expect(chargeRules("DAP")).toEqual({ freight: "required", insurance: "optional" });
    expect(chargeRules(null)).toEqual({ freight: "optional", insurance: "optional" });
  });

  it("rounds each line once and sums the printed amounts", () => {
    const r = priceOrder({ currency: "USD", lines: [{ quantity: "3", unit_price: "0.3333" }, { quantity: "3", unit_price: "0.3333" }, { quantity: "1", unit_price: "10.005", discount_pct: "10" }] });
    expect(r.status).toBe("complete");
    if (r.status !== "complete") return;
    expect(r.totals.lines).toEqual([
      { gross: "1.00", discount: "0.00", net: "1.00" },
      { gross: "1.00", discount: "0.00", net: "1.00" },
      { gross: "10.01", discount: "1.00", net: "9.01" },
    ]);
    expect(r.totals.total).toBe("11.01");
    expect(r.totals.exact_total).toBe("11.0043000000");
    expect(r.totals.rounding_difference).toBe("0.0057000000");
  });

  it("prices CIF with insurance from a rate on 110% of CIF", () => {
    const r = priceOrder({ currency: "USD", incoterm: "CIF", lines: [{ quantity: "1000", unit_price: "6.85" }], freight: "420.00", insurance_rate_pct: "0.15" });
    expect(r.status === "complete" && r.totals).toMatchObject({ goods: "6850.00", freight: "420.00", insurance: "12.02", total: "7282.02", insured_value: "8010.22" });
  });

  it("uses the currency's minor unit (JPY 0, KWD 3)", () => {
    const jpy = priceOrder({ currency: "JPY", lines: [{ quantity: "3", unit_price: "333.5" }] });
    expect(jpy.status === "complete" && jpy.totals.total).toBe("1001");
    const kwd = priceOrder({ currency: "KWD", lines: [{ quantity: "7", unit_price: "1.0005" }], discount_amount: "0.125" });
    expect(kwd.status === "complete" && kwd.totals).toMatchObject({ subtotal: "7.004", discount: "0.125", total: "6.879" });
  });

  it("applies a header discount by percent after line discounts", () => {
    const r = priceOrder({ currency: "INR", lines: [{ quantity: "20000", unit_price: "48.75" }], discount_pct: "1" });
    expect(r.status === "complete" && r.totals).toMatchObject({ subtotal: "975000.00", discount: "9750.00", goods: "965250.00", total: "965250.00" });
  });

  it("reports what a draft still misses", () => {
    expect(priceOrder({ currency: "USD", incoterm: "CIF", lines: [{ quantity: "1", unit_price: null }, { quantity: "2", unit_price: "5" }] })).toMatchObject({
      status: "incomplete",
      missing: ["price:1", "freight", "insurance"],
      lines: [null, { gross: "10.00", discount: "0.00", net: "10.00" }],
    });
  });

  it("refuses contradictions with stable codes and the field", () => {
    const code = (r: ReturnType<typeof priceOrder>) => (r.status === "error" ? [r.issue.code, r.issue.field] : r.status);
    expect(code(priceOrder({ currency: "USD", lines: [] }))).toEqual(["no_lines", "lines"]);
    expect(code(priceOrder({ currency: "ZZZ", lines: [{ quantity: "1", unit_price: "1" }] }))).toEqual(["unknown_currency", "currency"]);
    expect(code(priceOrder({ currency: "USD", lines: [{ quantity: "0", unit_price: "1" }] }))).toEqual(["quantity_not_positive", "lines.0.quantity"]);
    expect(code(priceOrder({ currency: "USD", lines: [{ quantity: "1", unit_price: "1", currency: "EUR" }] }))).toEqual(["currency_mismatch", "lines.0.currency"]);
    expect(code(priceOrder({ currency: "USD", lines: [{ quantity: "1", unit_price: "1", discount_pct: "101" }] }))).toEqual(["percent_out_of_range", "lines.0.discount_pct"]);
    expect(code(priceOrder({ currency: "USD", incoterm: "FOB", lines: [{ quantity: "1", unit_price: "1" }], freight: "5" }))).toEqual(["freight_not_allowed", "freight_amount"]);
    expect(code(priceOrder({ currency: "USD", incoterm: "CFR", lines: [{ quantity: "1", unit_price: "1" }], freight: "0" }))).toEqual(["freight_required", "freight_amount"]);
    expect(code(priceOrder({ currency: "USD", lines: [{ quantity: "1", unit_price: "1" }], discount_pct: "5", discount_amount: "1" }))).toEqual(["discount_both", "discount_amount"]);
    expect(code(priceOrder({ currency: "USD", lines: [{ quantity: "1", unit_price: "1" }], discount_amount: "2" }))).toEqual(["discount_exceeds_subtotal", "discount_amount"]);
    expect(code(priceOrder({ currency: "USD", lines: [{ quantity: "1", unit_price: "1" }], freight: "1.005" }))).toEqual(["too_precise", "freight_amount"]);
    expect(code(priceOrder({ currency: "USD", incoterm: "CIF", lines: [{ quantity: "1", unit_price: "1" }], freight: "1", insurance: "1", insurance_rate_pct: "0.1" }))).toEqual(["insurance_both", "insurance_rate_pct"]);
    expect(code(priceOrder({ currency: "USD", incoterm: "CIP", lines: [{ quantity: "1", unit_price: "1" }], freight: "1", insurance_rate_pct: "0.1", insurance_cover_pct: "250" }))).toEqual(["cover_out_of_range", "insurance_cover_pct"]);
  });

  it("prices a single line for a draft", () => {
    expect(priceLine({ quantity: "2.5", unit_price: "3.3333", discount_pct: "5" }, "EUR")).toEqual({ gross: "8.33", discount: "0.42", net: "7.91" });
    expect(priceLine({ quantity: "1", unit_price: null }, "EUR")).toBeNull();
  });
});

describe("boards, rows and advances", () => {
  it("totals per currency, never across", () => {
    expect(totalsByCurrency([{ currency: "USD", total_amount: "10.50" }, { currency: "INR", total_amount: "100" }, { currency: "USD", total_amount: "0.25" }, { currency: "USD", total_amount: null }])).toEqual([
      { currency: "USD", amount: "10.75" },
      { currency: "INR", amount: "100.00" },
    ]);
  });

  it("tones the cargo-ready countdown", () => {
    expect([cargoReadyTone(null), cargoReadyTone(10), cargoReadyTone(7), cargoReadyTone(-1)]).toEqual(["neutral", "neutral", "warn", "block"]);
  });

  it("checks an advance against what's left", () => {
    const order = { currency: "INR", total_amount: "1000.00" };
    expect(advancesTotal([{ amount: "300", currency: "INR", status: "recorded" }, { amount: "100", currency: "INR", status: "cancelled" }, { amount: "50", currency: "INR", status: "drafted" }], "INR")).toBe("350.00");
    expect(advanceIssue({ amount: "0", currency: "INR" }, order, "0")).toMatchObject({ code: "amount_positive" });
    expect(advanceIssue({ amount: "1.005", currency: "INR" }, order, "0")).toMatchObject({ code: "too_precise" });
    expect(advanceIssue({ amount: "10", currency: "USD" }, order, "0")).toMatchObject({ code: "currency_mismatch" });
    expect(advanceIssue({ amount: "700", currency: "INR" }, order, "350.00")).toMatchObject({ code: "advance_exceeds_total", params: { left: "650.00" } });
    expect(advanceIssue({ amount: "650", currency: "INR" }, order, "350.00")).toBeNull();
  });

  it("payment actions need finance:write alone", () => {
    const po = { status: "issued", archived_at: null, costs_visible: true } as const;
    expect(purchaseOrderGuards(po, new Set(["trade:write"])).canRecordAdvance).toBe(false);
    expect(purchaseOrderGuards(po, new Set(["trade:write"])).canEditLines).toBe(false);
    expect(purchaseOrderGuards(po, new Set(["finance:write"])).canRecordAdvance).toBe(true);
  });
});
