import { compareMoney } from "@/lib/api/payments/money";
import { roleInfo, type ApprovalKind, type ApprovalLimit, type RoleKey } from "@/lib/api/settings/types";
import { addDays, dayKey, weekStart } from "@/lib/dates";
import { formatMoney } from "@/lib/format";
import type { Role } from "@/lib/auth/demo";
import type { Approval, ApprovalFilter, RiskFlag } from "./types";

/** Backend brief §10: never automatic, whatever the policy. Order = which reason wins when several apply. */
const NEVER_AUTOMATIC: { flag: RiskFlag; reason: string }[] = [
  { flag: "money", reason: "Anything about money always asks you first." },
  { flag: "bank_details", reason: "Bank detail changes always ask you first." },
  { flag: "government_filing", reason: "Government filings always ask you first." },
  { flag: "first_contact", reason: "A first message to a new recipient always asks you first." },
];

export type Eligibility = { allowed: true } | { allowed: false; reason: string };

/**
 * Can this person turn on "Allow this from now on" for this approval?
 * Requires owner/admin and an action outside the never-automatic list.
 */
export function autonomyEligibility(a: Pick<Approval, "risk_flags" | "action_type">, role: Role | RoleKey): Eligibility {
  const flags = new Set<RiskFlag>(a.risk_flags);
  if (a.action_type === "payment_reminder" || a.action_type === "book_freight") flags.add("money");
  if (a.action_type === "government_filing") flags.add("government_filing");
  if (a.action_type === "bank_detail_change") flags.add("bank_details");
  const hit = NEVER_AUTOMATIC.find((n) => flags.has(n.flag));
  if (hit) return { allowed: false, reason: hit.reason };
  if (role !== "owner" && role !== "admin") return { allowed: false, reason: "Only an owner or admin can let this run without asking." };
  return { allowed: true };
}

export const FILTERS: { key: ApprovalFilter; label: string }[] = [
  { key: "all", label: "All" },
  { key: "deadline", label: "Deadline risk" },
  { key: "money", label: "Money" },
  { key: "decision", label: "Decisions" },
];

export function matchesFilter(a: Approval, f: ApprovalFilter): boolean {
  return f === "all" || a.filter === f;
}

/** The item to select after `id` leaves the queue: the next one in order, else the previous, else none. */
export function nextAfter(items: Approval[], id: string): string | null {
  const i = items.findIndex((a) => a.id === id);
  const rest = items.filter((a) => a.id !== id);
  if (rest.length === 0) return null;
  if (i < 0) return rest[0].id;
  return (rest[i] ?? rest[rest.length - 1]).id;
}

// ---------- assignment (Board "Assigned to") ----------

/** Which approval-limit kind (Settings → Approval limits) an approval falls under. */
export function approvalKind(a: Pick<Approval, "action_type" | "document_id">): ApprovalKind {
  if (a.action_type === "payment_reminder" || a.action_type === "bank_detail_change") return "payments";
  if (a.action_type === "book_freight") return "bookings";
  if (a.action_type === "government_filing" || a.document_id) return "documents";
  return "messages";
}

const KIND_NOUN: Record<ApprovalKind, string> = { messages: "messages", documents: "documents", bookings: "bookings", payments: "payments" };

export interface AssignCandidate {
  id: string;
  name: string;
  role: RoleKey;
}

/**
 * Why `user` can't be made the decider of `a`, or null when they can. `user` null = unassign (always allowed).
 * Uses Settings' approval limits when given; without them only the role is checked (viewers decide nothing).
 * The same rule runs in the mock (and on the backend), so a drop the board allows can still be refused there.
 */
export function assignmentRefusal(
  a: Pick<Approval, "action_type" | "document_id" | "value" | "status">,
  user: AssignCandidate | null,
  limits: readonly ApprovalLimit[] = [],
): string | null {
  if (a.status !== "pending") return `This approval was already ${a.status}`;
  if (!user) return null;
  const first = user.name.split(" ")[0];
  const limit = limits.find((l) => l.role === user.role);
  if (user.role === "viewer" || (limit && limit.kinds.length === 0)) return `${user.name} has view-only access, so can’t decide approvals.`;
  if (!limit) return null;
  const kind = approvalKind(a);
  if (!limit.kinds.includes(kind)) return `${user.name} (${roleInfo(user.role).label}) can’t approve ${KIND_NOUN[kind]}. Change this in Settings → Approval limits.`;
  if (a.value && limit.max_value) {
    if (a.value.currency !== limit.max_value.currency) return `${first}’s approval limit is in ${limit.max_value.currency}, this is in ${a.value.currency}. Assign it to an owner.`;
    if (compareMoney(a.value, limit.max_value) > 0) {
      return `${formatMoney(a.value, { decimals: 0 })} is over ${first}’s approval limit of ${formatMoney(limit.max_value, { decimals: 0 })}.`;
    }
  }
  return null;
}

// ---------- deadline buckets (Board "By deadline", computed) ----------

export type DeadlineBucket = "overdue" | "today" | "week" | "later";

export const DEADLINE_BUCKETS: { key: DeadlineBucket; label: string }[] = [
  { key: "overdue", label: "Overdue" },
  { key: "today", label: "Today" },
  { key: "week", label: "This week" },
  { key: "later", label: "Later" },
];

/** Bucket by the approval's expiry, in tenant time. "This week" ends on Sunday. */
export function deadlineBucket(expiresAt: string, now: number): DeadlineBucket {
  if (Date.parse(expiresAt) <= now) return "overdue";
  const day = dayKey(expiresAt);
  const today = dayKey(now);
  if (day === today) return "today";
  if (day < addDays(weekStart(today), 7)) return "week";
  return "later";
}

// ---------- search (⌘F) ----------

/** Every word of the query appears in the title, the recipient or the shipment ref (case-insensitive). */
export function matchesSearch(a: Pick<Approval, "title" | "target" | "shipment_ref">, query: string): boolean {
  const words = query.toLowerCase().split(/\s+/).filter(Boolean);
  if (words.length === 0) return true;
  const hay = [a.title, a.target.name, a.target.short_name, a.shipment_ref].join(" ").toLowerCase();
  return words.every((w) => hay.includes(w));
}
