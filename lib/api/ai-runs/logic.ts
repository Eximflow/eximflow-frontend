/**
 * Runs and activity logic (plan §6.6): view models for `AiActivityItem` (components/ai), the run timeline
 * (waterfall offsets), totals in exact decimals, outcome tones and filter options. Pure.
 */
import { DESK_JOBS, DESK_KEYS, type DeskKey } from "@/lib/api/autonomy/catalogue";
import { addDecimal } from "@/lib/api/autonomy/logic/decimal";
import type { ActivityEntry, AiRun, AiRunDetail, LlmCall, RunJob, RunOutcome } from "./types";

export const RUN_OUTCOMES: readonly RunOutcome[] = ["waiting", "approved", "edited", "rejected", "undone", "expired", "wrote_data", "no_action", "needs_review", "failed", "shadow"];

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Whether a route param can be a run or record id (the API takes UUIDs only). */
export const isUuid = (s: string) => UUID.test(s);

export function outcomeTone(o: RunOutcome): "ok" | "warn" | "block" | "neutral" | "ai" {
  switch (o) {
    case "approved":
    case "wrote_data":
      return "ok";
    case "waiting":
    case "needs_review":
    case "edited":
      return "warn";
    case "failed":
      return "block";
    case "shadow":
      return "ai";
    default:
      return "neutral";
  }
}

/** Props for `<AiActivityItem>` (components/ai), minus the React text node: `text` stays a string. */
export interface ActivityItemModel {
  id: string;
  kind: ActivityEntry["kind"];
  source: string;
  text: string;
  at: string;
  outcome?: NonNullable<ActivityEntry["outcome"]>;
  href?: string;
}

export function toActivityItem(e: ActivityEntry): ActivityItemModel {
  return {
    id: e.id,
    kind: e.kind,
    source: e.source,
    text: e.text,
    at: e.at,
    outcome: e.outcome ?? undefined,
    href: e.approval_id && e.outcome === "pending" ? `/approvals?id=${e.approval_id}` : e.run_id ? `/ai/activity/${e.run_id}` : undefined,
  };
}

export interface TimelineBar {
  call: LlmCall;
  /** Offset from the run's start and width, as fractions of the whole run (0..1). */
  start: number;
  width: number;
  durationMs: number;
}

/** The run's provider calls as a waterfall. A call's row is written when it ends, so it started `latency_ms` earlier. */
export function timeline(run: Pick<AiRunDetail, "created_at" | "finished_at" | "latency_ms" | "calls">): TimelineBar[] {
  const t0 = Date.parse(run.created_at);
  const ends = run.calls.map((c) => Date.parse(c.created_at) - t0);
  const total = Math.max(1, run.latency_ms, run.finished_at ? Date.parse(run.finished_at) - t0 : 0, ...ends);
  return run.calls.map((call) => ({
    call,
    start: Math.min(1, Math.max(0, (Date.parse(call.created_at) - call.latency_ms - t0) / total)),
    width: Math.max(0.01, call.latency_ms / total),
    durationMs: call.latency_ms,
  }));
}

export interface RunTotals {
  count: number;
  /** Null when the role cannot see costs. */
  costUsd: string | null;
  inputTokens: number;
  outputTokens: number;
  byOutcome: Partial<Record<RunOutcome, number>>;
  /** Share of input tokens served from the prompt cache, 0..1. */
  cacheShare: number;
}

export function runTotals(runs: readonly AiRun[]): RunTotals {
  const byOutcome: Partial<Record<RunOutcome, number>> = {};
  for (const r of runs) byOutcome[r.outcome] = (byOutcome[r.outcome] ?? 0) + 1;
  const input = runs.reduce((n, r) => n + r.input_tokens, 0);
  const cached = runs.reduce((n, r) => n + r.cached_input_tokens, 0);
  return {
    count: runs.length,
    costUsd: !runs.length || runs.every((r) => r.cost_usd === null) ? null : addDecimal(runs.flatMap((r) => (r.cost_usd === null ? [] : [r.cost_usd])), 6),
    inputTokens: input,
    outputTokens: runs.reduce((n, r) => n + r.output_tokens, 0),
    byOutcome,
    cacheShare: input ? cached / input : 0,
  };
}

/** Jobs to offer in the runs filter, optionally narrowed to one desk's jobs and planner. */
export function jobOptions(desk?: DeskKey | null): RunJob[] {
  if (desk) return [`${desk}_desk`, ...DESK_JOBS[desk]];
  return [...DESK_KEYS.map((d) => `${d}_desk` as const), ...new Set(DESK_KEYS.flatMap((d) => DESK_JOBS[d])), "purser"] as RunJob[];
}

/** Runs that need someone: waiting approvals, needs review, failed. */
export function needsAttention(r: Pick<AiRun, "outcome" | "status">): boolean {
  return r.outcome === "waiting" || r.outcome === "needs_review" || r.status === "failed" || r.status === "deferred";
}
