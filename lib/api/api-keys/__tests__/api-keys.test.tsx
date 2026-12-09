import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { setApiMode } from "@/lib/api/core/config";
import { etagOf } from "@/lib/api/core/etag";
import { ApiError } from "@/lib/api/core/errors";
import { callOp, hasMockOp } from "@/lib/api/core/ops";
import { setCurrentDemo } from "@/lib/auth/demo";
import { mockAuditRows, resetSetupMocks } from "@/lib/api/setup/mock-kit";
import { apiKeysApi, apiKeysHttp, apiKeysMock, endOfDayIso, ipListProblem, parseIpList, splitSecret, updateOf, type ApiKey } from "@/lib/api/api-keys";
import { apiKeysTable } from "@/lib/api/api-keys/mock";

const OPS = ["list_api_keys", "get_api_key", "create_api_key", "update_api_key", "rotate_api_key", "revoke_api_key", "list_api_key_requests", "list_api_scopes"] as const;

async function status(p: Promise<unknown>): Promise<number> {
  try {
    await p;
    return 200;
  } catch (e) {
    return (e as ApiError).status;
  }
}

beforeEach(() => {
  resetSetupMocks();
  setCurrentDemo("demo_owner");
});
afterEach(() => {
  setCurrentDemo(null);
  setApiMode(null);
  vi.unstubAllGlobals();
});

describe("api keys logic", () => {
  it("splits the secret from the key", () => {
    const { key, token } = splitSecret({ ...({} as ApiKey), id: "k", token: "efk_x.y" });
    expect(token).toBe("efk_x.y");
    expect(key).not.toHaveProperty("token");
  });
  it("parses and checks the IP allow-list", () => {
    expect(parseIpList("203.0.113.0/24\n198.51.100.7, 2001:db8::/32 203.0.113.0/24")).toEqual(["203.0.113.0/24", "198.51.100.7", "2001:db8::/32"]);
    expect(ipListProblem(["10.0.0.1", "nope"])).toEqual({ kind: "invalid", value: "nope" });
    expect(ipListProblem(Array.from({ length: 21 }, (_, i) => `10.0.0.${i}`))).toEqual({ kind: "too_many", max: 20 });
    expect(ipListProblem([])).toBeNull();
  });
  it("sends only changed fields on edit", () => {
    const k = { name: "ERP", scopes: ["orders:read"], ip_allowlist: [], rate_limit_per_minute: 600 } as unknown as ApiKey;
    expect(updateOf(k, { name: "ERP", scopes: ["orders:read"], ip_allowlist: [], rate_limit_per_minute: 600 })).toBeNull();
    expect(updateOf(k, { name: "ERP 2", scopes: ["orders:read"], ip_allowlist: ["10.0.0.1"], rate_limit_per_minute: 120 })).toEqual({ name: "ERP 2", ip_allowlist: ["10.0.0.1"], rate_limit_per_minute: 120 });
    expect(endOfDayIso("2030-01-31")).toMatch(/^2030-0[12]-/);
  });
});

