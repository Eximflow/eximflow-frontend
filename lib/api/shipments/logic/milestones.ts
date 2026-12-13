/**
 * Milestones and tracking (SHP-03h, SHP-15): the canonical order, planned vs actual, ETA revisions (each change
 * of a time is kept, ADR 0090), the delay against the first planned arrival, and validation of the milestone
 * dialog (an actual time can't be in the future).
 */
import type { Milestone, MilestoneCode, MilestoneRecord, MilestoneRevision, MilestoneSource, MilestoneUpdate, TradeDirection } from "../types";
import { MILESTONE_LABELS } from "./tracks";

/** The order milestones happen in (exports; imports use the same line from the far side). */
export const MILESTONE_ORDER: readonly MilestoneCode[] = [
  "CARGO_READY",
  "EMPTY_PICKUP",
  "STUFFED",
  "SI_SUBMITTED",
  "VGM_SUBMITTED",
  "DG_SUBMITTED",
  "DOCS_SUBMITTED",
  "GATE_IN",
  "CUSTOMS_CLEARED",
  "LOADED",
  "SAILED",
  "TRANSHIPMENT",
  "ARRIVED",
  "DISCHARGED",
  "IMPORT_CLEARED",
  "DELIVERED",
  "DOCS_TO_BANK",
  "PAYMENT_RECEIVED",
];

/** Milestones a person typically records for each direction (the dialog's default list). */
export function milestoneChoices(direction: TradeDirection, dg = false): MilestoneCode[] {
  return MILESTONE_ORDER.filter((c) => {
    if (c === "DG_SUBMITTED") return dg;
    if (direction === "export") return c !== "IMPORT_CLEARED";
    return c !== "CUSTOMS_CLEARED" && c !== "SI_SUBMITTED" && c !== "VGM_SUBMITTED";
  });
}

export function milestoneLabel(m: Pick<Milestone, "code" | "label">): string {
  return m.label || MILESTONE_LABELS[m.code] || m.code;
}

export function sortMilestones<T extends Pick<Milestone, "code" | "planned_at" | "actual_at">>(ms: readonly T[]): T[] {
  return [...ms].sort((a, b) => MILESTONE_ORDER.indexOf(a.code) - MILESTONE_ORDER.indexOf(b.code));
}

export type MilestoneState = "done" | "late" | "due" | "planned" | "unplanned";

/** done: has an actual; late: planned time passed without one; due: planned within 24 h; planned; unplanned. */
export function milestoneState(m: Pick<Milestone, "planned_at" | "actual_at">, now: number = Date.now()): MilestoneState {
  if (m.actual_at) return "done";
  if (!m.planned_at) return "unplanned";
  const t = Date.parse(m.planned_at);
  if (t < now) return "late";
  if (t - now <= 24 * 3_600_000) return "due";
  return "planned";
}

/** Hours between two instants (b − a), rounded down; null if either is missing. */
export function hoursBetween(a: string | null | undefined, b: string | null | undefined): number | null {
  if (!a || !b) return null;
  return Math.floor((Date.parse(b) - Date.parse(a)) / 3_600_000);
}

/** ETA revisions of the ARRIVED milestone, oldest first: each previous planned time, before that change. */
export function etaHistory(arrived: Pick<Milestone, "planned_at" | "revisions"> | undefined): { at: string; eta: string | null; remark: string | null; source: MilestoneSource }[] {
  if (!arrived) return [];
  const revs = [...(arrived.revisions ?? [])].sort((a, b) => Date.parse(a.revised_at) - Date.parse(b.revised_at));
  return revs.filter((r) => r.planned_after !== r.planned_before).map((r) => ({ at: r.revised_at, eta: r.planned_before, remark: r.remark, source: r.source }));
}

/** The first planned arrival (before any revision), for "Arrival is 36 h later than first planned". */
export function baselineEta(arrived: Pick<Milestone, "planned_at" | "revisions"> | undefined): string | null {
  if (!arrived) return null;
  const revs = [...(arrived.revisions ?? [])].sort((a, b) => Date.parse(a.revised_at) - Date.parse(b.revised_at));
  const first = revs.find((r) => r.planned_before !== r.planned_after);
  return first ? first.planned_before : arrived.planned_at;
}

/** Delay of the current ETA against the baseline, in hours (0 when early or unknown). */
export function etaDelayHours(arrived: Pick<Milestone, "planned_at" | "revisions"> | undefined): number {
  const h = hoursBetween(baselineEta(arrived), arrived?.planned_at);
  return h !== null && h > 0 ? h : 0;
}

/** Tolerance for clock skew on "actual" times (backend ACTUAL_TIME_TOLERANCE). */
export const ACTUAL_TIME_TOLERANCE_MS = 5 * 60_000;

export interface MilestoneIssue {
  field: "actual_at" | "planned_at" | "code";
  message: string;
}

export function validateMilestone(input: Partial<MilestoneRecord & MilestoneUpdate>, now: number = Date.now()): MilestoneIssue[] {
  const issues: MilestoneIssue[] = [];
  if (input.actual_at && Date.parse(input.actual_at) > now + ACTUAL_TIME_TOLERANCE_MS) issues.push({ field: "actual_at", message: "An actual time can't be in the future." });
  if ("code" in input && input.code !== undefined && !MILESTONE_ORDER.includes(input.code)) issues.push({ field: "code", message: "Choose a milestone." });
  if (input.actual_at === undefined && input.planned_at === undefined && "code" in input) issues.push({ field: "planned_at", message: "Give a planned or an actual time." });
  return issues;
}

/**
 * Apply a recorded milestone / update to an existing one the way the coordinator does: the new values win and
 * a revision keeps the earlier times when a time changed. Returns null when nothing changed.
 */
export function reviseMilestone(
  m: Milestone,
  change: Partial<Pick<Milestone, "planned_at" | "actual_at" | "location" | "note">> & { remark?: string | null; source?: MilestoneSource },
  ctx: { now: string; revisionId: string; actorId: string | null; actorType?: MilestoneRevision["actor_type"] },
): Milestone | null {
  const next: Milestone = { ...m };
  let changed = false;
  for (const k of ["planned_at", "actual_at", "location", "note"] as const) {
    if (change[k] !== undefined && change[k] !== m[k]) {
      (next as Record<string, unknown>)[k] = change[k];
      changed = true;
    }
  }
  if (change.source && change.source !== m.source) {
    next.source = change.source;
  }
  if (!changed) return null;
  const timesChanged = next.planned_at !== m.planned_at || next.actual_at !== m.actual_at;
  if (timesChanged) {
    const rev: MilestoneRevision = {
      id: ctx.revisionId,
      revised_at: ctx.now,
      planned_before: m.planned_at,
      planned_after: next.planned_at,
      actual_before: m.actual_at,
      actual_after: next.actual_at,
      remark: change.remark ?? change.note ?? null,
      source: change.source ?? "manual",
      actor_id: ctx.actorId,
      actor_type: ctx.actorType ?? "human",
    };
    next.revisions = [...(m.revisions ?? []), rev];
  }
  return next;
}
