/**
 * Desks in mock mode, with the rules of ADR 0210 §4.5 and the AG1.1 acceptance tests: a desk that's off runs no
 * turn (409 `ai_feature_disabled`) but its cases stay readable; a paused case doesn't wake; at most 12 turns per
 * case per day; over budget a turn runs without a model call. Pausing/resuming checks the case's state and
 * version (412). Approving or rejecting a plan item's approval moves the item (via the approvals mock).
 */
import { mockError, mockNotFound, mockPage } from "@/lib/api/core/mock";
import { versionOf } from "@/lib/api/core/etag";
import { emitMockStreamEvent } from "@/lib/api/stream/mock";
import { ACTION_SPECS, DESK_ACTIONS, DESK_JOBS, DESK_KEYS, deskFeatureKey, type DeskKey, type FeatureMode } from "@/lib/api/autonomy/catalogue";
import { DESK_NAMES } from "@/lib/api/autonomy/labels";
import { addDecimal, compareDecimal } from "@/lib/api/autonomy/logic/decimal";
import { mockActor, newId, personName, requirePermission } from "@/lib/api/autonomy/mock/actor";
import { allApprovals, onApprovalChanged } from "@/lib/api/approvals/mock/state";
import type { Approval } from "@/lib/api/approvals/types";
import { TURNS_PER_DAY, wakeRefusal } from "../logic";
import type { DeskCase, DeskCaseFilters, DeskCasePage, DeskRead, DeskTurn, DeskTurnPage, NextSteps, OpenItem } from "../types";
import { deskAccuracyOverview } from "./accuracy";
import { caseFixtures, turnFixtures } from "./fixtures";

const DEFAULT_MODES: Record<DeskKey, FeatureMode> = { documentation: "on", logistics: "on", collections: "on", sales: "shadow" };

let cases: DeskCase[] = caseFixtures();
let turns: DeskTurn[] = turnFixtures(cases);
let modes: Record<DeskKey, FeatureMode> = { ...DEFAULT_MODES };

export function resetDesksMock(): void {
  cases = caseFixtures();
  turns = turnFixtures(cases);
  modes = { ...DEFAULT_MODES };
}

const MODE_LABEL: Record<FeatureMode, string> = { on: "On", shadow: "Shadow mode: runs without showing or sending anything", off: "Off for this workspace" };

/* ------------------------------------------------------------------ desks */

export function deskMode(desk: DeskKey): FeatureMode {
  return modes[desk];
}

export function listDesks(): DeskRead[] {
  sync();
  const acc = deskAccuracyOverview().jobs;
  const weekAgo = Date.now() - 7 * 86_400_000;
  return DESK_KEYS.map((key) => {
    const own = cases.filter((c) => c.desk === key);
    const items = own.flatMap((c) => c.open_items);
    const a = acc.find((j) => j.job === deskFeatureKey(key));
    return {
      key,
      name: DESK_NAMES[key],
      feature_key: deskFeatureKey(key),
      available: true,
      mode: modes[key],
      mode_label: MODE_LABEL[modes[key]],
      open_cases: own.filter((c) => c.status === "active").length,
      paused_cases: own.filter((c) => c.status === "paused").length,
      waiting_for_you: items.filter((i) => i.state === "waiting_for_you").length,
      scheduled: items.filter((i) => i.state === "scheduled").length,
      in_progress: items.filter((i) => i.state === "in_progress").length,
      done_7d: items.filter((i) => i.state === "done" && i.done_at && Date.parse(i.done_at) >= weekAgo).length + (key === "logistics" ? 23 : key === "documentation" ? 17 : key === "collections" ? 6 : 0),
      cases_over_budget: own.filter((c) => compareDecimal(c.spent_usd_month, c.budget_usd_month) >= 0).length,
      spent_usd_month: addDecimal(own.map((c) => c.spent_usd_month), 2),
      last_turn_at: own.map((c) => c.last_turn_at).filter((x): x is string => !!x).sort().pop() ?? null,
      accuracy: a?.metrics.shadow_match ?? null,
      jobs: [...DESK_JOBS[key]],
      action_types: [...DESK_ACTIONS[key]],
    };
  });
}

