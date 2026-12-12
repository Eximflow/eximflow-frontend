import { describe, expect, it } from "vitest";
import type { Realisation } from "../api";
import {
  applyStage,
  certificateEligible,
  initialStages,
  matchCertificate,
  nextManualStage,
  parseCertificateCsv,
  periodFor,
  realisationDeadline,
  realisationProgress,
  realisationRequestProblem,
  remittancePlanProblem,
  remittanceProblem,
  remittanceSchemeFor,
  requestTransitionProblem,
  schemeFor,
  stageProblem,
  type MappableInvoice,
} from "../logic";

const IN = schemeFor("in")!;
const T = "2026-12-02";

const real = (o: Partial<Realisation> = {}): Realisation => ({
  id: "r1",
  amount: "48600.00",
  amounts_visible: true,
  currency: "EUR",
  current_stage: "payment_received",
  current_stage_label: "Payment received",
  next_stage: "bank_advice",
  customs_declaration_id: null,
  deadline: "2027-08-16",
  deadline_passed: false,
  declaration_date: "2026-09-19",
  declaration_ref: "7338701",
  filing_draft: null,
  filing_name: "e-BRC",
  invoice_id: "i1",
  invoice_ref: "INV-2026-0141",
  pack_code: "IN",
  payment_id: "p1",
  realised_on: "2026-11-04",
  scheme: IN.name,
  shipment_id: null,
  stages: initialStages(IN, "2026-11-04"),
  status: "open",
  status_label: "In progress",
  version: 1,
  ...o,
});

describe("schemes are pack data", () => {
  it("India has a scheme; packs without one don't track realisation", () => {
    expect(IN.stages.map((s) => s.code)).toEqual(["payment_received", "bank_advice", "ebrc_filed", "ebrc_issued"]);
    expect(schemeFor("US")).toBeNull();
    expect(schemeFor(null)).toBeNull();
  });

  it("picks the effective-dated period, currency-specific first", () => {
    expect(periodFor(IN, "2025-06-01", "USD")?.months).toBe(9);
    expect(periodFor(IN, "2026-01-10", "USD")?.months).toBe(15);
    expect(periodFor(IN, "2026-07-01", "USD")?.months).toBe(9);
    expect(periodFor(IN, "2026-11-01", "INR")?.months).toBe(12);
    expect(periodFor(IN, "2026-11-01", "USD")?.months).toBe(9);
    expect(realisationDeadline(IN, "2026-01-31", "USD")).toBe("2027-04-30");
  });
});

describe("stages", () => {
  it("records only the next manual stage, in order", () => {
    expect(stageProblem(real(), "bank_advice", IN)).toBeNull();
    expect(stageProblem(real(), "ebrc_filed", IN)).toMatchObject({ key: "stage_out_of_order", params: { expected: "IRM / FIRA / bank advice received" }, status: 409 });
    expect(stageProblem(real(), "payment_received", IN)?.key).toBe("stage_automatic");
    expect(stageProblem(real(), "shipped", IN)?.key).toBe("stage_unknown");
    expect(stageProblem(real({ status: "complete" }), "bank_advice", IN)?.key).toBe("realisation_complete");
    expect(stageProblem(real({ status: "cancelled" }), "bank_advice", IN)?.key).toBe("realisation_cancelled");
    expect(nextManualStage(real(), IN)?.code).toBe("bank_advice");
    expect(nextManualStage(real({ status: "complete" }), IN)).toBeNull();
  });

  it("drafts the filing data on bank advice and completes on the last stage", () => {
    const facts = {
      declaration_ref: "7338701",
      declaration_date: "2026-09-19",
      invoice_ref: "INV-2026-0141",
      invoice_date: "2026-09-18",
      invoice_currency: "EUR",
      invoice_amount: "48600.00",
      realised_amount: "48600.00",
      realised_on: "2026-11-04",
      payment_reference: "SWIFT 2611RCH4471",
      bank_advice_ref: null,
      buyer_name: "Demo Chemie Handel GmbH",
      buyer_country: "DE",
    };
    const a = applyStage(real(), { stage: "bank_advice", reference: "IRM0026118871" }, IN, T, facts);
    expect(a.current_stage).toBe("bank_advice");
    expect(a.filing_draft).toMatchObject({ shipping_bill_number: "7338701", fira_number: "IRM0026118871", realised_value: "48600.00" });
    expect(a.stages[1]).toMatchObject({ done: true, occurred_on: T, reference: "IRM0026118871", recorded_by: "person" });
    const b = applyStage(a, { stage: "ebrc_filed" }, IN, T);
    const c = applyStage(b, { stage: "ebrc_issued", reference: "EBRC26HDFC000412" }, IN, T);
    expect(c).toMatchObject({ status: "complete", status_label: "Complete", next_stage: null, version: 4 });
  });

  it("tones the deadline", () => {
    expect(realisationProgress(real(), T)).toMatchObject({ done: 1, total: 4, tone: "neutral" });
    expect(realisationProgress(real({ deadline: "2026-12-20" }), T).tone).toBe("warn");
    expect(realisationProgress(real({ deadline: "2026-11-20" }), T)).toMatchObject({ tone: "block", daysLeft: -12 });
    expect(realisationProgress(real({ status: "complete" }), T)).toMatchObject({ tone: "ok", next: null });
  });
});

