// Pure functions shared by the mock adapter and the screens: filtering, grouping, Gantt, calendar weeks.
import type { Group, Money, Tone } from "@/lib/api/core/types";
import { dayKey as zonedDayKey, workspaceZone } from "@/lib/dates";
import type {
  BuiltInView,
  CalendarDay,
  CalendarEvent,
  ShipmentFilters,
  ShipmentGroupBy,
  ShipmentList,
  ShipmentRisk,
  ShipmentStage,
  ShipmentSummary,
  TimelineRow,
  TimelineStep,
  ViewPreference,
} from "./types";

export const STAGES: ShipmentStage[] = ["planning", "booking", "docs", "customs", "at_sea", "arrived", "payment"];

/** Stage label + the little progress icon in the design (colour, fill, dashed ring). */
export const STAGE_META: Record<ShipmentStage, { label: string; color: string; pct: number; dashed?: boolean }> = {
  planning: { label: "Planning", color: "#a1a1aa", pct: 0, dashed: true },
  booking: { label: "Booking", color: "#a1a1aa", pct: 0 },
  docs: { label: "Docs", color: "#d97706", pct: 50 },
  customs: { label: "Customs", color: "#d97706", pct: 75 },
  at_sea: { label: "At sea", color: "#1673c8", pct: 50 },
  arrived: { label: "Arrived", color: "#16a34a", pct: 75 },
  payment: { label: "Payment", color: "#16a34a", pct: 90 },
};

export const RISKS: ShipmentRisk[] = ["blocking", "watch", "on_track"];

export const RISK_META: Record<ShipmentRisk, { label: string; tone: Tone; color: string; pct: number }> = {
  blocking: { label: "Needs action", tone: "block", color: "#dc2626", pct: 100 },
  watch: { label: "Watch", tone: "warn", color: "#d97706", pct: 50 },
  on_track: { label: "On track", tone: "ok", color: "#16a34a", pct: 100 },
};

export const BUILT_IN_VIEWS: { key: BuiltInView; label: string }[] = [
  { key: "all", label: "All active" },
  { key: "attention", label: "Needs attention" },
  { key: "dg", label: "DG cargo" },
  { key: "at_sea", label: "At sea" },
  { key: "mine", label: "My shipments" },
];

export const DEFAULT_PREFERENCE: ViewPreference = { layout: "list", group_by: "stage", show_empty: false, saved_views: [] };

/** Who "mine" means: the signed-in user (id, with initials as the fallback), or just initials. */
export type ShipmentMe = { id: string; initials: string } | string;

export function viewPredicate(view: string | undefined, me: ShipmentMe): (s: ShipmentSummary) => boolean {
  switch (view) {
    case "attention":
      return (s) => s.risk !== "on_track";
    case "dg":
      return (s) => s.dg;
    case "at_sea":
      return (s) => s.stage === "at_sea";
    case "mine": {
      const who = typeof me === "string" ? { id: "", initials: me } : me;
      return (s) => (s.owner.id && who.id ? s.owner.id === who.id : s.owner.initials === who.initials);
    }
    default:
      return () => true;
  }
}

/** Apply every list filter. Custom saved views are expanded into filters by the caller. */
export function filterShipments(rows: ShipmentSummary[], f: ShipmentFilters, me: ShipmentMe): ShipmentSummary[] {
  const byView = viewPredicate(f.view, me);
  const q = f.q?.trim().toLowerCase();
  return rows.filter(
    (s) =>
      byView(s) &&
      (!f.stage || s.stage === f.stage) &&
      (!f.risk || s.risk === f.risk) &&
      (!f.cargo || s.cargo_class === f.cargo) &&
      (!f.customer || s.customer === f.customer) &&
      (!f.port || s.pol === f.port || s.pod === f.port) &&
      (!q || [s.ref, s.customer, s.cargo, s.pol, s.pod].some((v) => v.toLowerCase().includes(q))),
  );
}

