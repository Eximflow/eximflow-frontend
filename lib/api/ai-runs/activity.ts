/**
 * A record's AI activity feed. `list_ai_activity` returns run summaries, so each feed line is derived from one run:
 * what it did (kind), what came of it (outcome) and where it leads (run, approval).
 */
import type { ActivityEntry, ActivityPage, AiRun, AiRunPage, RunOutcome } from "./types";

const ACTIVITY_OUTCOME: Partial<Record<RunOutcome, ActivityEntry["outcome"]>> = {
  waiting: "pending",
  approved: "approved",
  edited: "edited",
  rejected: "rejected",
  undone: "undone",
};

export function activityFromRun(r: AiRun): ActivityEntry {
  const kind: ActivityEntry["kind"] = r.approval_id ? "proposed" : r.job.endsWith("_desk") ? "decided" : r.job === "document_check" ? "checked" : "read";
  return {
    id: `act-${r.id}`,
    at: r.created_at,
    kind,
    source: r.job_label,
    desk: r.desk,
    job: r.job,
    text: r.summary,
    outcome: ACTIVITY_OUTCOME[r.outcome] ?? null,
    run_id: r.id,
    approval_id: r.approval_id,
  };
}

export function activityPage(page: AiRunPage): ActivityPage {
  return { items: page.items.map(activityFromRun), next_cursor: page.next_cursor };
}
