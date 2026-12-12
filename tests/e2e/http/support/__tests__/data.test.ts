import { describe, expect, it, vi } from "vitest";
import { aiOff } from "../ai";
import { uniq } from "../data";

describe("uniq", () => {
  it("is <label> E2E <timestamp36>", () => {
    const t = Date.UTC(2030, 0, 1);
    expect(uniq("Party", () => t)).toBe(`Party E2E ${t.toString(36)}`);
  });

  it("never repeats, even within one millisecond", () => {
    const now = () => 1_000;
    const names = new Set(Array.from({ length: 50 }, () => uniq("Same", now)));
    expect(names.size).toBe(50);
  });
});

describe("aiOff", () => {
  it("turns AI off for the workspace as its owner and restores the previous mode", async () => {
    const calls: { url: string; method?: string; body?: string; auth?: string }[] = [];
    const fetch = vi.fn(async (url: string | URL | Request, init?: RequestInit) => {
      calls.push({ url: String(url), method: init?.method, body: init?.body as string | undefined, auth: (init?.headers as Record<string, string>).Authorization });
      return new Response(JSON.stringify({ workspace_mode: "shadow" }), { status: 200 });
    }) as unknown as typeof globalThis.fetch;
    const restore = await aiOff("nordhafen", { baseUrl: "http://api.test/api/v1", fetch });
    await restore();
    expect(calls.map((c) => `${c.method} ${c.url} ${c.body ?? ""}`)).toEqual([
      "GET http://api.test/api/v1/ai/features ",
      'PUT http://api.test/api/v1/ai/features/all {"enabled":false}',
      'PUT http://api.test/api/v1/ai/features/all {"mode":"shadow"}',
    ]);
    expect(new Set(calls.map((c) => c.auth))).toEqual(new Set(["Bearer fake:org_demo_nordhafen:demo_eu_owner"]));
  });
});

describe("aiOff teardown", () => {
  function backend(mode: string, restore?: Response) {
    const calls: string[] = [];
    const fetch = vi.fn(async (url: string | URL | Request, init?: RequestInit) => {
      calls.push(`${init?.method} ${String(url)} ${(init?.body as string | undefined) ?? ""}`);
      if (restore && init?.method === "PUT" && String(init.body).includes('"mode"')) return restore;
      return new Response(JSON.stringify({ workspace_mode: mode }), { status: 200 });
    }) as unknown as typeof globalThis.fetch;
    return { calls, options: { baseUrl: "http://api.test/api/v1", fetch } };
  }

  it("already off: nothing to undo, no second PUT", async () => {
    const { calls, options } = backend("off");
    await (await aiOff("meridian", options))();
    expect(calls).toEqual(["GET http://api.test/api/v1/ai/features ", 'PUT http://api.test/api/v1/ai/features/all {"enabled":false}']);
  });

  it("the deployment no longer allows the previous mode (409 ai_feature_unavailable): AI stays off, no failure", async () => {
    const refused = new Response(JSON.stringify({ error: { code: "conflict", details: { code: "ai_feature_unavailable", feature: "all" } } }), { status: 409 });
    const { calls, options } = backend("on", refused);
    await expect((await aiOff("meridian", options))()).resolves.toBeUndefined();
    expect(calls.at(-1)).toBe('PUT http://api.test/api/v1/ai/features/all {"mode":"on"}');
  });

  it("any other failure still fails the teardown", async () => {
    const { options } = backend("on", new Response(JSON.stringify({ error: { code: "forbidden" } }), { status: 403 }));
    await expect((await aiOff("meridian", options))()).rejects.toThrow(/answered 403/);
  });
});
