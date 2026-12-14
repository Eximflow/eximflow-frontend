import { describe, expect, it } from "vitest";
import {
  allowedTargets,
  amendmentChanges,
  amendmentRequest,
  applyAmendment,
  dayTone,
  drawingCounts,
  drawingRefusal,
  drawnTotals,
  firstLine,
  lcCountdowns,
  lcRow,
  matchesFilter,
  presentationCheck,
  presentationDeadline,
  requiredDocuments,
  scrutinyClauses,
  scrutinyIssues,
  scrutinyPutBody,
  scrutinySummary,
  termIssues,
  termsPatch,
  totalsByCurrency,
  transitionRefusal,
  utilisation,
} from "../logic";
import { parseMt707 } from "../mt700";
import type { LetterOfCredit, ScrutinyItem } from "../types";

const TODAY = "2026-12-02";
const none = { live: 0, open: 0 };

function lc(o: Partial<LetterOfCredit> = {}): LetterOfCredit {
  return {
    id: "lc1",
    lc_number: "LC-1",
    status: "accepted",
    currency: "USD",
    amount: "100000.00",
    tolerance_plus_pct: "0",
    tolerance_minus_pct: "0",
    expiry_date: "2026-12-31",
    expiry_place: "INDIA",
    latest_shipment_date: "2026-12-15",
    presentation_days: 21,
    presentation_text: null,
    partial_shipments: "allowed",
    partial_shipments_text: "ALLOWED",
    transhipment: "allowed",
    transhipment_text: "ALLOWED",
    additional_amounts: null,
    additional_conditions_text: null,
    advise_through: null,
    amendment_count: 0,
    applicable_rules: "UCP LATEST VERSION",
    applicant: "BUYER LLC\nDUBAI",
    available_with_by: "ANY BANK BY NEGOTIATION",
    balance: "40000.00",
    beneficiary: null,
    charges: null,
    conditions: [],
    confirmation: null,
    created_at: "2026-11-01T00:00:00Z",
    days_to_expiry: 29,
    days_to_latest_shipment: 13,
    deferred_payment: null,
    documents: [],
    documents_required_text: null,
    draft_terms: "AT SIGHT",
    drawee: null,
    final_destination: null,
    form: null,
    goods_description: "CUMIN",
    instructions: null,
    issue_date: "2026-11-01",
    issuing_bank: "GULF PEARL BANK\nDUBAI",
    links: [],
    mixed_payment: null,
    parse_warnings: [],
    place_of_receipt: null,
    port_of_discharge: "JEBEL ALI",
    port_of_loading: "MUNDRA",
    reimbursing_bank: null,
    sales_order_id: null,
    sender_to_receiver: null,
    sequence: null,
    shipment_id: null,
    shipment_period: null,
    source: "mt700",
    status_changed_at: null,
    status_reason: null,
    tags: {},
    transitions: [],
    updated_at: "2026-11-01T00:00:00Z",
    utilised_amount: "60000.00",
    version: 3,
    ...o,
  } as LetterOfCredit;
}

describe("LC lifecycle", () => {
  it("moves freely among review states but never back to draft received", () => {
    const o = { expiryDate: "2026-12-31", today: TODAY, drawings: none };
    expect(transitionRefusal("received", "under_review", o)).toBeNull();
    expect(transitionRefusal("accepted", "amendment_requested", o)).toBeNull();
    expect(transitionRefusal("received", "draft_received", o)).toBe("illegal_transition");
    expect(transitionRefusal("received", "received", o)).toBe("illegal_transition");
  });

  it("guards cancelling, closing and expiring", () => {
    const o = { expiryDate: "2026-12-31", today: TODAY };
    expect(transitionRefusal("accepted", "cancelled", { ...o, drawings: none })).toBe("reason_required");
    expect(transitionRefusal("accepted", "cancelled", { ...o, reason: "buyer cancelled", drawings: { live: 1, open: 0 } })).toBe("has_drawings");
    expect(transitionRefusal("utilized", "closed", { ...o, drawings: { live: 1, open: 1 } })).toBe("open_drawings");
    expect(transitionRefusal("utilized", "closed", { ...o, drawings: { live: 1, open: 0 } })).toBeNull();
    expect(transitionRefusal("accepted", "expired", { ...o, drawings: none })).toBe("not_expired");
    expect(transitionRefusal("accepted", "expired", { ...o, today: "2027-01-01", drawings: none })).toBeNull();
    expect(transitionRefusal("expired", "closed", { ...o, drawings: none })).toBeNull();
    expect(transitionRefusal("expired", "accepted", { ...o, drawings: none })).toBe("illegal_transition");
    expect(transitionRefusal("closed", "accepted", { ...o, drawings: none })).toBe("illegal_transition");
  });

  it("offers the moves that can happen now", () => {
    expect(allowedTargets("accepted", { expiryDate: "2026-12-31", today: TODAY, drawings: { live: 1, open: 1 } })).toEqual(["received", "under_review", "amendment_requested", "utilized"]);
    expect(allowedTargets("expired", { expiryDate: "2026-12-01", today: TODAY, drawings: none })).toEqual(["closed"]);
  });

  it("counts drawings", () => {
    expect(drawingCounts([{ status: "draft" }, { status: "submitted" }, { status: "settled" }, { status: "refused" }, { status: "cancelled" }, { status: "accepted" }])).toEqual({ live: 4, open: 2 });
  });
});

