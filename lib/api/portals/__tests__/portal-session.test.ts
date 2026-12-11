import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { setApiMode } from "@/lib/api/core";
import { send } from "@/lib/api/core/http";
import { setTokenSource } from "@/lib/auth/token";
import { tabsFor } from "@/components/portals/portal-frame";
import { httpPortalsApi } from "../http";
import { PORTAL_WORKSPACE_COOKIE, applyPortalWorkspace, isPortalApiPath, readPortalWorkspace, setPortalWorkspace, workspacesFrom } from "../portal-workspace";
import type { PortalSession } from "../types";

const WS_A = "0193a7c2-6f00-7000-8000-00000000a001";
const WS_B = "0193a7c2-6f00-7000-8000-00000000b002";

/** Synthetic `GET /portal/me` bodies, one per kind, with the backend's capability table (app/core/portal.py). */
function me(kind: PortalSession["user"]["kind"], caps: Partial<PortalSession["capabilities"]>): PortalSession {
  return {
    user: { id: "0193a7c2-6f00-7000-8000-0000000000e1", name: "Test Outside Person", email: "outside.person@example.test", kind, language: "en" },
    party: { id: "0193a7c2-6f00-7000-8000-0000000000f1", name: "Example Partner Co (test)", country: "AE" },
    workspace: { name: "Example Exporter (test)", country: "IN", logo_url: null },
    capabilities: { shipments: false, orders: false, invoices: false, purchase_orders: false, upload_kinds: [], milestone_codes: [], ...caps },
  };
}

type Call = { url: string; headers: Record<string, string> };
let calls: Call[];
let responses: Response[];

function json(status: number, body: unknown): Response {
  return new Response(JSON.stringify(body), { status, headers: { "Content-Type": status >= 400 ? "application/problem+json" : "application/json" } });
}

beforeEach(() => {
  // The choice cookie is scoped to /portal, like the pages that read it.
  window.history.pushState({}, "", "/portal");
  calls = [];
  responses = [];
  setApiMode("http");
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string, init: RequestInit) => {
      calls.push({ url: String(url), headers: { ...(init.headers as Record<string, string>) } });
      return responses.shift() ?? json(200, {});
    }),
  );
});
afterEach(() => {
  setPortalWorkspace(null);
  setApiMode(null);
  vi.unstubAllGlobals();
});

