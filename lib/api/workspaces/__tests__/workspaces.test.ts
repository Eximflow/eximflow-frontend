/** Workspace creation and the invitation preview: mock tokens and http mapping (FE #10, AC7). */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { callOp, isApiError } from "@/lib/api/core";
import { setApiMode } from "@/lib/api/core/config";
import { resetWorkspacesMock, workspacesApi, workspacesMock } from "@/lib/api/workspaces";

type Call = { url: string; method: string; headers: Record<string, string>; body: unknown };
let calls: Call[] = [];

function stub(status: number, body: unknown) {
  calls = [];
  vi.stubGlobal(
    "fetch",
    vi.fn(async (input: string | Request, init?: RequestInit) => {
      const url = typeof input === "string" ? input : input.url;
      calls.push({ url, method: (init?.method ?? "GET").toUpperCase(), headers: (init?.headers ?? {}) as Record<string, string>, body: init?.body ? JSON.parse(String(init.body)) : undefined });
      return new Response(JSON.stringify(body), { status, headers: { "content-type": status >= 400 ? "application/problem+json" : "application/json" } });
    }),
  );
}

beforeEach(() => resetWorkspacesMock());
afterEach(() => {
  setApiMode(null);
  vi.unstubAllGlobals();
});

describe("workspaces api (#10)", () => {
  it("ac7_mock_preview_tokens", async () => {
    setApiMode("mock");
    const pending = await workspacesApi.previewInvitation("demo");
    expect(pending).toMatchObject({ workspace_name: "Meridian Exports", role: "operations", role_label: "Operations", status: "pending" });
    expect((await workspacesApi.previewInvitation("any-other"))?.status).toBe("pending");
    expect((await workspacesApi.previewInvitation("expired"))?.status).toBe("expired");
    expect((await workspacesApi.previewInvitation("used"))?.status).toBe("accepted");
    expect((await workspacesApi.previewInvitation("revoked"))?.status).toBe("revoked");
    expect(await workspacesApi.previewInvitation("missing")).toBeNull();
    expect(await workspacesApi.previewInvitation("ab")).toBeNull();
    // The typed callOp path answers 404 invitation_not_found, like the backend.
    const err = await callOp("preview_invitation", { path: { invitation_id: "missing" } }).catch((e: unknown) => e);
    expect(isApiError(err, "not_found") && err.code).toBe("invitation_not_found");

    const body = { name: "Lisboa Trade Lda", country: "PT", base_currency: "EUR", trade_roles: ["exporter" as const] };
    const ws = await workspacesMock.createWorkspace(body, "key-1");
    expect(ws).toMatchObject({ external_org_id: "org_demo_lisboa-trade-lda", name: "Lisboa Trade Lda", country: "PT", base_currency: "EUR", trade_roles: ["exporter"], screening: "clear" });
    expect(ws.tenant_id).toMatch(/^[0-9a-f-]{36}$/);
    expect(await workspacesMock.createWorkspace(body, "key-1")).toEqual(ws);
    expect((await workspacesMock.createWorkspace(body, "key-2")).tenant_id).not.toBe(ws.tenant_id);
  });

  it("ac7_http_preview_404_maps_to_null", async () => {
    setApiMode("http");
    stub(404, { title: "Not found", status: 404, details: { code: "invitation_not_found" } });
    expect(await workspacesApi.previewInvitation("inv-demo-token")).toBeNull();
    expect(calls).toHaveLength(1);
    expect(calls[0].method).toBe("GET");
    expect(calls[0].url).toMatch(/\/api\/v1\/invitations\/inv-demo-token\/preview$/);

    stub(429, { title: "Too many requests", status: 429 });
    await expect(workspacesApi.previewInvitation("abc")).rejects.toMatchObject({ status: 429 });
  });

  it("ac7_http_create_sends_idempotency_key", async () => {
    setApiMode("http");
    const created = { tenant_id: "0193f0c2-7d1e-7c55-9a10-2b7e5d4f8a11", external_org_id: "org_2abc", name: "Lisboa Trade Lda", slug: "lisboa-trade-lda", country: "PT", base_currency: "EUR", trade_roles: ["exporter"], fiscal_year_start_month: 1, data_region: "eu", screening: "clear" };
    stub(201, created);
    const body = { name: "Lisboa Trade Lda", country: "PT", base_currency: "EUR", trade_roles: ["exporter" as const] };
    expect(await workspacesApi.createWorkspace(body, "6f1c-key")).toEqual(created);
    expect(calls).toHaveLength(1);
    expect(calls[0].method).toBe("POST");
    expect(calls[0].url).toMatch(/\/api\/v1\/workspaces$/);
    expect(calls[0].headers["Idempotency-Key"]).toBe("6f1c-key");
    expect(calls[0].body).toEqual(body);
  });
});
