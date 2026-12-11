/**
 * Synthetic owner dashboard for Meridian (mock mode and tests): INR base, USD and EUR sales, one buyer in AED
 * with no listed rate (so "Not converted" shows), an incentive scheme, five pipeline stages and every alert
 * kind. Dates are relative to today (`fromNow`, `dayFromNow`) so countdowns stay live. Rate arithmetic happens
 * here, in the fixture, the way the server does it; the screen never adds money.
 */
import { DAY, dayFromNow, fromNow } from "@/lib/api/core/mock";
import type { AtRiskShipment, DashboardPeriod, FxRateUsed, MoneyFigure, OwnerDashboard, ProceedsItem } from "./types";

const USD_INR = 84;
const EUR_INR = 96;
const dec = (n: number) => `${n}.0000`;

type Line = [currency: string, amount: number, count: number];
const baseOf = (lines: Line[]): string | null => {
  let sum = 0;
  for (const [c, a] of lines) {
    if (c === "INR") sum += a;
    else if (c === "USD") sum += a * USD_INR;
    else if (c === "EUR") sum += a * EUR_INR;
    else return null;
  }
  return dec(sum);
};
function figure(lines: Line[], visible = true): MoneyFigure {
  const missing = [...new Set(lines.map(([c]) => c).filter((c) => !["INR", "USD", "EUR"].includes(c)))];
  return {
    amounts: lines.map(([currency, amount, count]) => ({ currency, amount: visible ? dec(amount) : null, count })),
    base: visible ? baseOf(lines) : null,
    missing_rates: missing,
  };
}

const SCALE: Record<DashboardPeriod, number> = { month: 1, quarter: 3, year: 12 };

/** First day of the fiscal year (1 April) that contains today. */
function fiscalYearFrom(now = new Date()): string {
  const y = now.getUTCMonth() >= 3 ? now.getUTCFullYear() : now.getUTCFullYear() - 1;
  return `${y}-04-01`;
}

function tracks(ops: [string, string], docs: [string, string], money: [string, string]): AtRiskShipment["tracks"] {
  const t = (s: [string, string]) => ({ state: s[0], label: s[1], since: fromNow(-2 * DAY), complete: false });
  return {
    ops: t(ops) as AtRiskShipment["tracks"]["ops"],
    documents: t(docs) as AtRiskShipment["tracks"]["documents"],
    money: t(money) as AtRiskShipment["tracks"]["money"],
    regulatory: { state: "not_applicable", label: "Not applicable", since: fromNow(-2 * DAY), complete: false } as AtRiskShipment["tracks"]["regulatory"],
  };
}

export const OWNER_IDS = {
  northwind: "c1000000-0000-4000-8000-000000000001",
  atlas: "c1000000-0000-4000-8000-000000000002",
  gulfstream: "c1000000-0000-4000-8000-000000000003",
  invoice1: "a1000000-0000-4000-8000-000000000001",
  invoice2: "a1000000-0000-4000-8000-000000000002",
  invoice3: "a1000000-0000-4000-8000-000000000003",
  ship1: "b1000000-0000-4000-8000-000000000001",
  ship2: "b1000000-0000-4000-8000-000000000002",
};

