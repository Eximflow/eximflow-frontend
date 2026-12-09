/** DOC-15 Legalisation: the rules the screen and the mock share (pure, no I/O). */
import type { Money, JobStatus, LegalisationJob, LegalisationStepIn, LegalisationStepRow, StepStatus } from "./types";
import { getLocaleContext } from "@/lib/locale-context";
import { money, sum } from "@/lib/api/lc/decimal";
import { todayIn } from "@/lib/api/payments/dates";
import { LEGALISATION_ERROR_CODES, type LegalisationErrorCode } from "./types";

export const JOB_STATUS_TONE: Record<JobStatus, "neutral" | "info" | "ok" | "block"> = { pending: "neutral", in_progress: "info", done: "ok", blocked: "block" };
export const STEP_STATUS_TONE: Record<StepStatus, "neutral" | "info" | "ok" | "block"> = { pending: "neutral", submitted: "info", done: "ok", rejected: "block" };

/** Steps can be added, removed and reordered only while none has started. */
export function canEditSteps(job: Pick<LegalisationJob, "steps" | "archived_at">): boolean {
  return !job.archived_at && job.steps.every((s) => s.status === "pending");
}

/** The one step that can be acted on: the first that isn't done. Null when the chain is complete or archived. */
export function actionableStepId(job: Pick<LegalisationJob, "steps" | "archived_at">): string | null {
  if (job.archived_at) return null;
  const ordered = [...job.steps].sort((a, b) => a.position - b.position);
  return ordered.find((s) => s.status !== "done")?.id ?? null;
}

/** The job's status from its steps: any rejection blocks; all done is done; any progress is in progress. */
export function jobStatusOf(steps: readonly Pick<LegalisationStepRow, "status">[]): JobStatus {
  if (steps.some((s) => s.status === "rejected")) return "blocked";
  if (steps.length > 0 && steps.every((s) => s.status === "done")) return "done";
  if (steps.some((s) => s.status !== "pending")) return "in_progress";
  return "pending";
}

/** The backend's step moves (legalisation_constants.STEP_TRANSITIONS); the same status is a no-op edit. */
export const STEP_TRANSITIONS: Record<StepStatus, readonly StepStatus[]> = {
  pending: ["submitted"],
  submitted: ["done", "rejected", "pending"],
  rejected: ["submitted", "pending"],
  done: ["submitted"],
};

/** What a person can do to the next step: pending submits, submitted is done or rejected, rejected resubmits. */
export function stepActions(status: StepStatus): { submit: boolean; done: boolean; reject: boolean } {
  return { submit: status === "pending" || status === "rejected", done: status === "submitted", reject: status === "submitted" };
}

/** Total of the fees paid so far; null when none, or when currencies differ. */
export function feesTotalOf(steps: readonly Pick<LegalisationStepRow, "fee">[]): Money | null {
  const fees = steps.map((s) => s.fee).filter((f): f is Money => !!f);
  if (fees.length === 0 || new Set(fees.map((f) => f.currency)).size > 1) return null;
  return { amount: money(sum(fees.map((f) => f.amount)), fees[0].currency), currency: fees[0].currency };
}

export type NeededByTone = "neutral" | "warn" | "block";
export interface NeededBy {
  /** Whole days from today to the needed-by date (negative when past). */
  days: number;
  /** `warn` within 3 days (today included) while not done; `block` once past; otherwise neutral. */
  tone: NeededByTone;
}

export const NEEDED_BY_WARN_DAYS = 3;

const dayNumber = (iso: string) => {
  const [y, m, d] = iso.slice(0, 10).split("-").map(Number);
  return Date.UTC(y, m - 1, d) / 86_400_000;
};

/** The countdown to the needed-by date (`today` = "YYYY-MM-DD" in the workspace's day). Null without a date. */
export function neededByInfo(neededBy: string | null | undefined, status: JobStatus, today: string): NeededBy | null {
  if (!neededBy) return null;
  const days = dayNumber(neededBy) - dayNumber(today);
  if (status === "done") return { days, tone: "neutral" };
  return { days, tone: days < 0 ? "block" : days <= NEEDED_BY_WARN_DAYS ? "warn" : "neutral" };
}

/** Today in the workspace's own day (not UTC), "YYYY-MM-DD". */
export function todayIso(now: Date = new Date()): string {
  const ctx = getLocaleContext();
  return todayIn(ctx.workspaceTimeZone ?? ctx.timeZone ?? "UTC", now.getTime());
}

export interface DoneInput {
  done_on: string | null;
  reference: string;
  fee_amount: string;
  fee_currency: string;
}

/** Marking done asks for the date; the reference and fee are optional. A fee needs its amount to be a number. */
export function validateDone(v: DoneInput, today: string): Partial<Record<"done_on" | "fee_amount", "required" | "future" | "number">> {
  const errors: Partial<Record<"done_on" | "fee_amount", "required" | "future" | "number">> = {};
  if (!v.done_on) errors.done_on = "required";
  else if (v.done_on > today) errors.done_on = "future";
  const fee = v.fee_amount.trim();
  if (fee && !/^\d+(\.\d+)?$/.test(fee)) errors.fee_amount = "number";
  return errors;
}

/** Rejecting asks for a reason. */
export function validateReason(reason: string): "required" | null {
  return reason.trim() ? null : "required";
}

/** Move a step in the draft list (a no-op outside the list). */
export function moveStep<T>(list: readonly T[], from: number, to: number): T[] {
  if (from === to || from < 0 || to < 0 || from >= list.length || to >= list.length) return [...list];
  const next = [...list];
  const [item] = next.splice(from, 1);
  next.splice(to, 0, item);
  return next;
}

export function stepsChanged(a: readonly LegalisationStepIn[], b: readonly LegalisationStepIn[]): boolean {
  return JSON.stringify(a.map((s) => [s.kind, s.authority_name ?? null])) !== JSON.stringify(b.map((s) => [s.kind, s.authority_name ?? null]));
}

/** The error code of a failed write when it is one the screen words itself. */
export function legalisationErrorCode(err: unknown): LegalisationErrorCode | null {
  const code = (err as { code?: unknown } | null)?.code;
  return typeof code === "string" && (LEGALISATION_ERROR_CODES as readonly string[]).includes(code) ? (code as LegalisationErrorCode) : null;
}

/** Default chains the mock offers (the server pre-fills from the buyer's rules; none known means `legalisation_steps_required`; demo data only). */
export function defaultStepKinds(country: string | null | undefined): LegalisationStepIn[] {
  if (!country) return [];
  const apostille = ["DE", "FR", "ES", "IT", "NL", "BE", "PL", "PT", "GB", "US", "JP", "BR", "MX", "ZA", "TR", "AU", "NZ", "IE", "SE"];
  const gulf = ["AE", "SA", "KW", "QA", "OM", "BH", "EG", "JO"];
  const c = country.toUpperCase();
  const kinds = apostille.includes(c) ? (["notary", "apostille"] as const) : gulf.includes(c) ? (["chamber_of_commerce", "ministry_of_foreign_affairs", "embassy"] as const) : [];
  return kinds.map((kind) => ({ kind }));
}
