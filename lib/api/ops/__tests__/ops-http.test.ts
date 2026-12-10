import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ApiError } from "@/lib/api/core/errors";
import { onUnauthenticated, setTokenSource } from "@/lib/auth/token";
import { opsBaseUrl } from "../config";
import { isOperatorOnly, isStepUpRequired, opsRequest } from "../http";
import { opsHttp, opsPath } from "../insights";

const json = (status: number, body: unknown, type = "application/json") => new Response(JSON.stringify(body), { status, headers: { "Content-Type": type } });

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

describe("opsRequest (#263 AC6)", () => {
  it("uses ops base and maps problems", async () => {
    expect(opsBaseUrl).toBe("/ops/v1");
    expect(opsPath("get_ops_me")).toBe("/me");
    expect(opsPath("get_insights", { workspace_id: "w 1" })).toBe("/insights/workspaces/w%201");

    // ops base + query + bearer token; never the customer /api/v1 base, never the workspace header
    fetchMock.mockResolvedValueOnce(json(200, { as_of: null, items: [] }));
    await opsHttp.listInsights({ sort: "name", order: "asc", alert: "exhausted" });
    const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    const u = new URL(url);
    expect(u.pathname).toBe("/ops/v1/insights/workspaces");
    expect(Object.fromEntries(u.searchParams)).toEqual({ sort: "name", order: "asc", alert: "exhausted" });
    const headers = init.headers as Record<string, string>;
    expect(headers.Authorization).toBe("Bearer tok_ops");
    expect(headers["X-Tenant-Id"]).toBeUndefined();

    // POST carries an idempotency key
    fetchMock.mockResolvedValueOnce(json(202, { enqueued: 3 }));
    expect(await opsHttp.refreshInsights()).toEqual({ enqueued: 3 });
    const [refreshUrl, refreshInit] = fetchMock.mock.calls[1] as [string, RequestInit];
    expect(new URL(refreshUrl).pathname).toBe("/ops/v1/insights/refresh");
    expect(refreshInit.method).toBe("POST");
    expect((refreshInit.headers as Record<string, string>)["Idempotency-Key"]).toBeTruthy();

    // 403 operator_only → ApiError with the code
    const expired = vi.fn();
    const off = onUnauthenticated(expired);
    fetchMock.mockResolvedValueOnce(json(403, { title: "Forbidden", status: 403, details: { code: "operator_only" } }, "application/problem+json"));
    const forbidden = await opsRequest("/me").catch((e: unknown) => e);
    expect(forbidden).toBeInstanceOf(ApiError);
    expect((forbidden as ApiError).code).toBe("operator_only");
    expect((forbidden as ApiError).kind).toBe("forbidden");
    expect(isOperatorOnly(forbidden)).toBe(true);
    expect(isStepUpRequired(forbidden)).toBe(false);

    // 401 step_up_required → ApiError with the code, and the session is NOT ended
    fetchMock.mockResolvedValueOnce(json(401, { title: "Step up", status: 401, details: { code: "step_up_required" } }, "application/problem+json"));
    const stepUp = await opsRequest("/insights/workspaces").catch((e: unknown) => e);
    expect(isStepUpRequired(stepUp)).toBe(true);
    expect(isOperatorOnly(stepUp)).toBe(false);
    expect(expired).not.toHaveBeenCalled();

    // a top-level code works too
    fetchMock.mockResolvedValueOnce(json(401, { title: "Step up", status: 401, code: "step_up_required" }, "application/problem+json"));
    expect(isStepUpRequired(await opsRequest("/me").catch((e: unknown) => e))).toBe(true);

    // a plain 401 ends the session, unless the caller (the gate) asks for quiet
    fetchMock.mockResolvedValueOnce(json(401, { title: "Unauthorized", status: 401 }, "application/problem+json"));
    await opsRequest("/me", { quiet401: true }).catch(() => undefined);
    expect(expired).not.toHaveBeenCalled();
    fetchMock.mockResolvedValueOnce(json(401, { title: "Unauthorized", status: 401 }, "application/problem+json"));
    await opsRequest("/insights/workspaces").catch(() => undefined);
    expect(expired).toHaveBeenCalledTimes(1);
    off();

    // network failure → ApiError kind network
    fetchMock.mockRejectedValueOnce(new TypeError("offline"));
    const net = await opsRequest("/me").catch((e: unknown) => e);
    expect((net as ApiError).kind).toBe("network");
  });
});