/** MOCK `PUT /ai/features/{desk}_desk {mode}`: admins switch a desk off, to shadow mode or on. */
export function setDeskMode(desk: DeskKey, mode: FeatureMode): DeskRead {
  requirePermission("settings:manage");
  if (!DESK_KEYS.includes(desk)) mockNotFound("Desk");
  modes = { ...modes, [desk]: mode };
  emitMockStreamEvent({ type: "ai_feature.updated", subject_type: "ai_feature" as never, subject_id: deskFeatureKey(desk), payload: { mode } });
  return listDesks().find((d) => d.key === desk)!;
}

/* ------------------------------------------------------------------ cases */

function findCase(id: string): DeskCase {
  return cases.find((c) => c.id === id) ?? mockNotFound("Desk case");
}

export function listCases(f: DeskCaseFilters = {}, cursor?: string | null, limit?: number | null): DeskCasePage {
  sync();
  let rows = cases;
  if (f.desk) rows = rows.filter((c) => c.desk === f.desk);
  if (f.status) rows = rows.filter((c) => c.status === f.status);
  if (f.subject_type) rows = rows.filter((c) => c.subject_type === f.subject_type || c.links.some((l) => l.subject_type === f.subject_type));
  if (f.subject_id) rows = rows.filter((c) => c.subject_id === f.subject_id || c.links.some((l) => l.subject_id === f.subject_id));
  const waiting = (c: DeskCase) => c.open_items.filter((i) => i.state === "waiting_for_you").length;
  rows = [...rows].sort((a, b) => Number(a.status !== "active") - Number(b.status !== "active") || waiting(b) - waiting(a) || (a.next_wake_at ?? "~").localeCompare(b.next_wake_at ?? "~"));
  return mockPage(rows, { cursor, limit: limit ?? 50 });
}

export function getCase(id: string): DeskCase {
  sync();
  return structuredClone(findCase(id));
}

function checkVersion(c: DeskCase, ifMatch?: string | null) {
  if (!ifMatch) return;
  const v = versionOf(ifMatch);
  if (v !== null && v !== c.version) throw mockError(412, "Someone changed this plan after you loaded it.", { current_version: c.version }, "The record changed since you loaded it");
}

function touch(c: DeskCase) {
  c.version += 1;
  c.updated_at = new Date().toISOString();
  emitMockStreamEvent({ type: "desk.case.updated", subject_type: "desk_case" as never, subject_id: c.id, payload: { desk: c.desk, subject_type: c.subject_type, subject_id: c.subject_id } });
}

export function pauseCase(id: string, ifMatch?: string | null): DeskCase {
  const actor = requirePermission("trade:write");
  const c = findCase(id);
  checkVersion(c, ifMatch);
  if (c.status !== "active") throw mockError(409, c.status === "paused" ? "This plan is already paused." : "This plan is closed.", { code: "case_not_active", status: c.status }, "Conflict");
  c.status = "paused";
  c.paused_at = new Date().toISOString();
  c.paused_by_name = actor.name;
  c.next_wake_at = null;
  touch(c);
  return structuredClone(c);
}

export function resumeCase(id: string, ifMatch?: string | null): DeskCase {
  requirePermission("trade:write");
  const c = findCase(id);
  checkVersion(c, ifMatch);
  if (c.status !== "paused") throw mockError(409, "Only a paused plan can be resumed.", { code: "case_not_paused", status: c.status }, "Conflict");
  c.status = "active";
  c.paused_at = null;
  c.paused_by_name = null;
  c.next_wake_at = new Date(Date.now() + 60_000).toISOString();
  touch(c);
  return structuredClone(c);
}

