/**
 * The risk mock backend: in-memory screenings, matches, policies and declarations seeded from fixtures, enforcing
 * the backend's rules — permissions per role (screening:decide for owner/finance, screening:authorise for owners;
 * finance:write for policies and declarations), 422 validation, 409 state guards and has_dependents, 412/428 versions,
 * idempotent creates, and stream events so open screens refresh.
 *
 * Synchronous on purpose: the adapter adds latency and copies; tests call these directly.
 */
import type { Dependent } from "@/lib/api/core/errors";
import { add as addDec, money, sub as subDec } from "../decimal";
import {
  declarationFigures,
  declarationTransitionRefusal,
  DECLARATION_ISSUE_TEXT,
  DECLARATION_REFUSAL_TEXT,
  isLateDeclaration,
  policyStatus,
  POLICY_ISSUE_TEXT,
  validateDeclaration,
  validatePolicy,
} from "../logic/insurance";
import { scoreNames, scoreString } from "../logic/matcher";
import { DECIDE_ISSUE_TEXT, permissionFor, rollup, sortMatches, validateDecision } from "../logic/screening";
import {
  actingAs,
  archivedRefusal,
  checkVersion,
  createIdempotency,
  emit,
  fail,
  invalid,
  matches as textMatches,
  need,
  newId,
  notFound,
  nowIso,
  pageOf,
  refuse,
  todayIso,
} from "../mock-kit";
import type {
  DeclarationCreate,
  DeclarationFilters,
  DeclarationTransition,
  DeclarationUpdate,
  InsuranceDeclaration,
  InsurancePolicy,
  MatchDecide,
  Page,
  PolicyCreate,
  PolicyFilters,
  PolicyUpdate,
  Screening,
  ScreeningDetail,
  ScreeningFilters,
  ScreeningLists,
  ScreeningMatch,
} from "../types";
import { declarationsSeed, ENTRIES, entryFields, listsSeed, LISTS_NOTICE, policiesSeed, screenedLists, screeningsSeed } from "./fixtures";
import { partyById, shipmentById } from "./world";

/* ---------------- state ---------------- */

function build() {
  const lists = listsSeed();
  const { screenings, matches } = screeningsSeed(lists);
  const policies = policiesSeed();
  return {
    lists,
    screenings,
    matches,
    policies,
    declarations: declarationsSeed(policies),
    idem: createIdempotency(),
    declSeq: 400,
  };
}

let db = build();

/** Other mocks (claims) tell the policy how many open claims use it. */
let openClaimsCounter: (policyId: string) => number = () => 0;
export function registerPolicyClaimsCounter(fn: (policyId: string) => number): void {
  openClaimsCounter = fn;
}

/** Back to the fixtures (tests, "Reset demo"). */
export function resetRiskMock(): void {
  db = build();
}

/* ---------------- screening ---------------- */

export function listScreeningLists(): ScreeningLists {
  need("master:read");
  return { lists: db.lists, notice: LISTS_NOTICE };
}

function filterScreenings(f: ScreeningFilters): Screening[] {
  return db.screenings
    .filter((s) => !f.status || s.status === f.status)
    .filter((s) => !f.party_id || s.party_id === f.party_id)
    .filter((s) => !f.unresolved || s.pending_count > 0 || s.confirmed_count > 0)
    .filter((s) => !f.latest_only || s.is_latest)
    .sort((a, b) => b.screened_at.localeCompare(a.screened_at));
}

export function listScreenings(filters: ScreeningFilters = {}, opts: { cursor?: string | null; limit?: number } = {}): Page<Screening> {
  need("master:read");
  return pageOf(filterScreenings(filters), opts.cursor, opts.limit);
}

export function getScreening(id: string): ScreeningDetail {
  need("master:read");
  const s = db.screenings.find((x) => x.id === id) ?? notFound("Screening");
  return { ...s, matches: sortMatches(db.matches.filter((m) => m.screening_id === id)) };
}

/**
 * Who the mock screens: a party of the risk world, else one the parties mock knows (the party record's ids), so the
 * PTY-03 Screenings tab works on every demo party.
 */
type PartyLookup = (partyId: string) => { name: string; country: string; former_names?: string[] } | null | undefined;
let otherParties: PartyLookup = () => null;
export function registerScreeningPartyLookup(fn: PartyLookup): void {
  otherParties = fn;
}
function screenable(partyId: string) {
  return partyById(partyId) ?? otherParties(partyId) ?? null;
}