/** `visible: false` is what a person without `finance:read` gets: amounts and base null, counts and names intact. */
export function ownerDashboardFixture(period: DashboardPeriod = "month", visible = true): OwnerDashboard {
  const k = SCALE[period];
  const fy = fiscalYearFrom();
  const rates: FxRateUsed[] = [
    { currency: "USD", base_currency: "INR", rate: "84.0000", rate_date: dayFromNow(-1), basis: "rate_table", basis_label: "Listed rate", inverse: false, fx_rate_id: null, source: "reference" },
    { currency: "EUR", base_currency: "INR", rate: "96.0000", rate_date: dayFromNow(-1), basis: "rate_table", basis_label: "Listed rate", inverse: false, fx_rate_id: null, source: "reference" },
  ];
  const proceeds: ProceedsItem[] = [
    { source: "invoice", source_label: "Export invoice", invoice_id: OWNER_IDS.invoice1, invoice_ref: "EXP/26-27/0112", realisation_id: null, customer_name: "Northwind Trading GmbH", shipment_id: OWNER_IDS.ship1, currency: "USD", amount: visible ? "18500.0000" : null, deadline: dayFromNow(-9), days_left: -9, href: `/payments/invoices/${OWNER_IDS.invoice1}` },
    { source: "invoice", source_label: "Export invoice", invoice_id: OWNER_IDS.invoice2, invoice_ref: "EXP/26-27/0118", realisation_id: null, customer_name: "Atlas Foods BV", shipment_id: OWNER_IDS.ship2, currency: "EUR", amount: visible ? "7200.0000" : null, deadline: dayFromNow(5), days_left: 5, href: `/payments/invoices/${OWNER_IDS.invoice2}` },
  ];
  const shipments: AtRiskShipment[] = [
    { id: OWNER_IDS.ship1, ref: "EXP-0409", phase: "pre_shipment", risk_level: "blocking", risk_label: "Blocking", reason: "BL draft does not match the invoice", etd: fromNow(3 * DAY), tracks: tracks(["gated_in", "Gated in"], ["in_progress", "In progress"], ["invoiced", "Invoiced"]) },
    { id: OWNER_IDS.ship2, ref: "EXP-0415", phase: "pre_shipment", risk_level: "watch", risk_label: "Watch", reason: "Certificate of origin awaited", etd: fromNow(6 * DAY), tracks: tracks(["cargo_ready", "Cargo ready"], ["in_progress", "In progress"], ["not_invoiced", "Not invoiced"]) },
  ];

  return {
    generated_at: new Date().toISOString(),
    as_of: dayFromNow(0),
    time_zone: "Asia/Kolkata",
    base_currency: "INR",
    amounts_visible: visible,
    rates,
    missing_rates: ["AED"],
    order_book: {
      value: figure([["USD", 410000, 14], ["EUR", 96000, 3]], visible),
      invoiced: figure([["USD", 232000, 9], ["EUR", 40000, 2]], visible),
      balance: figure([["USD", 178000, 5], ["EUR", 56000, 1]], visible),
      open_orders: 17,
      delayed: 2,
      unpriced: 1,
    },
    cash: {
      period,
      period_label: period === "month" ? "This month" : period === "quarter" ? "This quarter" : "This year",
      date_from: dayFromNow(period === "month" ? -20 : period === "quarter" ? -50 : -200),
      date_to: dayFromNow(0),
      received: figure([["USD", 21000 * k, 2 * k], ["EUR", 5000 * k, k]], visible),
      expected_next_30_days: figure([["USD", 64000, 4], ["EUR", 7200, 1]], visible),
      advances_held: figure([["USD", 12000, 2]], visible),
      unmatched_receipts: figure([["USD", 1500, 1]], visible),
    },
    overdue: {
      count: 4,
      total: figure([["USD", 31500, 3], ["EUR", 4200, 1]], visible),
      buckets: [
        { bucket: "current", label: "Not yet due", count: 0, figure: figure([], visible) },
        { bucket: "1_30", label: "1 to 30 days", count: 2, figure: figure([["USD", 13000, 2]], visible) },
        { bucket: "31_60", label: "31 to 60 days", count: 1, figure: figure([["EUR", 4200, 1]], visible) },
        { bucket: "61_90", label: "61 to 90 days", count: 0, figure: figure([], visible) },
        { bucket: "90_plus", label: "Over 90 days", count: 1, figure: figure([["USD", 18500, 1]], visible) },
      ],
    },
    proceeds: { applies: true, window_days: 30, passed: 1, near: 1, items: proceeds },
    shipments_at_risk: { count: 2, blocking: 1, watch: 1, items: shipments },
    approvals: { count: 3, waiting_over_a_day: 1, oldest_at: fromNow(-30 * 60 * 60 * 1000) },
    alerts: [
      { code: "overdue_90_plus", severity: "critical", severity_label: "Critical", title: "Invoices overdue by more than 90 days", count: 1, link: { href: "/payments/invoices?overdue=90_plus", subject_type: null, subject_id: null } },
      { code: "proceeds_deadline_passed", severity: "critical", severity_label: "Critical", title: "Export proceeds deadline passed", count: 1, link: { href: "/payments/realisation", subject_type: null, subject_id: null } },
      { code: "approvals_waiting", severity: "warning", severity_label: "Warning", title: "Approvals waiting", count: 3, link: { href: "/approvals", subject_type: null, subject_id: null } },
      { code: "fx_rates_missing", severity: "info", severity_label: "Info", title: "No listed rate for AED", count: 1, link: { href: "/settings/fx-rates", subject_type: null, subject_id: null } },
    ],
    turnover: {
      period: figure([["EUR", 8000 * k, k], ["USD", 24000 * k, 2 * k]], visible),
      fiscal_year: figure([["USD", 182000, 11], ["EUR", 52000, 4]], visible),
      fiscal_year_from: fy,
    },
    top_buyers: [
      { party_id: OWNER_IDS.northwind, name: "Northwind Trading GmbH", turnover: figure([["USD", 64000, 4]], visible), share_pct: visible ? "35.16" : null, href: `/parties/${OWNER_IDS.northwind}` },
      { party_id: OWNER_IDS.atlas, name: "Atlas Foods BV", turnover: figure([["EUR", 52000, 4]], visible), share_pct: visible ? "27.42" : null, href: `/parties/${OWNER_IDS.atlas}` },
      { party_id: OWNER_IDS.gulfstream, name: "Gulfstream Retail LLC", turnover: figure([["AED", 210000, 2]], visible), share_pct: null, href: `/parties/${OWNER_IDS.gulfstream}` },
    ],
    incentives_pending: {
      applies: true,
      total: figure([["INR", 842000, 6]], visible),
      programmes: [
        { programme_code: "RODTEP", programme_name: "RoDTEP", count: 4, pending: figure([["INR", 512000, 4]], visible) },
        { programme_code: "DUTY_DRAWBACK", programme_name: "Duty drawback", count: 2, pending: figure([["INR", 330000, 2]], visible) },
      ],
      href: "/payments/incentives",
    },
    pipeline: [
      { stage: "quoted", label: "Quoted", count: 12, href: "/sales/quotations?status=sent" },
      { stage: "ordered", label: "Ordered", count: 9, href: "/sales/orders?status=confirmed" },
      { stage: "in_production", label: "In production", count: 5, href: "/sales/orders?status=in_production" },
      { stage: "ready_to_ship", label: "Ready to ship", count: 3, href: "/shipments?phase=pre_shipment" },
      { stage: "on_the_water", label: "On the water", count: 4, href: "/shipments?phase=in_transit" },
    ],
    attention: { total: 6, critical: 2, warning: 3, info: 1, assigned_to_me: 1, snoozed: 1, href: "/alerts" },
  } as OwnerDashboard;
}
