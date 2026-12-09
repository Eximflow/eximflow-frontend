"use client";

/**
 * Realised exchange gain/loss report (FX-01 › Realised gain/loss, PAY-01 card, INV-02 and receipt one-liners):
 * `payments_realised_fx`. The backend does all the maths; amounts are decimal strings in the base currency and the
 * UI only formats them. The http path is the generated operation; the mock below serves synthetic receipts.
 */
import { api, type Schema } from "@/lib/api/core/typed";
import { defineMockOp, type OpInit } from "@/lib/api/core/ops";
import { useOp } from "@/lib/api/core/hooks";
import { dayFromNow } from "@/lib/api/core/mock";
import { fixtureId, requirePermission, respond } from "@/lib/api/setup/mock-kit";
import { usePermission } from "@/lib/permissions";
import * as D from "@/lib/api/payments/decimal";

export type RealisedFxReport = Schema<"RealisedFxReport">;
export type RealisedFxLine = Schema<"RealisedFxLine">;
export type RealisedFxGroup = Schema<"RealisedFxGroup">;
export type RealisedFxTotals = Schema<"RealisedFxTotals">;
export type RealisedFxGroupBy = Schema<"RealisedFxGroupBy">;
export type MissingRate = Schema<"MissingRate">;
export type FxRateUsed = Schema<"FxRateUsed">;
export type RealisedFxQuery = NonNullable<OpInit<"payments_realised_fx">["query"]>;

export const REALISED_GROUPS: readonly RealisedFxGroupBy[] = ["month", "customer", "shipment", "invoice", "payment"];

export const realisedFxHttp = {
  report: (query: RealisedFxQuery = {}): Promise<RealisedFxReport> => api.get("/payments/realised-fx", { query }),
};

/** The report for a range and grouping. Needs `finance:read`: without it nothing is requested. */
export function useRealisedFx(query: RealisedFxQuery, opts: { enabled?: boolean } = {}) {
  const canRead = usePermission("finance:read");
  return useOp("payments_realised_fx", { query }, { enabled: canRead && (opts.enabled ?? true), staleTime: 30_000 });
}

/* ---------------------------------------------------------------- mock (synthetic USD and EUR receipts against an INR base) */

const BASE = "INR";
const CUSTOMERS = { us: { id: fixtureId(169, 1), name: "Synthetic Buyer Inc" }, de: { id: fixtureId(169, 2), name: "Synthetic Buyer GmbH" } };
const SHIPMENTS = { a: { id: fixtureId(169, 11), ref: "SYN-SHP-0001" }, b: { id: fixtureId(169, 12), ref: "SYN-SHP-0002" } };

/** A day this month: `daysAgo` back from today, but never before the 1st. */
function thisMonth(daysAgo: number): string {
  const first = `${dayFromNow(0).slice(0, 8)}01`;
  const d = dayFromNow(-daysAgo);
  return d < first ? first : d;
}

const rate = (currency: string, value: string, on: string, id: number): FxRateUsed => ({ currency, base_currency: BASE, rate: value, rate_date: on, basis: "rate_table", basis_label: "Rate table", source: "bank", inverse: false, fx_rate_id: fixtureId(169, 100 + id) });

interface Seed {
  n: number;
  customer: keyof typeof CUSTOMERS;
  shipment: keyof typeof SHIPMENTS;
  currency: "USD" | "EUR";
  amount: string;
  booked: string;
  realised: string | null;
  bookedBase: string;
  realisedBase: string | null;
  gain: string | null;
  daysAgo: number;
}

const SEEDS: Seed[] = [
  { n: 1, customer: "us", shipment: "a", currency: "USD", amount: "10000.00", booked: "83.0000", realised: "84.5000", bookedBase: "830000.00", realisedBase: "845000.00", gain: "15000.00", daysAgo: 5 },
  { n: 2, customer: "us", shipment: "b", currency: "USD", amount: "2000.00", booked: "84.0000", realised: "83.4000", bookedBase: "168000.00", realisedBase: "166800.00", gain: "-1200.00", daysAgo: 4 },
  { n: 3, customer: "de", shipment: "a", currency: "EUR", amount: "5000.00", booked: "90.1000", realised: "91.0000", bookedBase: "450500.00", realisedBase: "455000.00", gain: "4500.00", daysAgo: 2 },
  { n: 4, customer: "de", shipment: "b", currency: "EUR", amount: "3000.00", booked: "90.1000", realised: null, bookedBase: "270300.00", realisedBase: null, gain: null, daysAgo: 1 },
];

