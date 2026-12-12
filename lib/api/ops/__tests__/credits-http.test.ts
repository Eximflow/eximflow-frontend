import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ApiError } from "@/lib/api/core/errors";
import { setTokenSource } from "@/lib/auth/token";
import { creditsHttp } from "../credits";
import { opsPath } from "../insights";

const json = (status: number, body: unknown, type = "application/json") => new Response(JSON.stringify(body), { status, headers: { "Content-Type": type } });
const TENANT = "0190f0d4-7c1a-7000-a000-000000000001";
const REQUEST = "0190f0d4-7c1a-7000-d000-000000000001";

let fetchMock: ReturnType<typeof vi.fn>;
let restoreToken: () => void;
beforeEach(() => {
  fetchMock = vi.fn();
  vi.stubGlobal("fetch", fetchMock);
  restoreToken = setTokenSource(async () => "tok_ops");
});
afterEach(() => {
  restoreToken();
  vi.unstubAllGlobals();
});

const call = (n = 0) => {
  const [url, init] = fetchMock.mock.calls[n] as [string, RequestInit];
  return { url: new URL(url), init, headers: init.headers as Record<string, string> };
};

describe("credits over http (#265)", () => {
  it("builds the ops paths from the contract", () => {
    expect(opsPath("list_credit_requests")).toBe("/credits/requests");
    expect(opsPath("grant_credit_request", { tenant_id: TENANT, request_id: REQUEST })).toBe(`/workspaces/${TENANT}/credit-requests/${REQUEST}/grant`);
    expect(opsPath("get_workspace_credits", { tenant_id: TENANT })).toBe(`/workspaces/${TENANT}/credits`);
    expect(opsPath("get_credit_rates")).toBe("/credits/rates");
  });

  it("lists by status and grants and declines with if-match", async () => {
    fetchMock.mockResolvedValueOnce(json(200, []));
    await creditsHttp.listRequests("granted");
    expect(call().url.pathname).toBe("/ops/v1/credits/requests");
    expect(Object.fromEntries(call().url.searchParams)).toMatchObject({ status: "granted" });

    fetchMock.mockResolvedValueOnce(json(200, { id: REQUEST }));
    await creditsHttp.grant(TENANT, REQUEST, 3, { amount: "1500", note: null });
    const grant = call(1);
    expect(grant.url.pathname).toBe(`/ops/v1/workspaces/${TENANT}/credit-requests/${REQUEST}/grant`);
    expect(grant.init.method).toBe("POST");
    expect(grant.headers["If-Match"]).toBe('"3"');
    expect(grant.headers.Authorization).toBe("Bearer tok_ops");
    expect(JSON.parse(grant.init.body as string)).toEqual({ amount: "1500", note: null });

    fetchMock.mockResolvedValueOnce(json(200, { id: REQUEST }));
    await creditsHttp.decline(TENANT, REQUEST, 3, "Not now");
    expect(call(2).url.pathname).toBe(`/ops/v1/workspaces/${TENANT}/credit-requests/${REQUEST}/decline`);
    expect(call(2).headers["If-Match"]).toBe('"3"');
    expect(JSON.parse(call(2).init.body as string)).toEqual({ note: "Not now" });
  });

  it("changes credits with the given idempotency key and maps conflicts", async () => {
    fetchMock.mockResolvedValueOnce(json(201, { id: "e1" }));
    await creditsHttp.change(TENANT, { kind: "adjustment", amount: "-200", reason: "Duplicate" }, "key-123");
    const change = call();
    expect(change.url.pathname).toBe(`/ops/v1/workspaces/${TENANT}/credits`);
    expect(change.headers["Idempotency-Key"]).toBe("key-123");
    expect(JSON.parse(change.init.body as string)).toEqual({ kind: "adjustment", amount: "-200", reason: "Duplicate" });

    fetchMock.mockResolvedValueOnce(json(409, { title: "Conflict", status: 409, details: { code: "credits_would_go_negative", balance: "100" } }, "application/problem+json"));
    const err = await creditsHttp.change(TENANT, { kind: "adjustment", amount: "-200", reason: "x" }, "key-124").catch((e: unknown) => e);
    expect(err).toBeInstanceOf(ApiError);
    expect((err as ApiError).status).toBe(409);
    expect((err as ApiError).code).toBe("credits_would_go_negative");

    fetchMock.mockResolvedValueOnce(json(200, { current: [], history: [] }));
    await creditsHttp.rates();
    expect(call(2).url.pathname).toBe("/ops/v1/credits/rates");
  });
});
