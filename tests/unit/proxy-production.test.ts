import { NextRequest, type NextFetchEvent } from "next/server";
import { afterEach, describe, expect, it, vi } from "vitest";

const LIVE_KEY = "pk_live_Y2xlcmsuZXhhbXBsZS50ZXN0JA";

afterEach(() => {
  vi.unstubAllEnvs();
  vi.resetModules();
});

type ProxyFn = (req: NextRequest, ev: NextFetchEvent) => Promise<Response | null | undefined> | Response | null | undefined;

async function loadProxy(env: Record<string, string | undefined>): Promise<ProxyFn> {
  for (const [k, v] of Object.entries(env)) vi.stubEnv(k, v);
  return (await import("@/proxy")).default as unknown as ProxyFn;
}

const event = { waitUntil: () => {} } as unknown as NextFetchEvent;

function setsDemoCookie(res: Response | null | undefined): boolean {
  return (res?.headers.get("set-cookie") ?? "").includes("ef_demo_subject");
}

describe("AC4: production proxy is Clerk only", () => {
  it("a visitor without a session opening / is redirected to /sign-in and gets no demo cookie", async () => {
    const proxy = await loadProxy({
      NEXT_PUBLIC_DEPLOY_TARGET: "production",
      NEXT_PUBLIC_API_MODE: "http",
      NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY: LIVE_KEY,
      CLERK_SECRET_KEY: "sk_live_synthetic_test_only",
    });
    const res = await proxy(new NextRequest("https://app.example.test/"), event);
    expect(res?.status).toBeGreaterThanOrEqual(300);
    expect(res?.status).toBeLessThan(400);
    expect(new URL(res!.headers.get("location")!).pathname).toBe("/sign-in");
    expect(setsDemoCookie(res)).toBe(false);
  });

  it("never auto-signs in a demo subject, even when the env says mock", async () => {
    // A production build is refused in this state; at runtime the proxy must still fail closed.
    const proxy = await loadProxy({
      NEXT_PUBLIC_DEPLOY_TARGET: "production",
      NEXT_PUBLIC_API_MODE: "mock",
      NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY: LIVE_KEY,
      CLERK_SECRET_KEY: "sk_live_synthetic_test_only",
    });
    const res = await proxy(new NextRequest("https://app.example.test/shipments"), event);
    expect(new URL(res!.headers.get("location")!).pathname).toBe("/sign-in");
    expect(setsDemoCookie(res)).toBe(false);
  });

  it("without a Clerk key it fails closed instead of falling back to the demo proxy", async () => {
    const proxy = await loadProxy({ NEXT_PUBLIC_DEPLOY_TARGET: "production", NEXT_PUBLIC_API_MODE: "mock", NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY: undefined });
    let res: Response | null | undefined;
    try {
      res = await proxy(new NextRequest("https://app.example.test/"), event);
    } catch {
      res = undefined; // Clerk refuses to run without a key: nobody is signed in.
    }
    expect(setsDemoCookie(res)).toBe(false);
    if (res) expect(res.headers.get("x-middleware-next")).toBeNull();
  });
});

describe("AC6: demo builds keep today's proxy", () => {
  it("mock mode without a deploy target auto-signs in demo_owner", async () => {
    const proxy = await loadProxy({ NEXT_PUBLIC_DEPLOY_TARGET: undefined, NEXT_PUBLIC_API_MODE: "mock", NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY: undefined });
    const res = await proxy(new NextRequest("https://app.example.test/"), event);
    expect(setsDemoCookie(res)).toBe(true);
  });
});

it("PWA-001 serves only the exact offline fallback without a session", async () => {
  const proxy = await loadProxy({ NEXT_PUBLIC_DEPLOY_TARGET: "production", NEXT_PUBLIC_API_MODE: "http", NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY: LIVE_KEY, CLERK_SECRET_KEY: "sk_live_synthetic_test_only" });
  for (const path of ["/offline.html", "/offlineXhtml", "/offline.html/private"]) {
    const res = await proxy(new NextRequest("https://app.example.test" + path), event);
    expect(res?.status).toBe(path === "/offline.html" ? 200 : 307);
    expect(setsDemoCookie(res)).toBe(false);
  }
});
