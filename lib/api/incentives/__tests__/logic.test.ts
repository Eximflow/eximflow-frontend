import { describe, expect, it } from "vitest";
import type { ComplianceItem, Incentive, Licence, Scrip } from "../api";
import {
  calendarBuckets,
  claimDeadlineTone,
  computedStatus,
  evaluateBlockers,
  incentiveTotals,
  incentiveUpdateProblem,
  licenceLinkProblem,
  licenceProgress,
  licenceStatus,
  nextStatuses,
  programmeFor,
  programmesFor,
  realisedPct,
  scripBalance,
  scripProblem,
  scripStatus,
} from "../logic";

const T = "2026-12-02";
const facts = (o: Partial<Parameters<typeof evaluateBlockers>[1]> = {}) => ({
  declaration_ref: "7338701",
  declaration: { rodtep_claimed: true, drawback_claimed: true, egm_filed: true, invoice_value: "48600.00", invoice_currency: "EUR" } as Record<string, unknown>,
  invoice_ref: "INV-2026-0141",
  invoice_amount: "48600.00",
  invoice_currency: "EUR",
  ...o,
});

describe("programmes are pack data", () => {
  it("India has RoDTEP, drawback and IGST refund; others have their own or none", () => {
    expect(programmesFor("IN").map((p) => p.code)).toEqual(["RODTEP", "DBK", "IGST_REFUND"]);
    expect(programmesFor("US").map((p) => p.code)).toEqual(["DRAWBACK"]);
    expect(programmesFor("KE")).toEqual([]);
    expect(programmeFor("IN", "NOPE")).toBeNull();
  });
});

describe("blockers", () => {
  const rodtep = programmeFor("IN", "RODTEP")!;
  const igst = programmeFor("IN", "IGST_REFUND")!;
  it("passes a clean declaration", () => {
    expect(evaluateBlockers(rodtep, facts())).toEqual([]);
  });
  it("needs the declaration on file", () => {
    expect(evaluateBlockers(rodtep, facts({ declaration_ref: null })).map((b) => b.code)).toEqual(["declaration_missing"]);
  });
  it("asks the broker to amend a missing flag or a value mismatch", () => {
    const b = evaluateBlockers(rodtep, facts({ declaration: { rodtep_claimed: false, invoice_value: "48000", invoice_currency: "EUR" } }));
    expect(b.map((x) => [x.code, x.action])).toEqual([
      ["rodtep_declaration_missing", "amend_declaration"],
      ["value_mismatch", "amend_declaration"],
    ]);
    expect(b[1].message).toBe("Invoice value on the shipping bill (EUR 48,000.00) doesn't match invoice INV-2026-0141 (EUR 48,600.00).");
  });
  it("tolerates rounding up to one unit and waits on the EGM", () => {
    expect(evaluateBlockers(rodtep, facts({ declaration: { rodtep_claimed: true, invoice_value: "48599.40" } }))).toEqual([]);
    expect(evaluateBlockers(igst, facts({ declaration: { egm_filed: false } })).map((b) => [b.code, b.action])).toEqual([["egm_pending", "none"]]);
    expect(evaluateBlockers(igst, facts({ declaration_cancelled: true })).map((b) => b.code)).toEqual(["declaration_cancelled"]);
  });
  it("status follows blockers until a person moves it on", () => {
    expect(computedStatus("eligible", [{ code: "x", message: "", action: "none" }])).toBe("blocked");
    expect(computedStatus("blocked", [])).toBe("eligible");
    expect(computedStatus("claimed", [{ code: "x", message: "", action: "none" }])).toBe("claimed");
  });
});

