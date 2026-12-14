/**
 * Which auth provider runs, and which paths need no session. Pure constants: shared by proxy.ts (edge),
 * the session provider and tests.
 */
import { isProductionDeploy } from "@/lib/deploy";

export type AuthKind = "clerk" | "demo";

export const CLERK_PUBLISHABLE_KEY = process.env.NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY ?? "";

/**
 * Clerk when its publishable key is set; otherwise the demo sign-in with the backend's fake tokens.
 * A production build is always Clerk (#6): the demo sign-in is never reachable there.
 */
export const authKind: AuthKind = isProductionDeploy || CLERK_PUBLISHABLE_KEY ? "clerk" : "demo";

export const SIGN_IN_PATH = "/sign-in";

/** Paths anyone may open: sign-in/up, invitations, share links and portals (P1/P2), the dev catalogue. */
export const PUBLIC_PREFIXES = ["/sign-in", "/sign-up", "/invitations", "/invite", "/reset", "/share", "/s", "/portal", "/offline", "/dev"] as const;

export function isPublicPath(pathname: string): boolean {
  return pathname === "/offline.html" || PUBLIC_PREFIXES.some((p) => pathname === p || pathname.startsWith(`${p}/`));
}

/** Outside-people portal paths: no member session data (/me, the member event stream) is loaded or opened here (#440). */
export function isPortalPath(pathname: string | null | undefined): boolean {
  if (!pathname) return false;
  return pathname === "/portal" || pathname.startsWith("/portal/");
}

/** A safe in-app return path from `?next=` (never another origin). */
export function safeNext(next: string | null | undefined, fallback = "/"): string {
  if (!next || !next.startsWith("/") || next.startsWith("//") || next.startsWith("/\\")) return fallback;
  if (isPublicPath(next.split("?")[0])) return fallback;
  return next;
}

export function signInUrl(next?: string): string {
  return next && next !== "/" ? `${SIGN_IN_PATH}?next=${encodeURIComponent(next)}` : SIGN_IN_PATH;
}