function lineOf(s: Seed): RealisedFxLine {
  const on = thisMonth(s.daysAgo);
  return {
    invoice_id: fixtureId(169, 200 + s.n),
    invoice_ref: `SYN-INV-${String(s.n).padStart(4, "0")}`,
    payment_id: fixtureId(169, 300 + s.n),
    payment_reference: `SYN-RCPT-${String(s.n).padStart(4, "0")}`,
    allocation_id: fixtureId(169, 400 + s.n),
    advance_id: null,
    customer_id: CUSTOMERS[s.customer].id,
    shipment_id: SHIPMENTS[s.shipment].id,
    kind: "receipt",
    kind_label: "Receipt",
    status: s.realised ? "computed" : "realised_rate_missing",
    status_label: s.realised ? "Valued" : "Rate missing",
    invoice_currency: s.currency,
    invoice_amount: s.amount,
    payment_currency: s.currency,
    amount: s.amount,
    bank_charges: "0.00",
    base_currency: BASE,
    booked_rate: rate(s.currency, s.booked, thisMonth(s.daysAgo + 20), s.n),
    realised_rate: s.realised ? rate(s.currency, s.realised, on, 10 + s.n) : null,
    booked_base: s.bookedBase,
    realised_base: s.realisedBase,
    gain: s.gain,
    missing: s.realised ? null : { currency: s.currency, base_currency: BASE, on },
    realised_on: on,
  };
}

function totalsOf(lines: readonly RealisedFxLine[]): RealisedFxTotals {
  const gains = lines.map((l) => l.gain).filter((g): g is string => !!g);
  return {
    base_currency: BASE,
    count: lines.length,
    gains: D.money(D.sum(gains.filter((g) => D.isPositive(g))), BASE),
    losses: D.money(D.sum(gains.filter((g) => D.isNegative(g))), BASE),
    net: D.money(D.sum(gains), BASE),
    missing: lines.filter((l) => !!l.missing).length,
  };
}

function groupKey(by: RealisedFxGroupBy, l: RealisedFxLine): { key: string; label: string } {
  switch (by) {
    case "month":
      return { key: l.realised_on.slice(0, 7), label: new Date(`${l.realised_on.slice(0, 7)}-01T00:00:00Z`).toLocaleDateString("en", { month: "long", year: "numeric", timeZone: "UTC" }) };
    case "customer":
      return { key: l.customer_id, label: Object.values(CUSTOMERS).find((c) => c.id === l.customer_id)?.name ?? l.customer_id };
    case "shipment":
      return { key: l.shipment_id ?? "none", label: Object.values(SHIPMENTS).find((s) => s.id === l.shipment_id)?.ref ?? "No shipment" };
    case "invoice":
      return { key: l.invoice_id, label: l.invoice_ref ?? l.invoice_id };
    case "payment":
      return { key: l.payment_id, label: l.payment_reference ?? l.payment_id };
  }
}

/** Test/demo handle: what the mock reports for a query (the same code path the registered operation uses). */
export function realisedFxMock(query: RealisedFxQuery = {}): RealisedFxReport {
  requirePermission("finance:read");
  const date_to = query.date_to ?? dayFromNow(0);
  const date_from = query.date_from ?? `${date_to.slice(0, 8)}01`;
  const lines = SEEDS.map(lineOf)
    .filter((l) => l.realised_on >= date_from && l.realised_on <= date_to)
    .filter((l) => !query.customer_id || l.customer_id === query.customer_id)
    .filter((l) => !query.shipment_id || l.shipment_id === query.shipment_id)
    .filter((l) => !query.currency || l.invoice_currency === query.currency.toUpperCase());
  const by = query.group_by ?? null;
  const groups: RealisedFxGroup[] = [];
  if (by) {
    const seen = new Map<string, { label: string; lines: RealisedFxLine[] }>();
    for (const l of lines) {
      const g = groupKey(by, l);
      const cur = seen.get(g.key) ?? { label: g.label, lines: [] };
      cur.lines.push(l);
      seen.set(g.key, cur);
    }
    for (const [key, g] of seen) groups.push({ key, label: g.label, totals: totalsOf(g.lines) });
  }
  const missing = new Map<string, MissingRate>();
  const rates = new Map<string, FxRateUsed>();
  for (const l of lines) {
    if (l.missing) missing.set(`${l.missing.currency}${l.missing.on}`, l.missing);
    for (const r of [l.booked_rate, l.realised_rate]) if (r) rates.set(r.fx_rate_id ?? `${r.currency}${r.rate_date}`, r);
  }
  return {
    base_currency: BASE,
    date_from,
    date_to,
    time_zone: "Asia/Kolkata",
    group_by: by,
    totals: totalsOf(lines),
    groups,
    ...(query.lines ? { lines } : {}),
    missing_rates: [...missing.values()],
    rates: [...rates.values()],
  };
}

export function registerRealisedFxMockOps(): void {
  defineMockOp("payments_realised_fx", ({ query }) => respond(realisedFxMock(query ?? {})));
}
