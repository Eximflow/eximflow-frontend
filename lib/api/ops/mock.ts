/**
 * Mock adapter of the platform console (demo and tests). The operator gate passes for `demo_owner` (as an
 * `operator`); every other demo person gets 403 `operator_only`. Tests force a state with `setOpsMock()`.
 */
import { HOUR, fromNow, mockResponse } from "@/lib/api/core/mock";
import { ApiError } from "@/lib/api/core/errors";
import { currentDemo } from "@/lib/auth/demo";
import { MOCK_OPERATORS, OPS_WORKSPACES, dayOf, daysBetween, funnelOf, utcDay, type WorkspaceFixture } from "./fixtures";
import { OPERATOR_ONLY, STEP_UP_REQUIRED, emitStepUpRequired } from "./http";
import { add, compare, isZero, mul } from "@/lib/print/decimal";
import { creditAccountFixtures, creditRateFixtures, creditRequestFixtures } from "./credits-fixtures";
import { signupFixtures } from "./signups-fixtures";
import { limitsFixture, workspaceFixtures } from "./workspaces-fixtures"; // #267
import type { CreditRequestStatus, OpsCreditAccount, OpsCreditChange, OpsCreditEntry, OpsCreditRates, OpsCreditRequest } from "./types";
import type { InsightsQuery, OperatorRole, OpsInsightsDetail, OpsInsightsList, OpsInsightsRefreshed, OpsInsightsRow, OpsOperator, OpsSignup, SignupApprovalSetting, SignupFilter, WeekCount, WorkspaceInsightsQuery } from "./types";
import type { LimitKey, OpsAIOverride, OpsAIOverrideWrite, OpsLimit, OpsLimits, OpsLimitsWrite, OpsWorkspaceDetail, OpsWorkspaceRow, PlatformHold, WorkspacesQuery } from "./types"; // #267

export type OpsMockMe = "auto" | OperatorRole | "operator_only" | "step_up";
export interface OpsMockState {
  /** Who `/ops/v1/me` says you are ("auto": operator for demo_owner, else 403). */
  me: OpsMockMe;
  /** "empty": no snapshots yet; "error": the insights calls fail with a 503. */
  insights: "data" | "empty" | "error";
}

const DEFAULT_STATE: OpsMockState = { me: "auto", insights: "data" };
let state: OpsMockState = { ...DEFAULT_STATE };
let refreshes = 0;

export function setOpsMock(next: Partial<OpsMockState>): void {
  state = { ...state, ...next };
}

export function resetOpsMock(): void {
  state = { ...DEFAULT_STATE };
  refreshes = 0;
}

/** How many times "Refresh now" ran (tests). */
export function opsMockRefreshes(): number {
  return refreshes;
}

const tenths = (n: number) => `${Math.floor(n / 10)}${n % 10 ? `.${n % 10}` : ""}`;
const cents = (n: number) => `${Math.floor(n / 100)}.${String(n % 100).padStart(2, "0")}`;

function problem(status: number, title: string, code: string): ApiError {
  return new ApiError({ title, status, detail: title, details: { code } });
}

/** `gate`: the operator gate's own `/me` (like `quiet401` over http, it doesn't signal a step-up). */
function currentRole(gate = false): OperatorRole {
  if (state.me === "step_up") {
    const err = new ApiError({ title: "Confirm it's you", status: 401, detail: "Confirm it's you with your second factor.", details: { code: STEP_UP_REQUIRED, max_age_minutes: 15 } });
    if (!gate) emitStepUpRequired(err);
    throw err;
  }
  if (state.me === "operator_only") throw problem(403, "Your role doesn't allow this.", OPERATOR_ONLY);
  if (state.me !== "auto") return state.me;
  if (currentDemo()?.identity.subject === "demo_owner") return "operator";
  throw problem(403, "Your role doesn't allow this.", OPERATOR_ONLY);
}

function insightsUnavailable(): void {
  if (state.insights === "error") throw new ApiError({ title: "Service unavailable", status: 503, detail: null });
}

