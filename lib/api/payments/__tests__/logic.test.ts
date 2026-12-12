import { describe, expect, it } from "vitest";
import {
  ageingRows,
  bucketFor,
  buildAgeingReport,
  chargesBand,
  dueTone,
  findRate,
  fmtMoney,
  forwardCancelProblem,
  forwardCreateProblem,
  forwardGainLoss,
  forwardRolloverProblem,
  forwardStatus,
  forwardUtiliseProblem,
  marginTotals,
  marginVariance,
  splitByWeights,
  tileLines,
  toCurrency,
  totalsByCurrency,
  vendorBillProblem,
  vendorBillStatus,
  vendorBillTotals,
  type AgeingItem,
  type RateRow,
} from "../logic";
import type { ForwardContract, MarginLine } from "../types";

const T = "2026-12-02";
const rate = (id: string, base: string, quote: string, r: string, date: string, source: RateRow["source"] = "reference"): RateRow => ({ id, base, quote, rate: r, rate_date: date, source });

describe("ageing buckets", () => {
  it("puts an invoice due today in current and yesterday in 1-30", () => {
    expect(bucketFor("2026-12-02", T)).toBe("current");
    expect(bucketFor("2026-12-01", T)).toBe("1_30");
    expect(bucketFor("2026-11-02", T)).toBe("1_30");
    expect(bucketFor("2026-11-01", T)).toBe("31_60");
    expect(bucketFor("2026-09-03", T)).toBe("61_90");
    expect(bucketFor("2026-09-02", T)).toBe("90_plus");
  });

  it("tones a due date", () => {
    expect(dueTone("2026-12-01", T)).toBe("block");
    expect(dueTone("2026-12-05", T)).toBe("warn");
    expect(dueTone("2026-12-20", T)).toBe("neutral");
  });
});

describe("FX rate choice", () => {
  const rates = [
    rate("a", "USD", "INR", "84.10", "2026-11-30"),
    rate("b", "USD", "INR", "84.20", "2026-12-01", "manual"),
    rate("c", "USD", "INR", "84.30", "2026-12-01", "bank"),
    rate("d", "INR", "EUR", "0.0112", "2026-12-01"),
    rate("e", "USD", "INR", "90", "2026-12-03"),
    { ...rate("f", "GBP", "INR", "106", "2026-12-01"), archived_at: "2026-12-01T00:00:00Z" },
  ];

  it("takes the newest on or before the date, preferring reference, bank, manual", () => {
    expect(findRate(rates, "USD", "INR", T)).toMatchObject({ id: "c", rate: "84.3", inverse: false });
  });

  it("uses the inverse of the opposite pair", () => {
    expect(findRate(rates, "EUR", "INR", T)).toMatchObject({ id: "d", rate: "89.28571429", inverse: true });
  });

  it("ignores future, stale and archived rates", () => {
    expect(findRate(rates, "USD", "INR", "2026-12-20")).toBeNull();
    expect(findRate(rates, "USD", "INR", "2026-12-20", { maxAgeDays: 31 })?.id).toBe("e");
    expect(findRate(rates, "GBP", "INR", T)).toBeNull();
    expect(findRate(rates, "USD", "INR", T, { source: "manual" })?.id).toBe("b");
  });

  it("converts or says it can't", () => {
    expect(toCurrency("100", "USD", "USD", null)).toBe("100.00");
    expect(toCurrency("100", "USD", "INR", null)).toBeNull();
    expect(toCurrency("100", "USD", "INR", findRate(rates, "USD", "INR", T))).toBe("8430.00");
  });
});

describe("bank-charges band", () => {
  const s = { charges_tolerance_pct: "5", charges_caps: {} as Record<string, string> };
  it("is the smaller of the percentage and the currency's cap", () => {
    expect(chargesBand("64000", "USD", s)).toBe("100.00");
    expect(chargesBand("1000", "USD", s)).toBe("50.00");
    expect(chargesBand("1000", "XYZ", s)).toBe("50.00");
    expect(chargesBand("64000", "USD", { ...s, charges_caps: { USD: "40" } })).toBe("40.00");
    expect(chargesBand("4860000", "JPY", s)).toBe("15000");
  });
});