/** Sum decimal-string money without float drift (4 fractional digits, as the backend stores NUMERIC(18,4)). */
export function sumMoney(values: Money[], currency = "USD"): Money {
  let total = BigInt(0);
  for (const m of values) {
    if (m.currency !== currency) continue;
    const [int, frac = ""] = m.amount.replace("-", "").split(".");
    const units = BigInt(int || "0") * BigInt(10000) + BigInt((frac + "0000").slice(0, 4));
    total += m.amount.startsWith("-") ? -units : units;
  }
  const neg = total < BigInt(0);
  const abs = neg ? -total : total;
  const int = abs / BigInt(10000);
  const frac = (abs % BigInt(10000)).toString().padStart(4, "0");
  return { amount: `${neg ? "-" : ""}${int}.${frac}`, currency };
}

/** Groups for the List and Board layouts. Empty groups are always returned; the UI hides them unless asked. */
export function groupShipments(rows: ShipmentSummary[], groupBy: ShipmentGroupBy): Group<ShipmentSummary>[] {
  const make = (key: string, label: string, items: ShipmentSummary[]): Group<ShipmentSummary> => ({
    key,
    label,
    count: items.length,
    sum: sumMoney(items.map((i) => i.value)),
    items,
  });
  if (groupBy === "stage") return STAGES.map((st) => make(st, STAGE_META[st].label, rows.filter((r) => r.stage === st)));
  if (groupBy === "risk") return RISKS.map((r) => make(r, RISK_META[r].label, rows.filter((x) => x.risk === r)));
  const customers = [...new Set(rows.map((r) => r.customer))].sort((a, b) => a.localeCompare(b));
  return customers.map((c) => make(c, c, rows.filter((r) => r.customer === c)));
}

// ---------- stage transitions (backend state machine, brief §4) ----------

export interface TransitionRefusal {
  /** 409: not a legal step in the state machine. 422: legal, but a guard isn't met yet. */
  status: 409 | 422;
  detail: string;
}

type Movable = Pick<ShipmentSummary, "ref" | "stage" | "gates">;

/**
 * Why `s` can't move to `to`, or null if it can. Mirrors the backend: one stage forward at a time,
 * nothing moves while document review has a blocking finding, and customs → at sea needs LEO and a sailed event.
 */
export function transitionRefusal(s: Movable, to: ShipmentStage): TransitionRefusal | null {
  const from = STAGES.indexOf(s.stage);
  const at = STAGES.indexOf(to);
  if (at === from) return null;
  if (at < from) return { status: 409, detail: `Stages only move forward. ${s.ref} is already past ${STAGE_META[to].label}.` };
  if (at > from + 1) return { status: 409, detail: `Move one stage at a time: ${s.ref} goes to ${STAGE_META[STAGES[from + 1]].label} next.` };
  const n = s.gates.blocking_findings;
  if (n > 0)
    return {
      status: 422,
      detail: `${s.ref} has ${n === 1 ? "a blocking document mismatch" : `${n} blocking document mismatches`}. Resolve ${n === 1 ? "it" : "them"} in Document review before it moves to ${STAGE_META[to].label}.`,
    };
  if (s.stage === "customs" && to === "at_sea" && !(s.gates.leo && s.gates.sailed)) {
    const missing = [!s.gates.leo && "the let export order (LEO) from customs", !s.gates.sailed && "a sailed event from the carrier"].filter(Boolean).join(" and ");
    return { status: 422, detail: `${s.ref} needs ${missing} before it can be at sea.` };
  }
  return null;
}

/** The fields a stage move changes on a shipment. */
export function withStage<T extends ShipmentSummary>(s: T, to: ShipmentStage): T {
  return { ...s, stage: to, stage_label: STAGE_META[to].label, progress: to === "arrived" || to === "payment" ? 1 : s.progress };
}

/**
 * A cached list after `id` moved to `to`: the row changes stage, leaves the list if the filters no longer match,
 * and groups, counts and sums are worked out again. Used for the optimistic update.
 */
