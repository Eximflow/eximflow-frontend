/** Export controls: pure rules (classification review, code hint, licence balances). No I/O. */
import * as D from "@/lib/api/payments/decimal";
import type { Schema } from "@/lib/api/core/typed";
import type { Tone } from "@/lib/api/core/types";

export type Classification = Schema<"ExportClassificationRead">;
export type ClassificationMethod = Schema<"ClassificationMethod">;
export type ExportRegime = Schema<"ExportControlRegimeRead">;
export type ExportLicence = Schema<"ExportLicenceRead">;
export type ExportLicenceStatus = Schema<"ExportLicenceStatus">;
export type LicenceKind = Schema<"LicenceKind">;
export type Drawdown = Schema<"DrawdownRead">;
export type EndUserStatement = Schema<"EndUserStatementRead">;

export const METHODS: ClassificationMethod[] = ["self", "supplier", "authority", "advisor"];
export const LICENCE_STATUSES: ExportLicenceStatus[] = ["valid", "not_yet_valid", "expired", "exhausted"];

const DAY_MS = 86_400_000;

export function daysBetween(from: string, to: string): number {
  return Math.round((Date.parse(`${to.slice(0, 10)}T00:00:00Z`) - Date.parse(`${from.slice(0, 10)}T00:00:00Z`)) / DAY_MS);
}

/** A classification is due for review once its review date is within 30 days (or past). */
export const REVIEW_WINDOW_DAYS = 30;

export function reviewState(reviewOn: string | null | undefined, today: string): { due: boolean; overdue: boolean; days: number | null } {
  if (!reviewOn) return { due: false, overdue: false, days: null };
  const days = daysBetween(today, reviewOn);
  return { due: days <= REVIEW_WINDOW_DAYS, overdue: days < 0, days };
}

/** The pattern is only a hint for the person typing: the server decides. A pattern we cannot compile accepts anything. */
export function codeMatchesHint(pattern: string | null | undefined, code: string): boolean {
  if (!pattern || !code.trim()) return true;
  try {
    return new RegExp(pattern.replace(/^\(\?i\)/, ""), pattern.startsWith("(?i)") ? "i" : "").test(code.trim());
  } catch {
    return true;
  }
}

/** What a card shows as the code: the listed code, or the regime's "not listed" code (EAR99), or nothing. */
export function shownCode(c: Pick<Classification, "code" | "display_code" | "not_listed">, regime?: Pick<ExportRegime, "not_listed_code"> | null): string | null {
  return c.display_code ?? (c.not_listed ? (regime?.not_listed_code ?? null) : c.code);
}

export function licenceTone(s: ExportLicenceStatus): Tone {
  return s === "valid" ? "ok" : s === "expired" ? "block" : s === "exhausted" ? "warn" : "info";
}

/** Share of a cap that is still available, 0-100 (null when the licence has no such cap). */
export function balancePct(cap: string | null | undefined, balance: string | null | undefined): number | null {
  if (cap == null || balance == null || !D.isPositive(cap)) return null;
  if (!D.isPositive(balance)) return 0;
  return Math.min(100, Number(D.share(balance, cap, 0)));
}

export function balanceTone(pct: number | null): Tone {
  return pct === null ? "neutral" : pct <= 0 ? "block" : pct <= 15 ? "warn" : "ok";
}

export function liveDrawdowns(l: Pick<ExportLicence, "drawdowns">): Drawdown[] {
  return l.drawdowns.filter((d) => !d.reversed_at);
}