function rangeOf(q: { from?: string | null; to?: string | null }): { from: string; to: string } {
  const to = q.to ?? utcDay(0);
  const from = q.from ?? utcDay(daysBetween(utcDay(0), to) - 29);
  return { from, to };
}

/** Days ago (0 = today) of every UTC day in the range. */
function agesIn(range: { from: string; to: string }): number[] {
  const today = utcDay(0);
  const out: number[] = [];
  for (let ago = daysBetween(range.to, today); ago <= daysBetween(range.from, today); ago++) if (ago >= 0) out.push(ago);
  return out;
}

function rowOf(w: WorkspaceFixture, range: { from: string; to: string }): OpsInsightsRow {
  let credits = 0;
  let cost = 0;
  let events = 0;
  for (const ago of agesIn(range)) {
    const d = dayOf(w, ago);
    credits += d.creditsTenths;
    cost += d.costCents;
    events += d.aiEvents;
  }
  const alerts: OpsInsightsRow["alerts"] = [...w.creditAlerts];
  if (w.lastActiveHoursAgo === null || w.lastActiveHoursAgo >= 7 * 24) alerts.push("inactive_7d");
  if (w.createdDaysAgo >= 7 && w.funnel_reached < 3) alerts.push("stalled_onboarding");
  return {
    workspace_id: w.workspace_id,
    name: w.name,
    slug: w.slug,
    country: w.country,
    plan_code: w.plan_code,
    created_at: fromNow(-w.createdDaysAgo * 24 * HOUR),
    members: w.members,
    active_members_7d: w.active_members_7d,
    last_active_at: w.lastActiveHoursAgo === null ? null : fromNow(-w.lastActiveHoursAgo * HOUR),
    funnel_reached: w.funnel_reached,
    credits_balance: w.balanceTenths === null ? null : tenths(w.balanceTenths),
    credit_state: w.credit_state,
    credits_used_range: tenths(credits),
    credits_unfunded_range: "0",
    cost_usd_range: cents(cost),
    ai_events_range: events,
    open_credit_requests: w.open_credit_requests,
    alerts,
  };
}

const num = (s: string | null) => (s === null ? -Infinity : Number(s));

function sortRows(rows: OpsInsightsRow[], sort: InsightsQuery["sort"] = "last_active", order: InsightsQuery["order"] = "desc"): OpsInsightsRow[] {
  const key = (r: OpsInsightsRow): number | string => {
    switch (sort) {
      case "name":
        return r.name.toLowerCase();
      case "created":
        return Date.parse(r.created_at);
      case "credits_used":
        return num(r.credits_used_range);
      case "cost":
        return num(r.cost_usd_range);
      default:
        return r.last_active_at ? Date.parse(r.last_active_at) : -Infinity;
    }
  };
  const dir = order === "asc" ? 1 : -1;
  return [...rows].sort((a, b) => {
    const x = key(a);
    const y = key(b);
    return (x < y ? -1 : x > y ? 1 : 0) * dir;
  });
}

/** Monday (UTC) of the ISO week of a date. */
function weekOf(iso: string): string {
  const d = new Date(iso);
  const back = (d.getUTCDay() + 6) % 7;
  return new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate() - back)).toISOString().slice(0, 10);
}

/** The list the API would answer, without latency (tests compare against it). */
export function insightsListMock(query: InsightsQuery = {}): OpsInsightsList {
  const range = rangeOf(query);
  if (state.insights === "empty")
    return { as_of: null, items: [], range_from: range.from, range_to: range.to, totals: { workspaces: 0, active_7d: 0, credits_used_range: "0", cost_usd_range: "0.00", signups_by_week: [] } };
  const all = OPS_WORKSPACES.map((w) => rowOf(w, range));
  const items = sortRows(query.alert ? all.filter((r) => r.alerts.includes(query.alert!)) : all, query.sort, query.order);
  const weeks = new Map<string, number>();
  for (const r of all) {
    const day = r.created_at.slice(0, 10);
    if (day >= range.from && day <= range.to) weeks.set(weekOf(r.created_at), (weeks.get(weekOf(r.created_at)) ?? 0) + 1);
  }
  const signups: WeekCount[] = [...weeks].sort(([a], [b]) => a.localeCompare(b)).map(([week, count]) => ({ week, count }));
  const sumTenths = all.reduce((s, r) => s + Math.round(Number(r.credits_used_range) * 10), 0);
  const sumCents = all.reduce((s, r) => s + Math.round(Number(r.cost_usd_range) * 100), 0);
  return {
    as_of: fromNow(-5 * HOUR),
    items,
    range_from: range.from,
    range_to: range.to,
    totals: { workspaces: all.length, active_7d: all.filter((r) => r.active_members_7d > 0).length, credits_used_range: tenths(sumTenths), cost_usd_range: cents(sumCents), signups_by_week: signups },
  };
}

