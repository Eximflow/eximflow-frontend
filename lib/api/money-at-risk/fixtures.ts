/**
 * Synthetic money at risk for Meridian (mock mode and tests): INR base, items in INR, USD and one in AED with no
 * listed rate (so "Not converted" shows), one per kind (all nine, plus the caution kind) and two caution lines for one bill (USD and EUR, BE #1058). Dates are relative to the workspace day (`dayKey`)
 * so countdowns stay live. Rate arithmetic happens here, in the fixture, the way the server does it; the screen
 * never adds money.
 */
import { DAY, HOUR } from "@/lib/api/core/mock"; // #248 (HOUR)
import type { Schema } from "@/lib/api/core/typed";
import { dayKey } from "@/lib/dates";
import { CAUTION_BILL_ID, CAUTION_BILL_REF, CAUTION_DAYS } from "@/lib/api/proceeds/caution";
import { countdownHref, MONEY_AT_RISK_KINDS } from "./logic";
type MoneyFigure = Schema<"MoneyFigure">;
type FxRateUsed = Schema<"FxRateUsed">;
import type { MoneyAtRisk, MoneyAtRiskBlock, MoneyAtRiskKind, MoneyAtRiskLine, MoneyAtRiskOrder, SuggestedActionCode } from "./types"; // #248 (MoneyAtRiskOrder)

const USD_INR = 84.1;
const dec = (n: number) => n.toFixed(4);
const day = (n: number) => dayKey(Date.now() + n * DAY);
const id = (n: number) => `d1000000-0000-4000-8000-${String(n).padStart(12, "0")}`;

const KIND_LABELS: Record<MoneyAtRiskKind, string> = {
  incentive_unclaimed: "Incentives not claimed",
  incentive_not_credited: "Incentives not credited",
  scrip_expiring: "Scrips expiring",
  proceeds_deadline: "Proceeds deadline",
  ebrc_missing: "Realisation certificate missing",
  forward_cover_unused: "Forward cover unused",
  lc_presentation_closing: "LC presentation closing",
  refund_held: "Refunds held",
  bank_overcharge: "Bank charges above tariff",
  proceeds_caution_risk: "Proceeds near the regulator's limit", // BE #998
  scrip_sale_unpaid: "Scrip sales not paid", // BE #909
};

const ACTION_LABELS: Record<SuggestedActionCode, string> = {
  file_claim: "File the claim",
  clear_blocker: "Clear what blocks the claim",
  follow_up_claim: "Follow up the claim",
  use_or_transfer_scrip: "Use or sell the scrip",
  request_extension: "Ask the bank for an extension",
  chase_buyer: "Chase the buyer",
  chase_bank_certificate: "Ask the bank for the certificate",
  use_or_roll_over_cover: "Use or roll over the cover",
  present_documents: "Present the documents",
  follow_up_refund: "Follow up the refund",
  dispute_bank_charges: "Ask the bank to refund the excess",
  chase_buyer_before_limit: "Chase the buyer before the limit", // BE #998
  chase_scrip_buyer: "Chase the scrip buyer", // BE #909
};

type Seed = { n: number; keySuffix?: string; subjectId?: string; kind: MoneyAtRiskKind; currency: string; amount: number; due: number | null; subject: [type: string, ref: string, href: string]; code: SuggestedActionCode; text: string; seen: number };

const CAUTION_RULE = "further exports only against full advance payment or an irrevocable letter of credit";
/** The backend's `proceeds_caution_risk` sentence: {amount} from {customer} ... from {date} ({when}) the limit applies: {rule}. */
function cautionText(amount: string, days: number): string {
  const date = new Date(`${day(days)}T00:00:00Z`).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" });
  return `${amount} from Veldhuis Pharma B.V. is still not realised; from ${date} (in ${days} days) the regulator's limit applies: ${CAUTION_RULE}. Chase the buyer before then.`;
}