describe("ageing report", () => {
  const items: AgeingItem[] = [
    { customer_id: "c1", customer_name: "Demo Chemie", currency: "EUR", outstanding: "10000", due_date: "2026-12-10", secured: false },
    { customer_id: "c1", customer_name: "Demo Chemie", currency: "EUR", outstanding: "2500.50", due_date: "2026-11-20", secured: true },
    { customer_id: "c2", customer_name: "Demo Noor", currency: "USD", outstanding: "16600", due_date: "2026-11-12", secured: false },
    { customer_id: "c3", customer_name: "Hokuto", currency: "JPY", outstanding: "4860000", due_date: "2026-09-20", secured: false },
    { customer_id: "c4", customer_name: "Zero", currency: "USD", outstanding: "0", due_date: "2026-11-12", secured: false },
  ];
  const rates = [rate("u", "USD", "INR", "84.125", "2026-12-01"), rate("e", "EUR", "INR", "89.44", "2026-12-01"), rate("j", "JPY", "INR", "0.5612", "2026-11-30")];

  it("sums per currency, never across, and converts to base at listed rates", () => {
    const r = buildAgeingReport(items, { today: T, baseCurrency: "INR", rates, visible: true });
    expect(r.totals.map((t) => [t.currency, t.total, t.count])).toEqual([
      ["EUR", "12500.50", 2],
      ["JPY", "4860000", 1],
      ["USD", "16600.00", 1],
    ]);
    const eur = r.totals[0];
    expect(eur.secured).toBe("2500.50");
    expect(eur.unsecured).toBe("10000.00");
    expect(eur.buckets.find((b) => b.bucket === "current")?.amount).toBe("10000.00");
    expect(eur.buckets.find((b) => b.bucket === "1_30")?.amount).toBe("2500.50");
    // base = Σ convert(total, rate) per currency, rounded once per currency
    // 12500.50 × 89.44 + 4860000 × 0.5612 + 16600 × 84.125, each rounded once in INR
    expect(r.base?.total).toBe("5241951.72");
    expect(r.missing_rates).toEqual([]);
    expect(r.rates.map((x) => x.currency).sort()).toEqual(["EUR", "JPY", "USD"]);
  });

  it("names currencies without a rate and leaves base null", () => {
    const r = buildAgeingReport(items, { today: T, baseCurrency: "INR", rates: rates.slice(0, 2), visible: true });
    expect(r.missing_rates).toEqual(["JPY"]);
    expect(r.base).toBeNull();
  });

  it("groups by buyer with a base line per group", () => {
    const r = buildAgeingReport(items, { today: T, baseCurrency: "INR", rates, visible: true, groupBy: "buyer" });
    expect(r.groups.map((g) => g.label)).toEqual(["Demo Noor", "Hokuto", "Demo Chemie"]);
    expect(r.groups[0].base?.total).toBe("1396475.00");
    const rows = ageingRows(r);
    expect(rows[2].shares?.current).toBe("80.0");
  });

  it("hides amounts but keeps counts for roles without finance:read", () => {
    const r = buildAgeingReport(items, { today: T, baseCurrency: "INR", rates, visible: false });
    expect(r.amounts_visible).toBe(false);
    expect(r.totals[0].total).toBeNull();
    expect(r.totals[0].count).toBe(2);
    expect(r.base?.total).toBeNull();
  });
});

describe("per-currency totals and tiles", () => {
  it("sums per currency and keeps hidden amounts hidden", () => {
    expect(totalsByCurrency([{ currency: "USD", amount: "1.10" }, { currency: "USD", amount: "2" }, { currency: "EUR", amount: "5" }, { currency: null, amount: "9" }])).toEqual([
      { currency: "EUR", count: 1, amount: "5.00" },
      { currency: "USD", count: 2, amount: "3.10" },
    ]);
    expect(totalsByCurrency([{ currency: "USD", amount: null }])).toEqual([{ currency: "USD", count: 1, amount: null }]);
  });

  it("builds tile lines largest count first", () => {
    const t = tileLines([{ currency: "EUR", count: 1, amount: "5.00" }, { currency: "USD", count: 3, amount: "9.00" }]);
    expect(t.lines[0].money).toEqual({ amount: "9.00", currency: "USD" });
    expect(t.count).toBe(4);
    expect(tileLines([{ currency: "USD", count: 1, amount: null }]).hidden).toBe(true);
  });

  it("formats parameters like the backend", () => {
    expect(fmtMoney("1250", "USD")).toBe("USD 1,250.00");
    expect(fmtMoney("-4860000", "JPY")).toBe("JPY -4,860,000");
  });
});

