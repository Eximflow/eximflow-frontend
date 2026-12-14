/**
 * Synthetic alerts for Meridian (mock mode and tests): one per kind (all 14), in the server's order (severity, then
 * due date). Dates are relative to the workspace day (`dayKey`), never the UTC day, so countdowns stay right at
 * midnight in any zone. `actions` here is the full set; the mock trims snooze and assign for people who may not write.
 */
import { DECLARATION_IDS } from "@/lib/api/customs/fixtures";
import { LC_IDS } from "@/lib/api/lc/fixtures";
import { lotId } from "@/lib/api/stock/fixtures";
import { addDays, dayKey } from "@/lib/dates";
import { CAUTION_BILL_REF, CAUTION_DAYS, CAUTION_RULE, cautionDate } from "@/lib/api/proceeds/caution";
import type { Permission } from "@/lib/permissions";
import type { AlertItem, AlertKind, AlertSeverity } from "./types";

const id = (n: number) => `a1000000-0000-4000-8000-${String(n).padStart(12, "0")}`;

interface Spec {
  kind: AlertKind;
  label: string;
  severity: AlertSeverity;
  subject: string;
  ref: string;
  /** Use the destination module's seeded id when it has a UUID. */
  subjectId?: string;
  href: (id: string) => string;
  /** Days from today (negative = passed); null = no due date. */
  in: number | null;
  title: (ref: string, due: string) => string;
  message: string | null;
  amount: { currency: string; amount: string } | null;
  /** The backend's own day format for this kind's title (default `dueText`). */
  date?: (iso: string) => string;
}

/** The server's own wording (`ALERT_SEVERITY_LABELS`); the screen shows its catalogue's instead, so labels never decide anything. */
export const SEVERITY_LABELS: Record<AlertSeverity, string> = { critical: "Act now", warning: "Needs attention", info: "For information" };

const SPECS: Spec[] = [
  { kind: "proceeds_deadline_passed", label: "Proceeds deadline passed", severity: "critical", subject: "invoice", ref: "INV-2026-0143", subjectId: "00000000-0000-4000-8004-000000005003", href: (i) => `/payments/invoices/${i}`, in: -40, title: (r, d) => `Proceeds of ${r} were due by ${d}`, message: "Sabor do Campo Alimentos Ltda · USD 52,400.00 not yet realised", amount: { currency: "USD", amount: "52400.0000" } },
  { kind: "lc_presentation_closing", label: "LC presentation window closing", severity: "critical", subject: "lc", ref: "GPB/ILC/26/04417", subjectId: LC_IDS.alNoor, href: (i) => `/letters-of-credit/${i}`, in: 1, title: (r) => `Documents under ${r} must reach the bank tomorrow`, message: "Presentation period ends in 1 day", amount: { currency: "USD", amount: "180000.0000" } },
  { kind: "ebrc_missing", label: "e-BRC missing", severity: "critical", subject: "shipping_bill", ref: "4417823", subjectId: DECLARATION_IDS.sb0418, href: (i) => `/customs/${i}`, in: -3, title: (r) => `No realisation certificate yet for ${r}`, message: "Payment received; the bank has not issued the certificate", amount: null },
  { kind: "proceeds_deadline_near", label: "Proceeds deadline near", severity: "warning", subject: "invoice", ref: "INV-2026-0151", subjectId: "00000000-0000-4000-8004-000000005012", href: (i) => `/payments/invoices/${i}`, in: 1, title: (r, d) => `Proceeds of ${r} are due by ${d}`, message: "Sabor do Campo Alimentos Ltda · USD 14,200.00 outstanding", amount: { currency: "USD", amount: "14200.0000" } },
  { kind: "lot_expiring_unallocated", label: "Lot expiring with stock free", severity: "warning", subject: "lot", ref: "IPA-2609-01", subjectId: lotId(1), href: (i) => `/stock/lots/${i}`, in: 25, title: (r, d) => `Lot ${r} (Isopropyl alcohol 99.9%) expires on ${d}`, message: "3,200 KG not allocated", amount: null },
  { kind: "lc_shipment_date_near", label: "LC shipment date near", severity: "warning", subject: "lc", ref: "HTB0926LC55120", subjectId: LC_IDS.busan, href: (i) => `/letters-of-credit/${i}`, in: 9, title: (r) => `Latest shipment date under ${r} is close`, message: "The shipment is not yet on a vessel", amount: { currency: "USD", amount: "82500.0000" } },
  { kind: "forward_cover_maturing", label: "Forward cover maturing", severity: "warning", subject: "forward_contract", ref: "FWD-0031", href: () => "", in: 10, title: (r) => `Forward cover ${r} matures soon`, message: "USD 50,000.00 of cover is unused", amount: { currency: "USD", amount: "50000.0000" } },
  { kind: "incentive_not_credited", label: "Incentive not credited", severity: "warning", subject: "incentive_claim", ref: "RDT-0019", href: () => "", in: -12, title: (r) => `Incentive claim ${r} is not credited yet`, message: "Filed 54 days ago", amount: { currency: "INR", amount: "186400.0000" } },
  { kind: "scrip_expiring", label: "Scrip expiring", severity: "warning", subject: "scrip", ref: "SCR-0008", href: () => "", in: 14, title: (r) => `Scrip ${r} expires soon`, message: "INR 92,000.00 left to use or sell", amount: { currency: "INR", amount: "92000.0000" } },
  { kind: "registration_expiring", label: "Registration expiring", severity: "warning", subject: "registration", ref: "IEC-0388", href: () => "", in: 21, title: (r) => `Registration ${r} expires soon`, message: null, amount: null },
  { kind: "lc_amendment_pending", label: "LC amendment pending", severity: "info", subject: "lc", ref: "VHB-DC-26-1187", subjectId: LC_IDS.veldhuis, href: (i) => `/letters-of-credit/${i}`, in: null, title: (r) => `An amendment to ${r} is waiting for your answer`, message: "Raised by the issuing bank", amount: null },
  { kind: "quotation_below_margin_floor", label: "Quotation below margin floor", severity: "info", subject: "quotation", ref: "QT-26-0122", href: () => "/sales/quotations/q0000000-0000-4000-8000-000000000007", in: null, title: (r) => `Quotation ${r} is below the margin floor`, message: "Margin approval requested", amount: { currency: "GBP", amount: "23296.8000" } },
  { kind: "documents_incomplete", label: "Documents incomplete", severity: "info", subject: "shipment", ref: "EXP-0418", href: () => "/shipments/EXP-0418", in: 4, title: (r) => `Documents for ${r} are incomplete`, message: "Review the required documents", amount: null },
  { kind: "proceeds_caution_risk", label: "Unrealised proceeds near the regulator's limit", severity: "warning", subject: "customs_declaration", ref: CAUTION_BILL_REF, href: (i) => `/payments/realisation/countdown?declaration_id=${i}`, in: CAUTION_DAYS, title: (r, d) => `Proceeds of shipping bill ${r}: ${CAUTION_RULE} from ${d}`, message: "Veldhuis Pharma B.V. · USD 8,000.00 and EUR 6,500.00 not yet realised", amount: { currency: "USD", amount: "8000.0000" }, date: cautionDate },
  { kind: "incentive_unclaimed", label: "Incentive not claimed", severity: "info", subject: "shipping_bill", ref: "3982164", subjectId: DECLARATION_IDS.sb0402, href: (i) => `/customs/${i}`, in: 30, title: (r) => `Incentive on ${r} is not claimed`, message: "Claim window closes in 30 days", amount: { currency: "INR", amount: "41250.0000" } },
];

