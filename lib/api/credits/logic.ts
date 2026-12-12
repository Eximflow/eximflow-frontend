/** Display rules for credits. Credits are not money: they are decimal strings shown with at most two places. */
import type { Schema } from "@/lib/api/core/typed";
import { formatDate, formatNumber } from "@/lib/format";

/** Credits shown with at most 2 decimals and none when whole: "1,240", "212.5", "0.5". */
export function formatCredits(value: string | number | null | undefined, locale?: string): string {
  if (value === null || value === undefined || value === "") return "0";
  const n = Math.abs(Number(value));
  const places = Math.abs(n * 10 - Math.round(n * 10)) < 1e-9 ? (Math.abs(n - Math.round(n)) < 1e-9 ? 0 : 1) : 2;
  const text = typeof value === "number" ? value.toFixed(places) : value;
  return formatNumber(text, places, locale);
}

/** A signed change for the ledger: "+1,500", "−3". */
export function formatChange(value: string, locale?: string): string {
  const negative = Number(value) < 0 && Number(formatCredits(value.replace(/^-/, ""), "en")) !== 0;
  const body = formatCredits(negative ? value.replace(/^-/, "") : value, locale);
  return `${negative ? "−" : "+"}${body}`;
}

/** The number the plural rule looks at: rounded to the 2 places shown. */
export function pluralCount(value: string | number | null | undefined): number {
  return Math.round(Math.abs(Number(value ?? 0)) * 100) / 100;
}

const pad = (n: number) => String(n).padStart(2, "0");

/**
 * The day the credits reset: one month after the cycle started, in the workspace time zone.
 * `cycle_started_at` "2027-01-01T00:00:00+05:30" → 1 Feb.
 */
export function resetDate(cycleStartedAt: string | null | undefined, locale?: string): string | null {
  if (!cycleStartedAt) return null;
  const local = formatDate(cycleStartedAt, { year: "numeric", month: "2-digit", day: "2-digit" }, undefined, "en-CA");
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(local);
  if (!m) return null;
  const [y, mo, d] = [Number(m[1]), Number(m[2]), Number(m[3])];
  const ny = mo === 12 ? y + 1 : y;
  const nm = mo === 12 ? 1 : mo + 1;
  const last = new Date(Date.UTC(ny, nm, 0)).getUTCDate();
  const next = new Date(`${ny}-${pad(nm)}-${pad(Math.min(d, last))}T12:00:00Z`);
  return formatDate(next, { day: "numeric", month: "short" }, "UTC", locale);
}

/** Share of this month's use, 0 to 1 (display only). */
export function shareOf(part: string, whole: string): number {
  const w = Number(whole);
  return w > 0 ? Math.min(1, Math.max(0, Number(part) / w)) : 0;
}

export type CreditTone = "ok" | "warn" | "block" | "neutral";
export const STATE_TONE: Record<"ok" | "low" | "exhausted" | "not_metered", CreditTone> = { ok: "ok", low: "warn", exhausted: "block", not_metered: "neutral" };

/**
 * Why AI is paused (#529, BE #1030 `paused_reason`): the message key under `shell:credits.pausedFor.*` for each reason
 * that has its own sentence. `credits_exhausted` maps to the existing `credits.paused`. `on` (AI is not paused), null, a missing field and a value this build does not know
 * return null, so the banner keeps the generic "credits are used up" text.
 */
const PAUSED_REASONS: readonly Schema<"FeatureReason">[] = [
  "allowance_exhausted",
  "credits_cap_reached",
  "ai_off_for_deployment",
  "feature_off_for_deployment",
  "ai_off_for_workspace",
  "feature_off_for_workspace",
  "shadow_for_deployment",
  "shadow_for_workspace",
  "shadow_unsupported",
  "platform_override",
];
export function pausedReasonKey(reason: string | null | undefined): string | null {
  // The plain "credits are used up" case keeps the banner's existing sentence.
  if (reason === "credits_exhausted") return "credits.paused";
  return reason && (PAUSED_REASONS as readonly string[]).includes(reason) ? `credits.pausedFor.${reason}` : null;
}
