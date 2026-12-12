import { describe, expect, it } from "vitest";
import type { RateRow } from "@/lib/api/payments/logic";
import { autoApplyEligible, dedupeKey, leftAfter, matchedShare, parseStatementCsv, planAllocation, receiptProblem, suggestConverted, suggestMatches, suggestionToRequest, type AllocInvoice, type MatchSettings } from "../logic";

const T = "2026-12-02";
const settings: MatchSettings = { charges_tolerance_pct: "5", charges_caps: {}, auto_apply_min_confidence: "0.95", auto_apply_max_amount: null, auto_apply_currency: null };
const rates: RateRow[] = [{ id: "r1", base: "EUR", quote: "GBP", rate: "0.8420", rate_date: "2026-11-29", source: "bank" }];
const inv = (o: Partial<AllocInvoice>): AllocInvoice => ({ id: "i", ref: "INV-2026-0144", status: "open", currency: "USD", outstanding: "18900.00", customer_id: "c4", customer_name: "Demo Savannah Agro Supplies Ltd", due_date: "2026-08-14", ...o });

describe("record receipt checks", () => {
  const base = { amount: "63955.00", currency: "USD", value_date: T, source: "manual" as const };
  it("accepts a plain receipt", () => {
    expect(receiptProblem(base)).toBeNull();
  });
  it("needs all four conversion fields together and consistent", () => {
    expect(receiptProblem({ ...base, converted_amount: "5372859.55" })?.key).toBe("fx_incomplete");
    expect(receiptProblem({ ...base, converted_amount: "5372859.55", converted_currency: "INR", fx_rate: "84.01", fx_rate_date: T })).toBeNull();
    expect(receiptProblem({ ...base, converted_amount: "5372859.56", converted_currency: "INR", fx_rate: "84.01", fx_rate_date: T })).toBeNull(); // within one minor unit
    expect(receiptProblem({ ...base, converted_amount: "5372860.00", converted_currency: "INR", fx_rate: "84.01", fx_rate_date: T })?.key).toBe("fx_inconsistent");
    expect(receiptProblem({ ...base, converted_amount: "1", converted_currency: "USD", fx_rate: "1", fx_rate_date: T })?.key).toBe("fx_same_currency");
  });
  it("checks precision and positivity", () => {
    expect(receiptProblem({ ...base, amount: "10.001" })?.key).toBe("amount_precision");
    expect(receiptProblem({ ...base, amount: "0" })?.key).toBe("amount_not_positive");
    expect(receiptProblem({ ...base, currency: "JPY", amount: "1500.5" })?.key).toBe("amount_precision");
    expect(receiptProblem({ ...base, bank_charges: "-1" })?.field).toBe("bank_charges");
  });
  it("proposes the converted amount and a duplicate key", () => {
    expect(suggestConverted("63955.00", "84.01", "INR")).toBe("5372859.55");
    expect(suggestConverted("", "84", "INR")).toBeNull();
    expect(dedupeKey({ bank_reference: "chips 0336-7781", amount: "63955.00", currency: "USD", value_date: T })).toBe(`CHIPS03367781|63955|USD|${T}`);
    expect(dedupeKey({ bank_reference: null, amount: "1", currency: "USD", value_date: T })).toBeNull();
  });
});