export function workspaceInsightsMock(workspaceId: string, query: WorkspaceInsightsQuery = {}): OpsInsightsDetail {
  const w = OPS_WORKSPACES.find((x) => x.workspace_id === workspaceId);
  if (!w) throw new ApiError({ title: "Not found", status: 404, detail: "This workspace doesn't exist.", details: { code: "workspace_not_found" } });
  const range = rangeOf(query);
  const days = agesIn(range)
    .reverse()
    .map((ago) => {
      const d = dayOf(w, ago);
      return { day: utcDay(-ago), active_members: d.active, ai_events: d.aiEvents, credits_used: tenths(d.creditsTenths), events_by_family: {} };
    });
  return {
    workspace: rowOf(w, range),
    funnel: funnelOf(w),
    days,
    meters_mtd: w.meters.map((m) => ({ meter: m.meter, quantity: m.quantity, credits: tenths(m.creditsTenths), cost_usd: cents(m.costCents) })),
    cost_usd_mtd: cents(w.meters.reduce((s, m) => s + m.costCents, 0)),
  };
}

export const opsMock = {
  async me(): Promise<OpsOperator> {
    const role = currentRole(true);
    return mockResponse({ ...MOCK_OPERATORS[role] });
  },
  async listInsights(query: InsightsQuery = {}): Promise<OpsInsightsList> {
    currentRole();
    insightsUnavailable();
    return mockResponse(insightsListMock(query));
  },
  async getInsights(workspaceId: string, query: WorkspaceInsightsQuery = {}): Promise<OpsInsightsDetail> {
    currentRole();
    insightsUnavailable();
    return mockResponse(workspaceInsightsMock(workspaceId, query));
  },
  async refreshInsights(): Promise<OpsInsightsRefreshed> {
    if (currentRole() !== "operator") throw problem(403, "Your role doesn't allow this.", "operator_role_required");
    refreshes += 1;
    return mockResponse({ enqueued: OPS_WORKSPACES.length });
  },
};

/* ------------------------------------------------------------------ sign-ups (OPS-05, #266) */

export interface SignupsMockState {
  /** "empty": nobody has signed up; "error": the sign-ups calls fail with a 503. */
  list: "data" | "empty" | "error";
}
const SIGNUPS_DEFAULT: SignupsMockState = { list: "data" };
let signupsState: SignupsMockState = { ...SIGNUPS_DEFAULT };
let signupRows: OpsSignup[] = signupFixtures();
let approval: SignupApprovalSetting = { required: false, updated_at: null, updated_by_email: null };
/** Every sign-ups call the mock got, in order (tests assert what was sent). */
export const signupsMockCalls: { op: "put_approval" | "approve" | "decline"; tenantId?: string; body: unknown }[] = [];

export function setSignupsMock(next: Partial<SignupsMockState> & { required?: boolean }): void {
  const { required, ...rest } = next;
  signupsState = { ...signupsState, ...rest };
  if (required !== undefined) approval = { ...approval, required };
}

export function resetSignupsMock(): void {
  signupsState = { ...SIGNUPS_DEFAULT };
  signupRows = signupFixtures();
  approval = { required: false, updated_at: null, updated_by_email: null };
  signupsMockCalls.length = 0;
}

/** Someone else decides this sign-up first (tests of the 409 `signup_not_pending` path). */
export function decideSignupBehindBack(tenantId: string): void {
  signupRows = signupRows.map((r) => (r.tenant_id === tenantId ? { ...r, status: "active", decided_at: fromNow(0) } : r));
}

