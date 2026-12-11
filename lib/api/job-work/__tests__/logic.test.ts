import { describe, expect, it } from "vitest";
import { balanceOf, checkIssueForm, checkOrderForm, checkReceiptLines, lossPct, pctText, receiptNeedsLocation, statusAfterReceipt, type Settlement } from "../logic";
import type { JobWorkIssue } from "../types";

const issueFact = { id: "i1", product_id: "p1", unit: "KGM", quantity: "5000" };
const settle = (kind: Settlement["kind"], quantity: string, loss = "0"): Settlement => ({ issue_id: "i1", kind, quantity, loss });
const opts = { allowedLossPct: "3", receivedOutput: "4750", expectedOutput: "4800", outputUnit: "KGM" };

describe("ac2_balance_and_loss", () => {
  it("computes loss % of what was sent to four places and prints it trimmed", () => {
    expect(lossPct("190", "5000")).toBe("3.8000");
    expect(lossPct("1", "3")).toBe("33.3333");
    expect(pctText("3.8000")).toBe("3.8");
    expect(pctText("33.3333")).toBe("33.33");
    expect(lossPct("5", "0")).toBe("0.0000");
  });

  it("warns when the loss is above the allowed loss and is ok at the limit", () => {
    const over = balanceOf([issueFact], [settle("output", "4750", "190"), settle("scrap", "60")], opts);
    expect(over.result).toBe("warn");
    expect(over.loss_pct).toBe("3.8000");
    expect(over.open).toBe("0");
    const at = balanceOf([issueFact], [settle("output", "4700", "150"), settle("scrap", "150")], opts);
    expect(at.loss_pct).toBe("3.0000");
    expect(at.result).toBe("ok");
  });

  it("leaves the totals empty when materials are counted in different units", () => {
    const b = balanceOf([issueFact, { id: "i2", product_id: "p2", unit: "MTR", quantity: "100" }], [], opts);
    expect(b.unit).toBeNull();
    expect(b.sent).toBeNull();
    expect(b.materials).toHaveLength(2);
  });

  it("moves to completed only when the output is in and no material is left", () => {
    expect(statusAfterReceipt("issued", "4800", "4800", false)).toBe("completed");
    expect(statusAfterReceipt("issued", "4800", "4800", true)).toBe("partly_received");
    expect(statusAfterReceipt("issued", "10", "4800", true)).toBe("partly_received");
    expect(statusAfterReceipt("issued", "0", "4800", true)).toBe("issued");
  });
});

describe("ac1_checks", () => {
  it("refuses more than the lot has free and names the lot and the free quantity", () => {
    const problems = checkIssueForm({ product_id: "p", quantity: "7000", unit: "KGM", issued_on: "2026-01-01" }, "2026-01-02", { ref: "BP550-2610", available: "6000", unit: "KGM" });
    expect(problems).toEqual([{ code: "lot_insufficient", field: "quantity", params: { lot: "BP550-2610", available: "6000", unit: "KGM" } }]);
    expect(checkIssueForm({ product_id: "p", quantity: "6000", unit: "KGM", issued_on: "2026-01-01" }, "2026-01-02", { ref: "x", available: "6000", unit: "KGM" })).toEqual([]);
  });

  it("refuses a future issue date and a missing quantity", () => {
    const codes = checkIssueForm({ product_id: "p", quantity: "", unit: "KGM", issued_on: "2026-02-01" }, "2026-01-02").map((p) => p.code);
    expect(codes).toEqual(["quantity_positive", "future_date"]);
  });

  it("checks the order header: charge needs basis and currency together, loss between 0 and 100", () => {
    const ok = { job_worker_id: "w", process: "Dyeing", output_product_id: "p", output_quantity: "10", output_unit: "MTR", allowed_loss_pct: "3", charge_amount: "", charge_basis: "", currency: "" };
    expect(checkOrderForm(ok)).toEqual([]);
    expect(checkOrderForm({ ...ok, charge_amount: "5" }).map((p) => p.code)).toEqual(["charge_incomplete"]);
    expect(checkOrderForm({ ...ok, allowed_loss_pct: "101" }).map((p) => p.code)).toEqual(["loss_pct_range"]);
  });

  it("stops a receipt settling more than is open on an issue, across lines", () => {
    const issue = { id: "i1", open_quantity: "100", unit: "KGM" } as JobWorkIssue;
    const line = { kind: "output" as const, product_id: "p", quantity: "10", unit: "KGM", issue_id: "i1", used: "60", loss: "0" };
    expect(checkReceiptLines([line], [issue], "2026-01-01", "2026-01-02")).toEqual([]);
    const two = checkReceiptLines([line, { ...line, used: "30", loss: "20" }], [issue], "2026-01-01", "2026-01-02");
    expect(two).toEqual([{ code: "issue_balance_exceeded", field: "lines.1.used", params: { open: "40", asked: "50", unit: "KGM" } }]);
  });

  it("requires a positive material used (the API refuses zero) but allows zero loss", () => {
    const issue = { id: "i1", open_quantity: "100", unit: "KGM" } as JobWorkIssue;
    const line = { kind: "output" as const, product_id: "p", quantity: "10", unit: "KGM", issue_id: "i1", used: "", loss: "" };
    expect(checkReceiptLines([line], [issue], "2026-01-01", "2026-01-02").map((p) => [p.code, p.field])).toEqual([["quantity_positive", "lines.0.used"]]);
    expect(checkReceiptLines([{ ...line, used: "0" }], [issue], "2026-01-01", "2026-01-02").map((p) => p.field)).toEqual(["lines.0.used"]);
    expect(checkReceiptLines([{ ...line, used: "5", loss: "0" }], [issue], "2026-01-01", "2026-01-02")).toEqual([]);
  });

  it("needs a location for output unless the material left from a lot", () => {
    const line = { kind: "output" as const, product_id: "p", quantity: "10", unit: "KGM", issue_id: "i1", used: "5", loss: "0" };
    const loose = { id: "i1", open_quantity: "100", unit: "KGM", lot_id: null } as JobWorkIssue;
    const lotted = { ...loose, lot_id: "lot-1" } as JobWorkIssue;
    expect(receiptNeedsLocation([line], [loose])).toBe(true);
    expect(receiptNeedsLocation([line], [lotted])).toBe(false);
    expect(checkReceiptLines([line], [loose], "2026-01-01", "2026-01-02", { location: "" }).map((p) => p.code)).toEqual(["location_required"]);
    expect(checkReceiptLines([line], [loose], "2026-01-01", "2026-01-02", { location: "w1" })).toEqual([]);
  });

  it("accepts a zero charge and refuses a negative one", () => {
    const ok = { job_worker_id: "w", process: "Dyeing", output_product_id: "p", output_quantity: "10", output_unit: "MTR", allowed_loss_pct: "3", charge_amount: "0", charge_basis: "lump_sum", currency: "INR" };
    expect(checkOrderForm(ok)).toEqual([]);
    expect(checkOrderForm({ ...ok, charge_amount: "-1" }).map((p) => p.code)).toEqual(["charge_negative"]);
  });
});