describe("utilisation (UCP 600 art. 30)", () => {
  it("applies the 39A tolerance and never shows a negative balance", () => {
    const u = utilisation({ amount: "189675.00", currency: "USD", tolerancePlusPct: "5", toleranceMinusPct: "5", partialShipments: "allowed", drawn: "126450", settled: "0" });
    expect(u).toEqual({ maximum: "199158.75", minimumFull: "180191.25", drawn: "126450.00", settled: "0.00", balance: "72708.75", utilisedPct: "66.67" });
    expect(utilisation({ amount: "100", currency: "USD", tolerancePlusPct: "0", toleranceMinusPct: "0", partialShipments: null, drawn: "150", settled: "0" }).balance).toBe("0.00");
  });

  it("lets a full drawing fall 5 % short without a tolerance when partials aren't allowed (30(c))", () => {
    expect(utilisation({ amount: "82500.00", currency: "USD", tolerancePlusPct: "0", toleranceMinusPct: "0", partialShipments: "not_allowed", drawn: "0", settled: "0" }).minimumFull).toBe("78375.00");
    expect(utilisation({ amount: "82500.00", currency: "USD", tolerancePlusPct: "0", toleranceMinusPct: "0", partialShipments: "allowed", drawn: "0", settled: "0" }).minimumFull).toBe("82500.00");
  });

  it("rounds to the currency's minor units", () => {
    expect(utilisation({ amount: "14820001", currency: "JPY", tolerancePlusPct: "10", toleranceMinusPct: "0", partialShipments: null, drawn: "0", settled: "0" }).maximum).toBe("16302001");
  });

  it("sums drawn and settled bills", () => {
    expect(
      drawnTotals([
        { status: "draft", amount: "5", settled_amount: null },
        { status: "submitted", amount: "10", settled_amount: null },
        { status: "settled", amount: "20", settled_amount: "19.25" },
        { status: "refused", amount: "100", settled_amount: null },
      ]),
    ).toEqual({ drawn: "30", settled: "19.25" });
  });

  it("refuses a bill that doesn't fit", () => {
    expect(drawingRefusal({ status: "accepted", currency: "USD" }, "100.00", { amount: "100.01", currency: "USD" })).toBe("lc_amount_exceeded");
    expect(drawingRefusal({ status: "accepted", currency: "USD" }, "100.00", { amount: "100", currency: "EUR" })).toBe("lc_currency");
    expect(drawingRefusal({ status: "closed", currency: "USD" }, "100.00", { amount: "1", currency: "USD" })).toBe("lc_closed");
    expect(drawingRefusal({ status: "accepted", currency: "USD" }, "100.00", { amount: "100", currency: "USD" })).toBeNull();
  });
});

