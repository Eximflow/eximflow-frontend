import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { setApiMode } from "@/lib/api/core/config";
import { securityApi } from "@/lib/api/security";

const policy = { require_two_factor: false, session_two_factor: true, sso: "Single sign-on is set up by support." };

beforeEach(() => setApiMode("http"));
afterEach(() => {
  setApiMode(null);
  vi.unstubAllGlobals();
});

describe("security http adapter", () => {
  it("ac5_http_adapter_uses_the_contract_paths", async () => {
    const calls: { url: string; init: RequestInit }[] = [];
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string, init: RequestInit) => {
        calls.push({ url, init });
        const body = init.method === "PUT" ? { ...policy, ...JSON.parse(String(init.body)) } : policy;
        return new Response(JSON.stringify(body), { status: 200, headers: { "content-type": "application/json" } });
      }),
    );
    expect(await securityApi().policy()).toEqual(policy);
    expect(await securityApi().savePolicy({ require_two_factor: true })).toMatchObject({ require_two_factor: true });
    expect(calls[0].url).toMatch(/\/api\/v1\/workspace\/security$/);
    expect(calls[0].init.method ?? "GET").toBe("GET");
    expect(calls[1].url).toMatch(/\/api\/v1\/workspace\/security$/);
    expect(calls[1].init.method).toBe("PUT");
    expect(JSON.parse(String(calls[1].init.body))).toEqual({ require_two_factor: true });
    expect(new Headers(calls[1].init.headers).has("If-Match")).toBe(false);
  });
});
