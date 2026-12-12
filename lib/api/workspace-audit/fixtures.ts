import { DAY, fromNow, HOUR, MIN } from "@/lib/api/core/mock";
import { fixtureId, memberUserId } from "@/lib/api/setup/mock-kit";
import type { AuditEntry } from "./logic";

const e = (n: number, ago: number, actor: AuditEntry["actor_type"], actorN: number | null, subject_type: string, summary: string, diffs: AuditEntry["diffs"] = [], action = "update"): AuditEntry => ({
  id: fixtureId(55, n),
  created_at: fromNow(-ago),
  actor_type: actor,
  actor_id: actorN ? memberUserId(actorN) : null,
  ai_run_id: actor === "ai" ? fixtureId(56, n) : null,
  subject_type,
  subject_id: fixtureId(57, n),
  action,
  summary,
  diffs,
  changes: Object.fromEntries((diffs ?? []).map((d) => [d.field, d.new])),
});

/** A workspace's recent history across settings and trade records (synthetic). */
export function auditFixtures(): AuditEntry[] {
  return [
    e(1, 12 * MIN, "human", 5, "company_bank_account", "HDFC EEFC (USD) is now the default USD account", [{ field: "is_default", label: "Default for USD", masked: false, old: false, new: true }]),
    e(2, 40 * MIN, "ai", null, "shipment", "Updated ETA for EXP-0418 from carrier tracking", [{ field: "eta", label: "ETA", masked: false, old: "2027-01-02", new: "2027-01-04" }]),
    e(3, 2 * HOUR, "human", 2, "membership", "Changed Sofia Almeida's access", [{ field: "role", label: "Role", masked: false, old: "operations", new: "sales" }]),
    e(4, 3 * HOUR, "human", 1, "company_registration", "Added Letter of Undertaking (GST, export without IGST) AD2704250123456", [], "create"),
    e(5, 5 * HOUR, "system", null, "company_registration", "LUT AD2704250123456 expires in 20 days: renewal task created"),
    e(6, 1 * DAY, "human", 3, "company_bank_account", "Updated bank account HDFC current (INR)", [{ field: "account_number", label: "Account number", masked: true }]),
    e(7, 1 * DAY + HOUR, "ai", null, "rule_suggestion", "Suggested: phytosanitary certificate for wooden pallets to Vietnam", [], "create"),
    e(8, 2 * DAY, "human", 1, "approval_limits", "Approval limits updated", [{ field: "margin_floor_pct", label: "Margin floor", masked: false, old: "6.00", new: "8.00" }]),
    e(9, 3 * DAY, "human", 2, "numbering_series", "Numbering for proforma: MX/PI/{fy}/{seq:3}", [{ field: "template", label: "Template", masked: false, old: "PI/{fy}/{seq:3}", new: "MX/PI/{fy}/{seq:3}" }]),
    e(10, 4 * DAY, "human", 4, "invoice", "Issued INV/26-27/0212 to Demo Hanseatic Chemie GmbH", [], "create"),
    e(11, 6 * DAY, "human", 1, "tenant", "Company details updated", [{ field: "timezone", label: "Time zone", masked: false, old: "UTC", new: "Asia/Kolkata" }]),
    e(12, 9 * DAY, "human", 6, "fx_rate", "Recorded EUR/INR 90.12 for the day", [], "create"),
  ];
}
