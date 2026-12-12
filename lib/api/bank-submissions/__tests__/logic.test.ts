import { describe, expect, it } from "vitest";
import {
  acceptanceRefusal,
  allowedMoves,
  bucketOf,
  canAccept,
  coveringLetter,
  discrepancyFees,
  discrepancyMoves,
  discrepancyUpdateRefusal,
  drawdownDue,
  drawdownRefusal,
  drawdownStatus,
  facilityFigures,
  lockedFields,
  moveForm,
  moveRefusal,
  newBillIssues,
  newDiscrepancyRefusal,
  prefillAmount,
  presentationWarnings,
  registerSummary,
  routeForPaymentMethod,
  shortfall,
  submissionRow,
  suggestedMaturity,
  tenorBasis,
} from "../logic";
import type { BankSubmission } from "../types";

const TODAY = "2026-12-02";

function bill(o: Partial<BankSubmission> = {}): BankSubmission {
  return {
    id: "b1",
    ref: "BS-26-0001",
    route: "da",
    status: "accepted",
    status_reason: null,
    status_since: "2026-11-01T00:00:00Z",
    lc_id: null,
    lc_number: null,
    bank_id: "bank",
    bank_name: "Harbour Bank",
    drawee_id: "d",
    drawee_name: "Demo Teintures SAS",
    credit_account_id: "acct",
    credit_account_label: null,
    counterparty_bank: null,
    currency: "EUR",
    amount: "85600.00",
    tenor_days: 60,
    tenor_text: "60 DAYS FROM BILL OF LADING DATE",
    bank_reference: "FBC/1",
    notes: null,
    submitted_on: "2026-10-01",
    forwarded_on: "2026-10-02",
    acceptance_date: "2026-10-10",
    acceptance_ref: "ACC",
    maturity_date: "2026-11-29",
    settled_on: null,
    settled_amount: null,
    created_at: "2026-10-01T00:00:00Z",
    updated_at: "2026-10-01T00:00:00Z",
    version: 3,
    open_discrepancies: 0,
    overdue: true,
    days_to_maturity: -3,
    shipments: [{ shipment_id: "s1", ref: "EXP-0390" }],
    documents: [{ document_id: "d1", file_name: "Invoice.pdf", document_type_code: "CI", originals: 2, copies: null }],
    discrepancies: [],
    warnings: [],
    transitions: [],
    ...o,
  };
}

describe("status machine", () => {
  it("allows the backend's moves only, with reasons and dates", () => {
    expect(moveRefusal("draft", "submitted", { hasDate: true })).toBeNull();
    expect(moveRefusal("draft", "submitted", { hasDate: false })).toBe("date_required");
    expect(moveRefusal("draft", "forwarded", { hasDate: true })).toBe("illegal_transition");
    expect(moveRefusal("submitted", "accepted", { hasDate: true })).toBe("use_acceptance");
    expect(moveRefusal("forwarded", "refused", { hasDate: false })).toBe("reason_required");
    expect(moveRefusal("forwarded", "cancelled", { hasDate: false, reason: "x" })).toBe("illegal_transition");
    expect(moveRefusal("accepted", "settled", { hasDate: true })).toBeNull();
    expect(moveRefusal("settled", "refused", { hasDate: false, reason: "x" })).toBe("illegal_transition");
  });

  it("offers acceptance for usance bills with the bank", () => {
    expect(allowedMoves("submitted", "da", 0)).toEqual(["forwarded", "accepted", "settled", "refused", "cancelled"]);
    expect(allowedMoves("submitted", "dp", 0)).toEqual(["forwarded", "settled", "refused", "cancelled"]);
    expect(allowedMoves("forwarded", "lc", 60)).toEqual(["accepted", "settled", "refused"]);
    expect(canAccept("draft", "da", 60)).toBe(false);
    expect(moveForm("settled")).toEqual({ date: true, reference: false, amount: true, reason: false, maturity: false });
  });

  it("locks terms once the bill is with the bank", () => {
    expect(lockedFields("draft", ["amount", "bank_id"])).toEqual([]);
    expect(lockedFields("submitted", ["amount", "notes", "bank_reference"])).toEqual(["amount"]);
    expect(lockedFields("settled", ["notes", "documents"])).toEqual(["documents"]);
  });
});

