/** SET-03 e-invoicing scope per legal entity: which schemes of the entity's country it is in scope of, and since when. */
import type { Schema } from "@/lib/api/core/typed";

export type EInvoiceScope = Schema<"EInvoiceScopeRead">;
export type EInvoicePhase = Schema<"EInvoicePhaseRead">;
export type EInvoiceScopeWrite = Schema<"EInvoiceScopeWrite">;

/** The three answers: yes, no, or nobody has said yet (`in_scope: null`). */
export type ScopeState = "in" | "out" | "unanswered";

export function scopeState(s: Pick<EInvoiceScope, "in_scope">): ScopeState {
  return s.in_scope === true ? "in" : s.in_scope === false ? "out" : "unanswered";
}

/** Unanswered is the only state that needs attention (finalise checks can't decide without an answer). */
export function scopeTone(state: ScopeState): "ok" | "neutral" | "warn" {
  return state === "in" ? "ok" : state === "out" ? "neutral" : "warn";
}

/** What the form sends. "Not answered" can't be saved: the API only takes yes or no. */
export function scopeBody(state: Exclude<ScopeState, "unanswered">, since: string | null, basis: string): EInvoiceScopeWrite {
  const text = basis.trim();
  return { in_scope: state === "in", since: state === "in" && since ? since : null, basis: text || null };
}

/** Phases in start order (the API already sends them so; this keeps the screen right if it doesn't). */
export function sortedPhases(phases: readonly EInvoicePhase[]): EInvoicePhase[] {
  return [...phases].sort((a, b) => a.starts.localeCompare(b.starts));
}

/** A phase is "live" on a calendar day (YYYY-MM-DD) once its start has passed. */
export function phaseStarted(phase: Pick<EInvoicePhase, "starts">, today: string): boolean {
  return phase.starts <= today;
}
