/**
 * Synthetic money at risk for Meridian (mock mode and tests): INR base, items in INR, USD and one in AED with no
 * listed rate (so "Not converted" shows), one per kind (all nine). Dates are relative to the workspace day (`dayKey`)
 * so countdowns stay live. Rate arithmetic happens here, in the fixture, the way the server does it; the screen
 * never adds money.
 */
import { DAY } from "@/lib/api/core/mock";
import type { Schema } from "@/lib/api/core/typed";
import { dayKey } from "@/lib/dates";
import { MONEY_AT_RISK_KINDS } from "./logic";
type MoneyFigure = Schema<"MoneyFigure">;
type FxRateUsed = Schema<"FxRateUsed">;
import type { MoneyAtRisk, MoneyAtRiskBlock, MoneyAtRiskKind, MoneyAtRiskLine, SuggestedActionCode } from "./types";

const USD_INR = 84.1;
const dec = (n: number) => n.toFixed(4);
const day = (n: number) => dayKey(Date.now() + n * DAY);
const id = (n: number) => `d1000000-0000-4000-8000-${String(n).padStart(12, "0")}`;

const KIND_LABELS: Record<MoneyAtRiskKind, string> = {
  incentive_unclaimed: "Incentives not claimed",
  incentive_not_credited: "Incentives claimed, not credited",
  scrip_expiring: "Scrips about to expire",
  proceeds_deadline: "Proceeds deadline",
  ebrc_missing: "Bank certificate missing",
  forward_cover_unused: "Forward cover unused",
  lc_presentation_closing: "Letter of credit closing",
  refund_held: "IGST refunds held",
  bank_overcharge: "Bank charges above the agreed tariff",
};

const ACTION_LABELS: Record<SuggestedActionCode, string> = {
  file_claim: "File the claim",
  clear_blocker: "Clear what is blocking the claim",
  follow_up_claim: "Follow up the claim",
  use_or_transfer_scrip: "Use or transfer the scrip",
  request_extension: "Ask the bank for an extension",
  chase_buyer: "Chase the buyer",
  chase_bank_certificate: "Ask the bank for the certificate",
  use_or_roll_over_cover: "Use or roll over the cover",
  present_documents: "Present the documents",
  follow_up_refund: "Follow up the refund",
  dispute_bank_charges: "Dispute the charges with the bank",
};

type Seed = { n: number; kind: MoneyAtRiskKind; currency: string; amount: number; due: number | null; subject: [type: string, ref: string, href: string]; code: SuggestedActionCode; text: string; seen: number };

const SEEDS: Seed[] = [
  { n: 1, kind: "incentive_unclaimed", currency: "INR", amount: 168512.5, due: 12, subject: ["shipping_bill", "SB-4821907", "/customs/shipping-bills"], code: "file_claim", text: "RoDTEP of INR 1,68,512.50 on shipping bill SB-4821907 is not claimed yet; the claim window closes soon.", seen: -20 },
  { n: 2, kind: "incentive_not_credited", currency: "INR", amount: 150000.25, due: null, subject: ["incentive_claim", "RODTEP-0092", "/payments/incentives"], code: "follow_up_claim", text: "INR 1,50,000.25 claimed 41 days ago has not been credited.", seen: -41 },
  { n: 3, kind: "scrip_expiring", currency: "INR", amount: 60000.75, due: 9, subject: ["scrip", "SCRIP-2210", "/payments/incentives"], code: "use_or_transfer_scrip", text: "A scrip worth INR 60,000.75 expires soon and is still unused.", seen: -6 },
  { n: 4, kind: "proceeds_deadline", currency: "USD", amount: 40000.2, due: -9, subject: ["invoice", "INV-26-0141", "/payments/invoices/7d2f0000-0000-4000-8000-000000000141"], code: "request_extension", text: "USD 40,000.20 from Northwind Trading GmbH was due to be realised by the deadline; ask your bank to extend the period before it is reported.", seen: -38 },
  { n: 5, kind: "ebrc_missing", currency: "USD", amount: 6200.35, due: 0, subject: ["invoice", "INV-26-0133", "/payments/invoices/7d2f0000-0000-4000-8000-000000000133"], code: "chase_bank_certificate", text: "The bank certificate for USD 6,200.35 realised is still missing.", seen: -14 },
  { n: 6, kind: "forward_cover_unused", currency: "USD", amount: 4800.1, due: 30, subject: ["forward_contract", "FWD-0048", "/payments/forward-contracts"], code: "use_or_roll_over_cover", text: "A forward cover of USD 4,800.10 has no invoice against it.", seen: -3 },
  { n: 7, kind: "lc_presentation_closing", currency: "USD", amount: 1400.15, due: 4, subject: ["letter_of_credit", "LC-2026-019", "/letters-of-credit"], code: "present_documents", text: "Documents under LC-2026-019 (USD 1,400.15) must be presented within 4 days.", seen: -2 },
  { n: 8, kind: "refund_held", currency: "INR", amount: 91000.3, due: null, subject: ["refund", "RFD-0007", "/payments/incentives"], code: "follow_up_refund", text: "An IGST refund of INR 91,000.30 has been held since filing.", seen: -52 },
  { n: 9, kind: "bank_overcharge", currency: "AED", amount: 3400.45, due: null, subject: ["bank_statement", "STMT-1109", "/payments/bank-charges"], code: "dispute_bank_charges", text: "The bank charged AED 3,400.45 more than the agreed tariff.", seen: -8 },
];