describe("forward contracts", () => {
  const c = (o: Partial<ForwardContract> = {}): ForwardContract => ({
    id: "f",
    ref: "FWD-1",
    bank_name: "HDFC",
    base: "USD",
    quote: "INR",
    amount: "100000.00",
    rate: "84.65",
    booked_on: "2026-10-01",
    maturity_date: "2027-01-01",
    utilised_amount: "40000.00",
    balance_amount: "60000.00",
    status: "partly_utilised",
    status_label: "",
    utilisations: [],
    rollovers: [],
    cancelled_on: null,
    cancel_reason: null,
    gain_loss: "0",
    notes: null,
    amounts_visible: true,
    version: 1,
    created_at: "",
    ...o,
  });

  it("computes gain or loss against spot", () => {
    expect(forwardGainLoss("40000", "84.65", "84.01", "INR")).toBe("25600.00");
    expect(forwardGainLoss("10000", "84.00", "84.50", "INR")).toBe("-5000.00");
  });

  it("derives status", () => {
    expect(forwardStatus(c(), T)).toBe("partly_utilised");
    expect(forwardStatus(c({ utilised_amount: "0.00" }), T)).toBe("booked");
    expect(forwardStatus(c({ utilised_amount: "100000.00" }), T)).toBe("utilised");
    expect(forwardStatus(c({ maturity_date: "2026-11-01" }), T)).toBe("expired");
    expect(forwardStatus(c({ status: "cancelled" }), T)).toBe("cancelled");
  });

  it("guards booking, utilising, rolling over and cancelling", () => {
    expect(forwardCreateProblem({ bank_name: "x", base: "USD", quote: "USD", amount: "1", rate: "1", maturity_date: "2027-01-01" }, T)?.key).toBe("fx_same_currency");
    expect(forwardCreateProblem({ bank_name: "x", base: "USD", quote: "INR", amount: "1", rate: "1", maturity_date: "2026-01-01" }, T)?.key).toBe("forward_maturity_before_booking");
    expect(forwardUtiliseProblem(c(), { amount: "60000.01", spot_rate: "84" }, T)?.key).toBe("forward_exceeds_balance");
    expect(forwardUtiliseProblem(c(), { amount: "60000", spot_rate: "84" }, T)).toBeNull();
    expect(forwardUtiliseProblem(c(), { amount: "1", spot_rate: "84" }, T, "EUR")?.key).toBe("forward_payment_currency");
    expect(forwardUtiliseProblem(c({ maturity_date: "2026-11-01" }), { amount: "1", spot_rate: "84" }, T)?.key).toBe("forward_matured");
    expect(forwardRolloverProblem(c(), { to_maturity: "2026-12-31", to_rate: "85" }, T)?.key).toBe("forward_rollover_date");
    expect(forwardRolloverProblem(c({ maturity_date: "2026-11-01" }), { to_maturity: "2027-03-01", to_rate: "85" }, T)).toBeNull();
    expect(forwardCancelProblem(c(), { reason: " ", spot_rate: "84" }, T)?.key).toBe("cancel_reason_required");
    expect(forwardCancelProblem(c({ status: "cancelled" }), { reason: "x", spot_rate: "84" }, T)?.status).toBe(409);
  });
});

describe("vendor bills", () => {
  const lines = [
    { category: "customs_broker" as const, description: "Clearance", amount: "8500.00", tax_amount: "1530.00" },
    { category: "port" as const, description: "THC", amount: "14200.00", tax_amount: "2556.00" },
  ];

  it("totals lines exactly", () => {
    expect(vendorBillTotals(lines, "INR")).toEqual({ subtotal: "22700.00", tax_total: "4086.00", total: "26786.00" });
  });

  it("requires allocations to equal the total", () => {
    expect(vendorBillProblem({ currency: "INR", lines, allocations: [{ shipment_id: "a", amount: "13393" }, { shipment_id: "b", amount: "13393" }] })).toBeNull();
    expect(vendorBillProblem({ currency: "INR", lines, allocations: [{ shipment_id: "a", amount: "13393" }] })?.key).toBe("vendor_bill_allocation_total");
    expect(vendorBillProblem({ currency: "INR", lines: [] })?.key).toBe("vendor_bill_no_lines");
    expect(vendorBillProblem({ currency: "JPY", lines: [{ category: "bank", description: "x", amount: "10.5" }] })?.key).toBe("amount_precision");
  });

  it("splits by weights to the minor unit, remainder to the largest share", () => {
    const parts = splitByWeights("100.00", "USD", [
      { id: "a", weight: "1" },
      { id: "b", weight: "1" },
      { id: "c", weight: "1" },
    ]);
    expect(parts.map((p) => p.amount)).toEqual(["33.34", "33.33", "33.33"]);
    expect(splitByWeights("100", "USD", [])).toEqual([]);
  });

  it("derives payable status", () => {
    expect(vendorBillStatus("100", "0")).toBe("unpaid");
    expect(vendorBillStatus("100", "40")).toBe("partly_paid");
    expect(vendorBillStatus("100", "100")).toBe("paid");
    expect(vendorBillStatus("100", "0", true)).toBe("disputed");
  });
});

describe("shipment margin", () => {
  const lines: MarginLine[] = [
    { key: "revenue", label: "Revenue", kind: "income", costed: "1000000", actual: "990000" },
    { key: "product_cost", label: "Product", kind: "cost", costed: "720000", actual: "720000" },
    { key: "freight", label: "Freight", kind: "cost", costed: "60000", actual: "65000" },
    { key: "incentives", label: "Incentives", kind: "income", costed: "18000", actual: null },
  ];

  it("computes costed and actual margin and percentages", () => {
    expect(marginTotals(lines, "INR")).toEqual({ costed: "238000.00", actual: "205000.00", costedPct: "23.8", actualPct: "20.7" });
  });

  it("signs variance so positive helps the margin", () => {
    expect(marginVariance(lines[2])).toBe("-5000");
    expect(marginVariance(lines[0])).toBe("-10000");
    expect(marginVariance(lines[3])).toBeNull();
  });
});
