/**
 * Desk page logic (plan §6.5): plan progress, the order a person reads a plan in, item tone, budgets, what a
 * person may do to a case, and desk totals. Pure; `now` is passed in.
 */
import { compareDecimal, divideDecimal, ratioToPercent } from "@/lib/api/autonomy/logic/decimal";
import type { DeskCase, DeskRead, DeskTurn, FeatureMode, OpenItem, OpenItemState } from "./types";

/** At most this many turns per case per day (ADR 0210 §4.5). */
export const TURNS_PER_DAY = 12;

const STATE_ORDER: readonly OpenItemState[] = ["waiting_for_you", "blocked", "in_progress", "open", "scheduled", "done"];

export interface PlanProgress {
  total: number;
  done: number;
  waiting: number;
  scheduled: number;
  inProgress: number;
  blocked: number;
  open: number;
  /** done / total, 0..100. */
  percent: number;
}

export function planProgress(items: readonly OpenItem[]): PlanProgress {
  const n = (s: OpenItemState) => items.filter((i) => i.state === s).length;
  const done = n("done");
  return {
    total: items.length,
    done,
    waiting: n("waiting_for_you"),
    scheduled: n("scheduled"),
    inProgress: n("in_progress"),
    blocked: n("blocked"),
    open: n("open"),
    percent: items.length ? Math.round((done / items.length) * 100) : 0,
  };
}

/** Plan order: what needs a person first, then by due date (no date last), done at the end. */
export function orderItems(items: readonly OpenItem[]): OpenItem[] {
  return [...items].sort((a, b) => {
    const s = STATE_ORDER.indexOf(a.state) - STATE_ORDER.indexOf(b.state);
    if (s) return s;
    if (a.due_at && b.due_at) return a.due_at.localeCompare(b.due_at);
    return a.due_at ? -1 : b.due_at ? 1 : 0;
  });
}

export function itemTone(item: OpenItem, now: number): "block" | "warn" | "ok" | "neutral" {
  if (item.state === "done") return "ok";
  if (item.state === "blocked") return "block";
  if (item.due_at && Date.parse(item.due_at) <= now) return "block";
  if (item.state === "waiting_for_you") return "warn";
  if (item.due_at && Date.parse(item.due_at) - now <= 6 * 3_600_000) return "warn";
  return "neutral";
}

/** Items whose dependencies aren't done yet (shown as waiting on another step). */
export function unmetDependencies(item: OpenItem, all: readonly OpenItem[]): OpenItem[] {
  return item.depends_on.map((id) => all.find((i) => i.id === id)).filter((i): i is OpenItem => !!i && i.state !== "done");
}

export interface BudgetState {
  spent: string;
  budget: string;
  /** 0..100+, whole percent. */
  percent: number | null;
  over: boolean;
  /** Over 80%: the owner is told. */
  nearly: boolean;
}

/** A case over its monthly budget stops calling the selector and falls back to default order. */
export function budgetState(c: Pick<DeskCase, "spent_usd_month" | "budget_usd_month">): BudgetState {
  const ratio = divideDecimal(c.spent_usd_month, c.budget_usd_month, 4);
  const percent = ratioToPercent(ratio);
  const over = compareDecimal(c.spent_usd_month, c.budget_usd_month) >= 0;
  return { spent: c.spent_usd_month, budget: c.budget_usd_month, percent, over, nearly: !over && percent !== null && percent >= 80 };
}

export type WakeRefusal = "desk_off" | "paused" | "closed" | "turn_cap";

/** Why "Run now" (wake) is unavailable; null when it can run. Shadow mode can still run (dry run). */
export function wakeRefusal(c: Pick<DeskCase, "status" | "turns_today" | "turns_per_day">, deskMode: FeatureMode): WakeRefusal | null {
  if (deskMode === "off") return "desk_off";
  if (c.status === "closed") return "closed";
  if (c.status === "paused") return "paused";
  if (c.turns_today >= (c.turns_per_day ?? TURNS_PER_DAY)) return "turn_cap";
  return null;
}

export const canPauseCase = (c: Pick<DeskCase, "status">) => c.status === "active";
export const canResumeCase = (c: Pick<DeskCase, "status">) => c.status === "paused";

/** "Proposed by Logistics desk · approved by Priya" for a done item (null when a person did it all). */
export function attribution(item: OpenItem): { byDesk: boolean; approver: string | null } | null {
  if (item.state !== "done") return null;
  if (!item.proposed_by_desk && !item.decided_by_name) return null;
  return { byDesk: item.proposed_by_desk, approver: item.decided_by_name };
}

/** Totals across desks for the Desks overview header. */
export function deskTotals(desks: readonly DeskRead[]) {
  return {
    on: desks.filter((d) => d.mode === "on").length,
    shadow: desks.filter((d) => d.mode === "shadow").length,
    off: desks.filter((d) => d.mode === "off").length,
    openCases: desks.reduce((s, d) => s + d.open_cases, 0),
    waiting: desks.reduce((s, d) => s + d.waiting_for_you, 0),
    done7d: desks.reduce((s, d) => s + d.done_7d, 0),
  };
}

/** A turn as one line of the desk's "what it did recently": its main selection, or why nothing happened. */
export function turnHeadline(t: DeskTurn): { kind: "acted" | "proposed" | "waited" | "stale" | "failed" | "skipped" | "dry_run"; label: string } {
  if (t.status === "stale") return { kind: "stale", label: t.trigger.label };
  if (t.status === "failed") return { kind: "failed", label: t.trigger.label };
  if (t.status === "skipped" || !t.selections.length) return { kind: "skipped", label: t.trigger.label };
  const s = t.selections[0];
  if (t.mode === "shadow" || s.result === "dry_run") return { kind: "dry_run", label: s.label };
  if (s.result === "proposed") return { kind: "proposed", label: s.label };
  if (s.result === "waited") return { kind: "waited", label: s.label };
  return { kind: "acted", label: s.label };
}