describe("api keys http adapter", () => {
  it("calls each operation's contract path, If-Match on edit and no Idempotency-Key on create or rotate", async () => {
    setApiMode("http");
    const calls: { url: string; method: string; headers: Headers; body?: unknown }[] = [];
    const key = { id: "k1", version: 3 };
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string, init: RequestInit = {}) => {
        calls.push({ url: new URL(url, "http://x").pathname + new URL(url, "http://x").search, method: init.method ?? "GET", headers: new Headers(init.headers), body: init.body ? JSON.parse(String(init.body)) : undefined });
        const body = String(url).includes("/requests") || /\/api-keys(\?|$)/.test(String(url)) ? { items: [], next_cursor: null } : String(url).includes("/api-scopes") ? [] : { ...key, token: "efk_test.secret" };
        return new Response(JSON.stringify(body), { status: init.method === "POST" ? 201 : 200, headers: { "content-type": "application/json" } });
      }),
    );
    await apiKeysHttp.list({ include_revoked: true });
    await apiKeysHttp.get("k1");
    await apiKeysHttp.create({ name: "ERP sync", scopes: ["orders:read"] });
    await apiKeysHttp.update("k1", { name: "ERP" }, etagOf(key));
    await apiKeysHttp.rotate("k1", 12);
    await apiKeysHttp.revoke("k1", "idem-3");
    await apiKeysHttp.requests("k1", { cursor: "50" });
    await apiKeysHttp.scopes();
    expect(calls.map((c) => `${c.method} ${c.url.replace(/^\/api\/v1/, "")}`)).toEqual([
      "GET /api-keys?include_revoked=true",
      "GET /api-keys/k1",
      "POST /api-keys",
      "PATCH /api-keys/k1",
      "POST /api-keys/k1/rotate",
      "POST /api-keys/k1/revoke",
      "GET /api-keys/k1/requests?cursor=50",
      "GET /api-scopes",
    ]);
    expect(calls[2].headers.has("Idempotency-Key")).toBe(false);
    expect(calls[4].headers.has("Idempotency-Key")).toBe(false);
    expect(calls[3].headers.get("If-Match")).toBe(etagOf(key));
    expect(calls[4].body).toEqual({ overlap_hours: 12 });
  });
});