function signupsUnavailable(): void {
  if (signupsState.list === "error") throw new ApiError({ title: "Service unavailable", status: 503, detail: null });
}

function decide(tenantId: string, patch: (row: OpsSignup) => OpsSignup): OpsSignup {
  const row = signupRows.find((r) => r.tenant_id === tenantId);
  if (!row) throw problem(404, "This sign-up doesn't exist.", "signup_not_found");
  if (row.status !== "pending") throw problem(409, "This sign-up was already decided.", "signup_not_pending");
  const next = patch(row);
  signupRows = signupRows.map((r) => (r.tenant_id === tenantId ? next : r));
  return next;
}

export const signupsMock = {
  async getApproval(): Promise<SignupApprovalSetting> {
    currentRole();
    signupsUnavailable();
    return mockResponse({ ...approval });
  },
  async putApproval(required: boolean): Promise<SignupApprovalSetting> {
    if (currentRole() !== "operator") throw problem(403, "Your role doesn't allow this.", "operator_only");
    signupsUnavailable();
    signupsMockCalls.push({ op: "put_approval", body: { required } });
    approval = { required, updated_at: fromNow(0), updated_by_email: MOCK_OPERATORS.operator.email ?? null };
    return mockResponse({ ...approval });
  },
  async list(status: SignupFilter = "pending"): Promise<OpsSignup[]> {
    currentRole();
    signupsUnavailable();
    const rows = signupsState.list === "empty" ? [] : signupRows.filter((r) => status === "all" || r.status === status);
    return mockResponse([...rows].sort((a, b) => Date.parse(b.created_at) - Date.parse(a.created_at)));
  },
  async approve(tenantId: string, note?: string | null): Promise<OpsSignup> {
    if (currentRole() !== "operator") throw problem(403, "Your role doesn't allow this.", "operator_only");
    signupsUnavailable();
    signupsMockCalls.push({ op: "approve", tenantId, body: note ? { note } : {} });
    return mockResponse(decide(tenantId, (r) => ({ ...r, status: "active", decided_at: fromNow(0), decision_note: note || null })));
  },
  async decline(tenantId: string, reason: string): Promise<OpsSignup> {
    if (currentRole() !== "operator") throw problem(403, "Your role doesn't allow this.", "operator_only");
    signupsUnavailable();
    signupsMockCalls.push({ op: "decline", tenantId, body: { reason } });
    return mockResponse(decide(tenantId, (r) => ({ ...r, status: "declined", decided_at: fromNow(0), decision_note: reason, deletion_scheduled_for: fromNow(14 * 24 * HOUR) })));
  },
};

/* ------------------------------------------------------------------ credits (OPS-03 / OPS-04, #265) */

export interface CreditsMockState {
  /** "empty": no requests anywhere; "error": every credits call fails with a 503. */
  list: "data" | "empty" | "error";
}
const CREDITS_DEFAULT: CreditsMockState = { list: "data" };
let creditsState: CreditsMockState = { ...CREDITS_DEFAULT };
let creditRequests: OpsCreditRequest[] = creditRequestFixtures();
let creditAccounts: OpsCreditAccount[] = creditAccountFixtures();
let changeEntries = new Map<string, OpsCreditEntry>();
/** Every credits write the mock got, in order (tests assert what was sent). */
export const creditsMockCalls: { op: "grant" | "decline" | "change"; tenantId: string; requestId?: string; ifMatch?: string; idempotencyKey?: string; body: unknown }[] = [];

export function setCreditsMock(next: Partial<CreditsMockState>): void {
  creditsState = { ...creditsState, ...next };
}

export function resetCreditsMock(): void {
  creditsState = { ...CREDITS_DEFAULT };
  creditRequests = creditRequestFixtures();
  creditAccounts = creditAccountFixtures();
  changeEntries = new Map();
  creditsMockCalls.length = 0;
}

