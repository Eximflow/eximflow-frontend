/**
 * Screening rules the screens need (SCR-01, PTY-03 Screenings tab, and the hold banners elsewhere), mirroring
 * ADRs 0234 §5 and 0235:
 * - a match holds the party's order confirmation, document and invoice finalisation (409 `screening_unresolved`)
 *   while it is `pending`, or `confirmed` without an authorisation;
 * - `cleared` (not the listed party) and `confirmed` (it is) need `screening:decide` (owners, finance);
 *   `authorised` (it is, but this trade is permitted) needs `screening:authorise` (owners) and the licence or
 *   legal basis as `authorisation_reference`; every decision needs a reason a reviewer can read later (≥ 10);
 * - only matches of the party's latest screening can be decided, and a decision can be changed (409
 *   `match_superseded` for an older run's);
 * - nothing is ever auto-rejected or reported; a confirmed match is the person's call on what to do with the trade.
 */
import type { Tone } from "@/lib/api/core/types";
import type { MatchDecide, MatchDecision, MatchStatus, MatchType, Screening, ScreeningList, ScreeningListCode, ScreeningMatch, ScreeningStatus } from "../types";

/** DECISION_REASON_MIN in app/core/screening_constants.py. */
export const DECISION_REASON_MIN = 10;
/** MatchDecisionRequest.authorisation_reference maxLength. */
export const AUTHORISATION_REFERENCE_MAX = 200;

export const LIST_CODES: readonly ScreeningListCode[] = ["us_csl", "uk_sl", "un_sc", "eu_fsf", "ca_sema", "au_dfat", "ch_seco"];
export const MATCH_STATUSES: readonly MatchStatus[] = ["pending", "cleared", "confirmed", "authorised", "superseded"];
export const MATCH_DECISIONS: readonly MatchDecision[] = ["cleared", "confirmed", "authorised"];

export type DecideIssueCode = "decision_required" | "reason_too_short" | "already_decided" | "authorisation_reference_required";

/**
 * Which decisions a match takes: any match of the latest run that isn't superseded can be decided, and decided
 * again (the backend answers 409 `match_superseded` otherwise; ADR 0235 §4).
 */
export function decisionsFor(m: Pick<ScreeningMatch, "status">): MatchDecision[] {
  return m.status === "superseded" ? [] : ["cleared", "confirmed", "authorised"];
}

export function validateDecision(match: Pick<ScreeningMatch, "status">, input: Partial<MatchDecide>): { field: string; code: DecideIssueCode }[] {
  const out: { field: string; code: DecideIssueCode }[] = [];
  const allowed = decisionsFor(match);
  if (!input.decision || !MATCH_DECISIONS.includes(input.decision)) out.push({ field: "decision", code: "decision_required" });
  else if (!allowed.includes(input.decision)) out.push({ field: "decision", code: "already_decided" });
  if ((input.reason ?? "").trim().length < DECISION_REASON_MIN) out.push({ field: "reason", code: "reason_too_short" });
  if (input.decision === "authorised" && !(input.authorisation_reference ?? "").trim()) out.push({ field: "authorisation_reference", code: "authorisation_reference_required" });
  return out;
}

export const DECIDE_ISSUE_TEXT: Record<DecideIssueCode, string> = {
  decision_required: "Choose whether this is the listed party.",
  reason_too_short: `Say why in at least ${DECISION_REASON_MIN} characters, so a reviewer can follow it later.`,
  already_decided: "Someone already decided this match.",
  authorisation_reference_required: "Enter the licence or legal basis that permits this trade.",
};

/** The permission a decision needs (the backend answers 403 without it). */
export function permissionFor(decision: MatchDecision): "screening:decide" | "screening:authorise" {
  return decision === "authorised" ? "screening:authorise" : "screening:decide";
}

/** A match that keeps the party's records held: undecided, or confirmed without an authorisation. */
export function holds(m: Pick<ScreeningMatch, "status">): boolean {
  return m.status === "pending" || m.status === "confirmed";
}

/** Colour = meaning: an undecided exact/strong hit or a confirmed one blocks, a possible one warns, a cleared or authorised one is fine. */
export function matchTone(m: Pick<ScreeningMatch, "status" | "match_type">): Tone {
  if (m.status === "cleared" || m.status === "authorised") return "ok";
  if (m.status === "superseded") return "neutral";
  if (m.status === "confirmed") return "block";
  return m.match_type === "possible" ? "warn" : "block";
}

export function screeningTone(s: Pick<Screening, "status" | "pending_count" | "confirmed_count">): Tone {
  if (s.status === "clear") return "ok";
  if (s.confirmed_count > 0) return "block";
  return s.pending_count > 0 ? "warn" : "ok";
}

/** "0.94" → 94. */
export function scorePercent(score: string): number {
  const n = Number(score);
  return Number.isFinite(n) ? Math.round(n * 100) : 0;
}

const MATCH_ORDER: Record<MatchType, number> = { exact: 0, strong: 1, possible: 2 };
const STATUS_ORDER: Record<MatchStatus, number> = { pending: 0, confirmed: 1, authorised: 2, cleared: 3, superseded: 4 };

/** Pending first, then confirmed, then the closest hits. */
export function sortMatches<T extends Pick<ScreeningMatch, "status" | "match_type" | "score">>(list: readonly T[]): T[] {
  return [...list].sort((a, b) => STATUS_ORDER[a.status] - STATUS_ORDER[b.status] || MATCH_ORDER[a.match_type] - MATCH_ORDER[b.match_type] || Number(b.score) - Number(a.score));
}

