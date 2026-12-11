import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { setTokenSource } from "@/lib/auth/token";
import { setCurrentDemo } from "@/lib/auth/demo";
import { opsPath } from "../insights";
import { resetOpsMock, resetWorkspacesMock, workspacesMock } from "../mock";
import { workspacesHttp } from "../workspaces";
import { WS_MERIDIAN } from "../workspaces-fixtures";
import type { OpsLimitsWrite } from "../types";

const json = (status: number, body: unknown) => new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });

let fetchMock: ReturnType<typeof vi.fn>;
let restoreToken: () => void;
beforeEach(() => {
  fetchMock = vi.fn();
  vi.stubGlobal("fetch", fetchMock);
  restoreToken = setTokenSource(async () => "tok_ops");
  resetOpsMock();
  resetWorkspacesMock();
  setCurrentDemo("demo_owner");
});
afterEach(() => {
  restoreToken();
  vi.unstubAllGlobals();
  setCurrentDemo(null);
  resetWorkspacesMock();
});

const call = (n: number) => {
  const [url, init] = fetchMock.mock.calls[n] as [string, RequestInit];
  const u = new URL(url);
  return { method: init.method, path: u.pathname, query: Object.fromEntries(u.searchParams), body: init.body ? JSON.parse(init.body as string) : undefined };
};

describe("workspaces adapter (#267)", () => {
  it("http calls the contract's routes", async () => {
    expect(opsPath("ops_list_workspaces")).toBe("/workspaces");
    expect(opsPath("ops_suspend_workspace", { tenant_id: "t1" })).toBe("/workspaces/t1/suspend");
    expect(opsPath("put_workspace_limits", { tenant_id: "t1" })).toBe("/workspaces/t1/limits");

    fetchMock.mockImplementation(async () => json(200, {}));
    await workspacesHttp.list({ q: "nord", hold: "suspended", limit: 500 });
    expect(call(0)).toMatchObject({ method: "GET", path: "/ops/v1/workspaces", query: { q: "nord", hold: "suspended", limit: "500" } });
    await workspacesHttp.get("t1");
    expect(call(1)).toMatchObject({ method: "GET", path: "/ops/v1/workspaces/t1" });
    await workspacesHttp.suspend("t1", "Spam");
    expect(call(2)).toMatchObject({ method: "POST", path: "/ops/v1/workspaces/t1/suspend", body: { reason: "Spam" } });
    await workspacesHttp.resume("t1", null);
    expect(call(3)).toMatchObject({ method: "POST", path: "/ops/v1/workspaces/t1/resume", body: {} });
    await workspacesHttp.resume("t1", "Settled");
    expect(call(4).body).toEqual({ note: "Settled" });
    await workspacesHttp.putAiOverride("t1", { mode: "features_off", features: ["purser"], reason: "Spike" });
    expect(call(5)).toMatchObject({ method: "PUT", path: "/ops/v1/workspaces/t1/ai-override", body: { mode: "features_off", features: ["purser"], reason: "Spike" } });
    await workspacesHttp.getLimits("t1");
    expect(call(6)).toMatchObject({ method: "GET", path: "/ops/v1/workspaces/t1/limits" });
    const limits: OpsLimitsWrite = { limits: [{ key: "voice_minutes", limit: "60", mode: "pause", inherit: false }], reason: "Trial" };
    await workspacesHttp.putLimits("t1", limits);
    expect(call(7)).toMatchObject({ method: "PUT", path: "/ops/v1/workspaces/t1/limits", body: limits });
  });

  it("mock and http return the same shapes", async () => {
    const rows = await workspacesMock.list({});
    const detail = await workspacesMock.get(WS_MERIDIAN);
    const limits = await workspacesMock.getLimits(WS_MERIDIAN);
    // a list row is the detail without the detail-only fields
    for (const key of Object.keys(rows[0]!)) expect(detail).toHaveProperty(key);
    expect(Object.keys(detail.ai_override).sort()).toEqual(["features", "mode", "reason", "set_at", "set_by_email"]);
    expect(limits.limits.map((l) => l.key)).toHaveLength(10);
    expect(Object.keys(limits.limits[0]!).sort()).toEqual(["key", "limit", "mode", "overridden", "paused", "source", "unit", "used"]);
  });

  it("mock refuses what the API refuses", async () => {
    await expect(workspacesMock.putAiOverride(WS_MERIDIAN, { mode: "features_off", features: [], reason: "x" })).rejects.toMatchObject({ status: 422 });
    await expect(workspacesMock.putAiOverride(WS_MERIDIAN, { mode: "all_off", features: [], reason: " " })).rejects.toMatchObject({ status: 422 });
    await expect(workspacesMock.putLimits(WS_MERIDIAN, { limits: [{ key: "voice_minutes", limit: "10.05", mode: "alert_only", inherit: false }], reason: "x" })).rejects.toMatchObject({ status: 422 });
    await expect(workspacesMock.putLimits(WS_MERIDIAN, { limits: [{ key: "ai_drafts", limit: "2.5", mode: "alert_only", inherit: false }], reason: "x" })).rejects.toMatchObject({ status: 422 });
    await expect(workspacesMock.putLimits(WS_MERIDIAN, { limits: [{ key: "ai_drafts", limit: "5", mode: "pause", inherit: true }], reason: "x" })).rejects.toMatchObject({ status: 422 });
    await expect(workspacesMock.get("0190f0d4-7c1a-7000-c000-000000000999")).rejects.toMatchObject({ status: 404, code: "workspace_not_found" });
    await workspacesMock.suspend(WS_MERIDIAN, "x");
    await expect(workspacesMock.suspend(WS_MERIDIAN, "again")).rejects.toMatchObject({ status: 409, code: "workspace_already_held" });
    await workspacesMock.resume(WS_MERIDIAN);
    await expect(workspacesMock.resume(WS_MERIDIAN)).rejects.toMatchObject({ status: 409, code: "workspace_not_held" });
  });
});