describe("allocation plan", () => {
  const payment = { currency: "USD", amount: "64000.00", allocated_amount: "0.00", value_date: T, bank_charges: null };
  const invoices = new Map([
    ["a", inv({ id: "a", ref: "INV-A", outstanding: "40000.00" })],
    ["b", inv({ id: "b", ref: "INV-B", outstanding: "24045.00" })],
    ["p", inv({ id: "p", ref: "INV-P", status: "paid", outstanding: "0" })],
    ["g", inv({ id: "g", ref: "INV-G", currency: "GBP", outstanding: "4210.00" })],
  ]);

  it("plans lines with bank charges inside the band", () => {
    const plan = planAllocation(payment, { lines: [{ invoice_id: "a", amount: "40000", bank_charges: "0" }, { invoice_id: "b", amount: "24000", bank_charges: "45" }] }, invoices, rates, settings);
    expect(plan.ok).toBe(true);
    if (plan.ok) {
      expect(plan.total).toBe("64000.00");
      expect(plan.lines[1]).toMatchObject({ invoice_amount: "24000.00", bank_charges: "45.00", rate: null });
    }
  });

  it("refuses in the server's order", () => {
    const P = (lines: { invoice_id: string; amount: string; bank_charges?: string }[], p = payment) => {
      const r = planAllocation(p, { lines: lines.map((l) => ({ bank_charges: "0", ...l })) }, invoices, rates, settings);
      return r.ok ? null : r.problem.key;
    };
    expect(P([{ invoice_id: "a", amount: "1" }], { ...payment, allocated_amount: "64000.00" })).toBe("nothing_left");
    expect(P([{ invoice_id: "a", amount: "1.001" }])).toBe("allocation_currency");
    expect(P([{ invoice_id: "a", amount: "40000" }, { invoice_id: "b", amount: "24000.01" }])).toBe("allocation_exceeds_payment");
    expect(P([{ invoice_id: "a", amount: "1" }, { invoice_id: "a", amount: "1" }])).toBe("allocation_duplicate_invoice");
    expect(P([{ invoice_id: "zz", amount: "1" }])).toBe("invoice_not_found");
    expect(P([{ invoice_id: "p", amount: "1" }])).toBe("allocation_invoice_closed");
    expect(P([{ invoice_id: "b", amount: "24000", bank_charges: "101" }])).toBe("allocation_charges_too_high");
    expect(P([{ invoice_id: "b", amount: "24045.01" }])).toBe("allocation_exceeds_invoice");
  });

  it("converts at the recorded rate, and asks for one when missing", () => {
    const eur = { ...payment, currency: "EUR", amount: "5000.00" };
    const ok = planAllocation(eur, { lines: [{ invoice_id: "g", amount: "5000", bank_charges: "0" }] }, invoices, rates, settings);
    expect(ok.ok && ok.lines[0]).toMatchObject({ invoice_amount: "4210.00", rate: { rate: "0.842" } });
    const late = planAllocation({ ...eur, value_date: "2026-12-30" }, { lines: [{ invoice_id: "g", amount: "1", bank_charges: "0" }] }, invoices, rates, settings);
    expect(!late.ok && late.problem).toMatchObject({ key: "allocation_needs_rate", params: { invoice: "INV-G", from: "EUR", to: "GBP" } });
  });

  it("widens the band to the charges the bank reported", () => {
    const reported = { ...payment, bank_charges: "150.00" };
    const r = planAllocation(reported, { lines: [{ invoice_id: "b", amount: "23895", bank_charges: "150" }] }, invoices, rates, settings);
    expect(r.ok).toBe(true);
  });

  it("tracks what's left while typing", () => {
    expect(leftAfter(payment, [{ amount: "40000" }, { amount: "abc" }])).toBe("24000.00");
    expect(matchedShare({ amount: "64000", allocated_amount: "16000" })).toBe(25);
  });
});

