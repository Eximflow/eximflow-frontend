/**
 * Shared mock-adapter plumbing for the setup domains (settings, onboarding, data in/out): who is acting,
 * permission checks, ETag/If-Match guards, problem+json errors and the in-memory audit log every write
 * appends to. Mirrors the backend's rules so mock mode behaves like the API (403 / 409 / 412 / 422 / 428).
 */
import { apiErrorFrom, type ApiError, type Dependent, type ValidationIssue } from "@/lib/api/core/errors";
import { versionOf } from "@/lib/api/core/etag";
import type { Schema } from "@/lib/api/core/typed";
import { recordAuditMock, resetAuditMock } from "@/lib/api/audit";
import type { Subject } from "@/lib/api/core/keys";
import { currentDemo, DEMO_IDENTITIES } from "@/lib/auth/demo";
import { setupCopyReady } from "./copy";
import { missingPermissionText, permissionsFor, type Permission, type Role } from "@/lib/api/roles/logic";

/* ---------------------------------------------------------------- ids and time */

let uuidSeq = 0;
/** A UUID-shaped synthetic id (deterministic prefix keeps fixtures readable in tests). */
export function mockUuid(): string {
  if (typeof crypto !== "undefined" && "randomUUID" in crypto) return crypto.randomUUID();
  uuidSeq += 1;
  return `00000000-0000-4000-8000-${String(uuidSeq).padStart(12, "0")}`;
}

/** Stable UUID for fixtures: `fixtureId(7, 3)` → "00000007-0000-4000-8000-000000000003". */
export function fixtureId(domain: number, n: number): string {
  return `${String(domain).padStart(8, "0")}-0000-4000-8000-${String(n).padStart(12, "0")}`;
}

export function nowIso(): string {
  return new Date().toISOString();
}

export function todayIso(): string {
  return new Date().toISOString().slice(0, 10);
}

/* ---------------------------------------------------------------- acting person */

export interface MockActor {
  user_id: string;
  membership_id: string;
  full_name: string;
  email: string;
  role: Role;
}

/** Membership id paired with a demo user id (same tail, `…-7000-a000-…`). */
export function membershipIdFor(userId: string): string {
  return userId.replace("-7000-8000-", "-7000-a000-");
}

const TEAM = ["demo_owner", "demo_admin", "demo_ops", "demo_ops2", "demo_sales", "demo_purchasing", "demo_finance", "demo_viewer"] as const;
/** Fixture person n (1–8 are the demo sign-in people in F0 core's order; 9+ are extra colleagues). */
export function memberUserId(n: number): string {
  return n >= 1 && n <= TEAM.length ? DEMO_IDENTITIES[TEAM[n - 1]].userId : fixtureId(1, n);
}
export function memberMembershipId(n: number): string {
  return membershipIdFor(memberUserId(n));
}

const owner = DEMO_IDENTITIES.demo_owner;
/** Asha, the demo owner of Meridian Exports (synthetic; F0 core's `demo_owner`). */
export const DEFAULT_ACTOR: MockActor = { user_id: owner.userId, membership_id: membershipIdFor(owner.userId), full_name: owner.name, email: owner.email, role: owner.role };

let override: Partial<MockActor> | null = null;

/** Who is acting: an explicit `setMockActor` override, else whoever is signed in to the demo, else the owner. */
export function mockActor(): MockActor {
  const demo = currentDemo()?.identity;
  const base: MockActor = demo ? { user_id: demo.userId, membership_id: membershipIdFor(demo.userId), full_name: demo.name, email: demo.email, role: demo.role } : DEFAULT_ACTOR;
  return override ? { ...base, ...override } : base;
}

/** Act as someone else in mock mode (tests, the dev catalogue's role switcher). `null` follows the demo sign-in again. */
export function setMockActor(next: Partial<MockActor> | null): void {
  override = next ? { ...(override ?? {}), ...next } : null;
}

export function actorCan(permission: Permission): boolean {
  return permissionsFor(mockActor().role).has(permission);
}

/* ---------------------------------------------------------------- errors */

export function problem(status: number, detail: string, extra: { code?: string; title?: string; details?: Record<string, unknown>; errors?: ValidationIssue[] } = {}): ApiError {
  const titles: Record<number, string> = { 403: "Forbidden", 404: "Not found", 409: "Conflict", 412: "Precondition failed", 413: "Too large", 415: "Unsupported file", 422: "Unprocessable", 428: "Precondition required" };
  return apiErrorFrom({
    title: extra.title ?? titles[status] ?? "Request failed",
    status,
    detail,
    details: extra.code || extra.details ? { ...(extra.details ?? {}), ...(extra.code ? { code: extra.code } : {}) } : null,
    errors: extra.errors ?? null,
  });
}