describe("claim updates", () => {
  const claim = { status: "eligible" as const, currency: "INR", received_amount: null, expected_amount: "87480.00", claimed_amount: null };
  it("refuses computed statuses, blocked claims and credits without amounts", () => {
    expect(incentiveUpdateProblem(claim, { status: "blocked" }, [])?.key).toBe("status_computed");
    expect(incentiveUpdateProblem(claim, { status: "claimed" }, [{ code: "x", message: "", action: "none" }])?.key).toBe("claim_blocked");
    expect(incentiveUpdateProblem(claim, { status: "received" }, [])?.key).toBe("credit_amount_required");
    expect(incentiveUpdateProblem(claim, { status: "received", received_amount: "87000" }, [])).toBeNull();
    expect(incentiveUpdateProblem({ ...claim, currency: null, expected_amount: null }, { claimed_amount: "1" }, [])?.key).toBe("incentive_amounts_currency");
    expect(incentiveUpdateProblem(claim, { claimed_amount: "1.001" }, [])?.key).toBe("amount_precision");
  });
  it("suggests the usual next statuses", () => {
    expect(nextStatuses("eligible")).toEqual(["claimed", "expired"]);
    expect(nextStatuses("sanctioned")).toEqual(["received", "rejected"]);
    expect(nextStatuses("received")).toEqual([]);
  });
});

describe("totals and deadlines", () => {
  const c = (o: Partial<Incentive>): Incentive => ({ programme_code: "RODTEP", programme_name: "RoDTEP", currency: "INR", status: "eligible", expected_amount: "100.00", claimed_amount: null, received_amount: null, claim_deadline: null, ...o }) as Incentive;
  it("sums per programme and currency; due counts open claims only", () => {
    const t = incentiveTotals([c({}), c({ status: "blocked", expected_amount: "50.50" }), c({ status: "received", expected_amount: "200", received_amount: "195" }), c({ programme_code: "DBK", programme_name: "Duty drawback" })]);
    expect(t.map((x) => [x.programme_code, x.count, x.blocked, x.expected, x.received, x.due])).toEqual([
      ["DBK", 1, 0, "100.00", "0.00", "100.00"],
      ["RODTEP", 3, 1, "350.50", "195.00", "150.50"],
    ]);
  });
  it("tones the claim deadline", () => {
    expect(claimDeadlineTone(c({ claim_deadline: "2026-11-30" }), T)).toBe("block");
    expect(claimDeadlineTone(c({ claim_deadline: "2026-12-20" }), T)).toBe("warn");
    expect(claimDeadlineTone(c({ claim_deadline: "2026-12-20", status: "claimed" }), T)).toBe("neutral");
  });
});

describe("scrips", () => {
  const s = (o: Partial<Scrip> = {}): Scrip => ({ id: "s", number: "S1", pack_code: "IN", programme_code: "RODTEP", programme_name: "RoDTEP", currency: "INR", face_value: "26850.00", issued_on: "2026-07-15", expires_on: "2027-07-15", utilised_amount: "12000.00", transferred_amount: "0.00", balance_amount: "14850.00", status: "partly_used", status_label: "", incentive_ids: [], movements: [], amounts_visible: true, credited_total: null, transfer_discount: "0", sale_outstanding: "0", notes: null, version: 1, created_at: "", ...o });
  it("tracks balance and status", () => {
    expect(scripBalance(s())).toBe("14850");
    expect(scripStatus(s(), T)).toBe("partly_used");
    expect(scripStatus(s({ utilised_amount: "0" }), T)).toBe("active");
    expect(scripStatus(s({ utilised_amount: "0", transferred_amount: "26850" }), T)).toBe("transferred");
    expect(scripStatus(s({ expires_on: "2026-12-01" }), T)).toBe("expired");
  });
  it("refuses use beyond balance or after expiry", () => {
    expect(scripProblem(s(), { amount: "14850.01", reference: "BE 1" }, T)?.key).toBe("scrip_exceeds_balance");
    expect(scripProblem(s({ expires_on: "2026-12-01" }), { amount: "1", reference: "BE 1" }, T)?.key).toBe("scrip_expired");
    expect(scripProblem(s(), { amount: "1000", counterparty: "X", price: "975" }, T)).toBeNull();
    expect(realisedPct("1000", "975")).toBe("97.5");
  });
});

