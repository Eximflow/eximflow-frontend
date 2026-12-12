import { isProductionDeploy } from "@/lib/deploy";

export type ApiMode = "mock" | "http";

/**
 * Legacy switch for domains that still have a mock adapter (see docs/frontend-patterns.md, "Mocks that remain").
 * Rewired domains (parties, shipments list, shared records, shell) always call the API and ignore it.
 */
export const apiMode: ApiMode = isProductionDeploy || process.env.NEXT_PUBLIC_API_MODE === "http" ? "http" : "mock";

/**
 * Base URL of the backend's `/api/v1`.
 * - Same origin (default `/api/v1`): next.config rewrites it to `API_PROXY_TARGET`, so any dev port works without CORS.
 * - Absolute (`http://localhost:8000/api/v1`): the browser calls the API directly; the API must allow the origin (CORS).
 */
export const apiBaseUrl = (process.env.NEXT_PUBLIC_API_URL || "/api/v1").replace(/\/$/, "");

let modeOverride: ApiMode | null = null;

/**
 * The mode new code reads (typed operations, stream, auth). Tests and the dev catalogue can override it.
 * A production build (NEXT_PUBLIC_DEPLOY_TARGET=production) is always `http` (#6: fail closed).
 */
export function getApiMode(): ApiMode {
  if (isProductionDeploy) return "http";
  return modeOverride ?? apiMode;
}

/** Override the mode (tests, `(dev)` catalogue). `null` restores the env setting. Ignored in a production build. */
export function setApiMode(mode: ApiMode | null): void {
  if (isProductionDeploy) return;
  modeOverride = mode;
}

export const mockLatencyMs = Number(process.env.NEXT_PUBLIC_MOCK_LATENCY_MS ?? 250);

/** Pick the adapter for the configured mode (legacy mock domains only). */
export function pickAdapter<T>(adapters: { mock: T; http: T }): T {
  return apiMode === "http" ? adapters.http : adapters.mock;
}

export type QueryValue = string | number | boolean | undefined | null | readonly (string | number)[];
export type Query = Record<string, QueryValue>;

function origin(): string {
  return typeof window === "undefined" ? "http://localhost" : window.location.origin;
}

/** Absolute URL for an API path (`/parties`), with empty query values dropped and arrays repeated (`?status=a&status=b`). */
export function apiUrl(path: string, query?: Query, base = apiBaseUrl): string {
  const url = new URL(base + path, origin());
  for (const [k, v] of Object.entries(query ?? {})) {
    if (v === undefined || v === null || v === "") continue;
    if (Array.isArray(v)) for (const item of v) url.searchParams.append(k, String(item));
    else url.searchParams.set(k, String(v));
  }
  return url.toString();
}