describe("api keys mock adapter (ac7)", () => {
  it("registers every operation", () => {
    for (const op of OPS) expect(hasMockOp(op), op).toBe(true);
    expect(apiKeysApi).toBe(apiKeysHttp);
  });

  it("lists without revoked keys unless asked, with synthetic fixtures", async () => {
    const page = await callOp("list_api_keys", { query: {} });
    expect(page.items.some((k) => k.state === "revoked")).toBe(false);
    expect(page.items.map((k) => k.state)).toEqual(expect.arrayContaining(["active", "rotating", "expired"]));
    const all = await callOp("list_api_keys", { query: { include_revoked: true } });
    expect(all.items.some((k) => k.state === "revoked")).toBe(true);
    for (const k of all.items) expect(k).not.toHaveProperty("token");
  });

  it("returns the token once and never stores it", async () => {
    const secret = await apiKeysMock.create({ name: "ERP sync", scopes: ["orders:read", "shipments:read"], rate_limit_per_minute: 120 });
    expect(secret.token).toMatch(/^efk_[a-z2-7]{16}\.[A-Za-z0-9_-]{43}$/);
    expect(secret.hint).toBe(`efk_${secret.key_id}`);
    expect(secret.state).toBe("active");
    const again = await callOp("get_api_key", { path: { api_key_id: secret.id } });
    expect(again).not.toHaveProperty("token");
    expect(JSON.stringify(apiKeysTable.all())).not.toContain(secret.token);
    expect(JSON.stringify(mockAuditRows())).not.toContain(secret.token);
    const list = await callOp("list_api_keys", { query: {} });
    expect(JSON.stringify(list)).not.toContain(secret.token);
  });

  it("enforces If-Match on edits (428 without, 412 when stale)", async () => {
    const [k] = (await callOp("list_api_keys", { query: {} })).items;
    expect(await status(apiKeysMock.update(k.id, { name: "x" }, ""))).toBe(428);
    expect(await status(apiKeysMock.update(k.id, { name: "x" }, etagOf({ version: k.version + 5 })))).toBe(412);
    const saved = await apiKeysMock.update(k.id, { name: "ERP sync 2", ip_allowlist: ["10.0.0.0/8"] }, etagOf(k));
    expect(saved).toMatchObject({ name: "ERP sync 2", ip_allowlist: ["10.0.0.0/8"], version: k.version + 1 });
    expect(await status(apiKeysMock.update(k.id, { name: "again" }, etagOf(k)))).toBe(412);
  });

  it("rotates with an overlap (old key rotating) and revokes for good", async () => {
    const [k] = (await callOp("list_api_keys", { query: {} })).items.filter((x) => x.state === "active");
    const next = await apiKeysMock.rotate(k.id, 6);
    expect(next.token).toBeTruthy();
    expect(next.rotated_from_id).toBe(k.id);
    const old = await apiKeysMock.get(k.id);
    expect(old.state).toBe("rotating");
    expect(new Date(old.expires_at!).getTime() - Date.now()).toBeLessThanOrEqual(6 * 3_600_000 + 1000);
    expect(await status(apiKeysMock.rotate(k.id, 999))).toBe(422);
    const revoked = await apiKeysMock.revoke(k.id);
    expect(revoked.state).toBe("revoked");
    expect(await status(apiKeysMock.rotate(k.id, 1))).toBe(409);
    expect(await status(apiKeysMock.update(k.id, { name: "x" }, etagOf(revoked)))).toBe(409);
  });

  it("checks permissions like the backend: every key route needs integrations:manage, scopes only tenant:read", async () => {
    const ERP = "00000046-0000-4000-8000-000000000001";
    setCurrentDemo("demo_admin");
    expect(await status(apiKeysMock.list())).toBe(200);
    setCurrentDemo("demo_viewer");
    expect(await status(apiKeysMock.list())).toBe(403);
    expect(await status(apiKeysMock.get(ERP))).toBe(403);
    expect(await status(apiKeysMock.requests(ERP))).toBe(403);
    expect(await status(apiKeysMock.create({ name: "x", scopes: ["orders:read"] }))).toBe(403);
    expect(await status(apiKeysMock.revoke(ERP))).toBe(403);
    expect(await status(apiKeysMock.scopes())).toBe(200);
  });

  it("validates like the server", async () => {
    expect(await status(apiKeysMock.create({ name: " ", scopes: ["orders:read"] }))).toBe(422);
    expect(await status(apiKeysMock.create({ name: "x", scopes: [] }))).toBe(422);
    expect(await status(apiKeysMock.create({ name: "x", scopes: ["orders:read"], ip_allowlist: ["nope"] }))).toBe(422);
    expect(await status(apiKeysMock.create({ name: "x", scopes: ["orders:read"], expires_at: new Date(Date.now() - 1000).toISOString() }))).toBe(422);
  });

  it("pages the request log with every outcome", async () => {
    const erp = (await apiKeysMock.list()).items.find((k) => k.name === "ERP sync")!;
    const first = await apiKeysMock.requests(erp.id);
    expect(first.items).toHaveLength(50);
    expect(first.next_cursor).toBe("50");
    const second = await apiKeysMock.requests(erp.id, { cursor: first.next_cursor });
    expect(second.items.length).toBeGreaterThan(0);
    expect(new Set([...first.items, ...second.items].map((r) => r.outcome))).toEqual(new Set(["allowed", "route_not_public", "scope_missing", "ip_denied", "rate_limited"]));
    const scopes = await callOp("list_api_scopes");
    expect(scopes).toHaveLength(12);
  });
});

describe("api keys hooks", () => {
  it("hand the token to onSecret and keep it out of the mutation result and cache, even while observed", async () => {
    const { renderHook, act: hookAct } = await import("@testing-library/react");
    const { QueryClient, QueryClientProvider } = await import("@tanstack/react-query");
    const { useCreateApiKey } = await import("@/lib/api/api-keys/hooks");
    const qc = new QueryClient();
    const got: string[] = [];
    const { result } = renderHook(() => useCreateApiKey((s) => got.push(s.token)), { wrapper: ({ children }) => <QueryClientProvider client={qc}>{children}</QueryClientProvider> });
    let returned: unknown;
    await hookAct(async () => {
      returned = await result.current.mutateAsync({ name: "Hook key", scopes: ["orders:read"] });
    });
    expect(got).toHaveLength(1);
    expect(got[0]).toMatch(/^efk_/);
    expect(returned).not.toHaveProperty("token");
    expect(JSON.stringify(qc.getMutationCache().getAll().map((m) => m.state))).not.toContain(got[0]);
    expect(JSON.stringify(qc.getQueryCache().getAll().map((q) => q.state))).not.toContain(got[0]);
  });
});