describe("countdowns", () => {
  it("presentation deadline is 21 days after shipment, never after expiry", () => {
    expect(presentationDeadline("2026-12-01", 21, "2026-12-31")).toBe("2026-12-22");
    expect(presentationDeadline("2026-12-20", 21, "2026-12-31")).toBe("2026-12-31");
    expect(presentationDeadline(null, 21, "2026-12-31")).toBeNull();
  });

  it("lists the header countdowns soonest first with tones", () => {
    expect(lcCountdowns(lc(), TODAY).map((c) => [c.key, c.days, c.tone])).toEqual([
      ["latest_shipment", 13, "neutral"],
      ["expiry", 29, "neutral"],
    ]);
    expect(lcCountdowns(lc(), TODAY, "2026-11-25").map((c) => [c.key, c.days, c.tone])).toEqual([
      ["presentation", 14, "neutral"],
      ["expiry", 29, "neutral"],
    ]);
    expect(lcCountdowns(lc({ status: "closed" }), TODAY)).toEqual([]);
    expect([dayTone(-1), dayTone(3), dayTone(10), dayTone(11), dayTone(null)]).toEqual(["block", "block", "warn", "neutral", "neutral"]);
  });
});

describe("scrutiny", () => {
  const terms = lc({ tolerance_plus_pct: "5", tolerance_minus_pct: "5", presentation_days: 15, transhipment: "not_allowed", transhipment_text: "NOT ALLOWED", latest_shipment_date: "2026-12-20" });
  const clauses = scrutinyClauses(terms, [{ position: 1, raw_clause: "INVOICE", is_risky: false }, { position: 2, raw_clause: "CERT SIGNED BY APPLICANT", is_risky: true }], [{ position: 1, raw_clause: "SHOW LC NO", is_risky: false }], TODAY);

  it("makes a clause per header tag present, document and condition, with deterministic flags", () => {
    const by = Object.fromEntries(clauses.map((c) => [c.key, c]));
    expect(by["32B"].text).toBe("USD 100000.00");
    expect(by["39A"].text).toBe("+5% / -5%");
    expect(by["31D"].text).toBe("2026-12-31 INDIA");
    expect(by["43T"].flags).toEqual(["transhipment_prohibited"]);
    expect(by["48"].flags).toEqual(["presentation_period_short"]);
    expect(by["48"].text).toBe("15 days after shipment");
    expect(by["44C"].flags).toEqual(["presentation_window_short"]);
    expect(by["46A.2"].flags).toEqual(["soft_clause"]);
    expect(by["47A.1"].label).toBe("Condition 1");
    expect(clauses.some((c) => c.key === "39C")).toBe(false);
  });

  it("flags passed dates", () => {
    const old = scrutinyClauses(lc({ expiry_date: "2026-11-30", latest_shipment_date: "2026-11-20" }), [], [], TODAY);
    expect(old.find((c) => c.key === "31D")!.flags).toContain("expiry_passed");
    expect(old.find((c) => c.key === "44C")!.flags).toContain("latest_shipment_passed");
  });

  it("counts stale decisions as pending", () => {
    expect(scrutinySummary([{ decision: "ok", stale: false }, { decision: "amend", stale: true }, { decision: null, stale: false }, { decision: "accept_risk", stale: false }])).toEqual({ total: 4, ok: 1, amend: 0, accept_risk: 1, pending: 2, stale: 1 });
  });

  it("checks decisions before saving", () => {
    const keys = clauses.map((c) => c.key);
    expect(
      scrutinyIssues(
        [
          { clause_key: "32B", decision: "ok" },
          { clause_key: "32b", decision: "ok" },
          { clause_key: "43T", decision: "amend" },
          { clause_key: "48", decision: "accept_risk" },
          { clause_key: "99Z", decision: "ok" },
        ],
        keys,
      ),
    ).toEqual([
      { code: "clause_twice", clause_key: "32b" },
      { code: "amend_needs_wording", clause_key: "43T" },
      { code: "risk_needs_comment", clause_key: "48" },
      { code: "clause_unknown", clause_key: "99Z" },
    ]);
  });

  const item = (clause_key: string, decision: ScrutinyItem["decision"], stale = false): ScrutinyItem => ({ clause_key, decision, stale, comment: null, proposed_text: decision === "amend" ? "NEW" : null, decided_at: null, decided_by: null, flag_labels: [], flags: [], label: clause_key, tag: clause_key, text: `text ${clause_key}` });

  it("builds the PUT body keeping current decisions, dropping stale ones, applying edits", () => {
    const body = scrutinyPutBody([item("32B", "ok"), item("43T", "amend"), item("44C", "ok", true), item("48", null)], { "48": { decision: "accept_risk", comment: "fine" }, "32B": { decision: null } });
    expect(body.items).toEqual([
      { clause_key: "43T", decision: "amend", comment: null, proposed_text: "NEW" },
      { clause_key: "48", decision: "accept_risk", comment: "fine", proposed_text: null },
    ]);
  });

  it("drafts the amendment request from the clauses marked amend", () => {
    expect(amendmentRequest("LC-1", [item("32B", "ok"), item("43T", "amend"), item("44C", "amend", true)]).clauses).toEqual([{ key: "43T", label: "43T", current: "text 43T", proposed: "NEW", comment: null }]);
  });
});