const baseOf = (currency: string, amount: number): number | null => (currency === "INR" ? amount : currency === "USD" ? amount * USD_INR : null);

function line(s: Seed): MoneyAtRiskLine {
  const base = baseOf(s.currency, s.amount);
  return {
    key: `${s.kind}:${s.subject[0]}:${id(s.n)}`,
    kind: s.kind,
    kind_label: KIND_LABELS[s.kind],
    currency: s.currency,
    amount: dec(s.amount),
    base_amount: base === null ? null : dec(base),
    due_on: s.due === null ? null : day(s.due),
    days_left: s.due,
    subject: { type: s.subject[0], id: id(s.n), ref: s.subject[1], href: s.subject[2] },
    explanation: s.text,
    suggested_action: { code: s.code, label: ACTION_LABELS[s.code] },
    first_seen_on: day(s.seen),
  };
}

/** The server's order: base amount, largest first (no base last), then due date. */
function byRisk(a: MoneyAtRiskLine, b: MoneyAtRiskLine): number {
  const x = a.base_amount === null ? -1 : Number(a.base_amount);
  const y = b.base_amount === null ? -1 : Number(b.base_amount);
  if (x !== y) return y - x;
  return (a.due_on ?? "9999").localeCompare(b.due_on ?? "9999");
}

/** A figure per currency (never summed across currencies) and, when every currency has a rate, in the base. */
export function figureOf(lines: readonly Pick<MoneyAtRiskLine, "currency" | "amount" | "base_amount">[], visible = true): MoneyFigure {
  const per = new Map<string, { amount: number; count: number }>();
  let base: number | null = 0;
  for (const l of lines) {
    const row = per.get(l.currency) ?? { amount: 0, count: 0 };
    per.set(l.currency, { amount: row.amount + Number(l.amount), count: row.count + 1 });
    base = base === null || l.base_amount === null ? null : base + Number(l.base_amount);
  }
  const missing = [...new Set(lines.filter((l) => l.base_amount === null).map((l) => l.currency))];
  return {
    amounts: [...per.entries()].map(([currency, r]) => ({ currency, amount: visible ? dec(r.amount) : null, count: r.count })),
    base: visible && base !== null ? dec(base) : null,
    missing_rates: visible ? missing : [],
  };
}

const RATES = (): FxRateUsed[] => [{ currency: "USD", base_currency: "INR", rate: "84.100000", rate_date: day(-1), basis: "rate_table", basis_label: "Listed rate", inverse: false, fx_rate_id: null, source: "reference" }];

/** `kinds` limits the items and the total; `kinds[]` always lists every kind. */
export function moneyAtRiskFixture(kinds: readonly MoneyAtRiskKind[] = [], generatedAt: string = new Date().toISOString()): MoneyAtRisk {
  const all = SEEDS.map(line).sort(byRisk);
  const items = kinds.length ? all.filter((l) => kinds.includes(l.kind)) : all;
  return {
    generated_at: generatedAt,
    as_of: day(0),
    base_currency: "INR",
    rates: RATES(),
    missing_rates: ["AED"],
    total: figureOf(items),
    recovered: { amounts: [{ currency: "INR", amount: "50000.4000", count: 1 }], base: "50000.4000", missing_rates: [] },
    recovered_since: periodStart(),
    kinds: MONEY_AT_RISK_KINDS.map((kind) => {
      const of = all.filter((l) => l.kind === kind);
      return { kind, label: KIND_LABELS[kind], count: of.length, total: figureOf(of) };
    }),
    items,
    truncated: false,
  };
}

/** 1 April of the fiscal year that contains today. */
function periodStart(): string {
  const [y, m] = day(0).split("-").map(Number);
  return `${m >= 4 ? y : y - 1}-04-01`;
}

/** The owner dashboard's `money_at_risk` block; `visible: false` is what a person without `finance:read` gets. */
export function moneyAtRiskBlockFixture(visible = true): MoneyAtRiskBlock {
  const d = moneyAtRiskFixture();
  const hide = (f: MoneyFigure): MoneyFigure => ({ amounts: f.amounts.map((a) => ({ ...a, amount: null })), base: null, missing_rates: [] });
  return { total: visible ? d.total : hide(d.total), recovered: visible ? d.recovered : d.recovered && hide(d.recovered), count: d.items.length, href: "/money-at-risk" };
}
