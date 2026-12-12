import { describe, expect, it } from "vitest";
import type { BankGuarantee, GuaranteeEvent } from "../types";
import { allowedEventKinds, pendingClaims, allowedTransitions, countdownTone, createIssues, decimalKey, editDraftOf, linkFields, updateBody, transitionNeedsReason } from "../logic";

describe("guarantee logic", () => {
  it("tones the countdown: warn within 30 days, block within 7, only while in force", () => {
    expect(countdownTone({ status: "active", days_to_expiry: 116 })).toBe("neutral");
    expect(countdownTone({ status: "active", days_to_expiry: 30 })).toBe("warn");
    expect(countdownTone({ status: "reduced", days_to_expiry: 7 })).toBe("block");
    expect(countdownTone({ status: "active", days_to_expiry: -2 })).toBe("block");
    expect(countdownTone({ status: "released", days_to_expiry: 3 })).toBe("neutral");
  });

  it("follows the status machine and which events each status takes", () => {
    expect(allowedTransitions("draft")).toEqual(["active", "cancelled"]);
    expect(allowedTransitions("claimed")).toEqual(["released"]);
    expect(allowedTransitions("released")).toEqual([]);
    expect(transitionNeedsReason("cancelled")).toBe(true);
    expect(transitionNeedsReason("released")).toBe(false);
    expect(allowedEventKinds({ status: "active", events: [] })).toEqual(["reduction", "claim", "extension", "release"]);
    expect(allowedEventKinds({ status: "draft", events: [] })).toEqual([]);
    expect(allowedEventKinds({ status: "expired", events: [] })).toEqual([]);
  });

  it("counts pending claims net of settled ones, never below zero", () => {
    const claim = (result: "pending" | "paid" | "refused") => ({ kind: "claim", result }) as GuaranteeEvent;
    expect(pendingClaims([claim("pending"), claim("pending")])).toBe(2);
    expect(pendingClaims([claim("pending"), claim("paid")])).toBe(0);
    expect(pendingClaims([claim("pending"), claim("pending"), claim("refused")])).toBe(1);
    expect(pendingClaims([claim("paid"), claim("refused")])).toBe(0);
    expect(allowedEventKinds({ status: "expired", events: [claim("pending"), claim("paid")] })).toEqual([]);
    expect(allowedEventKinds({ status: "expired", events: [claim("pending")] })).toEqual(["claim"]);
  });

  it("flags what is missing on the new form, and sends one link only", () => {
    const empty = { amount: "", currency: "USD", issue_date: null, expiry_date: null, claim_period_end: null, applicant_id: "", beneficiary_id: "", issuing_bank_id: "", linkKind: null, linkId: "" };
    expect(createIssues(empty).map((i) => i.field)).toEqual(["amount", "issue_date", "expiry_date", "applicant_id", "beneficiary_id", "issuing_bank_id"]);
    const dated = { ...empty, amount: "5", issue_date: "2026-12-10", expiry_date: "2026-12-01", claim_period_end: "2026-12-01", applicant_id: "a", beneficiary_id: "b", issuing_bank_id: "c", linkKind: "lc_id" as const };
    expect(createIssues(dated).map((i) => i.code)).toEqual(["expiry_before_issue", "claim_period_before_issue", "linked_record_invalid"]);
    expect(linkFields("lc_id", "x")).toEqual({ sales_order_id: null, purchase_order_id: null, lc_id: "x", customs_declaration_id: null });
  });
});

describe("editing a guarantee's terms (#429)", () => {
  const g = (over: Partial<BankGuarantee> = {}) =>
    ({ id: "g", status: "draft", amount: "1000.00", currency: "USD", issue_date: "2026-01-01", expiry_date: "2026-12-31", claim_period_end: null, applicant_id: "a", beneficiary_id: "b", issuing_bank_id: "k", sales_order_id: null, purchase_order_id: null, lc_id: "lc1", customs_declaration_id: null, ...over }) as BankGuarantee;

  it("starts from the recorded terms, link included", () => {
    expect(editDraftOf(g())).toMatchObject({ amount: "1000.00", currency: "USD", applicant_id: "a", linkKind: "lc_id", linkId: "lc1" });
  });

  it("sends nothing when nothing changed", () => {
    expect(updateBody(g(), editDraftOf(g()))).toEqual({});
  });

  it("a draft sends the changed money and dates", () => {
    const d = { ...editDraftOf(g()), amount: "1500", currency: "EUR", issue_date: "2026-02-01", expiry_date: "2027-01-31", claim_period_end: "2027-02-28" };
    expect(updateBody(g(), d)).toEqual({ amount: "1500", currency: "EUR", issue_date: "2026-02-01", expiry_date: "2027-01-31", claim_period_end: "2027-02-28" });
  });

  it("an active guarantee never sends amount, currency or issue date", () => {
    const a = g({ status: "active" });
    const d = { ...editDraftOf(a), amount: "1", currency: "EUR", issue_date: "2025-01-01", expiry_date: "2027-01-31" };
    expect(updateBody(a, d)).toEqual({ expiry_date: "2027-01-31" });
  });

  it("changing the link clears the old kind and sets the new one; clearing it sends only nulls", () => {
    const d = { ...editDraftOf(g()), linkKind: "sales_order_id" as const, linkId: "so1" };
    expect(updateBody(g(), d)).toEqual({ lc_id: null, sales_order_id: "so1" });
    expect(updateBody(g(), { ...editDraftOf(g()), linkKind: null, linkId: "" })).toEqual({ lc_id: null });
  });

  it("changing a party or clearing the claim date sends just that", () => {
    const base = g({ claim_period_end: "2027-01-31" });
    expect(updateBody(base, { ...editDraftOf(base), beneficiary_id: "b2", claim_period_end: null })).toEqual({ beneficiary_id: "b2", claim_period_end: null });
  });

  it("compares amounts as decimals, keeping every digit of a large amount", () => {
    expect(decimalKey("1000.00")).toBe("1000");
    expect(decimalKey("0010.50")).toBe("10.5");
    expect(updateBody(g(), { ...editDraftOf(g()), amount: "1000" })).toEqual({});
    const big = g({ amount: "123456789012345.0000" });
    expect(updateBody(big, { ...editDraftOf(big), amount: "123456789012345.0001" })).toEqual({ amount: "123456789012345.0001" });
  });

});