describe("inward remittances", () => {
  const S = remittanceSchemeFor("IN");
  const body = { reference: "IRM0026118871", amount: "48600.00", currency: "EUR", remittance_date: T, bank_code: "HDFC0000060", branch_code: "0510005", purpose_code: "P0102" };

  it("checks formats per the pack's scheme", () => {
    expect(remittanceProblem(body, S)).toBeNull();
    expect(remittanceProblem({ ...body, bank_code: "HDFC1000060" }, S)).toMatchObject({ key: "remittance_bank_code_format", params: { label: "IFSC" } });
    expect(remittanceProblem({ ...body, branch_code: "123" }, S)?.params?.label).toBe("AD code");
    expect(remittanceProblem({ ...body, purpose_code: "X1" }, S)?.key).toBe("remittance_purpose_format");
    expect(remittanceProblem({ ...body, reference: "" }, S)?.key).toBe("remittance_reference_format");
    expect(remittanceProblem({ ...body, amount: "1.001" }, S)?.key).toBe("amount_precision");
    expect(remittanceProblem(body, S, "USD")?.key).toBe("remittance_payment_currency");
    expect(remittanceProblem(body, null)?.key).toBe("remittances_not_in_pack");
  });

  it("knows which purpose codes back a certificate", () => {
    expect(certificateEligible(S, "P0102")).toBe(true);
    expect(certificateEligible(S, "P0101")).toBe(false);
    expect(certificateEligible(null, "P0102")).toBe(false);
  });

  it("plans a mapping within what's available and each invoice's value", () => {
    const invoices = new Map<string, MappableInvoice>([
      ["a", { id: "a", ref: "INV-A", status: "paid", currency: "EUR", value: "48600", mapped: "0" }],
      ["b", { id: "b", ref: "INV-B", status: "draft", currency: "EUR", value: "100", mapped: "0" }],
      ["c", { id: "c", ref: "INV-C", status: "open", currency: "USD", value: "100", mapped: "0" }],
      ["d", { id: "d", ref: "INV-D", status: "open", currency: "EUR", value: "100", mapped: "90" }],
    ]);
    const r = { currency: "EUR", available_amount: "48600.00" };
    expect(remittancePlanProblem(r, [{ invoice_id: "a", amount: "48600" }], invoices)).toBeNull();
    expect(remittancePlanProblem(r, [{ declaration_ref: "7338701", amount: "100" }], invoices)).toBeNull();
    expect(remittancePlanProblem(r, [{ amount: "1" }], invoices)?.key).toBe("remittance_needs_target");
    expect(remittancePlanProblem(r, [{ invoice_id: "a", amount: "48600.01" }], invoices)?.key).toBe("remittance_exceeds_available");
    expect(remittancePlanProblem(r, [{ invoice_id: "b", amount: "1" }], invoices)?.key).toBe("remittance_invoice_not_issued");
    expect(remittancePlanProblem(r, [{ invoice_id: "c", amount: "1" }], invoices)?.key).toBe("remittance_currency");
    expect(remittancePlanProblem(r, [{ invoice_id: "d", amount: "5" }, { invoice_id: "d", amount: "6" }], invoices)?.key).toBe("remittance_exceeds_invoice");
    expect(remittancePlanProblem(r, [], invoices)?.key).toBe("remittance_needs_target");
  });
});

