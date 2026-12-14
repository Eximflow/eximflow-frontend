import { describe, expect, it } from "vitest";
import {
  archiveRefusal,
  claimDeadlines,
  exposureOf,
  groupClaims,
  netOf,
  nextStatuses,
  recoveryIssues,
  registerSummary,
  settlementApprovalRefusal,
  settlementIssues,
  settlementNeedsApproval,
  timeBarOf,
  transitionIssues,
  validateClaim,
} from "../logic";
import type { ClaimDetail } from "../types";

const usd = (amount: string) => ({ amount, currency: "USD" });

function claim(over: Partial<ClaimDetail> = {}): ClaimDetail {
  return {
    id: "c1", ref: "CLM-2026-0001", kind: "quality", direction: "received", status: "draft", title: "Moisture", counterparty: { party_id: "p", name: "Buyer GmbH", country: "DE", role: "buyer" },
    buyer_name: "Buyer GmbH", shipment_id: null, shipment_ref: null, sales_order_ref: null, invoice_ref: null, policy_id: null, policy_no: null,
    claimed: usd("1000.00"), assessed: null, agreed: null, settled: null, recovered: usd("0.00"), net: usd("0.00"), claimed_base: null, fx_rate: null,
    incident_date: "2026-11-20", discovered_on: "2026-11-21", notified_on: "2026-11-22", time_bar: null, owner_id: null, owner_name: null, evidence_count: 1, settlement_pending: false,
    version: 1, archived_at: null, created_at: "", updated_at: "", description: null, quantity_affected: null, root_cause: null, corrective_action: null,
    survey: null, settlement: null, recoveries: [], evidence: [{ id: "e1", kind: "photo", file_name: "a.jpg", size_bytes: 1, content_type: "image/jpeg", note: null, uploaded_at: "", uploaded_by_name: "x" }],
    rejection_reason: null, withdrawal_reason: null, due_date: null, events: [],
    ...over,
  };
}

const codes = (xs: { code: string }[]) => xs.map((x) => x.code);

describe("claim state machine", () => {
  it("only allowed moves; settled only through the settlement", () => {
    expect(nextStatuses({ status: "draft", direction: "received" })).toEqual(["lodged", "withdrawn"]);
    expect(nextStatuses({ status: "agreed", direction: "received" })).toEqual(["negotiating"]);
    expect(nextStatuses({ status: "rejected", direction: "received" })).toEqual([]);
    expect(nextStatuses({ status: "rejected", direction: "filed" })).toEqual(["negotiating"]);
    expect(codes(transitionIssues(claim(), { to: "agreed" }))).toEqual(["not_allowed"]);
  });

  it("lodging needs an amount, incident date, counterparty, evidence, a policy for insurer claims, and not after the time bar", () => {
    expect(transitionIssues(claim(), { to: "lodged" })).toEqual([]);
    expect(codes(transitionIssues(claim({ evidence: [], incident_date: null, claimed: usd("0") }), { to: "lodged" }))).toEqual(["claimed_required", "incident_date_required", "evidence_required"]);
    const insurer = claim({ direction: "filed", kind: "transit_damage", counterparty: { party_id: null, name: "Insurer plc", country: "GB", role: "insurer" } });
    expect(codes(transitionIssues(insurer, { to: "lodged" }))).toEqual(["policy_required"]);
    expect(codes(transitionIssues(claim({ time_bar: "2026-01-01" }), { to: "lodged" }, "2026-12-02"))).toEqual(["time_barred"]);
  });

  it("survey, negotiation and agreement guards", () => {
    expect(codes(transitionIssues(claim({ status: "lodged" }), { to: "surveying" }))).toEqual(["surveyor_required"]);
    const surveying = claim({ status: "surveying", survey: { surveyor: "S", appointed_on: null, inspected_on: null, location: null, report_evidence_id: null, assessed_loss: null, findings: null } });
    expect(codes(transitionIssues(surveying, { to: "negotiating" }))).toEqual(["survey_report_required", "assessed_required"]);
    const negotiating = claim({ status: "negotiating" });
    expect(codes(transitionIssues(negotiating, { to: "agreed" }))).toEqual(["agreed_required", "root_cause_required"]);
    expect(codes(transitionIssues(claim({ status: "negotiating", agreed: usd("1200"), root_cause: "packing" }), { to: "agreed" }))).toEqual(["agreed_above_claimed"]);
    expect(codes(transitionIssues(claim({ status: "negotiating", agreed: { amount: "900", currency: "EUR" }, root_cause: "packing" }), { to: "agreed" }))).toEqual(["agreed_above_claimed"]);
    expect(transitionIssues(claim({ status: "negotiating", agreed: usd("900"), root_cause: "packing" }), { to: "agreed" })).toEqual([]);
    expect(codes(transitionIssues(claim({ status: "lodged" }), { to: "rejected", reason: "no" }))).toEqual(["reason_required"]);
    expect(codes(transitionIssues(claim({ status: "agreed", agreed: usd("900"), settlement: { approval: { status: "pending" } } as never }), { to: "negotiating" }))).toEqual(["settlement_pending"]);
  });
});