export function listPartyScreenings(partyId: string, opts: { cursor?: string | null; limit?: number } = {}): Page<Screening> {
  need("master:read");
  if (!screenable(partyId)) notFound("Party");
  return pageOf(filterScreenings({ party_id: partyId }), opts.cursor, opts.limit);
}

/** Screen a party's names against every enabled list with the deterministic matcher (as the API does). */
export function runScreening(partyId: string, key?: string): ScreeningDetail {
  need("master:write", "Your role can't screen parties.");
  const party = screenable(partyId) ?? notFound("Party");
  return db.idem.run(key, () => {
    const actor = actingAs();
    const id = newId();
    const names = [party.name, ...(party.former_names ?? [])];
    const lists = screenedLists(db.lists);
    if (!lists.length) refuse("no_lists", "No list is loaded yet, so nothing can be screened.");
    const found: ScreeningMatch[] = [];
    for (const seed of ENTRIES) {
      const list = lists.find((l) => l.list_code === seed.list_code);
      if (!list) continue;
      let best: { score: number; type: ScreeningMatch["match_type"]; nameIndex: number; screened: string } | null = null;
      seed.names.forEach((n, nameIndex) => {
        for (const screened of names) {
          const sc = scoreNames(screened, n.name, n.strength ?? "strong");
          if (sc.match_type && (!best || sc.value > best.score)) best = { score: sc.value, type: sc.match_type, nameIndex, screened };
        }
      });
      if (!best) continue;
      const b = best as { score: number; type: ScreeningMatch["match_type"]; nameIndex: number; screened: string };
      // A decision on the same entry is carried to the new run while the party's names are unchanged (ADR 0235 §4).
      const prior = db.matches.find((m) => m.party_id === partyId && m.entry_ref === seed.entry_ref && m.list_code === seed.list_code && m.status !== "pending" && m.status !== "superseded");
      found.push({
        id: newId(),
        screening_id: id,
        party_id: partyId,
        screened_name: b.screened,
        ...entryFields(seed, b.nameIndex, list),
        score: scoreString(b.score),
        match_type: b.type,
        status: prior?.status ?? "pending",
        decided_by: prior?.decided_by ?? null,
        decided_at: prior?.decided_at ?? null,
        decision_reason: prior?.decision_reason ?? null,
        authorisation_reference: prior?.authorisation_reference ?? null,
        carried_from_id: prior?.id ?? null,
        version: 1,
      });
    }
    const screening: Screening = {
      id,
      party_id: partyId,
      trigger: "manual",
      context_type: null,
      context_id: null,
      screened_names: names,
      screened_country: party.country,
      lists,
      ...rollup(found),
      is_latest: true,
      screened_at: nowIso(),
      screened_by: actor.id,
    };
    // The previous latest run's undecided matches are superseded: only the latest run's matches can be decided.
    db.matches = db.matches.map((m) => (m.party_id === partyId && m.status === "pending" ? { ...m, status: "superseded" as const, version: m.version + 1 } : m));
    db.screenings = [screening, ...db.screenings.map((s) => (s.party_id === partyId ? { ...s, is_latest: false, ...rollup(db.matches.filter((m) => m.screening_id === s.id)) } : s))];
    db.matches = [...found, ...db.matches];
    emit("screening.completed", "screening", id, { party_id: partyId, status: screening.status, pending_count: screening.pending_count });
    return { ...screening, matches: sortMatches(found) };
  });
}

