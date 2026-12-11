/**
 * Synthetic alerts for Meridian (mock mode and tests): one per kind (all 14), in the server's order (severity, then
 * due date). Dates are relative to the workspace day (`dayKey`), never the UTC day, so countdowns stay right at
 * midnight in any zone. `actions` here is the full set; the mock trims snooze and assign for people who may not write.
 */
import { addDays, dayKey } from "@/lib/dates";
import type { AlertItem, AlertKind, AlertSeverity } from "./types";

const id = (n: number) => `a1000000-0000-4000-8000-${String(n).padStart(12, "0")}`;

interface Spec {
  kind: AlertKind;
  label: string;
  severity: AlertSeverity;
  subject: string;
  ref: string;
  href: (id: string) => string;
  /** Days from today (negative = passed); null = no due date. */
  in: number | null;
  title: (ref: string, due: string) => string;
  message: string | null;
  amount: { currency: string; amount: string } | null;
}

const SEVERITY_LABELS: Record<AlertSeverity, string> = { critical: "Critical", warning: "Warning", info: "Info" };

const SPECS: Spec[] = [
  { kind: "proceeds_deadline_passed", label: "Proceeds deadline passed", severity: "critical", subject: "invoice", ref: "INV-26-0141", href: (i) => `/payments/invoices/${i}`, in: -9, title: (r, d) => `Proceeds of ${r} were due by ${d}`, message: "Northwind Trading GmbH · USD 12,400.00 not yet realised", amount: { currency: "USD", amount: "12400.0000" } },
  { kind: "lc_presentation_closing", label: "LC presentation closing", severity: "critical", subject: "lc", ref: "LC-0007", href: (i) => `/letters-of-credit/${i}`, in: 1, title: (r) => `Documents under ${r} must reach the bank tomorrow`, message: "Presentation period ends in 1 day", amount: { currency: "EUR", amount: "38500.0000" } },
  { kind: "ebrc_missing", label: "Realisation certificate missing", severity: "critical", subject: "shipping_bill", ref: "SB-2026-0418", href: (i) => `/customs/${i}`, in: -3, title: (r) => `No realisation certificate yet for ${r}`, message: "Payment received; the bank has not issued the certificate", amount: null },
  { kind: "proceeds_deadline_near", label: "Proceeds deadline near", severity: "warning", subject: "invoice", ref: "INV-26-0152", href: (i) => `/payments/invoices/${i}`, in: 6, title: (r, d) => `Proceeds of ${r} are due by ${d}`, message: "Atlas Foods LLC · USD 21,800.00 outstanding", amount: { currency: "USD", amount: "21800.0000" } },
  { kind: "lot_expiring_unallocated", label: "Lot expiring, not allocated", severity: "warning", subject: "lot", ref: "LOT-0042", href: (i) => `/stock/lots/${i}`, in: 5, title: (r, d) => `Lot ${r} (Acetone) expires on ${d}`, message: "1,200 KG not allocated", amount: null },
  { kind: "lc_shipment_date_near", label: "LC shipment date near", severity: "warning", subject: "lc", ref: "LC-0011", href: (i) => `/letters-of-credit/${i}`, in: 7, title: (r) => `Latest shipment date under ${r} is close`, message: "The shipment is not yet on a vessel", amount: { currency: "USD", amount: "64000.0000" } },
  { kind: "forward_cover_maturing", label: "Forward cover maturing", severity: "warning", subject: "forward_contract", ref: "FWD-0031", href: (i) => `/payments/forwards/${i}`, in: 10, title: (r) => `Forward cover ${r} matures soon`, message: "USD 50,000.00 of cover is unused", amount: { currency: "USD", amount: "50000.0000" } },
  { kind: "incentive_not_credited", label: "Incentive not credited", severity: "warning", subject: "incentive_claim", ref: "RDT-0019", href: (i) => `/payments/incentives/${i}`, in: -12, title: (r) => `Incentive claim ${r} is not credited yet`, message: "Filed 54 days ago", amount: { currency: "INR", amount: "186400.0000" } },
  { kind: "scrip_expiring", label: "Scrip expiring", severity: "warning", subject: "scrip", ref: "SCR-0008", href: (i) => `/payments/incentives/${i}`, in: 14, title: (r) => `Scrip ${r} expires soon`, message: "INR 92,000.00 left to use or sell", amount: { currency: "INR", amount: "92000.0000" } },
  { kind: "registration_expiring", label: "Registration expiring", severity: "warning", subject: "registration", ref: "IEC-0388", href: (i) => `/settings/registrations/${i}`, in: 21, title: (r) => `Registration ${r} expires soon`, message: null, amount: null },
  { kind: "lc_amendment_pending", label: "LC amendment pending", severity: "info", subject: "lc", ref: "LC-0009", href: (i) => `/letters-of-credit/${i}`, in: null, title: (r) => `An amendment to ${r} is waiting for your answer`, message: "Raised by the issuing bank", amount: null },
  { kind: "quotation_below_margin_floor", label: "Quotation below margin floor", severity: "info", subject: "quotation", ref: "QUO-26-0204", href: (i) => `/sales/quotations/${i}`, in: null, title: (r) => `Quotation ${r} is below the margin floor`, message: "Margin 4.1% against a floor of 8%", amount: { currency: "USD", amount: "18200.0000" } },
  { kind: "documents_incomplete", label: "Documents incomplete", severity: "info", subject: "shipment", ref: "SHP-26-0087", href: (i) => `/shipments/${i}`, in: 4, title: (r) => `Documents for ${r} are incomplete`, message: "2 of 9 documents missing", amount: null },
  { kind: "incentive_unclaimed", label: "Incentive not claimed", severity: "info", subject: "shipping_bill", ref: "SB-2026-0402", href: (i) => `/customs/${i}`, in: 30, title: (r) => `Incentive on ${r} is not claimed`, message: "Claim window closes in 30 days", amount: { currency: "INR", amount: "41250.0000" } },
];

const dueText = (iso: string) => new Date(`${iso}T00:00:00Z`).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" });

/** Every kind once, severity then due date; `due_on` and `days_left` follow the workspace day. */
export function alertFixtures(now = Date.now()): AlertItem[] {
  const today = dayKey(now);
  return SPECS.map((s, n): AlertItem => {
    const uuid = id(n + 1);
    const due = s.in === null ? null : addDays(today, s.in);
    const href = s.href(uuid);
    return {
      key: `${s.kind}:${s.subject}:${uuid}`,
      kind: s.kind,
      kind_label: s.label,
      severity: s.severity,
      severity_label: SEVERITY_LABELS[s.severity],
      title: s.title(s.ref, due ? dueText(due) : ""),
      message: s.message,
      due_on: due,
      days_left: s.in,
      subject: { type: s.subject, id: uuid, ref: s.ref, href },
      amount: s.amount,
      assignee_user_id: null,
      assignee_name: null,
      snoozed_until: null,
      actions: [
        { code: "open", label: "Open", href },
        { code: "snooze", label: "Snooze", href: null },
        { code: "assign", label: "Assign", href: null },
      ],
    };
  }).sort((a, b) => rank(a) - rank(b) || (a.due_on ?? "9999").localeCompare(b.due_on ?? "9999"));
}

const RANK: Record<AlertSeverity, number> = { critical: 0, warning: 1, info: 2 };
const rank = (a: AlertItem) => RANK[a.severity];
