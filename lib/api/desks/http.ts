/**
 * Desks over HTTP, all on the contract: `list_desks`, `list_desk_turns`, `set_ai_feature`, the six case operations
 * (`list_desk_cases`, `get_desk_case`, `list_desk_case_turns`, `pause_desk_case`, `resume_desk_case`, `wake_desk_case`)
 * and the three next-steps reads. The readers below map the backend's names onto the screen's view types.
 * Only desk planner accuracy has no endpoint (MOCK).
 */
import { callOp, callOpWithMeta } from "@/lib/api/core/ops";
import type { components } from "@/lib/api/schema";
import { deskFeatureKey } from "@/lib/api/autonomy/catalogue";
import type { DesksApi } from "./api";
import type { ActionType, AutomationKey } from "@/lib/api/autonomy/catalogue";
import type { CaseLink, DeskAccuracyOverview, DeskCase, DeskRead, DeskTurn, DeskTurnPage, NextSteps, OpenItem, TurnResult, TurnSelection } from "./types";

type S = components["schemas"];


export function toOpenItem(i: S["DeskPlanItemRead"]): OpenItem {
  return {
    id: i.key,
    code: i.key,
    title: i.title,
    state: i.state,
    due_at: i.deadline,
    depends_on: i.depends_on ?? [],
    approval_id: i.approval_id,
    task_id: i.task_id,
    scheduled_for: i.scheduled_for,
    done_at: i.done_at,
    next_action: i.next_action ? { kind: i.next_action.kind, label: i.next_action.label } : null,
    proposed_by_desk: i.proposed_by_desk,
    decided_by_name: i.decided_by_name,
    waiting_on: i.waiting_on ?? null, // #367
  };
}

/** `GET /desks` row to the screen's `DeskRead`. */
export function toDeskRead(r: S["DeskSummaryRead"]): DeskRead {
  return {
    key: r.key,
    name: r.name,
    feature_key: r.feature_key as DeskRead["feature_key"],
    available: r.available,
    mode: r.mode,
    mode_label: r.mode_label,
    open_cases: r.open_cases,
    paused_cases: r.paused_cases,
    waiting_for_you: r.waiting_for_you,
    scheduled: r.scheduled,
    in_progress: r.in_progress,
    done_7d: r.done_7d,
    cases_over_budget: r.cases_over_budget,
    spent_usd_month: r.spent_usd_month,
    last_turn_at: r.last_turn_at,
    accuracy: r.accuracy ?? null,
    jobs: (r.jobs ?? []) as AutomationKey[],
    action_types: (r.action_types ?? []) as ActionType[],
  };
}

/** A record's next step. Ids carry the desk (`documentation:bl_draft`): two desks may use the same key. */
export function toNextStepItem(i: S["NextStepItemRead"]): NextSteps["items"][number] {
  return {
    id: `${i.desk}:${i.key}`,
    code: i.key,
    title: i.title,
    state: i.state,
    due_at: i.deadline,
    depends_on: (i.depends_on ?? []).map((k) => `${i.desk}:${k}`),
    approval_id: i.approval_id,
    task_id: i.task_id,
    scheduled_for: i.scheduled_for,
    done_at: i.done_at,
    next_action: i.next_action ? { kind: i.next_action.kind, label: i.next_action.label } : null,
    proposed_by_desk: i.proposed_by_desk,
    decided_by_name: i.decided_by_name,
    waiting_on: i.waiting_on ?? null, // #367
    desk: i.desk,
  };
}

export function toNextSteps(r: S["NextStepsRead"]): NextSteps {
  return { subject_type: r.subject_type, subject_id: r.subject_id, ai_planning: r.ai_planning, generated_at: r.generated_at, items: (r.items ?? []).map(toNextStepItem) };
}

/** Open steps first, then the finished ones (the plan meter counts both). */
export function toDeskCase(r: S["DeskCaseRead"]): DeskCase {
  const link = (l: S["DeskCaseLinkRead"]): CaseLink => ({ subject_type: l.subject_type, subject_id: l.subject_id, ref: l.ref, label: l.label, role: l.role });
  return {
    id: r.id,
    desk: r.desk,
    subject_type: r.subject_type,
    subject_id: r.subject_id,
    subject_ref: r.subject_ref ?? r.subject_label ?? "",
    subject_label: r.subject_label ?? "",
    status: r.status,
    open_items: [...(r.open_items ?? []), ...(r.done_items ?? [])].map(toOpenItem),
    links: (r.links ?? []).map(link),
    next_wake_at: r.next_wake_at,
    budget_usd_month: r.budget_usd_month,
    spent_usd_month: r.spent_usd_month,
    turns_today: r.turns_today,
    turns_per_day: r.turns_per_day,
    last_turn_at: r.last_turn_at,
    paused_at: r.paused_at,
    paused_by_name: r.paused_by_name,
    created_at: r.created_at,
    updated_at: r.updated_at,
    version: r.version,
  };
}