export function decideMatch(matchId: string, body: MatchDecide, ifMatch?: string): ScreeningMatch {
  const match = db.matches.find((m) => m.id === matchId) ?? notFound("Screening match");
  if (body.decision === "authorised") {
    if (!actingAs().permissions.includes("screening:authorise")) fail(403, "Forbidden", "Only an owner can authorise a confirmed match.", { code: "authorise_owner_only", permission: "screening:authorise" });
  } else need(permissionFor(body.decision), "Only an owner or a finance person can decide a screening match.");
  const run = db.screenings.find((s) => s.id === match.screening_id);
  if (match.status === "superseded" || (run && !run.is_latest)) refuse("match_superseded", "A newer screening replaced this one. Decide the match on the party's latest screening.");
  checkVersion(match, ifMatch);
  const issues = validateDecision(match, body);
  if (issues.some((i) => i.code === "already_decided")) refuse("already_decided", DECIDE_ISSUE_TEXT.already_decided);
  if (issues.length) invalid(issues.map((i) => ({ field: i.field, code: i.code, msg: DECIDE_ISSUE_TEXT[i.code] })));
  const actor = actingAs();
  const next: ScreeningMatch = {
    ...match,
    status: body.decision,
    decision_reason: body.reason.trim(),
    authorisation_reference: body.decision === "authorised" ? (body.authorisation_reference ?? "").trim() : null,
    carried_from_id: null,
    decided_by: actor.id,
    decided_at: nowIso(),
    version: match.version + 1,
  };
  db.matches = db.matches.map((m) => (m.id === matchId ? next : m));
  db.screenings = db.screenings.map((s) => (s.id === match.screening_id ? { ...s, ...rollup(db.matches.filter((m) => m.screening_id === s.id)) } : s));
  emit("screening_match.decided", "screening_match", matchId, { screening_id: match.screening_id, party_id: match.party_id, decision: body.decision });
  return next;
}

/** Whether a party's records are held now (an undecided match, or a confirmed one without an authorisation). Other mocks call this for 409 screening_unresolved. */
export function isPartyHeld(partyId: string): boolean {
  return db.matches.some((m) => m.party_id === partyId && (m.status === "pending" || m.status === "confirmed"));
}

/* ---------------- policies ---------------- */

function withUsage(p: InsurancePolicy): InsurancePolicy {
  const live = db.declarations.filter((d) => d.policy_id === p.id && (d.status === "declared" || d.status === "certified"));
  return {
    ...p,
    status: policyStatus(p),
    declared_total: money(addDec(live.map((d) => d.insured_value.amount), 8), p.currency),
    declarations_count: db.declarations.filter((d) => d.policy_id === p.id && d.status !== "cancelled").length,
    open_claims_count: openClaimsCounter(p.id),
  };
}

function policyRow(id: string): InsurancePolicy {
  const p = db.policies.find((x) => x.id === id) ?? notFound("Insurance policy");
  return withUsage(p);
}

export function listPolicies(filters: PolicyFilters = {}, opts: { cursor?: string | null; limit?: number } = {}): Page<InsurancePolicy> {
  need("trade:read");
  if (filters.include_archived) need("records:archived", "Only owners and admins can see archived records.");
  const rows = db.policies
    .filter((p) => filters.include_archived || !p.archived_at)
    .map(withUsage)
    .filter((p) => !filters.kind || p.kind === filters.kind)
    .filter((p) => !filters.status || p.status === filters.status)
    .filter((p) => textMatches(filters.q, p.policy_no, p.insurer_name, p.broker_name))
    .sort((a, b) => (a.status === "expired" ? 1 : 0) - (b.status === "expired" ? 1 : 0) || b.valid_to.localeCompare(a.valid_to));
  return pageOf(rows, opts.cursor, opts.limit);
}

export function getPolicy(id: string): InsurancePolicy {
  need("trade:read");
  return policyRow(id);
}

function policyInvalid(issues: ReturnType<typeof validatePolicy>): never {
  return invalid(issues.map((i) => ({ field: i.field, code: i.code, msg: POLICY_ISSUE_TEXT[i.code] })));
}

export function createPolicy(body: PolicyCreate, key?: string): InsurancePolicy {
  need("finance:write", "Only finance and owners manage insurance policies.");
  return db.idem.run(key, () => {
    const issues = validatePolicy(body);
    if (issues.length) policyInvalid(issues);
    if (db.policies.some((p) => !p.archived_at && p.policy_no.trim().toLowerCase() === body.policy_no.trim().toLowerCase())) {
      refuse("policy_no_taken", `Policy ${body.policy_no} is already recorded.`);
    }
    const now = nowIso();
    const row: InsurancePolicy = {
      id: newId(),
      kind: body.kind,
      policy_no: body.policy_no.trim(),
      insurer_party_id: body.insurer_party_id ?? null,
      insurer_name: body.insurer_name.trim(),
      broker_name: body.broker_name ?? null,
      currency: body.currency,
      valid_from: body.valid_from,
      valid_to: body.valid_to,
      status: "active",
      marine: body.kind === "credit" ? null : (body.marine ?? null),
      credit: body.kind === "credit" && body.credit ? { ...body.credit, buyer_limits: (body.credit.buyer_limits ?? []).map((b) => ({ ...b, id: newId() })) } : null,
      notes: body.notes ?? null,
      declared_total: money("0", body.currency),
      declarations_count: 0,
      open_claims_count: 0,
      version: 1,
      archived_at: null,
      created_at: now,
      updated_at: now,
    };
    db.policies = [row, ...db.policies];
    emit("insurance_policy.created", "insurance_policy", row.id);
    return withUsage(row);
  });
}