const SEEDS: Seed[] = [
  { n: 1, kind: "incentive_unclaimed", currency: "INR", amount: 168500, due: 12, subject: ["shipping_bill", "SB-4821907", "/customs/shipping-bills"], code: "file_claim", text: "RoDTEP of INR 1,68,500.00 on shipping bill SB-4821907 is not claimed yet; the claim window closes soon.", seen: -20 },
  { n: 2, kind: "incentive_not_credited", currency: "INR", amount: 150000, due: null, subject: ["incentive_claim", "RODTEP-0092", "/payments/incentives"], code: "follow_up_claim", text: "INR 1,50,000.00 claimed 41 days ago has not been credited.", seen: -41 },
  { n: 3, kind: "scrip_expiring", currency: "INR", amount: 60000, due: 9, subject: ["scrip", "SCRIP-2210", "/payments/incentives"], code: "use_or_transfer_scrip", text: "A scrip worth INR 60,000.00 expires soon and is still unused.", seen: -6 },
  { n: 4, kind: "proceeds_deadline", currency: "USD", amount: 40000, due: -9, subject: ["invoice", "INV-26-0141", "/payments/invoices/7d2f0000-0000-4000-8000-000000000141"], code: "request_extension", text: "USD 40,000.00 from Northwind Trading GmbH was due to be realised by the deadline; ask your bank to extend the period before it is reported.", seen: -38 },
  { n: 5, kind: "ebrc_missing", currency: "USD", amount: 6200, due: 0, subject: ["invoice", "INV-26-0133", "/payments/invoices/7d2f0000-0000-4000-8000-000000000133"], code: "chase_bank_certificate", text: "The bank certificate for USD 6,200.00 realised is still missing.", seen: -14 },
  { n: 6, kind: "forward_cover_unused", currency: "USD", amount: 4800, due: 30, subject: ["forward_contract", "FWD-0048", "/payments/forward-contracts"], code: "use_or_roll_over_cover", text: "A forward cover of USD 4,800.00 has no invoice against it.", seen: -3 },
  { n: 7, kind: "lc_presentation_closing", currency: "USD", amount: 1400, due: 4, subject: ["letter_of_credit", "LC-2026-019", "/letters-of-credit"], code: "present_documents", text: "Documents under LC-2026-019 (USD 1,400.00) must be presented within 4 days.", seen: -2 },
  { n: 8, kind: "refund_held", currency: "INR", amount: 91000, due: null, subject: ["refund", "RFD-0007", "/payments/incentives"], code: "follow_up_refund", text: "An IGST refund of INR 91,000.00 has been held since filing.", seen: -52 },
  { n: 9, kind: "bank_overcharge", currency: "AED", amount: 3400, due: null, subject: ["bank_statement", "STMT-1109", "/payments/bank-charges"], code: "dispute_bank_charges", text: "The bank charged AED 3,400.00 more than the agreed tariff.", seen: -8 },
  // --- BE #998/#1058: one caution line per bill and currency; the key ends in ":<CURRENCY>". The bill is one the proceeds mock serves (shipping bill 4410560, declaration cdId(61,3)), so the countdown link opens its drawer.
  { n: 10, keySuffix: "USD", subjectId: CAUTION_BILL_ID, kind: "proceeds_caution_risk", currency: "USD", amount: 8000, due: CAUTION_DAYS, subject: ["customs_declaration", CAUTION_BILL_REF, countdownHref(CAUTION_BILL_ID)], code: "chase_buyer_before_limit", text: cautionText("USD 8,000.00", CAUTION_DAYS), seen: -5 },
  { n: 10, keySuffix: "EUR", subjectId: CAUTION_BILL_ID, kind: "proceeds_caution_risk", currency: "EUR", amount: 6500, due: CAUTION_DAYS, subject: ["customs_declaration", CAUTION_BILL_REF, countdownHref(CAUTION_BILL_ID)], code: "chase_buyer_before_limit", text: cautionText("EUR 6,500.00", CAUTION_DAYS), seen: -5 },
];

/** The backend's grand-total rule: the caution kind's money is listed under proceeds deadline too, so it is never added. */
export const inGrandTotalKind = (kind: MoneyAtRiskKind): boolean => kind !== "proceeds_caution_risk";

// --- #248 (marked block) ---
/** Which items the AI ranked (seed number, rank, sentence); the others stay unranked and come after, in the default order. */
const AI_RANKING: readonly { n: number; rank: number; text: string }[] = [
  { n: 2, rank: 1, text: "Claimed 41 days ago: a follow-up now is most likely to get it credited this month." },
  { n: 1, rank: 2, text: "The claim window is closing and nothing blocks the claim, so filing it today is easy money." },
  { n: 4, rank: 3, text: "The largest amount, 9 days past the deadline: an extension request is the only way to avoid a report." },
  { n: 3, rank: 4, text: "The scrip is small but expires in 9 days; selling it is quick." },
  { n: 5, rank: 5, text: "Due today; the bank usually issues the certificate within a day once asked." },
  { n: 7, rank: 6, text: "Presentation closes in 4 days; the documents are ready." },
  { n: 8, rank: 7, text: "Held since filing; a status request may release it." },
];
/** Who the next step goes to (the picker's demo parties); items without one start with an empty recipient. */
export const SUGGESTED_PARTY: Readonly<Record<number, string>> = { 1: "pty_atlas", 2: "pty_atlas", 4: "pty_coastal", 5: "pty_coastal", 6: "pty_noor", 7: "pty_rheinfeld", 9: "pty_coastal" };
const AI_RUN_ID = "a1000000-0000-4000-8000-000000000248";

const baseOf = (currency: string, amount: number): number | null => (currency === "INR" ? amount : currency === "USD" ? amount * USD_INR : null);