/** Someone else resolves this request first (tests of 409 `credit_request_closed`). */
export function resolveCreditRequestBehindBack(requestId: string): void {
  creditRequests = creditRequests.map((r) => (r.id === requestId ? { ...r, status: "declined", resolved_at: fromNow(0), resolved_by_label: "operator", resolution_note: "Handled elsewhere.", version: r.version + 1 } : r));
}

/** Someone else changes this request without closing it (tests of 412). */
export function bumpCreditRequestVersion(requestId: string): void {
  creditRequests = creditRequests.map((r) => (r.id === requestId ? { ...r, version: r.version + 1 } : r));
}

function creditsUnavailable(): void {
  if (creditsState.list === "error") throw new ApiError({ title: "Service unavailable", status: 503, detail: null });
}

function requireOperator(): void {
  if (currentRole() !== "operator") throw problem(403, "Your role doesn't allow this.", OPERATOR_ONLY);
}

/** Credit amounts are decimal strings with at most 4 places; sums go through the BigInt decimal helper so they stay exact. */
const MAX_CREDIT = "1000000";

function amountInvalid(): ApiError {
  return problem(422, "Enter a valid amount.", "credit_amount_invalid");
}

/** The API validates the body first (422): a number with at most 4 decimals, within the cap, and "positive" or "nonzero". */
function checkedAmount(raw: string | number, rule: "positive" | "nonzero"): string {
  const s = String(raw).trim();
  if (!/^[+-]?\d+(\.\d{1,4})?$/.test(s)) throw amountInvalid();
  if (compare(s.replace(/^[+-]/, ""), MAX_CREDIT) > 0) throw amountInvalid();
  if (rule === "positive" ? compare(s, "0") <= 0 : isZero(s)) throw amountInvalid();
  return s.replace(/^\+/, "");
}

function accountOf(tenantId: string): OpsCreditAccount {
  const a = creditAccounts.find((x) => x.workspace.tenant_id === tenantId);
  if (!a) throw problem(404, "This workspace doesn't exist.", "workspace_not_found");
  return a;
}

function stateOf(balance: string, credited: string): OpsCreditAccount["state"] {
  if (compare(balance, "0") <= 0) return "exhausted";
  return compare(balance, mul(credited, "0.2")) < 0 ? "low" : "ok";
}

/** Posts a ledger entry of `delta` credits (a decimal string, negative to deduct), rewriting the account. */
function postEntry(tenantId: string, kind: OpsCreditEntry["kind"], delta: string, reason: string | null): OpsCreditEntry {
  const account = accountOf(tenantId);
  const before = account.balance ?? "0";
  const after = add(before, delta);
  if (compare(after, "0") < 0) throw new ApiError({ title: "That would take the balance below 0.", status: 409, detail: "That would take the balance below 0.", details: { code: "credits_would_go_negative", balance: before } });
  const entry: OpsCreditEntry = {
    id: `0190f0d4-7c1a-7000-e000-${String(1000 + creditsMockCalls.length + account.entries.length).padStart(12, "0")}`,
    created_at: fromNow(0),
    kind,
    amount: delta,
    balance_after: after,
    unfunded: "0",
    meter: null,
    quantity: null,
    feature: null,
    reason,
    actor_label: "operator",
  };
  const credited = compare(delta, "0") > 0 ? add(account.cycle_credited ?? "0", delta) : (account.cycle_credited ?? "0");
  creditAccounts = creditAccounts.map((a) =>
    a.workspace.tenant_id === tenantId ? { ...a, balance: after, cycle_credited: credited, state: stateOf(after, credited), entries: [entry, ...a.entries] } : a,
  );
  return entry;
}

/** The order the API checks in: the workspace and request exist (404), then closed (409), then stale (412). */
function openRequest(tenantId: string, requestId: string, version: number): OpsCreditRequest {
  accountOf(tenantId);
  const row = creditRequests.find((r) => r.id === requestId && r.workspace.tenant_id === tenantId);
  if (!row) throw problem(404, "This request doesn't exist.", "credit_request_not_found");
  if (row.status !== "open") throw problem(409, "Someone already resolved this request.", "credit_request_closed");
  if (row.version !== version) throw problem(412, "This request changed. Reload and try again.", "precondition_failed");
  return row;
}