/** A screening's status and counts from its matches (what the server recomputes after each decision). */
export function rollup(matches: readonly Pick<ScreeningMatch, "status">[]): { status: ScreeningStatus; match_count: number; pending_count: number; confirmed_count: number } {
  return {
    status: matches.length ? "potential_match" : "clear",
    match_count: matches.length,
    pending_count: matches.filter((m) => m.status === "pending").length,
    confirmed_count: matches.filter((m) => m.status === "confirmed").length,
  };
}

/** The name the log shows for a run: the API returns the names screened, the legal name first. */
export function screenedName(s: Pick<Screening, "screened_names">): string {
  return s.screened_names[0] ?? "";
}

/**
 * Where a party stands, from its screenings (the newest decides): never screened, clear, held (undecided matches),
 * confirmed (a confirmed match without an authorisation), or outdated (screened against a list version that is no
 * longer current).
 */
export type PartyScreeningState = "never" | "clear" | "held" | "confirmed" | "outdated";

export function partyScreeningState(
  screenings: readonly Pick<Screening, "screened_at" | "pending_count" | "confirmed_count" | "status" | "lists">[],
  currentLists?: readonly Pick<ScreeningList, "list_code" | "current">[],
): PartyScreeningState {
  const last = [...screenings].sort((a, b) => b.screened_at.localeCompare(a.screened_at))[0];
  if (!last) return "never";
  if (last.pending_count > 0) return "held";
  if (last.confirmed_count > 0) return "confirmed";
  if (coverageIncomplete(last, currentLists) || (currentLists && isOutdated(last, currentLists))) return "outdated";
  return "clear";
}

/** Compare actual versions with enabled coverage, including historical runs from older servers. */
export function missingLists(
  run: Pick<Screening, "lists" | "missing_list_codes">,
  current?: readonly (Pick<ScreeningList, "list_code" | "current"> & { enabled?: boolean })[],
): ScreeningListCode[] {
  const used = new Set(run.lists.map((l) => l.list_code));
  const missing = new Set(run.missing_list_codes ?? []);
  for (const list of current ?? []) {
    if (list.enabled && (!list.current || !used.has(list.list_code))) missing.add(list.list_code);
  }
  return [...missing];
}

/** Older API responses need list metadata before we can assert full coverage. */
export function coverageIncomplete(
  run: Pick<Screening, "lists" | "missing_list_codes">,
  current?: Parameters<typeof missingLists>[1],
): boolean {
  if (!run.lists.length || (!run.missing_list_codes && !current?.length)) return true;
  return missingLists(run, current).length > 0;
}

/** A potential match still needs review even when other sources are missing. */
export function screeningResult(run: Pick<Screening, "status" | "lists" | "missing_list_codes">, current?: Parameters<typeof missingLists>[1]) {
  return run.status === "clear" && coverageIncomplete(run, current) ? "partial" : run.status;
}

/** The run used a list version that is no longer the current one (a re-screen is queued after list updates). */
export function isOutdated(s: Pick<Screening, "lists">, current: readonly Pick<ScreeningList, "list_code" | "current">[]): boolean {
  return s.lists.some((l) => {
    const cur = current.find((c) => c.list_code === l.list_code)?.current?.id;
    return !!cur && cur !== l.version_id;
  });
}

/** Parties whose records are held now (an undecided match, or a confirmed one without an authorisation). */
export function heldPartyIds(screenings: readonly Pick<Screening, "party_id" | "pending_count" | "confirmed_count">[]): Set<string> {
  return new Set(screenings.filter((s) => s.pending_count > 0 || s.confirmed_count > 0).map((s) => s.party_id));
}

/** Header counts for SCR-01. */
export function screeningSummary(screenings: readonly Pick<Screening, "status" | "pending_count" | "confirmed_count" | "party_id">[]) {
  return {
    total: screenings.length,
    clear: screenings.filter((s) => s.status === "clear").length,
    potential: screenings.filter((s) => s.status === "potential_match").length,
    pending_matches: screenings.reduce((n, s) => n + s.pending_count, 0),
    confirmed_matches: screenings.reduce((n, s) => n + s.confirmed_count, 0),
    held_parties: heldPartyIds(screenings).size,
  };
}

/** Whether the person can decide matches (owner, finance: `screening:decide`). */
export function canDecide(permissions: readonly string[]): boolean {
  return permissions.includes("screening:decide");
}

/** Whether the person can authorise a confirmed match (owners: `screening:authorise`). */
export function canAuthorise(permissions: readonly string[]): boolean {
  return permissions.includes("screening:authorise");
}

/** Where a screening's context record opens (`context_type` is sales_order, document or invoice). */
export function contextHref(s: Pick<Screening, "context_type" | "context_id">): string | null {
  if (!s.context_type || !s.context_id) return null;
  const id = encodeURIComponent(s.context_id);
  if (s.context_type === "sales_order") return `/sales/orders/${id}`;
  if (s.context_type === "document") return `/documents/${id}`;
  if (s.context_type === "invoice") return `/payments/invoices/${id}`;
  if (s.context_type === "shipment") return `/shipments/${id}`;
  return null;
}

/** The refusal a held record shows (other modules render it from 409 `screening_unresolved`). */
export const SCREENING_HOLD_CODE = "screening_unresolved";