describe("portal session (#95)", () => {
  it("ac2_me_maps_capabilities", async () => {
    const off = setTokenSource(async () => "test-token");
    responses.push(json(200, me("buyer", { shipments: true, orders: true, invoices: true })));
    const s = await httpPortalsApi.me();
    off();
    expect(calls).toHaveLength(1);
    expect(new URL(calls[0]!.url).pathname).toBe("/api/v1/portal/me");
    expect(calls[0]!.headers.Authorization).toBe("Bearer test-token");
    expect(s.party.name).toBe("Example Partner Co (test)");
    expect(s.workspace.name).toBe("Example Exporter (test)");
    // Exactly the tabs the capabilities allow (tabsFor unchanged), for every kind's backend capability set.
    expect(tabsFor(s)).toEqual(["orders", "shipments", "documents", "invoices"]);
    expect(tabsFor(me("cha", { shipments: true, upload_kinds: ["checklist", "shipping_bill", "other"] }))).toEqual(["shipments"]);
    expect(tabsFor(me("forwarder", { shipments: true }))).toEqual(["shipments"]);
    expect(tabsFor(me("supplier", { purchase_orders: true }))).toEqual(["purchase_orders"]);
    expect(tabsFor(me("buyer", {}))).toEqual([]);
  });

  it("ac3_header_only_on_portal_paths", async () => {
    setPortalWorkspace(WS_A);
    expect(readPortalWorkspace()).toBe(WS_A);
    for (const path of ["/portal/me", "/portal/shipments", "/portal/purchase-orders/x/acknowledge", "/portal-uploads", "/me", "/shipments", "/workspace/external-users"]) await send(path);
    const header = (i: number) => calls[i]!.headers["X-Portal-Workspace"];
    expect([0, 1, 2].map(header)).toEqual([WS_A, WS_A, WS_A]);
    // Member calls never carry it, including the member review endpoint that merely starts with "/portal".
    expect([3, 4, 5, 6].map(header)).toEqual([undefined, undefined, undefined, undefined]);

    // Portal calls never carry the member workspace either.
    const h: Record<string, string> = { "X-Tenant-Id": WS_B };
    applyPortalWorkspace("/portal/me", h);
    expect(h).toEqual({ "X-Portal-Workspace": WS_A });
    const member: Record<string, string> = { "X-Tenant-Id": WS_B };
    applyPortalWorkspace("/shipments", member);
    expect(member).toEqual({ "X-Tenant-Id": WS_B });

    // No choice → no header; a tampered cookie is never sent.
    setPortalWorkspace(null);
    expect(readPortalWorkspace()).toBeNull();
    document.cookie = `${PORTAL_WORKSPACE_COOKIE}=evil%0d%0aX-Other: 1; path=/portal`;
    expect(readPortalWorkspace()).toBeNull();
    await send("/portal/me");
    expect(calls.at(-1)!.headers["X-Portal-Workspace"]).toBeUndefined();
    expect(isPortalApiPath("/portal")).toBe(true);
    expect(isPortalApiPath("/portals")).toBe(false);
  });

  it("parses the workspaces of portal_workspace_required and drops malformed ones", () => {
    expect(
      workspacesFrom({
        code: "portal_workspace_required",
        workspaces: [{ id: WS_A, name: "Example Exporter (test)" }, { id: "not-a-uuid", name: "X" }, { id: WS_B, name: " " }, null, { id: WS_B, name: "Second Example Co (test)" }],
      }),
    ).toEqual([
      { id: WS_A, name: "Example Exporter (test)" },
      { id: WS_B, name: "Second Example Co (test)" },
    ]);
    expect(workspacesFrom(null)).toEqual([]);
    expect(workspacesFrom({ workspaces: "x" })).toEqual([]);
  });

  it("forgets a remembered workspace the server refuses and asks once more without it", async () => {
    setPortalWorkspace(WS_A);
    responses.push(json(403, { title: "No access", status: 403, details: { code: "portal_not_invited" } }));
    responses.push(json(409, { title: "Choose", status: 409, details: { code: "portal_workspace_required", workspaces: [{ id: WS_B, name: "Second Example Co (test)" }] } }));
    await expect(httpPortalsApi.me()).rejects.toMatchObject({ code: "portal_workspace_required" });
    expect(calls.map((c) => c.headers["X-Portal-Workspace"])).toEqual([WS_A, undefined]);
    expect(readPortalWorkspace()).toBeNull();
  });

  it("a refusal without a remembered workspace is not retried", async () => {
    responses.push(json(403, { title: "No access", status: 403, details: { code: "portal_not_invited" } }));
    await expect(httpPortalsApi.me()).rejects.toMatchObject({ code: "portal_not_invited" });
    expect(calls).toHaveLength(1);
  });

  it("forgets a remembered workspace when the call gets no answer (network / CORS) and asks once without it", async () => {
    setPortalWorkspace(WS_A);
    const fetchMock = vi.fn(async (url: string, init: RequestInit) => {
      calls.push({ url: String(url), headers: { ...(init.headers as Record<string, string>) } });
      if ((init.headers as Record<string, string>)["X-Portal-Workspace"]) throw new TypeError("Failed to fetch");
      return json(200, me("forwarder", { shipments: true }));
    });
    vi.stubGlobal("fetch", fetchMock);
    const s = await httpPortalsApi.me();
    expect(s.user.kind).toBe("forwarder");
    expect(calls.map((c) => c.headers["X-Portal-Workspace"])).toEqual([WS_A, undefined]);
    expect(readPortalWorkspace()).toBeNull();
  });

  it("a network failure without a remembered workspace is not retried, and the retry never loops", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string, init: RequestInit) => {
        calls.push({ url: String(url), headers: { ...(init.headers as Record<string, string>) } });
        throw new TypeError("Failed to fetch");
      }),
    );
    await expect(httpPortalsApi.me()).rejects.toMatchObject({ kind: "network" });
    expect(calls).toHaveLength(1);
    setPortalWorkspace(WS_A);
    await expect(httpPortalsApi.me()).rejects.toMatchObject({ kind: "network" });
    expect(calls).toHaveLength(3);
  });

  it("a malformed workspace cookie reads as no choice", () => {
    document.cookie = `${PORTAL_WORKSPACE_COOKIE}=%E0%A4; path=/portal`;
    expect(readPortalWorkspace()).toBeNull();
    const h: Record<string, string> = {};
    applyPortalWorkspace("/portal/me", h);
    expect(h).toEqual({});
  });
});