function resolveRequest(row: OpsCreditRequest, patch: Partial<OpsCreditRequest>): OpsCreditRequest {
  const balance = creditAccounts.find((a) => a.workspace.tenant_id === row.workspace.tenant_id)?.balance ?? row.balance_now;
  const next: OpsCreditRequest = { ...row, ...patch, balance_now: balance, resolved_at: fromNow(0), resolved_by_label: "operator", version: row.version + 1 };
  creditRequests = creditRequests.map((r) => (r.id === row.id ? next : r));
  return next;
}

export const creditsMock = {
  async listRequests(status: CreditRequestStatus = "open"): Promise<OpsCreditRequest[]> {
    currentRole();
    creditsUnavailable();
    const rows = creditsState.list === "empty" ? [] : creditRequests.filter((r) => r.status === status);
    // open: oldest first; answered: newest first
    const time = (r: OpsCreditRequest) => Date.parse(status === "open" ? r.created_at : (r.resolved_at ?? r.created_at));
    return mockResponse([...rows].sort((a, b) => (status === "open" ? time(a) - time(b) : time(b) - time(a))));
  },
  async grant(tenantId: string, requestId: string, version: number, body: { amount: string; note: string | null }): Promise<OpsCreditRequest> {
    requireOperator();
    creditsMockCalls.push({ op: "grant", tenantId, requestId, ifMatch: `"${version}"`, body });
    creditsUnavailable();
    // body first (422), then the workspace and request (404), closed (409), stale (412)
    const amount = checkedAmount(body.amount, "positive");
    const row = openRequest(tenantId, requestId, version);
    const entry = postEntry(tenantId, "top_up", amount, body.note || `Top-up for ${row.reference}`);
    return mockResponse(resolveRequest(row, { status: "granted", granted_amount: entry.amount, resolution_note: body.note }));
  },
  async decline(tenantId: string, requestId: string, version: number, note: string): Promise<OpsCreditRequest> {
    requireOperator();
    creditsMockCalls.push({ op: "decline", tenantId, requestId, ifMatch: `"${version}"`, body: { note } });
    creditsUnavailable();
    if (note.trim() === "" || note.length > 500) throw problem(422, "Enter a note.", "validation_error");
    const row = openRequest(tenantId, requestId, version);
    return mockResponse(resolveRequest(row, { status: "declined", resolution_note: note }));
  },
  async getAccount(tenantId: string): Promise<OpsCreditAccount> {
    currentRole();
    creditsUnavailable();
    return mockResponse(accountOf(tenantId));
  },
  async change(tenantId: string, body: OpsCreditChange, idempotencyKey: string): Promise<OpsCreditEntry> {
    requireOperator();
    creditsMockCalls.push({ op: "change", tenantId, idempotencyKey, body });
    creditsUnavailable();
    // body first (422), then the key (400), the replay, the workspace (404) and the balance floor (409)
    const amount = checkedAmount(body.amount, body.kind === "top_up" ? "positive" : "nonzero");
    if (body.reason.trim() === "" || body.reason.length > 500) throw problem(422, "Enter a reason.", "validation_error");
    if (idempotencyKey.trim() === "") throw problem(400, "An Idempotency-Key is required.", "idempotency_key_required");
    const seen = changeEntries.get(`${tenantId}:${idempotencyKey}`);
    if (seen) return mockResponse(seen);
    const entry = postEntry(tenantId, body.kind, amount, body.reason);
    changeEntries.set(`${tenantId}:${idempotencyKey}`, entry);
    return mockResponse(entry);
  },
  async rates(): Promise<OpsCreditRates> {
    currentRole();
    creditsUnavailable();
    return mockResponse(creditRateFixtures());
  },
};

/* ------------------------------------------------------------------ workspaces (OPS-06, OPS-07, #267) */