describe("settlement", () => {
  const agreed = claim({ status: "agreed", agreed: usd("900.00") });
  it("method per direction, amount equals agreed, date not in future", () => {
    expect(settlementIssues(agreed, { method: "credit_note", amount: usd("900.00"), settled_on: "2026-12-01" }, "2026-12-02")).toEqual([]);
    expect(codes(settlementIssues(agreed, { method: "insurer_payment", amount: usd("899.99"), settled_on: "2026-12-05" }, "2026-12-02"))).toEqual(["method_not_allowed", "amount_mismatch", "date_in_future"]);
    expect(codes(settlementIssues(claim({ status: "negotiating" }), { method: "refund" }))).toEqual(["not_agreed"]);
    expect(codes(settlementIssues(claim({ status: "settled" }), {}))).toEqual(["already_settled"]);
  });

  it("refunds and write-offs need a second person", () => {
    expect(settlementNeedsApproval("refund")).toBe(true);
    expect(settlementNeedsApproval("write_off")).toBe(true);
    expect(settlementNeedsApproval("credit_note")).toBe(false);
    const pending = { settlement: { proposed_by_name: "Meera", approval: { status: "pending" } } } as unknown as ClaimDetail;
    expect(settlementApprovalRefusal(pending, "Meera", "approve")).toBe("same_person");
    expect(settlementApprovalRefusal(pending, "Asha", "approve")).toBeNull();
    expect(settlementApprovalRefusal(pending, "Asha", "reject", "no")).toBe("reason_required");
    expect(settlementApprovalRefusal(claim(), "Asha", "approve")).toBe("nothing_pending");
  });
});

describe("recoveries, net and exposure", () => {
  it("received: net = paid − recovered; can't recover more than paid", () => {
    const c = claim({ status: "settled", settled: usd("6400.00"), recovered: usd("4000.00") });
    expect(netOf(c)).toEqual(usd("2400.00"));
    expect(codes(recoveryIssues(c, { amount: usd("2400.01"), received_on: "2026-12-01" }, "2026-12-02"))).toEqual(["over_recovery"]);
    expect(recoveryIssues(c, { amount: usd("2400.00"), received_on: "2026-12-01" }, "2026-12-02")).toEqual([]);
    expect(codes(recoveryIssues(claim({ status: "agreed" }), { amount: usd("1") }))).toEqual(["not_recoverable_yet"]);
    expect(codes(recoveryIssues(c, { amount: { amount: "1", currency: "EUR" } }))).toEqual(["currency_mismatch"]);
  });

  it("filed: net = loss − paid − recovered, never below zero", () => {
    const f = claim({ direction: "filed", status: "settled", claimed: usd("2450.00"), assessed: usd("2300.00"), settled: usd("1800.00") });
    expect(netOf(f)).toEqual(usd("500.00"));
    expect(netOf({ ...f, recovered: usd("900.00") })).toEqual(usd("0.00"));
    expect(exposureOf(claim({ assessed: usd("800") }))).toEqual(usd("800"));
  });
});

