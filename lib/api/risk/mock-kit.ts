/**
 * Shared helpers for the mock backends of the risk, claims, share-link and portal domains: the acting person,
 * problem+json errors exactly as the API raises them (403, 404, 409, 410, 412, 422, 428), idempotent creates,
 * stream events and a latency-wrapped `run`. Synchronous state functions throw; adapters wrap them in `run`.
 */
import { apiErrorFrom, type Dependent, type Problem, type ValidationIssue } from "@/lib/api/core/errors";
import { mockResponse } from "@/lib/api/core/mock";
import { versionOf } from "@/lib/api/core/etag";
import { emitMockStreamEvent } from "@/lib/api/stream/mock";
import { currentDemo, DEMO_IDENTITIES, type DemoIdentity, type DemoSubject } from "@/lib/auth/demo";
import { ROLE_PERMISSIONS, type Role } from "@/lib/permissions-map";

/* ---------------- the acting person ---------------- */

/**
 * Permissions the backend adds with these modules that `lib/permissions-map.ts` (mock roles) doesn't carry yet:
 * `screening:decide` (owner, finance; ADR 0235), `screening:authorise` (owners; ADR 0234 §5) and `claims:settle`
 * (owner, finance).
 */
export type RiskPermission = "screening:decide" | "screening:authorise" | "claims:settle";

const EXTRA: Partial<Record<Role, readonly RiskPermission[]>> = {
  owner: ["screening:decide", "screening:authorise", "claims:settle"],
  finance: ["screening:decide", "claims:settle"],
};

/** A role's permissions including the P1 ones above. */
export function riskPermissionsFor(role: Role): readonly string[] {
  return [...ROLE_PERMISSIONS[role], ...(EXTRA[role] ?? [])];
}

export interface MockActor {
  id: string;
  name: string;
  role: Role;
  permissions: readonly string[];
}

const actorOf = (i: DemoIdentity): MockActor => ({ id: i.userId, name: i.name, role: i.role, permissions: riskPermissionsFor(i.role) });

let override: MockActor | null = null;

/** Who the mock answers as: an override (tests, "view as"), else the signed-in demo person, else the owner. */
export function actingAs(): MockActor {
  return override ?? actorOf(currentDemo()?.identity ?? DEMO_IDENTITIES.demo_owner);
}

/** Act as another demo person in every risk/claims/share-link mock. `null` = the signed-in demo person again. */
export function setRiskMockActor(who: DemoSubject | MockActor | null): void {
  override = who === null ? null : typeof who === "string" ? actorOf(DEMO_IDENTITIES[who]) : who;
}

/* ---------------- errors ---------------- */

export function fail(status: number, title: string, detail: string, details?: Record<string, unknown>, errors?: ValidationIssue[]): never {
  const problem: Problem = { title, status, detail, details: details ?? null, errors: errors ?? null, code: typeof details?.code === "string" ? details.code : undefined };
  throw apiErrorFrom(problem);
}

export function notFound(what: string): never {
  return fail(404, "Not found", `${what} not found.`);
}

export function need(permission: string, detail = "Your role doesn't allow this."): void {
  if (!actingAs().permissions.includes(permission)) fail(403, "Forbidden", detail, { permission });
}

export function needIfMatch(ifMatch: string | undefined | null): asserts ifMatch is string {
  if (!ifMatch) fail(428, "Precondition required", "Reload the record before changing it.", { code: "precondition_required" });
}

/** 412 when the If-Match version isn't the record's current one. */
export function checkVersion(record: { version: number }, ifMatch: string | undefined | null): void {
  needIfMatch(ifMatch);
  if (versionOf(ifMatch) !== record.version) {
    fail(412, "The record changed since you loaded it", "Someone changed this record after you loaded it. Reload and try again.", { current_version: record.version });
  }
}

export interface Issue {
  field: string;
  code: string;
  msg: string;
}

/** 422 with one issue per field (`loc` like the API: ["body", "claimed", "amount"]). `details.code` = first code. */
export function invalid(issues: readonly Issue[]): never {
  const errors: ValidationIssue[] = issues.map((i) => ({ loc: ["body", ...i.field.split(".").map((p) => (/^\d+$/.test(p) ? Number(p) : p))], msg: i.msg, type: i.code }));
  return fail(422, "Some fields need attention", issues[0]?.msg ?? "Some fields need attention.", { code: issues[0]?.code ?? "validation_error", codes: issues.map((i) => i.code) }, errors);
}

/** 409 with a stable code (a state guard refused the change). */
export function refuse(code: string, detail: string, extra: Record<string, unknown> = {}): never {
  return fail(409, "Not allowed now", detail, { code, ...extra });
}

/** 409 has_dependents listing the open work that still uses the record. */
export function hasDependents(detail: string, dependents: Dependent[]): never {
  return fail(409, "Still in use", detail, { code: "has_dependents", dependents });
}

export function archivedRefusal(what: string): never {
  return fail(409, "Archived", `This ${what} is archived. Restore it to change it.`, { code: "subject_archived" });
}

/* ---------------- idempotency, ids, events ---------------- */

export function createIdempotency() {
  const seen = new Map<string, unknown>();
  return {
    run<T>(key: string | undefined, make: () => T): T {
      if (!key) return make();
      if (seen.has(key)) return structuredClone(seen.get(key)) as T;
      const out = make();
      seen.set(key, structuredClone(out));
      return out;
    },
    clear: () => seen.clear(),
  };
}

let seq = 0;
/** Deterministic-enough synthetic uuid-shaped id for records created in the demo. */
export function newId(): string {
  seq += 1;
  const rand = Math.floor(Math.random() * 0xffffffff).toString(16).padStart(8, "0");
  return `0190f0d4-${String(seq).padStart(4, "0")}-7000-9000-${rand}0000`;
}

export const nowIso = () => new Date().toISOString();
export const todayIso = () => new Date().toISOString().slice(0, 10);

/** Tell other open screens, as the real stream would. */
export function emit(type: string, subjectType: string, subjectId: string, payload: Record<string, unknown> = {}): void {
  emitMockStreamEvent({ type, subject_type: subjectType, subject_id: subjectId, actor_type: "user", actor_id: actingAs().id, payload });
}

/** Run a state call after the simulated latency, returning a deep copy. Errors reject the promise. */
export async function run<T>(fn: () => T): Promise<T> {
  await mockResponse(null);
  const out = fn();
  return out === undefined ? out : structuredClone(out);
}

/** Cursor page over an in-memory list (opaque cursor = offset), as list endpoints answer. */
export function pageOf<T>(items: readonly T[], cursor?: string | null, limit?: number | null): { items: T[]; next_cursor: string | null } {
  const size = Math.max(1, Math.min(limit ?? 50, 200));
  const start = cursor ? Math.max(0, Number.parseInt(cursor, 10) || 0) : 0;
  const slice = items.slice(start, start + size);
  return { items: structuredClone(slice), next_cursor: start + size < items.length ? String(start + size) : null };
}

/** Case-insensitive "contains" across a few string fields. */
export function matches(q: string | null | undefined, ...fields: (string | null | undefined)[]): boolean {
  if (!q?.trim()) return true;
  const needle = q.trim().toLowerCase();
  return fields.some((f) => (f ?? "").toLowerCase().includes(needle));
}

/** A copy of `obj` without `keys`. */
export function omit<T extends object, K extends keyof T>(obj: T, keys: readonly K[]): Omit<T, K> {
  const out = { ...obj };
  for (const k of keys) delete out[k];
  return out;
}
