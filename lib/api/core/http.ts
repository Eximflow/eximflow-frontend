import { emitUnauthenticated, getAccessToken, tenantHeaders } from "@/lib/auth/token";
import { getLocaleContext } from "@/lib/locale-context";
import { apiUrl, type Query } from "./config";
import { ApiError, apiErrorFrom, type Problem } from "./errors";
import { applyPortalWorkspace } from "@/lib/api/portals/portal-workspace"; // --- #95 portal workspace

export type Method = "GET" | "POST" | "PUT" | "PATCH" | "DELETE";

export interface RequestOptions {
  binary?: boolean;
  keepalive?: boolean;
  method?: Method;
  query?: Query;
  /** JSON body. */
  body?: unknown;
  /** Multipart body (file uploads). Mutually exclusive with `body`. */
  form?: FormData;
  signal?: AbortSignal;
  /**
   * Sent as `Idempotency-Key` so a retried create is applied once. POSTs get a fresh key unless you pass one
   * (reuse the same key when retrying the same create — `useIdempotencyKey()` does that) or `false`.
   */
  idempotencyKey?: string | false;
  /** Sent as `If-Match` on writes to versioned records (`etagOf(record)`); 412 = someone else changed it. */
  ifMatch?: string;
}

export interface ApiResponse<T> {
  data: T;
  status: number;
  /** The record's version tag from the `ETag` header, if the API sent one. */
  etag: string | null;
  headers: Headers;
}

async function problemFrom(res: Response): Promise<Problem> {
  const base: Problem = { title: res.statusText || "Request failed", status: res.status };
  try {
    const body = (await res.json()) as Partial<Problem>;
    return { ...base, ...body, status: res.status };
  } catch {
    return base; // not JSON
  }
}

/** One call to the EximFlow API (`/api/v1`), with auth, idempotency, preconditions and problem+json errors. */
export async function send<T>(path: string, opts: RequestOptions = {}): Promise<ApiResponse<T>> {
  const method = opts.method ?? "GET";
  const headers: Record<string, string> = { Accept: "application/json", "Accept-Language": getLocaleContext().uiLocale };
  const token = await getAccessToken();
  if (token) headers.Authorization = `Bearer ${token}`;
  // The workspace the person is acting in (workspace switcher). The backend resolves the tenant from the token;
  // the header lets it reject a token/workspace mismatch instead of silently using another workspace.
  Object.assign(headers, tenantHeaders());
  // --- #95 portal workspace: `/portal/*` calls carry X-Portal-Workspace and never the member workspace header.
  applyPortalWorkspace(path, headers);
  if (opts.body !== undefined) headers["Content-Type"] = "application/json";
  if (method === "POST" && opts.idempotencyKey !== false) headers["Idempotency-Key"] = opts.idempotencyKey ?? crypto.randomUUID();
  if (opts.ifMatch) headers["If-Match"] = opts.ifMatch;

  let res: Response;
  try {
    res = await fetch(apiUrl(path, opts.query), {
      method,
      headers,
      body: opts.form ?? (opts.body === undefined ? undefined : JSON.stringify(opts.body)),
      signal: opts.signal,
      ...(opts.keepalive ? { keepalive: true } : {}),
    });
  } catch (err) {
    if (err instanceof DOMException && err.name === "AbortError") throw err;
    throw new ApiError({ title: "Network error", status: 0, detail: null });
  }

  if (!res.ok) {
    const problem = await problemFrom(res);
    if (res.status === 401) emitUnauthenticated(problem);
    throw apiErrorFrom(problem);
  }

  const etag = res.headers.get("ETag");
  if (opts.binary) return { data: (await res.blob()) as T, status: res.status, etag, headers: res.headers };
  const text = res.status === 204 ? "" : await res.text();
  const data = (text ? JSON.parse(text) : undefined) as T;
  return { data, status: res.status, etag, headers: res.headers };
}

/** `send()` without the envelope: the parsed body. */
export async function request<T>(path: string, opts: RequestOptions = {}): Promise<T> {
  return (await send<T>(path, opts)).data;
}
