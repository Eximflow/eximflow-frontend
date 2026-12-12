/** Synthetic sign-ups for the platform console mock (OPS-05): relative times, invented companies, `.example` emails. */
import { DAY, HOUR, fromNow } from "@/lib/api/core/mock";
import type { OpsSignup } from "./types";

const id = (n: number) => `0190f0d4-7c1a-7000-b000-${String(n).padStart(12, "0")}`;

export function signupFixtures(): OpsSignup[] {
  return [
    { tenant_id: id(1), name: "Quick Trade Synthetic", country: "AE", base_currency: "AED", trade_roles: ["exporter"], created_at: fromNow(-3 * HOUR), creator_email: "founder@quicktrade.example", status: "pending", decided_at: null, decision_note: null, deletion_scheduled_for: null },
    { tenant_id: id(2), name: "Harbour Lane Imports Synthetic", country: "GB", base_currency: "GBP", trade_roles: ["importer", "trader"], created_at: fromNow(-26 * HOUR), creator_email: "owner@harbourlane.example", status: "pending", decided_at: null, decision_note: null, deletion_scheduled_for: null },
    { tenant_id: id(3), name: "Demo Exports Synthetic", country: "IN", base_currency: "INR", trade_roles: ["exporter"], created_at: fromNow(-40 * DAY), creator_email: "ops@demo-exports.example", status: "active", decided_at: fromNow(-39 * DAY), decision_note: null, deletion_scheduled_for: null },
    { tenant_id: id(4), name: "Spam Goods Synthetic", country: "US", base_currency: "USD", trade_roles: ["trader"], created_at: fromNow(-5 * DAY), creator_email: "x1@spam.example", status: "declined", decided_at: fromNow(-4 * DAY), decision_note: "Looks like a bulk sign-up.", deletion_scheduled_for: fromNow(9 * DAY) },
  ];
}
