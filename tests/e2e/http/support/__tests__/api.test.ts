import { describe, expect, it, vi } from "vitest";
import { api, buildHeaders, E2eApiError, fillPath } from "../api";
import { fakeToken, subjectOf, workspaceInfo } from "../workspaces";

const BASE = "http://api.test/api/v1";

function recorder(status = 200, body: unknown = { ok: true }) {
  const calls: { url: string; init: RequestInit }[] = [];
  const fetch = vi.fn(async (url: string | URL | Request, init?: RequestInit) => {
    calls.push({ url: String(url), init: init ?? {} });
    return new Response(body === null ? null : JSON.stringify(body), { status, headers: { ETag: 'W/"3"' } });
  });
  return { calls, fetch: fetch as unknown as typeof globalThis.fetch };
}

describe("AC4: the fake bearer", () => {
  it("Meridian people are demo_<person> in org_demo_meridian", () => {
    expect(fakeToken("meridian", "owner")).toBe("fake:org_demo_meridian:demo_owner");
    expect(fakeToken("meridian", "finance")).toBe("fake:org_demo_meridian:demo_finance");
  });

  it("Nordhafen people are demo_eu_<person> in org_demo_nordhafen", () => {
    expect(fakeToken("nordhafen", "ops")).toBe("fake:org_demo_nordhafen:demo_eu_ops");
    expect(subjectOf("nordhafen", "owner")).toBe("demo_eu_owner");
  });

  it("a prefix in DEMO_WORKSPACES wins over the local table (#60)", () => {
    const rows = [{ org: "org_demo_hongkong", key: "hongkong", prefix: "demo_hk_" }, { org: "org_demo_nordhafen", prefix: "demo_de_" }];
    expect(workspaceInfo("hongkong", rows)).toEqual({ key: "hongkong", org: "org_demo_hongkong", prefix: "demo_hk_" });
    expect(workspaceInfo("nordhafen", rows).prefix).toBe("demo_de_");
    expect(workspaceInfo("meridian", rows).prefix).toBe("demo_");
  });

  it("an unknown workspace is an error, not a token nobody accepts", () => {
    expect(() => workspaceInfo("atlantis", [])).toThrow(/Unknown demo workspace "atlantis"/);
  });
});

describe("AC4: buildHeaders", () => {
  it("always sends the bearer; If-Match and Idempotency-Key only when given", () => {
    expect(buildHeaders("fake:o:s")).toEqual({ Accept: "application/json", Authorization: "Bearer fake:o:s" });
    expect(buildHeaders("fake:o:s", { ifMatch: 'W/"7"', idempotencyKey: "k-1", json: true })).toEqual({
      Accept: "application/json",
      Authorization: "Bearer fake:o:s",
      "Content-Type": "application/json",
      "If-Match": 'W/"7"',
      "Idempotency-Key": "k-1",
    });
  });
});

describe("AC4: api() client", () => {
  it("GET sends the workspace person's bearer and the query, without write headers", async () => {
    const { calls, fetch } = recorder(200, { items: [], next_cursor: null });
    const page = await api("meridian", "owner", { baseUrl: BASE, fetch }).get("/parties", { query: { q: "Al Noor", limit: 5 } });
    expect(page).toEqual({ items: [], next_cursor: null });
    expect(calls[0].url).toBe(`${BASE}/parties?q=Al+Noor&limit=5`);
    expect(calls[0].init.method).toBe("GET");
    const headers = calls[0].init.headers as Record<string, string>;
    expect(headers.Authorization).toBe("Bearer fake:org_demo_meridian:demo_owner");
    expect(headers).not.toHaveProperty("If-Match");
    expect(headers).not.toHaveProperty("Idempotency-Key");
  });

  it("writes send the JSON body, If-Match and Idempotency-Key when given, and fill path params", async () => {
    const { calls, fetch } = recorder();
    const client = api("nordhafen", "ops", { baseUrl: BASE, fetch });
    await client.raw("PATCH", "/parties/{party_id}", { path: { party_id: "a b" }, body: { notes: "x" }, ifMatch: 'W/"2"', idempotencyKey: "idem-1" });
    expect(calls[0].url).toBe(`${BASE}/parties/a%20b`);
    expect(calls[0].init.body).toBe('{"notes":"x"}');
    expect(calls[0].init.headers).toMatchObject({
      Authorization: "Bearer fake:org_demo_nordhafen:demo_eu_ops",
      "Content-Type": "application/json",
      "If-Match": 'W/"2"',
      "Idempotency-Key": "idem-1",
    });
  });

  it("typed calls throw E2eApiError on a non-2xx answer; raw() returns it", async () => {
    const problem = { status: 412, title: "Changed since you read it" };
    const { fetch } = recorder(412, problem);
    const client = api("meridian", "owner", { baseUrl: BASE, fetch });
    await expect(client.get("/parties")).rejects.toBeInstanceOf(E2eApiError);
    const res = await client.raw("GET", "/parties");
    expect(res).toMatchObject({ status: 412, ok: false, body: problem });
    expect(res.headers.get("ETag")).toBe('W/"3"');
  });

  it("an empty body is null", async () => {
    const { fetch } = recorder(204, null);
    expect((await api("meridian", "owner", { baseUrl: BASE, fetch }).raw("DELETE", "/x")).body).toBeNull();
  });

  it("fillPath refuses a missing parameter", () => {
    expect(() => fillPath("/parties/{party_id}", {})).toThrow(/Missing path parameter "party_id"/);
  });
});