export interface WorkspacesMockState {
  /** "empty": no workspaces; "error": the workspaces calls fail with a 503. */
  list: "data" | "empty" | "error";
}
const WORKSPACES_DEFAULT: WorkspacesMockState = { list: "data" };
let workspacesState: WorkspacesMockState = { ...WORKSPACES_DEFAULT };
let workspaceRows: OpsWorkspaceDetail[] = workspaceFixtures();
let workspaceLimits = new Map<string, OpsLimits>();
/** Every workspaces write the mock got, in order (tests assert what was sent). */
export const workspacesMockCalls: { op: "suspend" | "resume" | "ai_override" | "limits"; tenantId: string; body: unknown }[] = [];

export function setWorkspacesMock(next: Partial<WorkspacesMockState>): void {
  workspacesState = { ...workspacesState, ...next };
}

export function resetWorkspacesMock(): void {
  workspacesState = { ...WORKSPACES_DEFAULT };
  workspaceRows = workspaceFixtures();
  workspaceLimits = new Map();
  workspacesMockCalls.length = 0;
}

/** Someone else changes the workspace's hold first (tests of the 409 `workspace_already_held` / `workspace_not_held` paths). */
export function holdWorkspaceBehindBack(tenantId: string, hold: PlatformHold | null): void {
  workspaceRows = workspaceRows.map((w) => (w.tenant_id === tenantId ? { ...w, hold, hold_since: hold ? fromNow(0) : null, hold_reason: hold ? "Someone else" : null } : w));
}

function workspacesUnavailable(): void {
  if (workspacesState.list === "error") throw new ApiError({ title: "Service unavailable", status: 503, detail: null });
}

function workspaceOf(tenantId: string): OpsWorkspaceDetail {
  const w = workspaceRows.find((r) => r.tenant_id === tenantId);
  if (!w) throw problem(404, "This workspace doesn't exist.", "workspace_not_found");
  return w;
}

function replaceWorkspace(next: OpsWorkspaceDetail): OpsWorkspaceDetail {
  workspaceRows = workspaceRows.map((r) => (r.tenant_id === next.tenant_id ? next : r));
  return next;
}

function workspaceRowOf(w: OpsWorkspaceDetail): OpsWorkspaceRow {
  const { tenant_id, name, slug, country, base_currency, created_at, status, hold, hold_since, plan_code, members, credit_state, credits_balance } = w;
  return { tenant_id, name, slug, country, base_currency, created_at, status, hold, hold_since, plan_code, members, credit_state, credits_balance };
}

function limitsOf(tenantId: string): OpsLimits {
  workspaceOf(tenantId);
  let l = workspaceLimits.get(tenantId);
  if (!l) {
    l = limitsFixture(workspaceOf(tenantId));
    workspaceLimits.set(tenantId, l);
  }
  return l;
}

/** A limit as the API reads it back: four decimals ("300" → "300.0000"), as a string (no float). */
const scaled = (v: string | number): string => {
  const [whole = "0", frac = ""] = String(v).split(".");
  return `${whole}.${frac.padEnd(4, "0").slice(0, 4)}`;
};

/** What the API refuses in a limit: not a plain decimal, not on the key's step (0.1 for voice minutes, whole otherwise), or over its maximum. */
function limitRefused(key: LimitKey, raw: string | number): boolean {
  const v = String(raw);
  const stepOk = key === "voice_minutes" ? /^\d+(\.\d0*)?$/.test(v) : /^\d+(\.0*)?$/.test(v);
  return !stepOk || compare(v, key === "seats" ? "100000" : "1000000") > 0;
}

