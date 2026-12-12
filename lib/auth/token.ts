/**
 * The bridge between the signed-in session (React) and the request layer (plain functions).
 * The active AuthProvider registers how to get a bearer token and which workspace is current; `send()` asks for
 * them per call and reports a 401 back so the session can end and send the person to /sign-in.
 *
 * Tokens live in memory only (plan §9). The demo provider keeps the chosen subject in a cookie so a reload keeps
 * you signed in; Clerk refreshes its own tokens.
 */
import type { Problem } from "@/lib/api/core/errors";
import { fakeSubject } from "./demo-subjects";

export type TokenSource = () => Promise<string | null>;

let source: TokenSource = async () => null;
let tenantId: string | null = null;
const unauthenticated = new Set<(problem: Problem) => void>();

export function setTokenSource(fn: TokenSource): () => void {
  source = fn;
  return () => {
    if (source === fn) source = async () => null;
  };
}

export function getAccessToken(): Promise<string | null> {
  return source();
}

/** The workspace (tenant id) requests act in; sent as the workspace header (`X-Tenant-Id`, only via `tenantHeaders()`, currently off). `null` = whatever the token says. */
export function setTenantId(id: string | null): void {
  tenantId = id;
}

export function getTenantId(): string | null {
  return tenantId;
}

/**
 * Whether requests carry the workspace as `X-Tenant-Id`. Off: the API resolves the workspace from the token, does not
 * read the header and does not allow it in CORS, so a cross-origin request with it fails its preflight
 * (docs/build/HTTP_SMOKE.md). Turn on when the backend accepts it.
 */
export const SEND_TENANT_HEADER = false;

/** The workspace header for a request (`{}` when off or no workspace is chosen). */
export function tenantHeaders(): Record<string, string> {
  return SEND_TENANT_HEADER && tenantId ? { "X-Tenant-Id": tenantId } : {};
}

/** Subscribe to 401s from any API call. Returns an unsubscribe function. */
export function onUnauthenticated(fn: (problem: Problem) => void): () => void {
  unauthenticated.add(fn);
  return () => unauthenticated.delete(fn);
}

/** Window event fired with every session expiry, for code that can't import this module. */
export const SESSION_EXPIRED_EVENT = "ef:session-expired";

export function emitUnauthenticated(problem: Problem): void {
  for (const fn of unauthenticated) fn(problem);
  if (typeof window !== "undefined") window.dispatchEvent(new CustomEvent(SESSION_EXPIRED_EVENT, { detail: problem }));
}

/**
 * Session expiry, for code outside the auth provider (e.g. a form that wants to keep a draft before the redirect):
 * the same signal as `onUnauthenticated`, named for what it means. Also fired when the provider signs out.
 */
export const onSessionExpired = onUnauthenticated;

/** Build the demo bearer the backend's fake auth accepts: `fake:<org>:<prefix><person>` (the prefix is per workspace). */
export function demoToken(subject: string, org = DEMO_ORG): string {
  return `fake:${org}:${fakeSubject(subject, org)}`;
}

export const DEMO_ORG = "org_demo_meridian";