describe("acceptance and maturity (BNK-04)", () => {
  it("reads the tenor's basis and suggests the maturity", () => {
    expect(tenorBasis("AT SIGHT", 0)).toBe("sight");
    expect(tenorBasis("60 DAYS FROM BILL OF LADING DATE", 60)).toBe("bl_date");
    expect(tenorBasis("90 DAYS FROM INVOICE DATE", 90)).toBe("invoice_date");
    expect(tenorBasis("AT 60 DAYS SIGHT", 60)).toBe("acceptance");
    expect(suggestedMaturity({ tenorDays: 60, tenorText: "60 DAYS AFTER B/L DATE", acceptanceDate: "2026-12-01", blDate: "2026-11-24" })).toBe("2027-01-23");
    expect(suggestedMaturity({ tenorDays: 60, tenorText: "AT 60 DAYS SIGHT", acceptanceDate: "2026-12-01" })).toBe("2027-01-30");
  });

  it("refuses acceptance that can't happen", () => {
    const s = bill({ status: "forwarded" });
    const o = { date: "2026-10-10", maturity: "2026-12-09", today: TODAY, openDiscrepancies: 0 };
    expect(acceptanceRefusal(s, o)).toBeNull();
    expect(acceptanceRefusal({ ...s, route: "dp", tenor_days: 0 }, o)).toBe("acceptance_not_applicable");
    expect(acceptanceRefusal(s, { ...o, date: "2026-09-30" })).toBe("acceptance_before_submission");
    expect(acceptanceRefusal(s, { ...o, date: "2026-12-05" })).toBe("future_date");
    expect(acceptanceRefusal(s, { ...o, maturity: "2026-10-01" })).toBe("maturity_before_acceptance");
    expect(acceptanceRefusal(s, { ...o, openDiscrepancies: 1 })).toBe("open_discrepancies");
  });
});

describe("discrepancies (BNK-03)", () => {
  const row = { status: "open" as const, raised_on: "2026-11-20", fee_amount: null, fee_currency: null };

  it("moves open → waiver sought → resolved, and resolved ones stay", () => {
    expect(discrepancyMoves("open")).toEqual(["waiver_sought", "corrected", "waived", "refused"]);
    expect(discrepancyMoves("waiver_sought")).toEqual(["corrected", "waived", "refused"]);
    expect(discrepancyMoves("waived")).toEqual([]);
  });

  it("checks updates like the server", () => {
    expect(discrepancyUpdateRefusal({ ...row, status: "waived" }, { resolution_note: "x" }, TODAY)).toBe("discrepancy_resolved");
    expect(discrepancyUpdateRefusal(row, { fee_amount: "75" }, TODAY)).toBe("fee_currency");
    expect(discrepancyUpdateRefusal(row, { status: "corrected", resolved_on: "2026-11-19" }, TODAY)).toBe("resolved_before_raised");
    expect(discrepancyUpdateRefusal(row, { status: "waiver_sought", resolved_on: "2026-11-25" }, TODAY)).toBe("resolved_on_open");
    expect(discrepancyUpdateRefusal(row, { status: "waived" }, TODAY)).toBeNull();
  });

  it("records only once presented, and not before submission", () => {
    expect(newDiscrepancyRefusal({ status: "draft", submitted_on: null }, TODAY)).toBe("discrepancy_not_presented");
    expect(newDiscrepancyRefusal({ status: "submitted", submitted_on: "2026-11-01" }, "2026-10-30")).toBe("discrepancy_before_submission");
    expect(newDiscrepancyRefusal({ status: "accepted", submitted_on: "2026-11-01" }, TODAY)).toBeNull();
  });

  it("sums fees per currency exactly", () => {
    expect(discrepancyFees([{ fee_amount: "75.00", fee_currency: "USD" }, { fee_amount: "0.10", fee_currency: "USD" }, { fee_amount: "9000", fee_currency: "JPY" }, { fee_amount: null, fee_currency: null }])).toEqual([
      { currency: "USD", amount: "75.10" },
      { currency: "JPY", amount: "9000" },
    ]);
  });
});

describe("UCP warnings", () => {
  it("warns about late presentation and presentation after expiry", () => {
    expect(presentationWarnings({ submittedOn: "2026-12-30", lc: { expiry_date: "2026-12-25", presentation_days: 21 }, firstSailed: "2026-12-01" }).map((w) => w.code)).toEqual(["presented_after_expiry", "late_presentation"]);
    expect(presentationWarnings({ submittedOn: "2026-12-10", lc: { expiry_date: "2026-12-25", presentation_days: 21 }, firstSailed: "2026-12-01" })).toEqual([]);
    expect(presentationWarnings({ submittedOn: null, lc: { expiry_date: "2026-12-25", presentation_days: 21 }, firstSailed: null })).toEqual([]);
  });
});

