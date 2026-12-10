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
import { db as moneyDb } from "@/lib/api/payments/mock/db";
import { customer, SHIPMENTS } from "@/lib/api/payments/mock/directory";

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

/* ---------------------------------------------------------------- mock (the money demo's own foreign-currency receipts, valued against an INR base) */

const BASE = "INR";
/** Booked rates (1 unit of currency in INR) when the invoice was issued; the realised rate drifts from them. */
const BOOKED: Record<string, string> = { USD: "83.0000", EUR: "90.1000", GBP: "105.2000" };

const rate = (currency: string, value: string, on: string, id: number): FxRateUsed => ({ currency, base_currency: BASE, rate: value, rate_date: on, basis: "rate_table", basis_label: "Rate table", source: "bank", inverse: false, fx_rate_id: fixtureId(169, 100 + id) });

/**
 * One line per live foreign-currency allocation of the money demo, so the ids match the demo's invoices and receipts
 * (INV-02 and the receipt drawer show their line). `realised_on` is the receipt's value date. Gains are synthetic:
 * the realised rate drifts from the booked one by a fixed step; the newest receipt has no rate (a missing rate).
 */
function demoLines(): RealisedFxLine[] {
  const s = moneyDb();
  const foreign = s.allocations
    .filter((a) => !a.reversed_at)
    .map((a) => ({ a, inv: s.invoices.find((i) => i.id === a.invoice_id), pay: s.payments.find((p) => p.id === a.payment_id) }))
    .filter((x) => x.inv && x.pay && x.inv.currency !== BASE && BOOKED[x.inv.currency])
    .sort((x, y) => x.pay!.value_date.localeCompare(y.pay!.value_date) || x.a.id.localeCompare(y.a.id));
  const newest = foreign.length - 1;
  return foreign.map(({ a, inv, pay }, n) => {
    const cur = inv!.currency;
    const on = pay!.value_date;
    const booked = BOOKED[cur]!;
    const hasRate = n !== newest;
    const realised = D.round(D.mul(booked, D.add("1", D.mul(String((n % 5) - 2), "0.004"))), 4);
    const bookedBase = D.money(D.mul(a.amount, booked), BASE);
    const realisedBase = hasRate ? D.money(D.mul(a.amount, realised), BASE) : null;
    const shipment = SHIPMENTS.find((x) => x.id === inv!.shipment_id);
    return {
      invoice_id: inv!.id,
      invoice_ref: inv!.ref,
      payment_id: pay!.id,
      payment_reference: pay!.bank_reference ?? null,
      allocation_id: a.id,
      advance_id: null,
      customer_id: inv!.customer_id,
      shipment_id: shipment?.id ?? null,
      kind: "receipt",
      kind_label: "Receipt",
      status: hasRate ? "computed" : "realised_rate_missing",
      status_label: hasRate ? "Valued" : "Rate missing",
      invoice_currency: cur,
      invoice_amount: a.amount,
      payment_currency: pay!.currency,
      amount: a.amount,
      bank_charges: a.bank_charges ?? "0.00",
      base_currency: BASE,
      booked_rate: rate(cur, booked, inv!.issue_date, n),
      realised_rate: hasRate ? rate(cur, realised, on, 50 + n) : null,
      booked_base: bookedBase,
      realised_base: realisedBase,
      gain: realisedBase ? D.money(D.sub(realisedBase, bookedBase), BASE) : null,
      missing: hasRate ? null : { currency: cur, base_currency: BASE, on },
      realised_on: on,
    } satisfies RealisedFxLine;
  });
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
      return { key: l.customer_id, label: customer(l.customer_id)?.name ?? l.customer_id };
    case "shipment":
      return { key: l.shipment_id ?? "none", label: SHIPMENTS.find((x) => x.id === l.shipment_id)?.ref ?? "No shipment" };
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
  const lines = demoLines()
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
    for (const [key, g] of seen) groups.push({ key, label: g.label, forward_gain_loss: "0.0000", totals: totalsOf(g.lines) });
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
    forward_gain_loss: "0.0000",
    totals: totalsOf(lines),
    groups,
    lines: query.lines ? lines : [],
    missing_rates: [...missing.values()],
    rates: [...rates.values()],
  };
}

export function registerRealisedFxMockOps(): void {
  defineMockOp("payments_realised_fx", ({ query }) => respond(realisedFxMock(query ?? {})));
}