export function updatePolicy(id: string, body: PolicyUpdate, ifMatch?: string): InsurancePolicy {
  need("finance:write", "Only finance and owners manage insurance policies.");
  const p = db.policies.find((x) => x.id === id) ?? notFound("Insurance policy");
  checkVersion(p, ifMatch);
  if (p.archived_at) archivedRefusal("policy");
  const merged = { ...p, ...Object.fromEntries(Object.entries(body).filter(([, v]) => v !== undefined)) } as InsurancePolicy;
  if (merged.currency !== p.currency && db.declarations.some((d) => d.policy_id === id && d.status !== "cancelled")) {
    refuse("currency_locked", "The currency can't change once shipments are declared under the policy.");
  }
  const issues = validatePolicy({ ...merged, credit: merged.credit ? { ...merged.credit, buyer_limits: merged.credit.buyer_limits } : null });
  if (issues.length) policyInvalid(issues);
  const next: InsurancePolicy = { ...merged, id, kind: p.kind, version: p.version + 1, updated_at: nowIso() };
  db.policies = db.policies.map((x) => (x.id === id ? next : x));
  emit("insurance_policy.updated", "insurance_policy", id);
  return withUsage(next);
}

export function archivePolicy(id: string, ifMatch?: string): void {
  need("finance:write", "Only finance and owners manage insurance policies.");
  const p = db.policies.find((x) => x.id === id) ?? notFound("Insurance policy");
  checkVersion(p, ifMatch);
  if (p.archived_at) return;
  const live = db.declarations.filter((d) => d.policy_id === id && (d.status === "draft" || d.status === "declared"));
  const claims = openClaimsCounter(id);
  const dependents: Dependent[] = [];
  if (live.length) dependents.push({ subject_type: "insurance_declaration", label: "Open declarations", count: live.length, refs: live.map((d) => d.ref) });
  if (claims) dependents.push({ subject_type: "claim", label: "Open claims", count: claims, refs: [] });
  if (dependents.length) refuse("policy_in_use", "This policy still covers open declarations or claims.", { dependents });
  db.policies = db.policies.map((x) => (x.id === id ? { ...x, archived_at: nowIso(), version: x.version + 1, updated_at: nowIso() } : x));
  emit("insurance_policy.archived", "insurance_policy", id);
}

export function restorePolicy(id: string): InsurancePolicy {
  // The backend: finance:read plus records:archived (owners and admins).
  need("finance:read", "Only finance and owners can see insurance policies.");
  need("records:archived", "Only owners and admins can restore archived records.");
  const p = db.policies.find((x) => x.id === id) ?? notFound("Insurance policy");
  if (!p.archived_at) fail(400, "Not archived", "This policy isn't archived.", { code: "not_archived" });
  if (db.policies.some((x) => x.id !== id && !x.archived_at && x.policy_no.trim().toLowerCase() === p.policy_no.trim().toLowerCase())) {
    refuse("policy_no_taken", `Policy ${p.policy_no} is already recorded.`);
  }
  const next: InsurancePolicy = { ...p, archived_at: null, version: p.version + 1, updated_at: nowIso() };
  db.policies = db.policies.map((x) => (x.id === id ? next : x));
  emit("insurance_policy.restored", "insurance_policy", id);
  return withUsage(next);
}

/* ---------------- declarations ---------------- */