/** `POST /desk-cases/{id}/wake`: run a turn now ("Run now"). */
export function wakeCase(id: string): DeskTurn {
  requirePermission("trade:write");
  const c = findCase(id);
  const refusal = wakeRefusal(c, modes[c.desk]);
  if (refusal === "desk_off") throw mockError(409, `${DESK_NAMES[c.desk]} is off for this workspace.`, { code: "ai_feature_disabled" }, "Conflict");
  if (refusal === "paused") throw mockError(409, "This plan is paused. Resume it first.", { code: "case_paused" }, "Conflict");
  if (refusal === "closed") throw mockError(409, "This plan is closed.", { code: "case_closed" }, "Conflict");
  if (refusal === "turn_cap") throw mockError(409, `This plan already ran ${TURNS_PER_DAY} times today.`, { code: "turn_cap" }, "Conflict");
  const overBudget = compareDecimal(c.spent_usd_month, c.budget_usd_month) >= 0;
  const next = c.open_items.find((i) => i.state === "scheduled" || i.state === "open");
  const shadow = modes[c.desk] === "shadow";
  const now = new Date();
  const turn: DeskTurn = {
    id: newId(),
    case_id: c.id,
    desk: c.desk,
    subject_ref: c.subject_ref,
    trigger: { kind: "person", label: `Run now by ${mockActor().name}` },
    status: next ? "completed" : "skipped",
    mode: shadow ? "shadow" : "on",
    started_at: now.toISOString(),
    finished_at: new Date(now.getTime() + 2_800).toISOString(),
    items_count: c.open_items.length,
    selections: next ? [{ candidate_id: `${c.id.slice(-6)}:${next.code}`, kind: next.next_action?.kind ?? "wait", label: next.next_action?.label ?? next.title, reason_code: "person_asked", defer_until: null, result: shadow ? "dry_run" : next.next_action?.kind === "wait" ? "waited" : "started", approval_id: null }] : [],
    note: null,
    used_model: false,
    ai_run_id: null,
    cost_usd: overBudget ? "0.0000" : "0.0008",
  };
  if (next && !shadow && next.next_action?.kind !== "wait") next.state = "in_progress";
  c.turns_today += 1;
  c.last_turn_at = turn.finished_at;
  if (!overBudget) c.spent_usd_month = addDecimal([c.spent_usd_month, turn.cost_usd], 4);
  turns = [turn, ...turns];
  touch(c);
  emitMockStreamEvent({ type: "desk.turn.completed", subject_type: "desk_case" as never, subject_id: c.id, payload: { desk: c.desk } });
  return structuredClone(turn);
}

/* ------------------------------------------------------------------ turns */

export function listTurns(f: { case_id?: string; desk?: DeskKey }, cursor?: string | null, limit?: number | null): DeskTurnPage {
  let rows = turns;
  if (f.case_id) rows = rows.filter((t) => t.case_id === f.case_id);
  if (f.desk) rows = rows.filter((t) => t.desk === f.desk);
  rows = [...rows].sort((a, b) => b.started_at.localeCompare(a.started_at));
  return mockPage(rows, { cursor, limit: limit ?? 50 });
}

/* ------------------------------------------------------------------ next steps (AI-10) */

export function nextSteps(subjectType: string, subjectId: string, desk?: DeskKey | null): NextSteps {
  sync();
  const own = cases.filter((c) => c.subject_type === subjectType && c.subject_id === subjectId && (!desk || c.desk === desk));
  return {
    subject_type: subjectType,
    subject_id: subjectId,
    items: own.flatMap((c) => c.open_items.map((i) => ({ ...structuredClone(i), desk: c.desk }))),
    ai_planning: own.some((c) => c.status === "active" && modes[c.desk] !== "off"),
    generated_at: new Date().toISOString(),
  };
}

/* ------------------------------------------------------------------ approvals move plans */

function applyApproval(a: Approval): boolean {
  if (a.status === "pending") return false;
  let changed = false;
  for (const c of cases) {
    const it: OpenItem | undefined = c.open_items.find((i) => i.approval_id === a.id);
    if (!it) continue;
    if (a.status === "approved" || a.status === "edited_and_approved") {
      if (it.state === "done") continue;
      it.state = "done";
      it.done_at = a.decided_at ?? new Date().toISOString();
      it.decided_by_name = personName(a.decided_by);
      it.proposed_by_desk = true;
      it.next_action = ACTION_SPECS[a.action_type].sendsMessage ? { kind: "wait", label: "Waits for the reply" } : null;
    } else {
      it.state = "open";
      it.approval_id = null;
      it.done_at = null;
      it.next_action = { kind: "ask_person", label: a.status === "cancelled" ? "Undone: the desk will re-plan" : a.status === "expired" ? "Expired: the desk will re-plan" : "Rejected: the desk will re-plan" };
    }
    touch(c);
    changed = true;
  }
  return changed;
}

/** Bring plans in line with approvals decided while this module wasn't loaded (reads call it; cheap). */
function sync(): void {
  const byId = new Map(allApprovals().map((a) => [a.id, a]));
  for (const c of cases) for (const it of c.open_items) {
    const a = it.approval_id ? byId.get(it.approval_id) : undefined;
    if (a) applyApproval(a);
  }
}

onApprovalChanged((a, change) => {
  if (change !== "created") applyApproval(a);
});