/** 403 naming the missing permission in plain words (plan §5.8). */
export function requirePermission(permission: Permission): void {
  if (!actorCan(permission)) throw problem(403, missingPermissionText(permission), { code: "permission_denied", details: { permission } });
}

/** 422 on one field (`fieldErrors[field]` in the UI). */
export function invalidField(field: string, msg: string, code = "invalid"): ApiError {
  return problem(422, msg, { code, details: { field }, errors: [{ loc: ["body", field], msg, type: code }] });
}

export function notFound(what: string): ApiError {
  return problem(404, `${what} not found.`);
}

/** 409 `has_dependents` with the open work that still uses the record. */
export function hasDependents(detail: string, dependents: Dependent[]): ApiError {
  return problem(409, detail, { code: "has_dependents", details: { dependents } });
}

/* ---------------------------------------------------------------- versions */

/**
 * The backend's `ensure_version`: a write to a versioned record without `If-Match` is a 428 (a UI bug),
 * a stale one a 412 with the current version so the conflict dialog can reload it.
 */
export function checkIfMatch(current: number, ifMatch: string | number | null | undefined, { required = true } = {}): void {
  if (ifMatch === undefined || ifMatch === null || ifMatch === "") {
    if (required) throw problem(428, "This change needs the record's version (If-Match). Reload and try again.", { code: "precondition_required" });
    return;
  }
  const expected = typeof ifMatch === "number" ? ifMatch : versionOf(ifMatch);
  if (expected !== current) {
    throw problem(412, "Someone changed this record after you loaded it. Reload and try again.", {
      title: "The record changed since you loaded it",
      code: "version_mismatch",
      details: { current_version: current },
    });
  }
}

/* ---------------------------------------------------------------- latency + copies */

/** Simulated latency (0 in tests) and a deep copy so callers can't mutate the store. */
export async function respond<T>(value: T): Promise<T> {
  // Validation and refusal copy comes from the lazily loaded `settings` catalogue (#133): have it before answering.
  const copy = setupCopyReady();
  if (copy) await copy;
  const ms = Number(process.env.NEXT_PUBLIC_MOCK_LATENCY_MS ?? 250);
  if (ms > 0) await new Promise((r) => setTimeout(r, ms));
  return value === undefined ? value : structuredClone(value);
}

/** Run a mutation after latency so a thrown error arrives like a server answer. */
export async function act<T>(fn: () => T): Promise<T> {
  await respond(undefined);
  return structuredClone(fn());
}

/** One cursor page, the way every list endpoint answers (opaque cursor = offset). */
export function pageOf<T>(items: readonly T[], cursor?: string | null, limit?: number | null): { items: T[]; next_cursor: string | null } {
  const size = Math.max(1, Math.min(limit ?? 50, 200));
  const start = cursor ? Math.max(0, Number.parseInt(cursor, 10) || 0) : 0;
  const slice = items.slice(start, start + size);
  return { items: structuredClone(slice), next_cursor: start + size < items.length ? String(start + size) : null };
}

/* ---------------------------------------------------------------- audit log */

export type AuditEntry = Schema<"AuditEntryRead">;
export type FieldChange = Schema<"FieldChangeRead">;

type AuditListener = (entry: AuditEntry) => void;
let auditRows: AuditEntry[] = [];
let auditSeed: () => AuditEntry[] = () => [];
const auditListeners = new Set<AuditListener>();

/** Fixtures for the audit log (set by the audit domain so a reset restores them). */
export function seedMockAudit(seed: () => AuditEntry[]): void {
  auditSeed = seed;
  auditRows = seed();
}

export function resetMockAudit(): void {
  auditRows = auditSeed();
}

export function mockAuditRows(): AuditEntry[] {
  return auditRows;
}

export function onMockAudit(fn: AuditListener): () => void {
  auditListeners.add(fn);
  return () => auditListeners.delete(fn);
}

/** Field-level diff between two snapshots of the fields that changed (masked fields never carry values). */
export function diffOf(before: Record<string, unknown>, after: Record<string, unknown>, labels: Record<string, string> = {}, masked: readonly string[] = []): FieldChange[] {
  const keys = new Set([...Object.keys(before), ...Object.keys(after)]);
  const out: FieldChange[] = [];
  for (const k of keys) {
    if (JSON.stringify(before[k] ?? null) === JSON.stringify(after[k] ?? null)) continue;
    const label = labels[k] ?? k.replace(/_/g, " ").replace(/^./, (c) => c.toUpperCase());
    out.push(masked.includes(k) ? { field: k, label, masked: true } : { field: k, label, masked: false, old: before[k] ?? null, new: after[k] ?? null });
  }
  return out;
}