export const workspacesMock = {
  async list(query: WorkspacesQuery = {}): Promise<OpsWorkspaceRow[]> {
    currentRole();
    workspacesUnavailable();
    const q = query.q?.trim().toLowerCase();
    const hold = query.hold ?? "any";
    const rows = workspacesState.list === "empty" ? [] : workspaceRows.filter((w) => (!q || w.name.toLowerCase().includes(q)) && (hold === "any" || (hold === "none" ? w.hold === null : w.hold === hold)));
    return mockResponse([...rows].sort((a, b) => Date.parse(b.created_at) - Date.parse(a.created_at)).map(workspaceRowOf));
  },
  async get(tenantId: string): Promise<OpsWorkspaceDetail> {
    currentRole();
    workspacesUnavailable();
    return mockResponse(workspaceOf(tenantId));
  },
  async suspend(tenantId: string, reason: string): Promise<OpsWorkspaceDetail> {
    requireOperator();
    workspacesUnavailable();
    if (reason.trim() === "") throw problem(422, "Enter a reason.", "validation_error");
    workspacesMockCalls.push({ op: "suspend", tenantId, body: { reason } });
    const w = workspaceOf(tenantId);
    if (w.hold !== null) throw problem(409, "This workspace is already on hold.", "workspace_already_held");
    return mockResponse(replaceWorkspace({ ...w, hold: "suspended", hold_since: fromNow(0), hold_reason: reason.trim() }));
  },
  async resume(tenantId: string, note?: string | null): Promise<OpsWorkspaceDetail> {
    requireOperator();
    workspacesUnavailable();
    workspacesMockCalls.push({ op: "resume", tenantId, body: note ? { note } : {} });
    const w = workspaceOf(tenantId);
    if (w.hold !== "suspended") throw problem(409, "This workspace is not suspended.", "workspace_not_held");
    return mockResponse(replaceWorkspace({ ...w, hold: null, hold_since: null, hold_reason: null }));
  },
  async putAiOverride(tenantId: string, body: OpsAIOverrideWrite): Promise<OpsAIOverride> {
    requireOperator();
    workspacesUnavailable();
    const reason = (body.reason ?? "").trim();
    const features = [...new Set(body.features ?? [])];
    if (body.mode === "features_off" && features.length === 0) throw problem(422, "List at least one feature to turn off.", "validation_error");
    if (body.mode !== "features_off" && features.length > 0) throw problem(422, "Features are only for features_off.", "validation_error");
    if (body.mode !== "none" && reason === "") throw problem(422, "A reason is required to set an override.", "validation_error");
    const w = workspaceOf(tenantId); // the body is checked first, as the API's schema does, then the workspace
    workspacesMockCalls.push({ op: "ai_override", tenantId, body });
    const next: OpsAIOverride = body.mode === "none" ? { mode: "none", features: [], reason: null, set_at: null, set_by_email: null } : { mode: body.mode, features, reason, set_at: fromNow(0), set_by_email: MOCK_OPERATORS.operator.email ?? null };
    replaceWorkspace({ ...w, ai_override: next });
    return mockResponse(next);
  },
  async getLimits(tenantId: string): Promise<OpsLimits> {
    currentRole();
    workspacesUnavailable();
    return mockResponse(limitsOf(tenantId));
  },
  async putLimits(tenantId: string, body: OpsLimitsWrite): Promise<OpsLimits> {
    requireOperator();
    workspacesUnavailable();
    if (body.reason.trim() === "") throw problem(422, "Enter a reason.", "validation_error");
    const keys = body.limits.map((l) => l.key);
    if (body.limits.length === 0 || new Set(keys).size !== keys.length) throw problem(422, "List each limit once.", "validation_error");
    for (const item of body.limits) {
      const mode = item.mode ?? "alert_only";
      if (item.inherit && (item.limit != null || mode !== "alert_only")) throw problem(422, "inherit cannot be combined with a limit or a mode.", "validation_error");
      if (item.limit != null && limitRefused(item.key, item.limit)) throw problem(422, `${item.key}: limit is out of range or off its step.`, "validation_error");
    }
    const current = limitsOf(tenantId);
    workspacesMockCalls.push({ op: "limits", tenantId, body });
    const limits = current.limits.map((l): OpsLimit => {
      const item = body.limits.find((x) => x.key === l.key);
      if (!item) return l;
      if (item.inherit) return { ...l, limit: null, mode: "alert_only", source: "platform", overridden: false, paused: false };
      const limit = item.limit == null ? null : scaled(item.limit);
      const mode = item.mode ?? "alert_only";
      return { ...l, limit, mode, source: "workspace", overridden: true, paused: limit !== null && mode === "pause" && compare(l.used, limit) >= 0 };
    });
    const next = { ...current, limits };
    workspaceLimits.set(tenantId, next);
    return mockResponse(next);
  },
};