export function listDeclarations(filters: DeclarationFilters = {}, opts: { cursor?: string | null; limit?: number } = {}): Page<InsuranceDeclaration> {
  need("trade:read");
  const rows = db.declarations
    .filter((d) => !d.archived_at)
    .filter((d) => !filters.policy_id || d.policy_id === filters.policy_id)
    .filter((d) => !filters.shipment_id || d.shipment_id === filters.shipment_id)
    .filter((d) => !filters.status || d.status === filters.status)
    .filter((d) => textMatches(filters.q, d.ref, d.shipment_ref, d.buyer_name, d.certificate_no, d.destination))
    .sort((a, b) => b.departure_date.localeCompare(a.departure_date));
  return pageOf(rows, opts.cursor, opts.limit);
}

export function getDeclaration(id: string): InsuranceDeclaration {
  need("trade:read");
  return db.declarations.find((d) => d.id === id) ?? notFound("Declaration");
}

/** Over-limit is a flag on the saved declaration, never a refusal (the backend's `_over_limit`: per shipment first, then annual). */
interface OverLimit {
  over_limit: boolean;
  over_limit_kind: "per_shipment" | "annual" | null;
}

function checkDeclaration(policy: InsurancePolicy, input: DeclarationCreate, excludeId?: string): OverLimit {
  const usage = withUsage(policy);
  const self = excludeId ? db.declarations.find((d) => d.id === excludeId) : undefined;
  const selfCounted = self && (self.status === "declared" || self.status === "certified") ? self.insured_value.amount : "0";
  const declaredTotal = money(subDec(usage.declared_total.amount, selfCounted, 8), policy.currency);
  const alreadyDeclared = db.declarations.some((d) => d.id !== excludeId && d.policy_id === policy.id && d.shipment_id === input.shipment_id && d.status !== "cancelled" && !d.archived_at);
  const issues = validateDeclaration(policy, input, { declaredTotal, alreadyDeclared });
  if (issues.some((i) => i.code === "shipment_already_declared")) refuse("declaration_exists", DECLARATION_ISSUE_TEXT.shipment_already_declared);
  const blocking = issues.filter((i) => i.code !== "over_shipment_limit" && i.code !== "over_annual_limit");
  if (blocking.length) invalid(blocking.map((i) => ({ field: i.field, code: i.code, msg: DECLARATION_ISSUE_TEXT[i.code] })));
  const kind = issues.some((i) => i.code === "over_shipment_limit") ? "per_shipment" : issues.some((i) => i.code === "over_annual_limit") ? "annual" : null;
  return { over_limit: kind !== null, over_limit_kind: kind };
}

export function createDeclaration(body: DeclarationCreate, key?: string): InsuranceDeclaration {
  need("finance:write", "Your role can't declare shipments.");
  return db.idem.run(key, () => {
    const policy = db.policies.find((p) => p.id === body.policy_id) ?? notFound("Insurance policy");
    const over = checkDeclaration(policy, body);
    db.declSeq += 1;
    const now = nowIso();
    const row: InsuranceDeclaration = {
      id: newId(),
      ref: `DEC-2026-${String(db.declSeq).padStart(4, "0")}`,
      policy_id: policy.id,
      policy_no: policy.policy_no,
      shipment_id: body.shipment_id,
      // The server derives it from the shipment; the demo does the same from its world.
      shipment_ref: shipmentById(body.shipment_id)?.ref ?? body.shipment_ref ?? "",
      buyer_name: body.buyer_name,
      origin: body.origin,
      destination: body.destination,
      mode: body.mode,
      departure_date: body.departure_date,
      goods_description: body.goods_description.trim(),
      incoterm: body.incoterm.toUpperCase(),
      invoice_value: body.invoice_value,
      freight: body.freight ?? null,
      ...declarationFigures(policy, body),
      status: "draft",
      certificate_no: null,
      declared_at: null,
      declared_by_name: null,
      late: false,
      ...over,
      cancel_reason: null,
      version: 1,
      archived_at: null,
      created_at: now,
      updated_at: now,
    };
    db.declarations = [row, ...db.declarations];
    emit("insurance_declaration.created", "insurance_declaration", row.id, { shipment_id: row.shipment_id, policy_id: row.policy_id });
    return row;
  });
}

function declarationRow(id: string): InsuranceDeclaration {
  return db.declarations.find((d) => d.id === id) ?? notFound("Declaration");
}