/** Append one audit row as the acting person (every mock write calls this, like the backend). */
export function audit(entry: { subject_type: string; subject_id: string | null; action: "create" | "update" | "delete" | "restore" | string; summary: string; diffs?: FieldChange[]; actor_type?: "human" | "ai" | "system" }): AuditEntry {
  const row: AuditEntry = {
    id: mockUuid(),
    action: entry.action,
    actor_id: entry.actor_type && entry.actor_type !== "human" ? null : mockActor().user_id,
    actor_type: entry.actor_type ?? "human",
    ai_run_id: null,
    changes: Object.fromEntries((entry.diffs ?? []).map((d) => [d.field, d.masked ? "***" : d.new])),
    created_at: nowIso(),
    diffs: entry.diffs ?? [],
    subject_id: entry.subject_id,
    subject_type: entry.subject_type,
    summary: entry.summary,
  };
  auditRows = [row, ...auditRows];
  auditListeners.forEach((fn) => fn(row));
  // The record's History drawer (F0 patterns, W-06) reads its own trail: put the change there too.
  if (entry.subject_id) recordAuditMock({ type: entry.subject_type as Subject["type"], id: entry.subject_id }, row.diffs, { actor: row.actor_id ?? undefined, actor_type: row.actor_type, summary: entry.summary, action: entry.action });
  return row;
}

/* ---------------------------------------------------------------- tables */

const resetters = new Set<() => void>();

/** Restore every setup domain's fixtures, the audit log and the acting person (tests, "Reset demo"). */
export function resetSetupMocks(): void {
  resetters.forEach((fn) => fn());
  resetMockAudit();
  resetAuditMock();
  setMockActor(null);
}

/** Register extra state a domain must reset with the rest (counters, singletons). */
export function onMockReset(fn: () => void): void {
  resetters.add(fn);
}

/**
 * An in-memory table for one mock domain. Rows are replaced, never mutated in place, and `reset()` restores
 * the seed (registered with `resetSetupMocks`).
 */
export function mockTable<T>(seed: () => T[], label: string, keyOf: (row: T) => string = (r) => (r as { id: string }).id) {
  let rows = seed();
  const t = {
    all(): T[] {
      return rows;
    },
    find(key: string): T {
      const row = rows.find((r) => keyOf(r) === key);
      if (!row) throw notFound(label);
      return row;
    },
    maybe(key: string): T | undefined {
      return rows.find((r) => keyOf(r) === key);
    },
    insert(row: T): T {
      rows = [row, ...rows];
      return row;
    },
    append(row: T): T {
      rows = [...rows, row];
      return row;
    },
    put(row: T): T {
      rows = rows.map((r) => (keyOf(r) === keyOf(row) ? row : r));
      return row;
    },
    update(predicate: (row: T) => boolean, fn: (row: T) => T): void {
      rows = rows.map((r) => (predicate(r) ? fn(r) : r));
    },
    remove(key: string): void {
      rows = rows.filter((r) => keyOf(r) !== key);
    },
    replaceAll(next: T[]): void {
      rows = next;
    },
    reset(): void {
      rows = seed();
    },
  };
  onMockReset(t.reset);
  return t;
}

export type MockTable<T> = ReturnType<typeof mockTable<T>>;

/** Live (not archived) rows. */
export function live<T extends { archived_at?: string | null }>(rows: readonly T[]): T[] {
  return rows.filter((r) => !r.archived_at);
}

/** Only owners and admins may list archived records (`records:archived`, ADR 0074). */
export function checkIncludeArchived(include: boolean | null | undefined): void {
  if (include) requirePermission("records:archived");
}

/* ---------------------------------------------------------------- workspace facts other mocks read */

let home = { country: "IN", base_currency: "INR", fiscal_year_start_month: 4, timezone: "Asia/Kolkata", name: "Meridian Exports" };
const HOME_DEFAULT = { ...home };

/** The demo workspace's home facts (the workspace mock keeps them in sync with `PATCH /workspace`). */
export function mockHome(): typeof home {
  return home;
}

export function setMockHome(next: Partial<typeof home>): void {
  home = { ...home, ...next };
}

onMockReset(() => {
  home = { ...HOME_DEFAULT };
});