describe("amendments", () => {
  it("records only real changes and keeps the amount's scale", () => {
    const base = lc({ amount: "180000.00", latest_shipment_date: "2026-12-15", expiry_date: "2026-12-31", tolerance_plus_pct: "5" });
    const parsed = parseMt707(":20:X\n:26E:1\n:32B:USD9675,00\n:44C:261215\n:31E:270115\n:39A:05/00");
    const changes = amendmentChanges(base as unknown as Record<string, unknown> & LetterOfCredit, parsed);
    expect(changes).toEqual({
      amount: { from: "180000.00", to: "189675.00" },
      expiry_date: { from: "2026-12-31", to: "2027-01-15" },
    });
  });

  it("applies accepted changes", () => {
    const next = applyAmendment(lc() as unknown as Record<string, unknown>, { amount: { from: "100000.00", to: "120000.00" }, presentation_days: { from: 21, to: "15" } });
    expect(next.amount).toBe("120000.00");
    expect(next.presentation_days).toBe(15);
  });
});

describe("terms (LC-03a)", () => {
  it("sends only what changed", () => {
    expect(termsPatch({ amount: "100000.00", port_of_loading: "MUNDRA", charges: null }, { amount: "100000", port_of_loading: "NHAVA SHEVA", charges: "" })).toEqual({ port_of_loading: "NHAVA SHEVA" });
    expect(termsPatch({ tolerance_plus_pct: "5" }, { tolerance_plus_pct: "10" })).toEqual({ tolerance_plus_pct: "10" });
  });

  it("checks required fields, dates within expiry and ranges", () => {
    expect(termIssues({ lc_number: "", expiry_date: "2026-12-31", latest_shipment_date: "2027-01-02", issue_date: "2026-11-01", amount: "abc", tolerance_plus_pct: "120", presentation_days: 0 })).toEqual([
      { field: "lc_number", code: "required" },
      { field: "latest_shipment_date", code: "lc_dates" },
      { field: "amount", code: "not_a_number" },
      { field: "tolerance_plus_pct", code: "tolerance_range" },
      { field: "presentation_days", code: "presentation_range" },
    ]);
  });
});