describe("certificate import", () => {
  const csv = [
    "eBRC Number,eBRC Date,Shipping Bill Number,Shipping Bill Date,Port Code,Invoice Number,Realised Currency,Realised Value,Realisation Date,Status",
    "EBRC1,02-12-2026,7338701,19-09-2026,INNSA1,INV-2026-0141,EUR,48600.00,04-11-2026,Active",
    "EBRC2,02-12-2026,7338709,,INNSA1,,EUR,10800.00,30-11-2026,Cancelled",
    ",,,,,,EUR,,,",
  ].join("\n");

  it("reads rows and names unreadable ones", () => {
    const r = parseCertificateCsv(csv);
    expect("key" in r).toBe(false);
    if ("key" in r) return;
    expect(r.rows[0]).toMatchObject({ number: "EBRC1", issued_on: "2026-12-02", declaration_date: "2026-09-19", realised_amount: "48600", status: "active" });
    expect(r.rows[1].status).toBe("cancelled");
    expect(r.issues).toHaveLength(1);
    expect(parseCertificateCsv("number,amount\nX,1")).toMatchObject({ key: "certificate_columns" });
    expect(parseCertificateCsv("number")).toMatchObject({ key: "certificate_empty" });
  });

  it("matches one way exactly, else says why not", () => {
    const open = [
      { id: "r1", status: "open", currency: "EUR", amount: "30000", declaration_ref: "7338701", invoice_ref: "INV-2026-0141" },
      { id: "r2", status: "open", currency: "EUR", amount: "18600", declaration_ref: "7338701", invoice_ref: "INV-2026-0141" },
      { id: "r3", status: "complete", currency: "EUR", amount: "48600", declaration_ref: "7338701", invoice_ref: null },
    ];
    const row = { status: "active" as const, currency: "EUR", realised_amount: "48600", declaration_ref: "7338701", bill_ref: null };
    expect(matchCertificate(row, open)).toMatchObject({ status: "matched", realisation_ids: ["r1", "r2"] });
    expect(matchCertificate({ ...row, realised_amount: "100" }, open)).toMatchObject({ status: "unmatched", note: "amount_mismatch" });
    expect(matchCertificate({ ...row, currency: "USD" }, open)).toMatchObject({ status: "unmatched", note: "no_record", note_label: "No open realisation has this shipping bill or invoice number in USD." });
    expect(matchCertificate({ ...row, status: "cancelled" }, open).status).toBe("skipped");
    const twins = [
      { id: "a", status: "open", currency: "EUR", amount: "100", declaration_ref: "S", invoice_ref: null },
      { id: "b", status: "open", currency: "EUR", amount: "100", declaration_ref: "S", invoice_ref: null },
    ];
    expect(matchCertificate({ ...row, declaration_ref: "S", realised_amount: "100" }, twins).status).toBe("ambiguous");
  });
});

describe("extension and write-off requests", () => {
  const targets = [{ id: "r1", status: "open" as const, deadline: "2027-06-18", currency: "EUR", amount: "48600.00" }];
  it("checks the kind's own fields", () => {
    expect(realisationRequestProblem({ kind: "extension", realisation_ids: ["r1"], reason: "Buyer's bank delay", requested_date: "2027-09-18" }, targets)).toBeNull();
    expect(realisationRequestProblem({ kind: "extension", realisation_ids: ["r1"], reason: "x", requested_date: "2027-06-01" }, targets)?.key).toBe("request_extension_date");
    expect(realisationRequestProblem({ kind: "write_off", realisation_ids: ["r1"], reason: "Buyer insolvent", amount: "48600.01" }, targets)?.key).toBe("request_amount_exceeds");
    expect(realisationRequestProblem({ kind: "reduction", realisation_ids: ["r1"], reason: "Quality claim", amount: "1200.00" }, targets)).toBeNull();
    expect(realisationRequestProblem({ kind: "write_off", realisation_ids: [], reason: "x", amount: "1" }, [])?.key).toBe("request_needs_declarations");
    expect(realisationRequestProblem({ kind: "write_off", realisation_ids: ["r1"], reason: " ", amount: "1" }, targets)?.key).toBe("request_reason_required");
  });

  it("only moves forward", () => {
    expect(requestTransitionProblem({ status: "draft" }, "sent")).toBeNull();
    expect(requestTransitionProblem({ status: "approved" }, "withdrawn")?.key).toBe("request_closed");
    expect(requestTransitionProblem({ status: "sent" }, "approved")).toBeNull();
  });
});
