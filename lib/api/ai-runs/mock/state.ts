/**
 * AI runs in mock mode. A run's outcome follows its approval live (approve → approved, undo → undone), so the
 * runs list, run detail and every record's activity feed agree with the Approvals queue.
 */
import { mockNotFound, mockPage } from "@/lib/api/core/mock";
import { allApprovals } from "@/lib/api/approvals/mock/state";
import type { Approval } from "@/lib/api/approvals/types";
import { mockActor } from "@/lib/api/autonomy/mock/actor";
import { activityPage } from "../activity";
import type { ActivityPage, AiRun, AiRunDetail, AiRunPage, RunFilters, RunOutcome } from "../types";
import { runFixtures } from "./fixtures";

let runs: AiRunDetail[] = runFixtures();

export function resetAiRunsMock(): void {
  runs = runFixtures();
}

export function outcomeFromApproval(a: Pick<Approval, "status">): RunOutcome {
  switch (a.status) {
    case "pending":
      return "waiting";
    case "approved":
      return "approved";
    case "edited_and_approved":
      return "edited";
    case "rejected":
      return "rejected";
    case "cancelled":
      return "undone";
    case "expired":
      return "expired";
  }
}

function live(): AiRunDetail[] {
  const byId = new Map(allApprovals().map((a) => [a.id, a]));
  return runs.map((r) => {
    const a = r.approval_id ? byId.get(r.approval_id) : undefined;
    return a ? { ...r, outcome: outcomeFromApproval(a) } : r;
  });
}

function summaryOf(r: AiRunDetail): AiRun {
  const run: Partial<AiRunDetail> = { ...r };
  delete run.calls;
  delete run.links;
  return run as AiRun;
}

/** The API hides costs from roles that cannot see them (`cost_usd: null`): `can_see_costs` is finance:read or trade:write. */
function costVisible(): boolean {
  const { permissions } = mockActor();
  return permissions.includes("finance:read") || permissions.includes("trade:write");
}

function redact<T extends { cost_usd: string | null }>(r: T): T {
  return costVisible() ? r : { ...r, cost_usd: null };
}

export function listRuns(f: RunFilters = {}, cursor?: string | null, limit?: number | null): AiRunPage {
  let rows = live();
  if (f.desk) rows = rows.filter((r) => r.desk === f.desk);
  if (f.job) rows = rows.filter((r) => r.job === f.job);
  if (f.outcome) rows = rows.filter((r) => r.outcome === f.outcome);
  if (f.status) rows = rows.filter((r) => r.status === f.status);
  if (f.mode) rows = rows.filter((r) => r.mode === f.mode);
  if (f.subject_type) rows = rows.filter((r) => r.subject?.type === f.subject_type);
  if (f.subject_id) rows = rows.filter((r) => r.subject?.id === f.subject_id || r.subject?.ref === f.subject_id); // record routes may use the reference (EXP-0418)
  rows = [...rows].sort((a, b) => b.created_at.localeCompare(a.created_at) || b.id.localeCompare(a.id));
  return mockPage(rows.map((r) => redact(summaryOf(r))), { cursor, limit: limit ?? 50 });
}

export function getRun(id: string): AiRunDetail {
  const run = live().find((r) => r.id === id) ?? mockNotFound("AI run");
  return structuredClone(redact({ ...run, calls: run.calls.map(redact) }));
}

/** A record's AI activity: the runs about it, as feed lines. */
export function activityFor(subjectType: string, subjectId: string, cursor?: string | null, limit?: number | null): ActivityPage {
  return activityPage(listRuns({ subject_type: subjectType, subject_id: subjectId }, cursor, limit));
}