describe("required documents and the presentation check", () => {
  const withDocs = lc({
    partial_shipments: "not_allowed",
    documents: [
      { position: 1, document_type_code: "CI", originals: 3, copies: 2, full_set: false, issuer: null, is_risky: false, raw_clause: "INVOICE", required_fields: {} },
      { position: 2, document_type_code: "BL", originals: 3, copies: null, full_set: true, issuer: null, is_risky: false, raw_clause: "BL", required_fields: { freight: "PREPAID" } },
      { position: 3, document_type_code: "COO", originals: 1, copies: null, full_set: false, issuer: "CHAMBER", is_risky: false, raw_clause: "COO", required_fields: {} },
    ],
    conditions: [
      { id: "c1", position: 1, applies_to: ["ALL"], kind: "must_show_field", params: {}, is_risky: false, raw_clause: "ALL DOCS SHOW LC NO" },
      { id: "c2", position: 2, applies_to: ["BL"], kind: "not_acceptable", params: {}, is_risky: false, raw_clause: "CHARTER PARTY BL NOT ACCEPTABLE" },
    ],
  });

  it("lists each document with the conditions that bind it", () => {
    const rows = requiredDocuments(withDocs);
    expect(rows.map((r) => [r.documentTypeCode, r.conditions.map((c) => c.position)])).toEqual([
      ["CI", [1]],
      ["BL", [1, 2]],
      ["COO", [1]],
    ]);
  });

  it("finds the discrepancies a bank would", () => {
    const issues = presentationCheck({
      lc: withDocs,
      utilisation: { balance: "100000.00", minimumFull: "95000.00" },
      bill: { amount: "90000.00", currency: "USD" },
      shippedOn: "2026-12-16",
      presentOn: "2027-01-10",
      documents: [
        { document_type_code: "CI", originals: 3, copies: 2 },
        { document_type_code: "BL", originals: 2 },
      ],
      scrutiny: { pending: 2, openSoftClauses: 1 },
    });
    expect(issues.map((i) => i.code)).toEqual(["below_minimum_full_drawing", "late_shipment", "presented_after_expiry", "late_presentation", "originals_short", "document_missing", "soft_clause_open", "scrutiny_incomplete"]);
    expect(issues.find((i) => i.code === "late_presentation")!.params).toEqual({ days: 21, deadline: "2027-01-06" });
  });

  it("requires shipment chronology, a valid bill and the actual 46A copies for QA-DXB-1214", () => {
    const packing = { ...withDocs.documents![0], position: 4, document_type_code: "PL", originals: 0, copies: 3 };
    const input = {
      lc: { ...withDocs, lc_number: "QA-DXB-1214", latest_shipment_date: "2027-03-15", expiry_date: "2027-05-13", presentation_days: 21, documents: [packing] },
      utilisation: { balance: "3250.00", minimumFull: "14250.00" },
      bill: { amount: "3250.00", currency: "USD" },
      priorDrawings: 1,
      shippedOn: "2027-03-15",
      presentOn: "2027-03-15",
      documents: [{ document_type_code: "PL", originals: 0, copies: 3 }],
    };
    expect(presentationCheck({ ...input, shippedOn: null, presentOn: "2026-12-14" })).toContainEqual(expect.objectContaining({ code: "shipment_required", severity: "block" }));
    expect(presentationCheck({ ...input, presentOn: "2027-03-14" })).toContainEqual(expect.objectContaining({ code: "before_shipment", severity: "block" }));
    for (const copies of [0, 1, 2]) {
      expect(presentationCheck({ ...input, documents: [{ document_type_code: "PL", originals: 1, copies }] })).toContainEqual({
        code: "copies_short", severity: "block", params: { document_type_code: "PL", required: 3, given: copies },
      });
    }
    for (const amount of ["", "0", "-1", "3250.01"]) expect(presentationCheck({ ...input, bill: { amount, currency: "USD" } })).not.toEqual([]);
    expect(presentationCheck(input)).toEqual([]);
    expect(presentationCheck({ ...input, presentOn: "2027-04-05" })).toEqual([]);
    expect(presentationCheck({ ...input, presentOn: "2027-04-06" })[0].code).toBe("late_presentation");
  });

  it("passes a clean presentation", () => {
    expect(
      presentationCheck({
        lc: withDocs,
        utilisation: { balance: "100000.00", minimumFull: "95000.00" },
        bill: { amount: "99000.00", currency: "USD" },
        shippedOn: "2026-12-10",
        presentOn: "2026-12-20",
        documents: [
          { document_type_code: "CI", originals: 3, copies: 2 },
          { document_type_code: "BL", originals: 3 },
          { document_type_code: "COO", originals: 1 },
        ],
      }),
    ).toEqual([]);
  });
});

describe("register rows", () => {
  it("maps an LC to its row with countdowns and attention", () => {
    const row = lcRow(lc({ expiry_date: "2026-12-08", latest_shipment_date: "2026-11-30" }), TODAY);
    expect(row).toMatchObject({ number: "LC-1", applicant: "BUYER LLC", issuingBank: "GULF PEARL BANK", utilisedPct: "60", ended: false });
    expect(row.expiry).toEqual({ on: "2026-12-08", days: 6, tone: "warn" });
    expect(row.attention).toEqual(["expiring", "shipment_date_passed"]);
    expect(matchesFilter(row, "expiring")).toBe(true);
    expect(matchesFilter(row, "ended")).toBe(false);
    expect(firstLine("\n  A\nB")).toBe("A");
  });

  it("totals per currency exactly", () => {
    const rows = [lcRow(lc(), TODAY), lcRow(lc({ id: "2", amount: "0.10", balance: "0.20" }), TODAY), lcRow(lc({ id: "3", currency: "EUR", amount: "5", balance: null }), TODAY)];
    expect(totalsByCurrency(rows)).toEqual([
      { currency: "EUR", amount: "5.00", balance: "0.00" },
      { currency: "USD", amount: "100000.10", balance: "40000.20" },
    ]);
  });
});
