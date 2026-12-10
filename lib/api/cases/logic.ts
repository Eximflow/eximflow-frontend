/** Cases: pure rules shared by the screens and the mock (mirrors app/core/constants.py `CASE_TRANSITIONS`, case_service.py). */
import type { Tone } from "@/lib/api/core";
import type { CaseCategory, CaseDue, CaseLinkType, CaseMove, CasePriority, CaseRead, CaseStatus } from "./types";

export const CASE_STATUSES: readonly CaseStatus[] = ["open", "waiting_on_party", "waiting_on_us", "reopened", "resolved", "closed"];
export const CASE_PRIORITIES: readonly CasePriority[] = ["urgent", "high", "normal", "low"];
export const CASE_CATEGORIES: readonly CaseCategory[] = ["documents", "quality", "delivery", "payment", "commercial", "other"];
export const CASE_LINK_TYPES: readonly CaseLinkType[] = ["sales_order", "purchase_order", "shipment", "invoice", "return"];
/** A case that still needs someone's attention. */
export const UNRESOLVED: readonly CaseStatus[] = ["open", "waiting_on_party", "waiting_on_us", "reopened"];

export const DEFAULT_RESPONSE_HOURS: Record<CasePriority, number> = { urgent: 4, high: 24, normal: 48, low: 120 };
export const MAX_RESPONSE_HOURS = 24 * 60;

const NEXT: Record<CaseStatus, readonly CaseStatus[]> = {
  open: ["waiting_on_party", "waiting_on_us", "resolved"],
  waiting_on_party: ["open", "waiting_on_us", "resolved"],
  waiting_on_us: ["open", "waiting_on_party", "resolved"],
  reopened: ["open", "waiting_on_party", "waiting_on_us", "resolved"],
  resolved: ["closed", "reopened"],
  closed: ["reopened"],
};

export function transitionAllowed(from: CaseStatus, to: CaseStatus): boolean {
  return NEXT[from].includes(to);
}

/** What a person can do next, in the order the record shows it: waiting states, resolve, then close/reopen. */
export function caseMoves(status: CaseStatus): CaseMove[] {
  const order: CaseStatus[] = ["waiting_on_party", "waiting_on_us", "open", "resolved", "closed", "reopened"];
  return order
    .filter((to) => transitionAllowed(status, to))
    .map((to) => ({ to, needsNote: to === "resolved", primary: to === "resolved" || (status === "resolved" && to === "closed") }));
}

export function isUnresolved(c: Pick<CaseRead, "status">): boolean {
  return UNRESOLVED.includes(c.status);
}

/** Overdue comes from the API; between fetches the clock keeps it live. */
export function isOverdue(c: Pick<CaseRead, "status" | "due_at" | "overdue">, now = Date.now()): boolean {
  if (!isUnresolved(c)) return false;
  return c.overdue || (!!c.due_at && Date.parse(c.due_at) < now);
}

export function caseDue(c: Pick<CaseRead, "status" | "due_at" | "overdue">, now = Date.now()): CaseDue {
  if (!isUnresolved(c) || !c.due_at) return { kind: "none", tone: "neutral" };
  if (isOverdue(c, now)) return { kind: "overdue", tone: "block" };
  const ms = Date.parse(c.due_at) - now;
  if (ms <= 24 * 3_600_000) return { kind: "today", tone: "warn" };
  if (ms <= 72 * 3_600_000) return { kind: "soon", tone: "neutral" };
  return { kind: "later", tone: "neutral" };
}

export const STATUS_TONE: Record<CaseStatus, Tone> = { open: "info", waiting_on_party: "warn", waiting_on_us: "warn", reopened: "info", resolved: "ok", closed: "neutral" };
export const PRIORITY_TONE: Record<CasePriority, Tone> = { urgent: "block", high: "warn", normal: "neutral", low: "neutral" };
const PRIORITY_RANK: Record<CasePriority, number> = { urgent: 0, high: 1, normal: 2, low: 3 };
export const priorityRank = (p: CasePriority): number => PRIORITY_RANK[p];

/** The case a conversation was opened as: the list endpoint has no thread filter, so match on `message_thread_id`. */
export function caseForThread(cases: readonly CaseRead[] | undefined, threadId: string | null | undefined): CaseRead | null {
  if (!threadId) return null;
  return cases?.find((c) => c.message_thread_id === threadId || c.links.some((l) => l.subject_type === "message_thread" && l.subject_id === threadId)) ?? null;
}

/** Links to show as chips: the conversation has its own section. */
export function recordLinks(c: Pick<CaseRead, "links">) {
  return c.links.filter((l) => l.subject_type !== "message_thread");
}

/** Whether a record is already linked. */
export function isLinked(c: Pick<CaseRead, "links">, type: string, id: string): boolean {
  return c.links.some((l) => l.subject_type === type && l.subject_id === id);
}

/** `due_at` for a new or re-prioritised case: hours from now (the backend skips weekends and holidays; the mock doesn't). */
export function dueFrom(hours: number, from = Date.now()): string {
  return new Date(from + hours * 3_600_000).toISOString();
}

/** Why response hours aren't valid, or null: whole hours from 1 to 1440 (60 days). */
export function hoursProblem(value: string): "required" | "range" | null {
  if (!value.trim()) return "required";
  const n = Number(value);
  if (!Number.isInteger(n) || n < 1 || n > MAX_RESPONSE_HOURS) return "range";
  return null;
}

/** Search text for the "Mine"-style client filters the server doesn't know. */
export function searchText(c: CaseRead): string {
  return [c.ref, c.subject, c.party_name, c.owner_name].filter(Boolean).join(" ");
}