function saveDeclaration(next: InsuranceDeclaration, event: string): InsuranceDeclaration {
  db.declarations = db.declarations.map((d) => (d.id === next.id ? next : d));
  emit(event, "insurance_declaration", next.id, { shipment_id: next.shipment_id, policy_id: next.policy_id, status: next.status });
  return next;
}

export function updateDeclaration(id: string, body: DeclarationUpdate, ifMatch?: string): InsuranceDeclaration {
  need("finance:write", "Your role can't declare shipments.");
  const d = declarationRow(id);
  checkVersion(d, ifMatch);
  if (d.archived_at) archivedRefusal("declaration");
  if (d.status !== "draft") refuse("not_editable", "Only a draft declaration can be edited. Cancel it and declare again.");
  const policy = db.policies.find((p) => p.id === d.policy_id) ?? notFound("Insurance policy");
  const merged = { ...d, ...Object.fromEntries(Object.entries(body).filter(([, v]) => v !== undefined)) } as InsuranceDeclaration;
  const input: DeclarationCreate = { ...merged, uplift_pct: body.uplift_pct ?? d.uplift_pct };
  const over = checkDeclaration(policy, input, id);
  return saveDeclaration({ ...merged, ...declarationFigures(policy, input), ...over, version: d.version + 1, updated_at: nowIso() }, "insurance_declaration.updated");
}

export function archiveDeclaration(id: string, ifMatch?: string): void {
  need("finance:write", "Your role can't declare shipments.");
  const d = declarationRow(id);
  checkVersion(d, ifMatch);
  if (d.status !== "draft" && d.status !== "cancelled") refuse("declaration_not_archivable", "A declared shipment is cancelled first; only a draft or cancelled declaration is archived.");
  saveDeclaration({ ...d, archived_at: nowIso(), version: d.version + 1, updated_at: nowIso() }, "insurance_declaration.archived");
}

export function transitionDeclaration(id: string, body: DeclarationTransition, ifMatch?: string): InsuranceDeclaration {
  need("finance:write", "Your role can't declare shipments.");
  const d = declarationRow(id);
  checkVersion(d, ifMatch);
  if (d.archived_at) archivedRefusal("declaration");
  const refusal = declarationTransitionRefusal(d, body, todayIso());
  if (refusal === "certificate_required") invalid([{ field: "certificate_no", code: "certificate_no_required", msg: DECLARATION_REFUSAL_TEXT[refusal] }]);
  if (refusal === "reason_required") invalid([{ field: "reason", code: refusal, msg: DECLARATION_REFUSAL_TEXT[refusal] }]);
  if (refusal) refuse(refusal === "not_allowed" ? "declaration_transition_invalid" : refusal, DECLARATION_REFUSAL_TEXT[refusal], { from: d.status, to: body.to });
  const actor = actingAs();
  const base = { ...d, version: d.version + 1, updated_at: nowIso() };
  if (body.to === "declared") {
    const policy = db.policies.find((p) => p.id === d.policy_id) ?? notFound("Insurance policy");
    if (policyStatus(policy) === "expired" || policy.archived_at) refuse("policy_inactive", "The policy has expired or is archived.");
    const over = checkDeclaration(policy, { ...d, uplift_pct: d.uplift_pct }, id);
    const late = isLateDeclaration(d.departure_date, policy.marine?.declare_within_days ?? 0, todayIso());
    return saveDeclaration({ ...base, status: "declared", declared_at: nowIso(), declared_by_name: actor.name, late, ...over }, "insurance_declaration.declared");
  }
  if (body.to === "certified") return saveDeclaration({ ...base, status: "certified", certificate_no: body.certificate_no.trim() }, "insurance_declaration.certified");
  if (body.to === "cancelled") return saveDeclaration({ ...base, status: "cancelled", cancel_reason: body.reason.trim() }, "insurance_declaration.cancelled");
  return fail(422, "Unknown state", "Unknown target state.");
}

/** Policy lookups other mocks need (claims: deductible, insured value; credit limits). */
export function policySnapshot(id: string): InsurancePolicy | null {
  const p = db.policies.find((x) => x.id === id);
  return p ? withUsage(p) : null;
}

export function declarationForShipment(shipmentId: string): InsuranceDeclaration | null {
  return db.declarations.find((d) => d.shipment_id === shipmentId && d.status !== "cancelled" && !d.archived_at) ?? null;
}
