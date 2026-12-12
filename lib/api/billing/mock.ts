import { DAY, fromNow } from "@/lib/api/core/mock";
import { fixtureId, pageOf, requirePermission, respond } from "@/lib/api/setup/mock-kit";
import { membersTable } from "@/lib/api/members/mock";
import type { BillingApi, BillingInvoice, BillingOverview } from "./api";

function overview(): BillingOverview {
  const used = membersTable.all().filter((m) => m.status !== "disabled").length;
  return {
    plan: { code: "growth", name: "Growth", price: { amount: "249.00", currency: "USD" }, interval: "month" },
    status: "active",
    trial_ends_at: null,
    renews_at: fromNow(18 * DAY),
    seats: { used, included: 10, price_per_extra: { amount: "29.00", currency: "USD" } },
    usage: { shipments_used: 38, shipments_included: 50, ai_runs_used: 4_210, ai_runs_included: 5_000, period_start: fromNow(-12 * DAY), period_end: fromNow(18 * DAY) },
    payment_method: { brand: "Visa", last4: "4242", expires: "08/28" },
    billing_email: "accounts@demo-exports.example",
  };
}

function invoices(): BillingInvoice[] {
  return Array.from({ length: 8 }, (_, i) => ({
    id: fixtureId(59, i + 1),
    number: `EF-2026-${String(1180 - i * 37).padStart(5, "0")}`,
    issued_at: fromNow(-(12 + i * 30) * DAY),
    period: new Date(Date.now() - (12 + i * 30) * DAY).toISOString().slice(0, 7),
    amount: { amount: i === 0 ? "307.00" : "249.00", currency: "USD" },
    status: "paid" as const,
    pdf_url: `/mock-downloads/eximflow-invoice-${i + 1}.pdf`,
  }));
}

export const billingMock: BillingApi = {
  async overview() {
    requirePermission("workspace:data");
    return respond(overview());
  },
  async invoices(query = {}) {
    requirePermission("workspace:data");
    return respond(pageOf(invoices(), query.cursor, 6));
  },
};
