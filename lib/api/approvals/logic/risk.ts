/**
 * Risk on an approval card (plan §6.4: first contact, bank change, amount above limit…), the approval-limit
 * check (backend `_check_limit`, ADR 0026 §7) and what blocks approving outright. Pure.
 */
import { ACTION_SPECS, NEVER_AUTOMATIC } from "@/lib/api/autonomy/catalogue";
import { compareDecimal } from "@/lib/api/autonomy/logic/decimal";
import { RISK_FLAG_LABELS } from "@/lib/api/autonomy/labels";
import type { Approval, ApprovalLimits } from "../types";

export type RiskSeverity = "block" | "warn";

export interface RiskItem {
  key: string;
  /** The server's label when it sent one, else the catalogue's English. Screens may re-label through i18n by `key`. */
  label: string;
  severity: RiskSeverity;
}

/** Flags that stop approval until the message is edited clean (outbound scanner findings). */
const BLOCKING = new Set(["scan_blocked", "bank_details_to_non_bank", "other_customer_price", "unexpected_link", "injected_instructions", "copied_instructions", "blocking_discrepancy"]);

export interface RiskContext {
  /** The person's limit check result (see `limitRefusal`). */
  limit?: LimitRefusal | null;
}

/** Every risk on the card, most serious first, deduplicated by key. */
export function risksOf(a: Approval, ctx: RiskContext = {}): RiskItem[] {
  const out = new Map<string, RiskItem>();
  const add = (key: string, label?: string | null) => {
    if (out.has(key)) return;
    out.set(key, { key, label: label || RISK_FLAG_LABELS[key] || key.replace(/_/g, " "), severity: BLOCKING.has(key) ? "block" : "warn" });
  };
  a.risk_flags.forEach((f, i) => add(f, a.risk_labels[i]));
  for (const f of a.scan_findings) add(f.code, f.label);
  if (a.recipient.first_contact) add("first_contact");
  if (a.action_type === "change_bank_details") add("bank_detail_change");
  if (a.trigger_provenance === "ai_untrusted_input") add("untrusted_trigger");
  if (a.content_provenance && a.content_provenance !== "template") add("ai_free_text");
  if (ctx.limit === "over_limit") add("above_limit");
  if (ctx.limit === "owner_required") add("owner_required");
  if (ctx.limit === "limit_currency") add("limit_currency");
  return [...out.values()].sort((x, y) => Number(y.severity === "block") - Number(x.severity === "block"));
}

/** Low risk: what batch approve and one-swipe approve accept without a second look. */
export function isLowRisk(a: Approval): boolean {
  return (
    a.risk_flags.length === 0 &&
    a.scan_findings.length === 0 &&
    !a.never_automatic &&
    !NEVER_AUTOMATIC.has(a.action_type) &&
    !a.recipient.first_contact &&
    !a.money &&
    !ACTION_SPECS[a.action_type].affectsMoney &&
    a.trigger_provenance !== "ai_untrusted_input"
  );
}

/* ------------------------------------------------------------------ approval limits */

export type LimitRefusal = "over_limit" | "limit_currency" | "owner_required";

/**
 * Whether this person may approve a money action (backend `_check_limit`). Only actions that affect money are
 * checked. A member's own limit wins over the role limit; without either only the owner may approve; payments at
 * or above the workspace's payment threshold need the owner; no FX guesses (currency must match).
 */
export function limitRefusal(a: Pick<Approval, "action_type" | "money"> & { within_reviewer_limit?: boolean | null }, actor: { role: string; limit?: { amount: string; currency: string } | null }, limits: ApprovalLimits | null): LimitRefusal | null {
  if (!ACTION_SPECS[a.action_type].affectsMoney) return null;
  if (a.within_reviewer_limit != null) return a.within_reviewer_limit ? null : "over_limit";
  const t = limits?.payment_threshold;
  if (a.action_type === "move_money" && t && a.money && a.money.currency === t.currency && compareDecimal(a.money.amount, t.amount) >= 0 && actor.role !== "owner") return "owner_required";
  let limit = actor.limit ?? null;
  if (!limit && limits && actor.role !== "owner") {
    const r = limits.role_limits.find((x) => x.role === actor.role);
    if (r) limit = { amount: r.amount, currency: r.currency };
  }
  if (!limit) return actor.role === "owner" ? null : "over_limit";
  if (!a.money) return "over_limit";
  if (limit.currency !== a.money.currency) return "limit_currency";
  return compareDecimal(a.money.amount, limit.amount) > 0 ? "over_limit" : null;
}

/* ------------------------------------------------------------------ what stops approving */

export type ApproveBlock = "decided" | "expired" | "scan_findings" | "permission" | LimitRefusal;

/** Why the Approve button is disabled (null when it isn't). Scanner findings need an edit first. */
export function approveBlock(a: Approval, opts: { now: number; permissions: readonly string[]; limit?: LimitRefusal | null }): ApproveBlock | null {
  if (a.status !== "pending") return "decided";
  if (a.expires_at && Date.parse(a.expires_at) <= opts.now) return "expired";
  if (!opts.permissions.includes("approvals:decide")) return "permission";
  if (opts.limit) return opts.limit;
  if (a.scan_findings.length > 0) return "scan_findings";
  return null;
}
