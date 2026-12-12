import { DAY, fromNow } from "@/lib/api/core/mock";
import { PARTY_IDS } from "@/lib/api/parties/mock/fixtures";
import { sid } from "@/lib/api/sales/fixtures/directory";
import { fixtureId } from "@/lib/api/setup/mock-kit";
import type { CommissionAccrual, CommissionAgreement } from "./types";

/** The demo's sales representative (a party with the representative role in the parties mock). */
export const REP_PARTY_ID = PARTY_IDS["gulf-reps"]!;
const REP_NAME = "Gulf Trade Representatives Synthetic";

const day = (offset: number) => fromNow(offset * DAY).slice(0, 10);

/**
 * Synthetic agreements of the demo agent. Scope buyers are sales-directory customers (Demo Noor Trading LLC, AE), so
 * SO-26-0042 matches two agreements (a chooser) and orders from other countries match none (a warning).
 */
export function commissionAgreementFixtures(): CommissionAgreement[] {
  const base = { agent_id: REP_PARTY_ID, agent_name: REP_NAME, costs_visible: true, hidden_fields: [], notes: null, scope_buyer_ids: [] as string[], scope_countries: [] as string[], valid_to: null as string | null, version: 1 };
  return [
    { ...base, id: fixtureId(61, 1), name: "GCC cover", scope_countries: ["AE", "SA", "OM", "KW"], basis: "fob_value", rate_pct: "2.5000", amount: null, currency: null, earned_on: "payment_received", status: "active", valid_from: day(-90) },
    { ...base, id: fixtureId(61, 2), name: "Dubai key account", scope_buyer_ids: [sid("c", 2)], basis: "invoice_value", rate_pct: "3.0000", amount: null, currency: null, earned_on: "invoice_finalised", status: "active", valid_from: day(-60), valid_to: day(300), notes: "Higher rate while the account is ramping up." },
    { ...base, id: fixtureId(61, 3), name: "Per-order retainer", scope_countries: ["US"], basis: "fixed_per_order", rate_pct: null, amount: "150.0000", currency: "USD", earned_on: "payment_received", status: "suspended", valid_from: day(-30) },
    { ...base, id: fixtureId(61, 4), name: "Gulf pilot", scope_countries: ["AE"], basis: "fixed_per_unit", rate_pct: null, amount: "0.0150", currency: "USD", earned_on: "payment_received", status: "ended", valid_from: day(-400), valid_to: day(-100) },
  ];
}

/** A second demo representative (no party record: accruals carry the name). */
export const REP2_PARTY_ID = fixtureId(62, 99);
const REP2_NAME = "Nile Valley Sales Synthetic";

/**
 * Synthetic earnings. The Gulf representative: two owed USD items (475 each, 950 together), 1,425 USD settled and one
 * owed EUR item. The Nile representative: owed EUR items and one negative item a credit note took back.
 */
export function commissionAccrualFixtures(): CommissionAccrual[] {
  const row = (n: number, over: Partial<CommissionAccrual> & Pick<CommissionAccrual, "amount" | "currency" | "order_ref" | "invoice_number" | "status" | "agent_id" | "agent_name">): CommissionAccrual => ({
    id: fixtureId(63, n),
    agreement_id: fixtureId(61, over.agent_id === REP2_PARTY_ID ? 5 : 1),
    basis_amount: over.amount === null ? null : String(Number(over.amount) * 20),
    costs_visible: true,
    created_at: fromNow(-n * DAY),
    invoice_id: fixtureId(64, n),
    outgoing_payment_id: null,
    sales_order_id: fixtureId(65, n),
    source_event: "payment_allocated",
    ...over,
  });
  const gulf = { agent_id: REP_PARTY_ID, agent_name: REP_NAME } as const;
  const nile = { agent_id: REP2_PARTY_ID, agent_name: REP2_NAME } as const;
  return [
    row(1, { ...gulf, amount: "475.0000", currency: "USD", order_ref: "SO-26-0042", invoice_number: "INV-26-0101", status: "accrued" }),
    row(2, { ...gulf, amount: "475.0000", currency: "USD", order_ref: "SO-26-0043", invoice_number: "INV-26-0107", status: "accrued" }),
    row(3, { ...gulf, amount: "120.0000", currency: "EUR", order_ref: "SO-26-0044", invoice_number: "INV-26-0112", status: "accrued" }),
    row(4, { ...nile, amount: "300.0000", currency: "EUR", order_ref: "SO-26-0045", invoice_number: "INV-26-0115", status: "accrued", source_event: "invoice_finalised" }),
    row(5, { ...nile, amount: "200.0000", currency: "EUR", order_ref: "SO-26-0046", invoice_number: "INV-26-0118", status: "accrued", source_event: "invoice_finalised" }),
    row(6, { ...nile, amount: "-80.0000", currency: "EUR", order_ref: "SO-26-0045", invoice_number: "INV-26-0115", status: "accrued", source_event: "credit_note", created_at: fromNow(-2 * DAY), invoice_id: fixtureId(64, 4), sales_order_id: fixtureId(65, 4), reversed_by_note_id: fixtureId(67, 1), reversed_by_note_number: "CN-26-0004" }),
    row(7, { ...gulf, amount: "475.0000", currency: "USD", order_ref: "SO-26-0031", invoice_number: "INV-26-0071", status: "settled", outgoing_payment_id: fixtureId(66, 1) }),
    row(8, { ...gulf, amount: "475.0000", currency: "USD", order_ref: "SO-26-0032", invoice_number: "INV-26-0075", status: "settled", outgoing_payment_id: fixtureId(66, 1) }),
    row(9, { ...gulf, amount: "475.0000", currency: "USD", order_ref: "SO-26-0033", invoice_number: "INV-26-0079", status: "settled", outgoing_payment_id: fixtureId(66, 1) }),
  ];
}
