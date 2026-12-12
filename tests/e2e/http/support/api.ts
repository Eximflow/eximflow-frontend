/**
 * A small typed client for the backend, signed in as a demo person with the fake bearer. Use it to **arrange** the
 * data a test needs and to **assert** results; never to perform the action under test (that goes through the UI).
 *
 *   const owner = api("meridian", "owner");
 *   const party = await owner.post("/parties", { body: { legal_name: uniq("Party"), roles: ["customer"] } });
 *   const page = await owner.get("/parties", { query: { q: "Demo Noor" } });
 *   const res = await owner.raw("PATCH", `/parties/${id}`, { body, ifMatch: etag }); // status checks
 *
 * Paths are written without `/api/v1` (it lives in E2E_API_URL); path, query, body and response types come from
 * `lib/api/schema.d.ts` like the app's own client (`lib/api/core/typed.ts`).
 */
import type { paths } from "@/lib/api/schema";
import type { Args, PathsFor, ResponseOf } from "@/lib/api/core/typed";
import { E2E_API_URL } from "./env";
import { fakeToken, type Person, type Workspace } from "./workspaces";

type Verb = "get" | "post" | "put" | "patch" | "delete";
type Method = Uppercase<Verb>;
type Op<P extends string, V extends Verb> = NonNullable<paths[`/api/v1${P}` & keyof paths][V]>;

export interface HeaderOptions {
  /** Sent as `If-Match` (an ETag from a previous read). */
  ifMatch?: string;
  /** Sent as `Idempotency-Key`. */
  idempotencyKey?: string;
  /** A JSON body is coming (adds `Content-Type`). */
  json?: boolean;
}

/** The headers of a backend call: the fake bearer, plus `If-Match` / `Idempotency-Key` only when given. */
export function buildHeaders(token: string, opts: HeaderOptions = {}): Record<string, string> {
  const headers: Record<string, string> = { Accept: "application/json", Authorization: `Bearer ${token}` };
  if (opts.json) headers["Content-Type"] = "application/json";
  if (opts.ifMatch) headers["If-Match"] = opts.ifMatch;
  if (opts.idempotencyKey) headers["Idempotency-Key"] = opts.idempotencyKey;
  return headers;
}

/** `/parties/{party_id}` + `{ party_id: "x" }` → `/parties/x` (each value URL-encoded). */
export function fillPath(template: string, params?: Record<string, unknown>): string {
  return template.replace(/\{([^}]+)\}/g, (_, name: string) => {
    const v = params?.[name];
    if (v === undefined || v === null) throw new Error(`Missing path parameter "${name}" for ${template}`);
    return encodeURIComponent(String(v));
  });
}

export interface RawInit extends Omit<HeaderOptions, "json"> {
  path?: Record<string, unknown>;
  query?: Record<string, unknown>;
  body?: unknown;
}

export interface RawResponse<T = unknown> {
  status: number;
  ok: boolean;
  headers: Headers;
  /** Parsed JSON, or the text when the body isn't JSON, or `null` when empty. */
  body: T;
}

/** A non-2xx answer from a typed call (the problem details are on `body`). */
export class E2eApiError extends Error {
  constructor(
    readonly method: string,
    readonly url: string,
    readonly status: number,
    readonly body: unknown,
  ) {
    super(`${method} ${url} answered ${status}: ${typeof body === "string" ? body : JSON.stringify(body)}`);
    this.name = "E2eApiError";
  }
}

export interface ApiClientOptions {
  baseUrl?: string;
  fetch?: typeof fetch;
}

type Typed<V extends Verb> = <P extends PathsFor<V>>(path: P, ...[init]: Args<Op<P, V>>) => Promise<ResponseOf<Op<P, V>>>;

export interface E2eApi {
  /** The bearer this client sends. */
  token: string;
  get: Typed<"get">;
  post: Typed<"post">;
  put: Typed<"put">;
  patch: Typed<"patch">;
  delete: Typed<"delete">;
  /** Any call, any status: for asserting refusals (403, 409, 412) and reading headers such as `ETag`. */
  raw<T = unknown>(method: Method, path: string, init?: RawInit): Promise<RawResponse<T>>;
}

function urlOf(base: string, path: string, init?: RawInit): string {
  const url = new URL(base.replace(/\/$/, "") + fillPath(path, init?.path));
  for (const [k, v] of Object.entries(init?.query ?? {})) {
    if (v === undefined || v === null || v === "") continue;
    if (Array.isArray(v)) for (const item of v) url.searchParams.append(k, String(item));
    else url.searchParams.set(k, String(v));
  }
  return url.toString();
}

/** A backend client acting as `person` in `workspace` (bearer `fake:<org>:<prefix><person>`). */
export function api(workspace: Workspace, person: Person, options: ApiClientOptions = {}): E2eApi {
  const token = fakeToken(workspace, person);
  const base = options.baseUrl ?? E2E_API_URL;
  const doFetch = options.fetch ?? fetch;

  async function raw<T = unknown>(method: Method, path: string, init?: RawInit): Promise<RawResponse<T>> {
    const hasBody = init?.body !== undefined;
    const res = await doFetch(urlOf(base, path, init), {
      method,
      headers: buildHeaders(token, { ifMatch: init?.ifMatch, idempotencyKey: init?.idempotencyKey, json: hasBody }),
      body: hasBody ? JSON.stringify(init?.body) : undefined,
    });
    const text = await res.text();
    let body: unknown = null;
    if (text) {
      try {
        body = JSON.parse(text);
      } catch {
        body = text;
      }
    }
    return { status: res.status, ok: res.ok, headers: res.headers, body: body as T };
  }

  const typed =
    (method: Method) =>
    async (path: string, init?: RawInit): Promise<never> => {
      const res = await raw(method, path, init);
      if (!res.ok) throw new E2eApiError(method, urlOf(base, path, init), res.status, res.body);
      return res.body as never;
    };

  return {
    token,
    get: typed("GET") as Typed<"get">,
    post: typed("POST") as Typed<"post">,
    put: typed("PUT") as Typed<"put">,
    patch: typed("PATCH") as Typed<"patch">,
    delete: typed("DELETE") as Typed<"delete">,
    raw,
  };
}