describe("match suggestions", () => {
  const pay = { id: "p", currency: "USD", amount: "18900.00", allocated_amount: "0", value_date: T, bank_charges: null, payer_party_id: null, payer_name: null, remitter_text: "SAVANNAH AGRO SUPPLIES LTD INV 0144", bank_reference: "UTR 26113300918" };

  it("ranks an exact match with the reference tail and payer name first", () => {
    const s = suggestMatches(pay, [inv({ id: "x" }), inv({ id: "y", ref: "INV-2026-0151", customer_id: "c3", customer_name: "Sabor do Campo", outstanding: "14200.00" })], rates, settings);
    expect(s[0]).toMatchObject({ kind: "exact", kind_label: "Exact match", allocatable: true, unallocated: "0.00" });
    expect(s[0].reasons.map((r) => r.code)).toEqual(["amount_exact", "reference_match", "payer_name_match"]);
    expect(s[0].confidence).toBe("0.7000");
    expect(s[1].kind).toBe("overpayment");
    expect(s[1].unallocated).toBe("4700.00");
  });

  it("recognises a short payment as bank charges and a big shortfall as a part payment", () => {
    expect(suggestMatches({ ...pay, amount: "18860.00" }, [inv({})], rates, settings)[0]).toMatchObject({ kind: "bank_charges", lines: [{ bank_charges: "40.00", invoice_amount: "18860.00" }] });
    expect(suggestMatches({ ...pay, amount: "10000.00" }, [inv({})], rates, settings)[0].kind).toBe("partial");
  });

  it("finds several invoices of one customer that add up", () => {
    const s = suggestMatches({ ...pay, amount: "30000.00", remitter_text: "DEMO NOOR", payer_party_id: "c2" }, [inv({ id: "1", ref: "INV-1", customer_id: "c2", outstanding: "10000.00", due_date: "2026-10-01" }), inv({ id: "2", ref: "INV-2", customer_id: "c2", outstanding: "20000.00", due_date: "2026-11-01" })], rates, settings);
    const multi = s.find((x) => x.kind === "multi_invoice");
    expect(multi?.lines.map((l) => l.invoice_ref)).toEqual(["INV-1", "INV-2"]);
    expect(multi?.reasons[0].label).toBe("Covers 2 invoices");
  });

  it("shows a different currency without a rate but can't allocate it", () => {
    const s = suggestMatches({ ...pay, currency: "EUR", amount: "100.00", value_date: "2026-12-30" }, [inv({ currency: "GBP", outstanding: "84.20" })], rates, settings);
    expect(s[0]).toMatchObject({ kind: "currency_mismatch", allocatable: false, auto_apply_eligible: false });
  });

  it("caps confidence on a duplicate bank reference and penalises another payer", () => {
    const s = suggestMatches({ ...pay, payer_party_id: "c9" }, [inv({})], rates, settings, { duplicateReference: true });
    expect(Number(s[0].confidence)).toBeLessThanOrEqual(0.3);
    expect(s[0].warnings.map((w) => w.code)).toEqual(["other_buyer", "duplicate_reference"]);
  });

  it("auto-applies only exact or bank-charge matches under the threshold", () => {
    expect(autoApplyEligible("exact", "0.96", "100", "USD", settings)).toBe(true);
    expect(autoApplyEligible("partial", "0.99", "100", "USD", settings)).toBe(false);
    expect(autoApplyEligible("exact", "0.94", "100", "USD", settings)).toBe(false);
    expect(autoApplyEligible("exact", "0.99", "5000", "USD", { ...settings, auto_apply_currency: "USD", auto_apply_max_amount: "1000" })).toBe(false);
    expect(autoApplyEligible("exact", "0.99", "500", "EUR", { ...settings, auto_apply_currency: "USD" })).toBe(false);
  });

  it("turns a suggestion into an allocation request", () => {
    const s = suggestMatches(pay, [inv({ id: "x" })], rates, settings)[0];
    expect(suggestionToRequest(s)).toEqual({ confidence: s.confidence, lines: [{ invoice_id: "x", amount: "18900.00", bank_charges: "0.00", fx_rate_id: null }] });
  });
});

describe("bank statement CSV", () => {
  it("reads credits, skips debits, flags bad lines", () => {
    const csv = [
      "Value Date,Description,Reference,Debit,Credit,Currency",
      '28/11/2026,"SAVANNAH AGRO, NAIROBI",UTR 1,,"18,900.00",USD',
      "29/11/2026,BANK FEE,FEE 1,25.00,,USD",
      "30/11/2026,GREAT LAKES,CHIPS 2,,63955.00,USD",
      "31/11/2026,BAD DATE,X,,1.00,USD",
      "2026-12-01,NO AMOUNT,Y,,,USD",
    ].join("\n");
    const r = parseStatementCsv(csv);
    expect("key" in r).toBe(false);
    if ("key" in r) return;
    expect(r.rows.map((x) => [x.body.value_date, x.body.amount, x.body.remitter_text])).toEqual([
      ["2026-11-28", "18900.00", "SAVANNAH AGRO, NAIROBI"],
      ["2026-11-30", "63955.00", "GREAT LAKES"],
    ]);
    expect(r.rows[0].body.source).toBe("statement_line");
    expect(r.skipped_debits).toBe(1);
    expect(r.issues.map((i) => [i.line_no, i.code])).toEqual([
      [5, "bad_date"],
      [6, "bad_amount"],
    ]);
  });

  it("uses the chosen currency when the file has none, and refuses unreadable files", () => {
    const r = parseStatementCsv("date,amount,reference\n2026-12-01,100,R1", "eur");
    expect(!("key" in r) && r.rows[0].body.currency).toBe("EUR");
    expect(parseStatementCsv("foo,bar\n1,2")).toMatchObject({ key: "statement_unreadable" });
    expect(parseStatementCsv("date,amount")).toMatchObject({ key: "statement_empty" });
    const noCur = parseStatementCsv("date,amount\n2026-12-01,100");
    expect(!("key" in noCur) && noCur.issues[0].code).toBe("no_currency");
  });
});