describe("licences", () => {
  const l: Licence = {
    id: "l",
    number: "0310876543",
    pack_code: "IN",
    programme_code: "ADVANCE_AUTHORISATION",
    programme_name: "Advance Authorisation",
    authorisation_label: "Advance Authorisation",
    closing_due_on: null,
    next_due: null,
    closed_on: null,
    notes: null,
    warnings: [],
    updated_at: "",
    issued_on: "2026-05-01",
    import_valid_until: "2027-05-01",
    eo_due_on: "2027-10-28",
    currency: "INR",
    duty_saved: "1840000.00",
    eo_required_value: "21500000.00",
    eo_fulfilled_value: "9875000.00",
    items: [{ id: "it", line_no: 1, warnings: [], description: "TiO2", hs_code: "32061110", unit: "MT", allowed_quantity: "120.000", allowed_value: "16800000.00", used_quantity: "74.500", used_value: "10430000.00" }],
    links: [{ id: "k", source: "manual", claim_id: null, customs_declaration_id: null, unit: "MT", kind: "import", document_ref: "BE 1", document_date: "2026-06-01", line_no: 1, item_id: "it", quantity: "74.500", value: "10430000.00", created_at: "" }],
    status: "active",
    status_label: "",
    eodc_ref: null,
    amounts_visible: true,
    version: 1,
    created_at: "",
  };
  it("measures entitlement used and obligation fulfilled", () => {
    expect(licenceProgress(l, T)).toMatchObject({ importUsedPct: "62.1", eoFulfilledPct: "45.9", eoRemaining: "11625000.00", tone: "neutral" });
    expect(licenceProgress({ ...l, eo_due_on: "2027-01-15" }, T).tone).toBe("warn");
    expect(licenceStatus({ ...l, eo_fulfilled_value: "21500000" }, T)).toBe("obligation_fulfilled");
    expect(licenceStatus({ ...l, eo_due_on: "2026-11-01" }, T)).toBe("expired");
  });
  it("guards links", () => {
    expect(licenceLinkProblem(l, { kind: "import", document_ref: "BE 1", document_date: T, line_no: 1, item_id: "it", value: "1" })?.key).toBe("licence_link_duplicate");
    expect(licenceLinkProblem(l, { kind: "import", document_ref: "BE 2", document_date: "2027-06-01", line_no: 1, item_id: "it", value: "1" })?.key).toBe("licence_expired");
    expect(licenceLinkProblem(l, { kind: "import", document_ref: "BE 2", document_date: T, line_no: 1, item_id: "it", value: "6370000.01" })?.key).toBe("licence_link_exceeds");
    expect(licenceLinkProblem(l, { kind: "import", document_ref: "BE 2", document_date: T, line_no: 1, item_id: "it", quantity: "46", value: "1" })?.key).toBe("licence_link_exceeds");
    expect(licenceLinkProblem(l, { kind: "export", document_ref: "SB 9", document_date: T, line_no: 1, value: "5000000" })).toBeNull();
  });
});

describe("compliance calendar", () => {
  const i = (id: string, due_on: string, done = false): ComplianceItem => ({ id, kind: "eo_due", kind_label: "", title: id, due_on, subject_type: "licence", subject_id: id, href: "", pack_code: "IN", done });
  it("buckets open items by urgency, sorted", () => {
    const b = calendarBuckets([i("late", "2026-11-30"), i("week", "2026-12-09"), i("month", "2026-12-20"), i("later", "2027-03-01"), i("done", "2026-11-01", true), i("soon", "2026-12-03")], T);
    expect(Object.fromEntries(Object.entries(b).map(([k, v]) => [k, v.map((x) => x.id)]))).toEqual({ overdue: ["late"], this_week: ["soon", "week"], this_month: ["month"], later: ["later"] });
  });
});