function line(s: Seed): MoneyAtRiskLine {
  const base = baseOf(s.currency, s.amount);
  return {
    key: `${s.kind}:${s.subject[0]}:${s.subjectId ?? id(s.n)}${s.keySuffix ? `:${s.keySuffix}` : ""}`,
    kind: s.kind,
    kind_label: KIND_LABELS[s.kind],
    currency: s.currency,
    amount: dec(s.amount),
    base_amount: base === null ? null : dec(base),
    due_on: s.due === null ? null : day(s.due),
    days_left: s.due,
    subject: { type: s.subject[0], id: s.subjectId ?? id(s.n), ref: s.subject[1], href: s.subject[2] },
    explanation: s.text,
    suggested_action: { code: s.code, label: ACTION_LABELS[s.code] },
    first_seen_on: day(s.seen),
    // --- #248 (marked block): the AI's rank and sentence for the items it ranked; the party the next step goes to.
    ai_rank: AI_RANKING.find((r) => r.n === s.n)?.rank ?? null,
    ai_explanation: AI_RANKING.find((r) => r.n === s.n)?.text ?? null,
    suggested_party_id: SUGGESTED_PARTY[s.n] ?? null,
  };
}

/** The server's order: base amount, largest first (no base last), then due date. */
function byRisk(a: MoneyAtRiskLine, b: MoneyAtRiskLine): number {
  const x = a.base_amount === null ? -1 : Number(a.base_amount);
  const y = b.base_amount === null ? -1 : Number(b.base_amount);
  if (x !== y) return y - x;
  // No base on either side: the original amount, largest first, like the backend's `order_key`.
  if (x === -1 && Number(a.amount) !== Number(b.amount)) return Number(b.amount) - Number(a.amount);
  const due = (a.due_on ?? "9999").localeCompare(b.due_on ?? "9999");
  return due !== 0 ? due : a.key.localeCompare(b.key);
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

/** Which kind the recovered figure belongs to (a credited incentive): filtering by kind filters it too, as on the server. */
const RECOVERED_KIND: MoneyAtRiskKind = "incentive_not_credited";
const RECOVERED = { currency: "INR", amount: "50000.0000", base_amount: "50000.0000" };

/**
 * Like the server: `kinds` filters the items, and `kinds[]`, `total`, `recovered` and `missing_rates` are all worked
 * out over the filtered items (an unselected kind comes back with count 0 and an empty total).
 */
export function moneyAtRiskFixture(kinds: readonly MoneyAtRiskKind[] = [], generatedAt: string = new Date().toISOString(), order: MoneyAtRiskOrder = "default"): MoneyAtRisk { // #248 (order)
  const all = SEEDS.map(line).sort(byRisk);
  // --- #248 (marked block): `order=ai` puts the ranked items first by rank (stable: the others keep the default order).
  if (order === "ai") all.sort((a, b) => (a.ai_rank ?? 1e9) - (b.ai_rank ?? 1e9));
  const items = kinds.length ? all.filter((l) => kinds.includes(l.kind)) : all;
  const counted = items.filter((l) => inGrandTotalKind(l.kind));
  const recovered = !kinds.length || kinds.includes(RECOVERED_KIND) ? [RECOVERED] : [];
  return {
    generated_at: generatedAt,
    as_of: day(0),
    base_currency: "INR",
    rates: RATES(),
    missing_rates: [...new Set(items.filter((l) => l.base_amount === null).map((l) => l.currency))].sort(), // every line, caution included (the grand-total figure's own missing_rates leaves them out)
    total: figureOf(counted),
    recovered: figureOf(recovered),
    recovered_since: periodStart(),
    kinds: MONEY_AT_RISK_KINDS.map((kind) => {
      const of = items.filter((l) => l.kind === kind);
      return { kind, label: KIND_LABELS[kind], count: of.length, total: figureOf(of), in_grand_total: inGrandTotalKind(kind) }; // BE #998
    }),
    items,
    truncated: false,
    ai: { ranked_at: new Date(Date.parse(generatedAt) - HOUR).toISOString(), run_id: AI_RUN_ID, items_ranked: AI_RANKING.length }, // #248
  };
}

/** 1 April of the fiscal year that contains today. */
function periodStart(): string {
  const [y, m] = day(0).split("-").map(Number);
  return `${m >= 4 ? y : y - 1}-04-01`;
}

/** The owner dashboard's `money_at_risk` block (the server sends `null` instead without `finance:read`). */
export function moneyAtRiskBlockFixture(): MoneyAtRiskBlock {
  const d = moneyAtRiskFixture();
  return { total: d.total, recovered: d.recovered, count: d.items.filter((l) => inGrandTotalKind(l.kind)).length, href: "/money-at-risk" };
}
