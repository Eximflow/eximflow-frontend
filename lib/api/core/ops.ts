/**
 * Call any of the backend's operations by its `operationId` (all 487 in openapi.json), fully typed:
 *
 *   const me    = await callOp("me");
 *   const page  = await callOp("list_parties", { query: { q: "noor", limit: 50 } });
 *   const party = await callOp("update_party", { path: { party_id }, body: { notes }, ifMatch: etagOf(party) });
 *
 * Query keys come from the same id: `opKey("list_parties", init)` → `["parties", "list_parties", {query}]`, so a
 * whole domain is invalidated with `["parties"]` (stream events, mutations) and one operation with its id.
 *
 * Mock mode: a domain registers a handler per operation (`defineMockOp`). In mock mode `callOp` runs the handler;
 * an operation without one fails with a clear "not available in demo" error instead of calling a missing server.
 */
import type { operations } from "@/lib/api/schema";
import { OPERATIONS, type OperationId } from "@/lib/api/operations.gen";
import { getApiMode } from "./config";
import { ApiError } from "./errors";
import { send, type ApiResponse } from "./http";
import type { Args, Extra, JsonBody, PathParams, QueryParams, ResponseOf } from "./typed";
import { fillPath } from "./typed";
import type { Query } from "./config";

export type { OperationId };
export type Op<K extends OperationId> = operations[K];
/** What you pass to an operation: `{path?, query?, body?, form?, ifMatch?, idempotencyKey?, signal?}`. */
export type OpInit<K extends OperationId> = Extra & {
  path?: PathParams<Op<K>>;
  query?: QueryParams<Op<K>>;
  body?: JsonBody<Op<K>>;
  form?: FormData;
};
export type OpArgs<K extends OperationId> = Args<Op<K>>;
/** The JSON an operation returns (200/201/202), `undefined` for 204. */
export type OpResult<K extends OperationId> = ResponseOf<Op<K>>;

export function opMeta(id: OperationId) {
  const row = OPERATIONS[id];
  if (!row) throw new Error(`Unknown operation "${String(id)}": not in openapi.json (run pnpm api:types)`);
  const [method, path, domain, screens] = row;
  return { method, path, domain, screens: screens as readonly string[] };
}

type AnyInit = { path?: unknown; query?: unknown; body?: unknown; form?: FormData } & Extra;
export type MockOpHandler<K extends OperationId> = (init: OpInit<K>) => Promise<OpResult<K>> | OpResult<K>;
const mockHandlers = new Map<OperationId, (init: AnyInit) => unknown>();

/** Register the mock adapter for one operation (mock mode only). Returns an unregister function. */
export function defineMockOp<K extends OperationId>(id: K, handler: MockOpHandler<K>): () => void {
  mockHandlers.set(id, handler as (init: AnyInit) => unknown);
  return () => {
    if (mockHandlers.get(id) === (handler as unknown)) mockHandlers.delete(id);
  };
}

export function hasMockOp(id: OperationId): boolean {
  return mockHandlers.has(id);
}

/** The envelope version of `callOp` (status, ETag). Mock handlers get a 200 envelope with no ETag. */
export async function callOpWithMeta<K extends OperationId>(id: K, ...[init]: OpArgs<K>): Promise<ApiResponse<OpResult<K>>> {
  const meta = opMeta(id);
  const i = (init ?? {}) as AnyInit;
  if (getApiMode() === "mock") {
    const handler = mockHandlers.get(id);
    if (!handler) {
      throw new ApiError({
        title: "Not available in demo",
        status: 501,
        detail: "This part of EximFlow isn't available in the demo workspace yet.",
        details: { code: "mock_missing", operation: id },
      });
    }
    const data = (await handler(i)) as OpResult<K>;
    return { data, status: 200, etag: null, headers: new Headers() };
  }
  return send<OpResult<K>>(fillPath(meta.path, i.path as Record<string, unknown> | undefined), {
    method: meta.method,
    // A form can report its final draft outcome during pagehide.
    keepalive: id === "record_ai_draft_outcome",
    query: i.query as Query | undefined,
    body: i.body,
    form: i.form,
    signal: i.signal,
    idempotencyKey: i.idempotencyKey,
    ifMatch: i.ifMatch,
  });
}

export async function callOp<K extends OperationId>(id: K, ...args: OpArgs<K>): Promise<OpResult<K>> {
  return (await callOpWithMeta(id, ...args)).data;
}

function compact(obj: Record<string, unknown> | undefined): Record<string, unknown> | undefined {
  if (!obj) return undefined;
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(obj)) if (v !== undefined && v !== null && v !== "") out[k] = v;
  return Object.keys(out).length ? out : undefined;
}

/**
 * The query key for an operation + params: `[domain, operationId, {path, query}]` (empty parts dropped).
 * Stable for equal params regardless of key order (TanStack hashes objects by sorted keys).
 */
export function opKey<K extends OperationId>(id: K, init?: { path?: unknown; query?: unknown }): readonly unknown[] {
  const { domain } = opMeta(id);
  const params = compact({ path: compact(init?.path as Record<string, unknown>), query: compact(init?.query as Record<string, unknown>) });
  return params ? [domain, id, params] : [domain, id];
}

/** The key prefix for every query of a domain: `domainKey("parties")` → `["parties"]`. */
export function domainKey(domain: string): readonly [string] {
  return [domain];
}

/** `callOp` without the per-operation argument check, for generic code (hooks) that already typed its input. */
export const callOpLoose = callOp as unknown as (id: OperationId, init?: unknown) => Promise<unknown>;
