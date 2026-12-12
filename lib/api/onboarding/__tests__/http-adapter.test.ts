/** Onboarding on the backend's operations (ticket #29): the http adapter. */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { setApiMode } from "@/lib/api/core/config";
import { setCurrentDemo } from "@/lib/auth/demo";
import { onboardingHttp } from "../http";

type Call = { url: string; method: string; body: string | undefined; headers: Headers };

function stubFetch() {
  const calls: Call[] = [];
  vi.stubGlobal(
    "fetch",
    vi.fn(async (input: string | Request, init?: RequestInit) => {
      const url = typeof input === "string" ? input : input.url;
      calls.push({ url, method: (init?.method ?? "GET").toUpperCase(), body: init?.body ? String(init.body) : undefined, headers: new Headers(init?.headers) });
      return new Response(JSON.stringify({ steps: [], next_step: null, done: 0, skipped: 0, total: 0, finished: false, checklist: { dismissed: false, done: 0, total: 0, items: [] } }), { status: 200, headers: { "content-type": "application/json" } });
    }),
  );
  return calls;
}

beforeEach(() => {
  setApiMode("http");
  setCurrentDemo("demo_owner");
});
afterEach(() => {
  setApiMode(null);
  setCurrentDemo(null);
  vi.unstubAllGlobals();
});

describe("onboarding http adapter", () => {
  it("AC1 calls the five onboarding operations", async () => {
    const calls = stubFetch();
    await onboardingHttp.get();
    await onboardingHttp.complete("bank");
    await onboardingHttp.skip("data_import");
    await onboardingHttp.dismiss();
    await onboardingHttp.restore();
    expect(calls.map((c) => `${c.method} ${new URL(c.url, "http://x").pathname}`)).toEqual([
      "GET /api/v1/onboarding",
      "POST /api/v1/onboarding/steps/bank/complete",
      "POST /api/v1/onboarding/steps/data_import/skip",
      "POST /api/v1/onboarding/checklist/dismiss",
      "POST /api/v1/onboarding/checklist/restore",
    ]);
    for (const c of calls) {
      expect(c.body).toBeUndefined();
      expect(c.headers.has("if-match")).toBe(false);
    }
  });
});