describe("new bill (BNK-02)", () => {
  it("checks route, amount, shipments, documents, tenor and drawee", () => {
    expect(newBillIssues({ route: "lc", amount: "0", shipment_ids: [], documents: [{ document_id: "a" }, { document_id: "a" }], tenor_days: -1 }).map((i) => i.code)).toEqual(["lc_required", "amount_positive", "shipments_required", "document_twice", "tenor_range"]);
    expect(newBillIssues({ route: "da", amount: "10", shipment_ids: ["s"], currency: "EUR" }).map((i) => i.code)).toEqual(["drawee_required"]);
    expect(newBillIssues({ route: "dp", lc_id: "x", drawee_id: "d", amount: "10", shipment_ids: ["s"] }).map((i) => i.code)).toEqual(["lc_not_for_route"]);
  });

  it("checks an LC bill against the LC", () => {
    const lc = { status: "accepted" as const, currency: "USD", balance: "72708.75" };
    expect(newBillIssues({ route: "lc", lc_id: "l", amount: "72708.76", currency: "USD", shipment_ids: ["s"] }, lc)).toEqual([{ field: "amount", code: "lc_amount_exceeded", available: "72708.75" }]);
    expect(newBillIssues({ route: "lc", lc_id: "l", amount: "10", currency: "EUR", shipment_ids: ["s"] }, lc)).toEqual([{ field: "currency", code: "lc_currency", currency: "USD" }]);
  });

  it("prefills the amount and the route", () => {
    expect(prefillAmount([{ currency: "USD", value: "126450.00" }, { currency: "USD", value: "63225" }])).toEqual({ currency: "USD", amount: "189675.00" });
    expect(prefillAmount([{ currency: "USD", value: "1" }, { currency: "EUR", value: "1" }])).toBeNull();
    expect([routeForPaymentMethod("lc_sight"), routeForPaymentMethod("cad"), routeForPaymentMethod("da"), routeForPaymentMethod("open_account"), routeForPaymentMethod("barter")]).toEqual(["lc", "dp", "da", "direct", null]);
  });

  it("writes the covering letter's content by route", () => {
    const letter = coveringLetter(bill());
    expect(letter).toMatchObject({ heading: "collection", ref: "BS-26-0001", drawee: "Demo Teintures SAS", amount: { amount: "85600.00", currency: "EUR" }, shipments: ["EXP-0390"] });
    expect(letter.instructions).toEqual(["deliver_against_acceptance", "advise_acceptance_and_maturity", "send_by_courier", "charges_for_drawee", "protest_waived", "credit_account"]);
    expect(coveringLetter(bill({ route: "lc", lc_number: "LC-1", credit_account_id: null })).instructions).toEqual(["negotiate_under_lc", "send_by_courier"]);
  });
});

describe("register (BNK-01)", () => {
  it("buckets bills, flags attention and sums what's outstanding", () => {
    expect(bucketOf({ status: "accepted", maturity_date: "2026-11-29" }, TODAY)).toBe("overdue");
    expect(bucketOf({ status: "accepted", maturity_date: "2026-12-29" }, TODAY)).toBe("accepted");
    expect(bucketOf({ status: "forwarded", maturity_date: null }, TODAY)).toBe("with_bank");
    expect(bucketOf({ status: "refused", maturity_date: null }, TODAY)).toBe("closed");
    const overdue = submissionRow(bill({ open_discrepancies: 1 }), TODAY);
    expect(overdue.maturity).toEqual({ on: "2026-11-29", days: -3, tone: "block" });
    expect(overdue.attention).toEqual(["overdue", "discrepancies"]);
    const soon = submissionRow(bill({ id: "b2", maturity_date: "2026-12-06", amount: "0.40" }), TODAY);
    expect(soon.attention).toEqual(["maturity_soon"]);
    const draft = submissionRow(bill({ id: "b3", status: "draft", currency: "USD", amount: "5" }), TODAY);
    expect(registerSummary([overdue, soon, draft])).toEqual({
      counts: { draft: 1, with_bank: 0, accepted: 1, overdue: 1, settled: 0, closed: 0 },
      outstanding: [{ currency: "EUR", amount: "85600.40" }],
      overdue: [{ currency: "EUR", amount: "85600.00" }],
    });
  });

  it("shows a short settlement", () => {
    expect(shortfall({ amount: "94800.00", settled_amount: "94725.00", currency: "USD" })).toEqual({ amount: "75.00", currency: "USD" });
    expect(shortfall({ amount: "1", settled_amount: "1", currency: "USD" })).toBeNull();
  });
});

describe("bank facilities (BNK-05)", () => {
  const f = { limit_amount: "500000.00", currency: "USD", archived_at: null };
  const dd = [
    { amount: "120000.00", repaid_on: null, due_on: "2027-04-21" },
    { amount: "90000.00", repaid_on: "2026-10-01", due_on: "2026-11-01" },
    { amount: "75000.00", repaid_on: null, due_on: "2026-11-22" },
  ];

  it("computes drawn, available and utilisation from outstanding drawdowns", () => {
    expect(facilityFigures(f, dd)).toEqual({ drawn: "195000.00", available: "305000.00", utilisedPct: "39.00" });
    expect(drawdownStatus(dd[1], TODAY)).toBe("repaid");
    expect(drawdownStatus(dd[2], TODAY)).toBe("overdue");
    expect(drawdownDue(dd[2], TODAY)).toEqual({ days: -10, tone: "block" });
  });

  it("refuses drawdowns beyond the limit", () => {
    expect(drawdownRefusal(f, dd, { amount: "305000.01", drawn_on: TODAY })).toBe("limit_exceeded");
    expect(drawdownRefusal(f, dd, { amount: "305000.00", drawn_on: TODAY })).toBeNull();
    expect(drawdownRefusal(f, dd, { amount: "0", drawn_on: TODAY })).toBe("amount_positive");
    expect(drawdownRefusal(f, dd, { amount: "1", drawn_on: TODAY, due_on: "2026-12-01" })).toBe("due_before_drawn");
    expect(drawdownRefusal({ ...f, archived_at: "x" }, dd, { amount: "1", drawn_on: TODAY })).toBe("facility_archived");
  });
});
