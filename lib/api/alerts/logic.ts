import { DAY_MS } from "@/lib/dates";
import type { AlertFilters, AlertItem, AlertKind, AlertSeverity } from "./types";

/** The kinds in the server's enum order. */
export const ALERT_KINDS = [
  "proceeds_deadline_passed",
  "proceeds_deadline_near",
  "lot_expiring_unallocated",
  "registration_expiring",
  "ebrc_missing",
  "lc_shipment_date_near",
  "lc_presentation_closing",
  "lc_amendment_pending",
  "forward_cover_maturing",
  "incentive_not_credited",
  "quotation_below_margin_floor",
  "documents_incomplete",
  "scrip_expiring",
  "incentive_unclaimed",
  "proceeds_caution_risk",
] as const satisfies readonly AlertKind[];

/** Most urgent first. */
export const ALERT_SEVERITIES = ["critical", "warning", "info"] as const satisfies readonly AlertSeverity[];

/** A page of the list is 50 alerts; the dashboard card asks for 5. */
export const ALERTS_PAGE_SIZE = 50;
export const TOP_ALERTS = 5;

export const NO_FILTERS: AlertFilters = { kinds: [], severities: [], assignee: null, dueBefore: null, includeSnoozed: false };

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const DAY = /^\d{4}-\d{2}-\d{2}$/;
const isKind = (v: string): v is AlertKind => (ALERT_KINDS as readonly string[]).includes(v);
const isSeverity = (v: string): v is AlertSeverity => (ALERT_SEVERITIES as readonly string[]).includes(v);

/** The filters in the URL: `kind` and `severity` repeated, `assignee`, `due_before`, `include_snoozed=true`. Unknown values are dropped. */
export function filtersFromParams(params: { get(name: string): string | null; getAll(name: string): string[] }): AlertFilters {
  const kinds = new Set(params.getAll("kind").filter(isKind));
  const severities = new Set(params.getAll("severity").filter(isSeverity));
  const assignee = params.get("assignee");
  const due = params.get("due_before");
  return {
    kinds: ALERT_KINDS.filter((k) => kinds.has(k)),
    severities: ALERT_SEVERITIES.filter((s) => severities.has(s)),
    assignee: assignee === "me" || assignee === "none" || (assignee && UUID.test(assignee)) ? assignee : null,
    dueBefore: due && DAY.test(due) ? due : null,
    includeSnoozed: params.get("include_snoozed") === "true",
  };
}

/** The current search string with the alert filters replaced (other parameters stay). */
export function paramsWithFilters(params: { toString(): string }, f: AlertFilters): string {
  const sp = new URLSearchParams(params.toString());
  for (const k of ["kind", "severity", "assignee", "due_before", "include_snoozed"]) sp.delete(k);
  for (const k of f.kinds) sp.append("kind", k);
  for (const s of f.severities) sp.append("severity", s);
  if (f.assignee) sp.set("assignee", f.assignee);
  if (f.dueBefore) sp.set("due_before", f.dueBefore);
  if (f.includeSnoozed) sp.set("include_snoozed", "true");
  return sp.toString();
}

export function hasFilters(f: AlertFilters): boolean {
  return f.kinds.length > 0 || f.severities.length > 0 || !!f.assignee || !!f.dueBefore || f.includeSnoozed;
}

export function filterCount(f: AlertFilters): number {
  return (f.kinds.length ? 1 : 0) + (f.severities.length ? 1 : 0) + (f.assignee ? 1 : 0) + (f.dueBefore ? 1 : 0) + (f.includeSnoozed ? 1 : 0);
}

export type DueState = { state: "overdue" | "today" | "upcoming"; days: number } | null;

/** The server's `days_left` as a state: negative = passed, 0 = today; `null` (no due date) = nothing to say. */
export function dueState(item: Pick<AlertItem, "days_left" | "due_on">): DueState {
  const d = item.days_left;
  if (d === null || d === undefined || !item.due_on) return null;
  if (d < 0) return { state: "overdue", days: -d };
  if (d === 0) return { state: "today", days: 0 };
  return { state: "upcoming", days: d };
}

/** What a person may do with an alert, from the server's `actions` (never from the role). */
export function canDo(item: Pick<AlertItem, "actions">, code: "snooze" | "assign"): boolean {
  return item.actions.some((a) => a.code === code);
}

export function isSnoozed(item: Pick<AlertItem, "snoozed_until">, now = Date.now()): boolean {
  return !!item.snoozed_until && Date.parse(item.snoozed_until) > now;
}

/* ---------------------------------------------------------------- snooze range */

export const SNOOZE_MIN_MS = 60 * 60 * 1000;
export const SNOOZE_MAX_DAYS = 90;
/** "Until…" wakes the alert at 09:00 on the chosen day, in the workspace's time zone. */
export const SNOOZE_HOUR = 9;
export const SNOOZE_PRESETS = [
  { id: "day1", days: 1 },
  { id: "days3", days: 3 },
  { id: "week1", days: 7 },
] as const;

function offsetMs(at: number, zone: string): number {
  const f = new Intl.DateTimeFormat("en-US", { timeZone: zone, hourCycle: "h23", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", second: "2-digit" });
  const p = Object.fromEntries(f.formatToParts(at).map((x) => [x.type, x.value]));
  return Date.UTC(Number(p.year), Number(p.month) - 1, Number(p.day), Number(p.hour), Number(p.minute), Number(p.second)) - Math.floor(at / 1000) * 1000;
}

/** The instant of `hour`:00 on `day` (YYYY-MM-DD) in `zone`, as an ISO string. */
export function instantAt(day: string, hour: number, zone: string): string {
  const guess = Date.parse(`${day}T${String(hour).padStart(2, "0")}:00:00Z`);
  const first = guess - offsetMs(guess, zone);
  return new Date(guess - offsetMs(first, zone)).toISOString();
}

export type SnoozeCheck = { ok: true; until: string } | { ok: false; reason: "invalid" | "tooSoon" | "tooFar" };

/** A custom snooze date: 09:00 tenant time that day, at least an hour from now and at most 90 days. */
export function checkSnoozeDay(day: string | null, zone: string, now = Date.now()): SnoozeCheck {
  if (!day || !DAY.test(day)) return { ok: false, reason: "invalid" };
  const until = instantAt(day, SNOOZE_HOUR, zone);
  const ms = Date.parse(until) - now;
  if (Number.isNaN(ms)) return { ok: false, reason: "invalid" };
  if (ms < SNOOZE_MIN_MS) return { ok: false, reason: "tooSoon" };
  if (ms > SNOOZE_MAX_DAYS * DAY_MS) return { ok: false, reason: "tooFar" };
  return { ok: true, until };
}
