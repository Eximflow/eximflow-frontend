import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ConflictError, apiErrorFrom, callOp, callOpWithMeta, defineMockOp, etagFor, hasMockOp, isConflictError, isRetryable, opKey, opMeta, setApiMode } from "@/lib/api/core";
import { OPERATIONS } from "@/lib/api/operations.gen";
import { setTenantId, setTokenSource } from "@/lib/auth/token";

function stubFetch(status: number, body?: unknown, headers: Record<string, string> = {}) {
  const calls: { url: string; init: RequestInit }[] = [];
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string, init: RequestInit) => {
      calls.push({ url, init });
      return new Response(body === undefined ? null : JSON.stringify(body), { status, headers: { "Content-Type": "application/json", ...headers } });
    }),
  );
  return calls;
}

describe("operations map", () => {
  it("covers every operation in openapi.json with method, path and domain", () => {
    const ids = Object.keys(OPERATIONS);
    expect(ids.length).toBe(1035);
    expect(opMeta("list_parties")).toMatchObject({ method: "GET", path: "/parties", domain: "parties" });
    expect(opMeta("update_party").path).toBe("/parties/{party_id}");
    expect(opMeta("me").screens).toContain("SET-02");
  });

  it("builds query keys from domain + operationId + non-empty params", () => {
    expect(opKey("me")).toEqual(["me", "me"]);
    expect(opKey("list_parties", { query: { q: "noor", role: undefined, cursor: "" } })).toEqual(["parties", "list_parties", { query: { q: "noor" } }]);
    expect(opKey("get_party", { path: { party_id: "p1" } })).toEqual(["parties", "get_party", { path: { party_id: "p1" } }]);
  });
});

describe("callOp in http mode", () => {
  let release: () => void;
  beforeEach(() => {
    setApiMode("http");
    release = setTokenSource(async () => "fake:org_demo_meridian:demo_ops");
  });
  afterEach(() => {
    setApiMode(null);
    setTenantId(null);
    release();
    vi.unstubAllGlobals();
  });

  it("fills the path, sends query and bearer; the workspace comes from the token, not X-Tenant-Id", async () => {
    const calls = stubFetch(200, { items: [], next_cursor: null });
    setTenantId("ten_1");
    await callOp("list_parties", { query: { q: "noor", limit: 10 } });
    expect(calls[0].url).toBe("http://localhost:3000/api/v1/parties?q=noor&limit=10");
    const h = new Headers(calls[0].init.headers);
    expect(h.get("Authorization")).toBe("Bearer fake:org_demo_meridian:demo_ops");
    // The API doesn't read or allow X-Tenant-Id (CORS); see SEND_TENANT_HEADER in lib/auth/token.ts.
    expect(h.get("X-Tenant-Id")).toBeNull();
  });

  it("omits X-Tenant-Id when no workspace is chosen", async () => {
    const calls = stubFetch(200, {});
    await callOp("me");
    expect(new Headers(calls[0].init.headers).get("X-Tenant-Id")).toBeNull();
  });

  it("returns the ETag with meta and turns 412 into a ConflictError with the server version", async () => {
    stubFetch(200, { id: "p1", version: 3 }, { ETag: 'W/"3"' });
    const res = await callOpWithMeta("get_party", { path: { party_id: "p1" } });
    expect(res.etag).toBe('W/"3"');
    stubFetch(412, { title: "Changed", status: 412, details: { current_version: 5 } });
    const err = await callOp("update_party", { path: { party_id: "p1" }, body: { notes: "x" }, ifMatch: etagFor(3) }).catch((e) => e);
    expect(err).toBeInstanceOf(ConflictError);
    expect(isConflictError(err)).toBe(true);
    expect(err.serverVersion).toBe(5);
    expect(err.kind).toBe("precondition_failed");
  });
});

describe("callOp in mock mode", () => {
  beforeEach(() => setApiMode("mock"));
  afterEach(() => setApiMode(null));

  it("runs the registered handler and never fetches", async () => {
    const fetchSpy = vi.fn();
    vi.stubGlobal("fetch", fetchSpy);
    const off = defineMockOp("list_country_packs", () => ({ home: "IN", enabled: ["IN"], items: [] }));
    expect(hasMockOp("list_country_packs")).toBe(true);
    await expect(callOp("list_country_packs")).resolves.toMatchObject({ home: "IN" });
    off();
    expect(hasMockOp("list_country_packs")).toBe(false);
    expect(fetchSpy).not.toHaveBeenCalled();
    vi.unstubAllGlobals();
  });

  it("fails clearly for an operation without a mock", async () => {
    const err = await callOp("get_memory", { path: { memory_id: "mem_1" } }).catch((e) => e);
    expect(err.status).toBe(501);
    expect(err.code).toBe("mock_missing");
  });
});

describe("error helpers", () => {
  it("knows which errors are worth retrying", () => {
    expect(isRetryable(apiErrorFrom({ title: "x", status: 503 }))).toBe(true);
    expect(isRetryable(apiErrorFrom({ title: "x", status: 0 }))).toBe(true);
    expect(isRetryable(apiErrorFrom({ title: "x", status: 404 }))).toBe(false);
    expect(isRetryable(new Error("x"))).toBe(false);
  });
  it("reads a string server version too", () => {
    expect((apiErrorFrom({ title: "x", status: 412, details: { current_version: "7" } }) as ConflictError).serverVersion).toBe(7);
    expect((apiErrorFrom({ title: "x", status: 412 }) as ConflictError).serverVersion).toBeNull();
  });
});
