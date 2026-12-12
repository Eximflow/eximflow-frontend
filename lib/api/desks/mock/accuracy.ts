/**
 * Desk planner accuracy for mock mode. The backend measures 7 shadow-mode jobs and nothing for desk planners, so the
 * desk page's accuracy card runs on this synthetic set (moved here from the autonomy mock when AI-12 adopted the
 * backend's shape).
 */
import { DAY, dayFromNow, fromNow } from "@/lib/api/core/mock";
import { AUTOMATION_KEYS, DESK_KEYS, type AutomationKey } from "@/lib/api/autonomy/catalogue";
import { AUTOMATION_NAMES, DESK_NAMES } from "@/lib/api/autonomy/labels";
import { wilson } from "@/lib/api/autonomy/logic/stats";
import type { MeasuredRate } from "@/lib/api/autonomy/types";
import type { DeskAccuracyMetric, DeskAccuracyOverview, DeskJobKey, DeskVerdict, JobAccuracy } from "../types";

function rate(successes: number, n: number): MeasuredRate {
  const w = wilson(successes, n);
  return { value: w.rate, n: w.n, lower: w.lower, upper: w.upper };
}

function trend(base: number, days = 14): JobAccuracy["trend"] {
  return Array.from({ length: days }, (_, i) => {
    const wobble = ((i * 37) % 7) / 200 - 0.015;
    const v = Math.max(0, Math.min(1, base + wobble + i * 0.001));
    return { day: dayFromNow(i - days + 1), value: v.toFixed(4), n: 6 + ((i * 5) % 9) };
  });
}

interface JobSeed {
  mode: JobAccuracy["mode"];
  metrics: Partial<Record<DeskAccuracyMetric, [number, number]>>;
  verdicts?: Partial<Record<DeskVerdict, number>>;
  critical?: number;
  lastCriticalDays?: number;
  shadowDays?: number;
}

const JOB_SEEDS: Record<DeskJobKey, JobSeed> = {
  smart_inbox: { mode: "on", metrics: { approve_as_is: [71, 93], coverage: [612, 680] }, critical: 2, lastCriticalDays: 22 },
  document_reading: { mode: "on", metrics: { field_accuracy: [4_812, 4_931], approve_as_is: [302, 325] } },
  document_check: { mode: "on", metrics: { precision_blocking: [118, 124], approve_as_is: [66, 81] } },
  document_drafting: { mode: "on", metrics: { approve_as_is: [63, 78] }, critical: 1, lastCriticalDays: 3 },
  follow_ups: { mode: "on", metrics: { approve_as_is: [334, 357], shadow_match: [188, 196] }, verdicts: { match: 188, partial: 4, miss: 3, false_positive: 1, no_human_action: 9 } },
  freight_quotes: { mode: "on", metrics: { approve_as_is: [22, 27], field_accuracy: [402, 415] } },
  live_tracking: { mode: "on", metrics: { approve_as_is: [102, 118], shadow_match: [91, 96] }, verdicts: { match: 91, partial: 2, miss: 2, false_positive: 1 } },
  collections: { mode: "on", metrics: { approve_as_is: [49, 59] }, critical: 1, lastCriticalDays: 1 },
  purser: { mode: "on", metrics: { approve_as_is: [38, 52] } },
  documentation_desk: { mode: "on", metrics: { shadow_match: [143, 162] }, verdicts: { match: 143, partial: 9, miss: 6, false_positive: 4, no_human_action: 11 }, shadowDays: 24 },
  logistics_desk: { mode: "on", metrics: { shadow_match: [211, 228] }, verdicts: { match: 211, partial: 7, miss: 6, false_positive: 4, no_human_action: 15 }, shadowDays: 31 },
  collections_desk: { mode: "on", metrics: { shadow_match: [57, 70] }, verdicts: { match: 57, partial: 5, miss: 5, false_positive: 3 }, critical: 1, lastCriticalDays: 6, shadowDays: 12 },
  sales_desk: { mode: "shadow", metrics: { shadow_match: [38, 45] }, verdicts: { match: 38, partial: 3, miss: 2, no_human_action: 2 }, shadowDays: 9 },
};

function jobLabel(job: DeskJobKey): string {
  return job.endsWith("_desk") ? DESK_NAMES[job.slice(0, -5) as keyof typeof DESK_NAMES] : AUTOMATION_NAMES[job as AutomationKey];
}

let cache: JobAccuracy[] | null = null;

function build(): JobAccuracy[] {
  const jobs: DeskJobKey[] = [...AUTOMATION_KEYS, ...DESK_KEYS.map((d) => `${d}_desk` as const)];
  return jobs.map((job) => {
    const seed = JOB_SEEDS[job];
    const metrics = Object.fromEntries(Object.entries(seed.metrics).map(([k, [s, n]]) => [k, rate(s, n)])) as JobAccuracy["metrics"];
    const headline = metrics.shadow_match ?? metrics.approve_as_is ?? metrics.field_accuracy ?? metrics.precision_blocking;
    return {
      job,
      job_label: jobLabel(job),
      mode: seed.mode,
      metrics,
      verdicts: seed.verdicts ?? {},
      critical_errors: seed.critical ?? 0,
      last_critical_at: seed.lastCriticalDays ? fromNow(-seed.lastCriticalDays * DAY) : null,
      shadow_started_at: seed.shadowDays ? fromNow(-seed.shadowDays * DAY) : null,
      shadow_ends_at: seed.shadowDays ? fromNow((60 - seed.shadowDays) * DAY) : null,
      trend: headline?.value ? trend(Number(headline.value)) : [],
    };
  });
}

export function deskAccuracyOverview(): DeskAccuracyOverview {
  cache ??= build();
  return { window_days: 30, as_of: new Date().toISOString(), jobs: cache };
}