export function moveInList(list: ShipmentList, filters: ShipmentFilters, groupBy: ShipmentGroupBy, id: string, to: ShipmentStage, me: ShipmentMe): ShipmentList {
  const rows = list.groups.flatMap((g) => g.items);
  const before = rows.find((r) => r.id === id);
  if (!before || before.stage === to) return list;
  const after = withStage(before, to);
  const kept = filterShipments(
    rows.map((r) => (r.id === id ? after : r)),
    filters,
    me,
  );
  const seaDelta = (to === "at_sea" ? 1 : 0) - (before.stage === "at_sea" ? 1 : 0);
  return {
    ...list,
    groups: groupShipments(kept, groupBy),
    total: kept.length,
    totals: { ...list.totals, at_sea: list.totals.at_sea + seaDelta },
    views: list.views.map((v) => (v.key === "at_sea" ? { ...v, count: v.count + seaDelta } : v)),
  };
}

export function visibleGroups<T>(groups: Group<T>[], showEmpty: boolean): Group<T>[] {
  return showEmpty ? groups : groups.filter((g) => g.count > 0);
}

// ---------- Gantt ----------

const DAY = 86_400_000;

export function timelineRow(s: ShipmentSummary, steps: TimelineStep[]): TimelineRow {
  const order = steps.find((x) => x.key === "order");
  const payment = steps.find((x) => x.key === "payment");
  const marks = steps
    .filter((x) => x.state !== "done" && (x.cutoff || x.state === "risk"))
    .map((x) => ({ at: x.at, label: x.title, tone: (x.state === "risk" ? "block" : "warn") as Tone }));
  return {
    id: s.id,
    ref: s.ref,
    customer: s.customer,
    prep_start: order?.at ?? new Date(Date.parse(s.etd) - 14 * DAY).toISOString(),
    etd: s.etd,
    eta: s.eta,
    payment_end: payment?.at ?? new Date(Date.parse(s.eta) + 14 * DAY).toISOString(),
    marks,
  };
}

/** Position (0..1) of an instant inside [from, to], clamped. */
export function frac(at: string | number, from: number, to: number): number {
  const t = typeof at === "number" ? at : Date.parse(at);
  return Math.min(1, Math.max(0, (t - from) / (to - from)));
}

// ---------- calendar (tenant time zone) ----------

/** The tenant's time zone (set from `/me` by the session; never the browser's or a fixed zone). */
export function tenantZone(): string {
  return workspaceZone();
}

/** YYYY-MM-DD of an instant in the tenant's time zone. */
export function dayKey(at: string | number | Date, tz: string = tenantZone()): string {
  return zonedDayKey(at, tz);
}

const clocks = new Map<string, Intl.DateTimeFormat>();

/** "18:30" (24-hour) of an instant in the tenant's time zone. */
export function timeLabel(iso: string, tz: string = tenantZone()): string {
  let f = clocks.get(tz);
  if (!f) {
    f = new Intl.DateTimeFormat("en-GB", { hour: "2-digit", minute: "2-digit", hour12: false, timeZone: tz });
    clocks.set(tz, f);
  }
  return f.format(new Date(iso));
}

/** Monday (YYYY-MM-DD) of the week that contains `day` (YYYY-MM-DD). */
export function weekStart(day: string): string {
  const d = new Date(`${day}T00:00:00Z`);
  const dow = (d.getUTCDay() + 6) % 7;
  return new Date(d.getTime() - dow * DAY).toISOString().slice(0, 10);
}

export function addDays(day: string, n: number): string {
  return new Date(Date.parse(`${day}T00:00:00Z`) + n * DAY).toISOString().slice(0, 10);
}

export function weekDays(week: string): string[] {
  return Array.from({ length: 7 }, (_, i) => addDays(week, i));
}

export function bucketEvents(week: string, events: CalendarEvent[]): CalendarDay[] {
  const keyed = events.map((e) => ({ e, day: dayKey(e.at) }));
  return weekDays(week).map((date) => ({
    date,
    events: keyed
      .filter((k) => k.day === date)
      .map((k) => k.e)
      .sort((a, b) => Date.parse(a.at) - Date.parse(b.at)),
  }));
}
