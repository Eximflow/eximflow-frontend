/**
 * Route protection (plan §2 Auth). Everything except public paths needs a session:
 * - Clerk (NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY set): clerkMiddleware protects the app.
 * - Demo: the `ef_demo_subject` cookie is the session. In mock mode a visitor without one is signed in as
 *   demo_owner automatically (the whole app must be clickable with no backend); in http mode they go to /sign-in.
 * - Production build (NEXT_PUBLIC_DEPLOY_TARGET=production, #6): always Clerk, never the demo proxy. The build is
 *   refused without a live Clerk key, so a missing key here can only fail closed (Clerk errors, nobody signed in).
 */
import { clerkMiddleware, createRouteMatcher } from "@clerk/nextjs/server";
import { NextResponse, type NextRequest } from "next/server";
import { CLERK_PUBLISHABLE_KEY, PUBLIC_PREFIXES, isPublicPath, signInUrl } from "@/lib/auth/config";
import { DEMO_SUBJECT_COOKIE, isDemoSubject } from "@/lib/auth/demo-subjects";
import { isProductionDeploy } from "@/lib/deploy";

const mockMode = process.env.NEXT_PUBLIC_API_MODE !== "http";

function demoProxy(req: NextRequest) {
  const { pathname, search } = req.nextUrl;
  if (isPublicPath(pathname)) return NextResponse.next();
  if (isDemoSubject(req.cookies.get(DEMO_SUBJECT_COOKIE)?.value)) return NextResponse.next();
  if (mockMode) {
    // Auto sign-in: the request continues with the cookie so this very render is signed in too.
    req.cookies.set(DEMO_SUBJECT_COOKIE, "demo_owner");
    const res = NextResponse.next({ request: { headers: req.headers } });
    res.cookies.set(DEMO_SUBJECT_COOKIE, "demo_owner", { path: "/", sameSite: "lax", maxAge: 60 * 60 * 24 * 30 });
    return res;
  }
  return NextResponse.redirect(new URL(signInUrl(pathname + search), req.url));
}

// Exact prefix or a sub-path only: "/s" must not match "/settings" or "/shipments".
const isPublic = createRouteMatcher(PUBLIC_PREFIXES.flatMap((p) => [p, `${p}/(.*)`]));

const clerkProxy = clerkMiddleware(async (auth, req) => {
  if (req.nextUrl.pathname !== "/offline.html" && !isPublic(req)) await auth.protect({ unauthenticatedUrl: new URL(signInUrl(req.nextUrl.pathname + req.nextUrl.search), req.url).toString() });
});

export default isProductionDeploy || CLERK_PUBLISHABLE_KEY ? clerkProxy : demoProxy;

export const config = {
  matcher: [
    // Everything except Next internals, the API proxy and static files.
    "/((?!_next|api|brand|favicon|manifest|sw\\.js|robots\\.txt|.*\\.(?:png|jpg|jpeg|gif|svg|webp|ico|woff2?|css|js|map|txt|json|pdf)$).*)",
  ],
};
