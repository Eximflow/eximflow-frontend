/**
 * `opsRequest()`: one call to the platform console API (`/ops/v1`). The same bearer token, `Accept-Language`,
 * idempotency key and problem+json → `ApiError` mapping as the customer client (`lib/api/core/http.ts`), with the ops
 * base URL. Two differences:
 * - 401 `step_up_required` is not a session end (the console asks for the second factor), so it never fires the
 *   session-expired signal;
 * - the operator gate's own `/me` call passes `quiet401`, so a non-staff token's 401 shows "not found", not a sign-in prompt.
 */
import { apiUrl, type Query } from "@/lib/api/core/config";
import { ApiError, apiErrorFrom, type Problem } from "@/lib/api/core/errors";
import { emitUnauthenticated, getAccessToken } from "@/lib/auth/token";
import { getLocaleContext } from "@/lib/locale-context";
import { opsBaseUrl } from "./config";

export interface OpsRequestOptions {
  method?: "GET" | "POST" | "PUT" | "PATCH" | "DELETE";
  query?: Query;
  body?: unknown;
  signal?: AbortSignal;
  idempotencyKey?: string | false;
  ifMatch?: string;
  /** Don't report a 401 as an ended session (the operator gate decides what a 401 means). */
  quiet401?: boolean;
}

/** The ops API's error codes the console branches on (backend #168). */
export const STEP_UP_REQUIRED = "step_up_required";
export const OPERATOR_ONLY = "operator_only";

export function isStepUpRequired(err: unknown): boolean {
  return err instanceof ApiError && err.status === 401 && err.code === STEP_UP_REQUIRED;
}

export function isOperatorOnly(err: unknown): boolean {
  return err instanceof ApiError && err.status === 403 && err.code === OPERATOR_ONLY;
}

async function problemFrom(res: Response): Promise<Problem> {
  const base: Problem = { title: res.statusText || "Request failed", status: res.status };
  try {
    return { ...base, ...((await res.json()) as Partial<Problem>), status: res.status };
  } catch {
    return base; // not JSON
  }
}

/** `path` without the prefix: `opsRequest("/me")` → `GET {opsBaseUrl}/me`. */
export async function opsRequest<T>(path: string, opts: OpsRequestOptions = {}): Promise<T> {
  const method = opts.method ?? "GET";
  const headers: Record<string, string> = { Accept: "application/json", "Accept-Language": getLocaleContext().uiLocale };
  const token = await getAccessToken();
  if (token) headers.Authorization = `Bearer ${token}`;
  if (opts.body !== undefined) headers["Content-Type"] = "application/json";
  if (method === "POST" && opts.idempotencyKey !== false) headers["Idempotency-Key"] = opts.idempotencyKey ?? crypto.randomUUID();
  if (opts.ifMatch) headers["If-Match"] = opts.ifMatch;

  let res: Response;
  try {
    res = await fetch(apiUrl(path, opts.query, opsBaseUrl), {
      method,
      headers,
      body: opts.body === undefined ? undefined : JSON.stringify(opts.body),
      signal: opts.signal,
    });
  } catch (err) {
    if (err instanceof DOMException && err.name === "AbortError") throw err;
    throw new ApiError({ title: "Network error", status: 0, detail: null });
  }

  if (!res.ok) {
    const problem = await problemFrom(res);
    const error = apiErrorFrom(problem);
    if (res.status === 401 && !opts.quiet401 && error.code !== STEP_UP_REQUIRED) emitUnauthenticated(problem);
    throw error;
  }
  const text = res.status === 204 ? "" : await res.text();
  return (text ? JSON.parse(text) : undefined) as T;
}