/** The screen's result words, from what the backend says happened to the candidate. */
export function resultOf(s: S["TurnSelectionRead"]): TurnResult {
  if (s.kind === "ask_person" && s.task_id) return "asked";
  switch (s.outcome) {
    case "proposed":
      return "proposed";
    case "enqueued":
      return "started";
    case "done":
    case "unchanged":
      return "submitted";
    case "refused":
    case "failed":
    case "rolled_back":
      return "refused";
    default:
      return "waited";
  }
}

export function toDeskTurn(r: S["DeskTurnRead"]): DeskTurn {
  const kind = r.trigger === "timer" ? "timer" : r.trigger === "person" ? "person" : "event";
  const selections: TurnSelection[] = (r.selections ?? []).map((s) => ({
    candidate_id: s.candidate_id,
    kind: s.kind,
    label: s.label,
    reason_code: s.reason_code,
    defer_until: s.defer_until,
    result: resultOf(s),
    approval_id: s.approval_id,
  }));
  return {
    id: r.id,
    case_id: r.case_id,
    desk: r.desk,
    // The turn carries no record reference; the desk page fills it from the desk's cases.
    subject_ref: "",
    trigger: { kind, label: r.trigger_label },
    status: r.status,
    // Shadow mode isn't in the runtime yet: every turn is live.
    mode: "on",
    started_at: r.started_at,
    finished_at: r.finished_at,
    items_count: r.items_count,
    selections,
    note: r.selection?.note ?? null,
    used_model: r.used_model,
    ai_run_id: r.ai_run_id,
    cost_usd: r.cost_usd,
  };
}

export const httpDesksApi: DesksApi = {
  // MOCK: desk planner accuracy has no endpoint; /ai/accuracy measures 7 other jobs. Nothing to show over http yet.
  accuracy: async (): Promise<DeskAccuracyOverview> => ({ window_days: 30, as_of: new Date().toISOString(), jobs: [] }),
  desks: async (opts = {}) => ((await callOp("list_desks", { signal: opts.signal })) ?? []).map(toDeskRead),
  // `set_ai_feature` answers every feature, not a desk row; the hook re-fetches the desks.
  setMode: async (desk, mode) => {
    await callOp("set_ai_feature", { path: { key: deskFeatureKey(desk) }, body: { mode } });
  },
  cases: async (f = {}, opts = {}) => {
    const page = await callOp("list_desk_cases", {
      query: { desk: f.desk, status: f.status, subject_type: f.subject_type as S["SubjectType"] | null | undefined, subject_id: f.subject_id, cursor: opts.cursor, limit: opts.limit },
      signal: opts.signal,
    });
    return { items: (page.items ?? []).map((c) => toDeskCase(c)), next_cursor: page.next_cursor ?? null };
  },
  getCase: async (id, opts = {}) => toDeskCase(await callOp("get_desk_case", { path: { case_id: id }, signal: opts.signal })),
  caseTurns: async (id, opts = {}): Promise<DeskTurnPage> => {
    const page = await callOp("list_desk_case_turns", { path: { case_id: id }, query: { cursor: opts.cursor, limit: opts.limit }, signal: opts.signal });
    return { items: (page.items ?? []).map(toDeskTurn), next_cursor: page.next_cursor ?? null };
  },
  deskTurns: async (desk, opts = {}): Promise<DeskTurnPage> => {
    const page = await callOp("list_desk_turns", { path: { desk }, query: { cursor: opts.cursor, limit: opts.limit }, signal: opts.signal });
    return { items: (page.items ?? []).map(toDeskTurn), next_cursor: page.next_cursor ?? null };
  },
  pause: async (id, opts = {}) => toDeskCase(await callOp("pause_desk_case", { path: { case_id: id }, body: {}, ifMatch: opts.ifMatch, idempotencyKey: opts.idempotencyKey })),
  resume: async (id, opts = {}) => toDeskCase(await callOp("resume_desk_case", { path: { case_id: id }, ifMatch: opts.ifMatch, idempotencyKey: opts.idempotencyKey })),
  wake: async (id) => {
    // 202: the backend queues the turn and answers when it will run, not with the turn itself.
    const { data } = await callOpWithMeta("wake_desk_case", { path: { case_id: id } });
    const at = data?.wake_at ?? new Date().toISOString();
    return {
      id: "",
      case_id: data?.case_id ?? id,
      desk: "documentation",
      subject_ref: "",
      trigger: { kind: "person", label: "" },
      status: "deferred",
      mode: "on",
      started_at: at,
      finished_at: null,
      items_count: 0,
      selections: [],
      note: null,
      used_model: false,
      ai_run_id: null,
      cost_usd: "0",
    };
  },
  nextSteps: async (type, id, desk, opts = {}) => {
    const query = { desk: desk ?? undefined };
    const signal = opts.signal;
    if (type === "shipment") return toNextSteps(await callOp("get_shipment_next_steps", { path: { shipment_id: id }, query, signal }));
    if (type === "invoice") return toNextSteps(await callOp("get_invoice_next_steps", { path: { invoice_id: id }, query, signal }));
    return toNextSteps(await callOp("get_requirement_next_steps", { path: { requirement_id: id }, query, signal }));
  },
};
