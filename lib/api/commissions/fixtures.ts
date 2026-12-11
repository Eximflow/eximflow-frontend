import { DAY, fromNow } from "@/lib/api/core/mock";
import { PARTY_IDS } from "@/lib/api/parties/mock/fixtures";
import { sid } from "@/lib/api/sales/fixtures/directory";
import { fixtureId } from "@/lib/api/setup/mock-kit";
import type { CommissionAgreement } from "./types";

/** The demo's sales representative (a party with the representative role in the parties mock). */
export const REP_PARTY_ID = PARTY_IDS["gulf-reps"]!;
const REP_NAME = "Gulf Trade Representatives Synthetic";

const day = (offset: number) => fromNow(offset * DAY).slice(0, 10);

/**
 * Synthetic agreements of the demo agent. Scope buyers are sales-directory customers (Al Noor Trading LLC, AE), so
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