/** The source's permissions per kind (backend `alerts/sources/*`): who sees it and who may snooze or assign it. */
export const ALERT_PERMISSIONS: Record<AlertKind, { read: Permission; write: Permission }> = {
  proceeds_deadline_passed: { read: "finance:read", write: "finance:write" },
  proceeds_deadline_near: { read: "finance:read", write: "finance:write" },
  ebrc_missing: { read: "finance:read", write: "finance:write" },
  forward_cover_maturing: { read: "finance:read", write: "finance:write" },
  incentive_not_credited: { read: "finance:read", write: "finance:write" },
  incentive_unclaimed: { read: "finance:read", write: "finance:write" },
  scrip_expiring: { read: "finance:read", write: "finance:write" },
  proceeds_caution_risk: { read: "finance:read", write: "finance:write" },
  registration_expiring: { read: "tenant:read", write: "settings:manage" },
  lot_expiring_unallocated: { read: "trade:read", write: "trade:write" },
  lc_shipment_date_near: { read: "trade:read", write: "trade:write" },
  lc_presentation_closing: { read: "trade:read", write: "trade:write" },
  lc_amendment_pending: { read: "trade:read", write: "trade:write" },
  quotation_below_margin_floor: { read: "trade:read", write: "trade:write" },
  documents_incomplete: { read: "trade:read", write: "trade:write" },
};

const dueText = (iso: string) => new Date(`${iso}T00:00:00Z`).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" });

/** Every kind once, severity then due date; `due_on` and `days_left` follow the workspace day. */
export function alertFixtures(now = Date.now(), caution?: AlertItem): AlertItem[] {
  const today = dayKey(now);
  return SPECS.map((s, n): AlertItem => {
    if (caution && s.kind === caution.kind) return caution; // the countdown's own declaration (proceeds mock), so the two cannot drift
    const uuid = s.subjectId ?? id(n + 1);
    const due = s.in === null ? null : addDays(today, s.in);
    // An empty href means the synthetic record is unavailable in this demo.
    const href = s.href(uuid);
    return {
      key: `${s.kind}:${s.subject}:${uuid}`,
      kind: s.kind,
      kind_label: s.label,
      severity: s.severity,
      severity_label: SEVERITY_LABELS[s.severity],
      title: s.title(s.ref, due ? (s.date ?? dueText)(due) : ""),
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