describe("deadlines", () => {
  it("carrier: 3-day notice while draft, one-year time bar", () => {
    const c = claim({ direction: "filed", kind: "transit_damage", counterparty: { party_id: null, name: "Line", country: "DK", role: "carrier" }, incident_date: "2026-11-30" });
    const d = claimDeadlines(c, {}, "2026-12-02");
    expect(d.map((x) => [x.code, x.due, x.tone])).toEqual([["notify_carrier", "2026-12-03", "warn"], ["carrier_time_bar", "2027-11-30", "neutral"]]);
    expect(timeBarOf(d)).toBe("2027-11-30");
  });

  it("insurer notice from discovery with the policy's days; credit insurance from the due date", () => {
    const ins = claim({ direction: "filed", kind: "transit_damage", counterparty: { party_id: null, name: "Ins", country: "GB", role: "insurer" }, discovered_on: "2026-11-01" });
    expect(claimDeadlines(ins, { notice_days: 14 }, "2026-12-02")[0]).toMatchObject({ code: "notify_insurer", due: "2026-11-15", tone: "block" });
    const credit = claim({ direction: "filed", kind: "credit_insurance", status: "lodged", counterparty: { party_id: null, name: "Credit SA", country: "FR", role: "insurer" }, due_date: "2026-09-01", notified_on: "2026-10-15" });
    expect(claimDeadlines(credit, { notification_days: 60, waiting_days: 150 }, "2026-12-02").map((x) => x.code)).toEqual(["notify_threatened_loss", "claim_from"]);
    expect(claimDeadlines(claim({ status: "settled" }))).toEqual([]);
    expect(claimDeadlines(claim(), {}, "2026-12-02")[0]).toMatchObject({ code: "respond_to_buyer", due: "2026-12-06" });
  });
});

describe("create validation, archive and register", () => {
  it("validates new claims", () => {
    expect(validateClaim({ kind: "quality", direction: "received", title: "T", counterparty: { party_id: null, name: "B", country: null, role: "buyer" }, claimed: usd("10") }, "2026-12-02")).toEqual([]);
    expect(codes(validateClaim({ kind: "credit_insurance", direction: "received", title: "", claimed: usd("0"), incident_date: "2026-12-10", discovered_on: "2026-11-01" }, "2026-12-02"))).toEqual([
      "title_required", "counterparty_required", "claimed_required", "direction_mismatch", "date_in_future", "dates_order",
    ]);
  });

  it("archive only drafts and closed claims", () => {
    expect(archiveRefusal({ status: "draft" })).toBeNull();
    expect(archiveRefusal({ status: "settled" })).toBeNull();
    expect(archiveRefusal({ status: "negotiating" })).toBe("withdraw_first");
  });

  it("register totals stay per currency; groups keep the machine's order", () => {
    const rows = [
      claim({ id: "a", status: "lodged", claimed: usd("100") }),
      claim({ id: "b", status: "negotiating", claimed: { amount: "50", currency: "EUR" } }),
      claim({ id: "c", status: "lodged", direction: "filed", claimed: usd("70") }),
      claim({ id: "d", status: "settled", claimed: usd("10"), recovered: usd("5") }),
    ];
    const s = registerSummary(rows);
    expect(s).toMatchObject({ open: 3, received_open: 2, filed_open: 1 });
    expect(s.exposure).toEqual([usd("100.00"), { amount: "50.00", currency: "EUR" }]);
    expect(s.receivable).toEqual([usd("70.00")]);
    expect(s.recovered).toEqual([usd("5.00")]);
    const g = groupClaims(rows, "status");
    expect(g.groups.map((x) => [x.key, x.count])).toEqual([["lodged", 2], ["negotiating", 1], ["settled", 1]]);
    expect(groupClaims(rows, "direction", (k) => k, true).groups).toHaveLength(2);
  });
});

it("allows transit damage claims only when filed, matching the API", () => {
  const input = { kind: "transit_damage", title: "Two torn bags", counterparty: { party_id: null, name: "Carrier", country: "DE", role: "carrier" }, claimed: usd("72.50") } as const;
  expect(validateClaim({ ...input, direction: "received" })).toEqual([{ field: "direction", code: "direction_mismatch" }]);
  expect(validateClaim({ ...input, direction: "filed" })).toEqual([]);
});
