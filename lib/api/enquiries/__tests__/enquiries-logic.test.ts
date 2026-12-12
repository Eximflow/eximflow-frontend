import { beforeEach, describe, expect, it } from "vitest";
import { sid } from "@/lib/api/sales/fixtures/directory";
import { resetSalesMock, salesDb } from "@/lib/api/sales/mock/db";
import type { Interaction } from "@/lib/api/sales/types";
import {
  analysisRows,
  analysisSummary,
  confidenceText,
  emptyEnquiryForm,
  enquiryActions,
  indicativeValue,
  lostTransition,
  nextFollowUp,
  quoteReadiness,
  toRequirementCreate,
  validateNewEnquiry,
} from "../logic";

beforeEach(() => resetSalesMock());

const req = (n: number) => salesDb().requirements.get(sid("r", n));

describe("analysis view model", () => {
  it("lists fields in reading order with gaps as 'not stated' and low confidence flagged", () => {
    const a = salesDb().analyses.get(sid("r", 4))!;
    const rows = analysisRows(a);
    expect(rows[0]).toMatchObject({ key: "customer", label: "Buyer", gap: false, tone: "ok" });
    const packing = rows.find((r) => r.key === "packing")!;
    expect(packing).toMatchObject({ value: null, gap: true, tone: "warn", confidence: null });
    const currency = rows.find((r) => r.key === "currency")!;
    expect(currency).toMatchObject({ inferred: true, lowConfidence: true, tone: "warn" });
    expect(rows.find((r) => r.key === "quantity")!.evidence).toEqual(["18 MT turmeric and 6 MT cumin"]);
  });

  it("summarises gaps, matches, credit and deviations", () => {
    const s = analysisSummary(salesDb().analyses.get(sid("r", 4))!);
    expect(s).toMatchObject({ status: "needs_review", tone: "warn", gaps: ["Packing", "Delivery window"], matchedLines: 2, unmatchedLines: [], overCreditLimit: false, deviations: 1, hasQuestion: true });
    expect(confidenceText(0.966)).toBe("97% confident");
    expect(confidenceText(null)).toBeNull();
  });
});

describe("quote readiness and actions", () => {
  it("mirrors the draft-quotation guards", () => {
    expect(quoteReadiness(req(4)).ready).toBe(true);
    expect(quoteReadiness(req(13)).problems[0].code).toBe("needs_customer");
    expect(quoteReadiness(req(11)).problems).toEqual([{ code: "quantity_missing", message: "Add the quantity and unit to line 2 before drafting a quotation.", lines: [2] }]);
  });

  it("enables only what the state allows and explains the rest", () => {
    const a = enquiryActions(req(1), { canWrite: true, aiEnabled: true });
    expect(a.quote.allowed).toBe(true);
    expect(a.markLost.allowed).toBe(true);
    expect(a.archive).toEqual({ allowed: false, reason: "Only an enquiry that hasn't been quoted can be archived. Mark it lost or cancel it instead." });
    expect(a.reopen.allowed).toBe(false);

    const lost = enquiryActions(req(10), { canWrite: true, aiEnabled: true });
    expect(lost.reopen.allowed).toBe(true);
    expect(lost.markLost.allowed).toBe(false);

    const viewer = enquiryActions(req(1), { canWrite: false, aiEnabled: true });
    expect(viewer.quote.allowed).toBe(false);

    const noAi = enquiryActions(req(4), { canWrite: true, aiEnabled: false });
    expect(noAi.analyse.reason).toBe("AI analysis is switched off for your workspace.");
  });

  it("builds the mark-lost body with reason and note", () => {
    expect(lostTransition("Price too high", "Vietnam offer at 0.88")).toEqual({ to: "lost", reason: "Price too high: Vietnam offer at 0.88" });
    expect(lostTransition(" Lead time too long ")).toEqual({ to: "lost", reason: "Lead time too long" });
  });
});

describe("follow-ups and value", () => {
  const at = (h: number) => new Date(Date.UTC(2026, 11, 2, 12) + h * 3_600_000).toISOString();
  const i = (id: string, occurred: number, next: number | null): Interaction => ({
    id,
    subject_type: "requirement",
    subject_id: "r",
    kind: "call",
    kind_label: "Call",
    direction: "outbound",
    summary: "",
    outcome: null,
    next_step: `step ${id}`,
    next_step_at: next === null ? null : at(next),
    occurred_at: at(occurred),
    duration_minutes: null,
    contact_id: null,
    created_at: at(occurred),
    created_by: null,
    version: 1,
  });

  it("uses the latest interaction's next step; overdue when past", () => {
    const now = Date.UTC(2026, 11, 2, 12);
    expect(nextFollowUp([i("a", -48, -24), i("b", -2, 24)], now)).toMatchObject({ interactionId: "b", overdue: false });
    expect(nextFollowUp([i("a", -48, -24)], now)).toMatchObject({ interactionId: "a", overdue: true });
    expect(nextFollowUp([], now)).toBeNull();
  });

  it("estimates a value from target prices", () => {
    expect(indicativeValue(req(1))).toEqual({ amount: "51300.00", currency: "EUR" });
    expect(indicativeValue(req(6))).toBeNull();
  });
});

describe("new enquiry form (ENQ-02)", () => {
  it("validates like the API and maps to the create body", () => {
    const f = emptyEnquiryForm();
    expect(validateNewEnquiry(f)).toMatchObject({ customer_id: expect.any(String), "lines.0.description": expect.any(String) });

    f.prospect_name = "Demo Andes Hogar SAS";
    f.introduced_by = "Carlos Ruiz";
    f.lines = [{ product_id: sid("p", 3), description: "", quantity: "2000", unit: "", target_price: "abc" }];
    f.incoterm = "DDU";
    expect(validateNewEnquiry(f)).toEqual({
      "lines.0.unit": "Give the quantity and its unit together.",
      "lines.0.target_price": "Enter a price of zero or more.",
      incoterm: "DDU isn't an Incoterms 2020 rule. Use DAP.",
    });

    f.lines[0].unit = "pcs";
    f.lines[0].target_price = "3.80";
    f.incoterm = "CIF";
    f.incoterm_place = "Cartagena";
    f.currency = "USD";
    f.required_by = "2027-02-15";
    expect(validateNewEnquiry(f)).toEqual({});
    expect(toRequirementCreate(f)).toMatchObject({
      customer_id: null,
      source_channel: "manual",
      incoterm: "CIF",
      incoterm_place: "Cartagena",
      delivery_to: "2027-02-15",
      notes: "Prospect: Demo Andes Hogar SAS\nIntroduced by: Carlos Ruiz",
      lines: [{ product_id: sid("p", 3), description: "Item", quantity: "2000", unit: "pcs", target_price: "3.80" }],
    });
  });
});
