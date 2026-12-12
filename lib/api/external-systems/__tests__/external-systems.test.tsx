import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, renderHook, waitFor } from "@testing-library/react";
import type { ReactNode } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { setApiMode } from "@/lib/api/core/config";
import { etagFor } from "@/lib/api/core/etag";
import type { ApiError } from "@/lib/api/core/errors";
import { setCurrentDemo } from "@/lib/auth/demo";
import { fixtureUuid } from "@/lib/api/ai-admin/ids";
import { PARTIES } from "@/lib/api/ai-admin/world";
import {
  callableTools,
  connectionStatus,
  domainMatches,
  externalSystemsApi,
  normalizeScopes,
  partnerUrlProblem,
  resetExternalSystemsMock,
  scopeProblem,
  summarizeLogs,
  toolState,
  useExternalLogs,
  useMcpGrants,
  useRevokeMcpGrant,
  verifyBlocker,
} from "@/lib/api/external-systems";

async function failure(p: Promise<unknown>): Promise<ApiError> {
  try {
    await p;
  } catch (e) {
    return e as ApiError;
  }
  throw new Error("expected the call to fail");
}

function makeWrapper() {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return function Wrapper({ children }: { children: ReactNode }) {
    return <QueryClientProvider client={qc}>{children}</QueryClientProvider>;
  };
}

const G = (n: number) => fixtureUuid("6a", n);
const C = (n: number) => fixtureUuid("6b", n);
const E = (n: number) => fixtureUuid("6c", n);

beforeEach(() => {
  setApiMode("mock");
  resetExternalSystemsMock();
  setCurrentDemo("demo_owner");
});
afterEach(() => {
  setApiMode(null);
  setCurrentDemo(null);
  vi.unstubAllGlobals();
});

describe("external systems logic", () => {
  it("applies the scope rules", () => {
    const ok = { memberCanDraft: true, actorIsOwner: true, acknowledged: true };
    expect(normalizeScopes(["mcp:draft", "mcp:read", "mcp:read"])).toEqual(["mcp:read", "mcp:draft"]);
    expect(scopeProblem(["mcp:draft"], ok)).toBe("needs_read");
    expect(scopeProblem(["mcp:read", "mcp:draft"], { ...ok, memberCanDraft: false })).toBe("member_cannot_draft");
    expect(scopeProblem(["mcp:read", "mcp:read_external_content"], { ...ok, actorIsOwner: false })).toBe("owner_only");
    expect(scopeProblem(["mcp:read", "mcp:read_external_content"], { ...ok, acknowledged: false })).toBe("acknowledge");
    expect(scopeProblem(["mcp:read", "mcp:read_external_content"], ok)).toBeNull();
  });

  it("pins partner tools by schema and never allows write tools", () => {
    expect(toolState({ kind: "write", allowed: true, schema_hash: "a", approved_hash: "a" })).toBe("write_never");
    expect(toolState({ kind: "read", allowed: false, schema_hash: "a", approved_hash: null })).toBe("not_allowed");
    expect(toolState({ kind: "read", allowed: true, schema_hash: "b", approved_hash: "a" })).toBe("changed");
    const tools = [
      { name: "x", description: "", kind: "read" as const, allowed: true, schema_hash: "a", approved_hash: "a" },
      { name: "y", description: "", kind: "read" as const, allowed: true, schema_hash: "b2", approved_hash: "b" },
    ];
    expect(callableTools({ tools, status: "needs_review" })).toEqual(["x"]);
    expect(callableTools({ tools, status: "disabled" })).toEqual([]);
    expect(connectionStatus({ tools, status: "active" })).toBe("needs_review");
  });

  it("checks agent cards and partner URLs", () => {
    expect(domainMatches("assist.rheinfeld-chemie.example", "rheinfeld-chemie.example")).toBe(true);
    expect(domainMatches("rheinfeld-chemie.example.evil.example", "rheinfeld-chemie.example")).toBe(false);
    const e = { status: "unverified" as const, signature_valid: true, card_domain: "a.x.example", party: { id: "", name: "", country: "", domain: "x.example" } };
    expect(verifyBlocker(e, false)).toBe("no_permission");
    expect(verifyBlocker({ ...e, signature_valid: false }, true)).toBe("signature_invalid");
    expect(verifyBlocker({ ...e, card_domain: "y.example" }, true)).toBe("domain_mismatch");
    expect(verifyBlocker(e, true)).toBeNull();
    expect(partnerUrlProblem("http://mcp.partner.example")).toBe("https");
    expect(partnerUrlProblem("https://192.168.1.4/mcp")).toBe("private");
    expect(partnerUrlProblem("https://mcp.internal")).toBe("private");
    expect(partnerUrlProblem("not a url")).toBe("invalid");
    expect(partnerUrlProblem("https://mcp.partner.example/v1")).toBeNull();
  });

  it("summarises the log", () => {
    const s = summarizeLogs([{ status: "ok", duration_ms: 100 }, { status: "error", duration_ms: 900 }, { status: "rate_limited", duration_ms: 5 }, { status: "ok", duration_ms: 200 }]);
    expect(s).toMatchObject({ total: 4, failedPct: "50.0", p95Ms: 900 });
    expect(s.counts).toMatchObject({ ok: 2, error: 1, rate_limited: 1 });
  });
});

describe("MCP grants", () => {
  it("lists active first; changes scopes with the right checks; revokes once", async () => {
    const list = await externalSystemsApi.grants();
    expect(list.at(-1)?.status).toBe("revoked");
    const viewerGrant = list.find((g) => g.member.role === "viewer")!;
    expect((await failure(externalSystemsApi.updateGrant(viewerGrant.id, { scopes: ["mcp:read"] }))).code).toBe("grant_revoked");
    expect((await failure(externalSystemsApi.updateGrant(G(2), { scopes: ["mcp:draft"] }))).fieldErrors).toHaveProperty("scopes");
    expect((await failure(externalSystemsApi.updateGrant(G(2), { scopes: ["mcp:read", "mcp:read_external_content"] }))).fieldErrors).toHaveProperty("acknowledge_external_content");
    const g = await externalSystemsApi.updateGrant(G(2), { scopes: ["mcp:read_external_content", "mcp:read"], acknowledge_external_content: true }, etagFor(1));
    expect(g).toMatchObject({ scopes: ["mcp:read", "mcp:read_external_content"], version: 2 });
    expect((await failure(externalSystemsApi.updateGrant(G(2), { rate_limit_per_minute: 10 }, etagFor(1)))).kind).toBe("precondition_failed");
    expect((await failure(externalSystemsApi.updateGrant(G(2), { rate_limit_per_minute: 0 }))).kind).toBe("validation");
    expect((await externalSystemsApi.revokeGrant(G(3))).status).toBe("revoked");
    expect((await failure(externalSystemsApi.revokeGrant(G(3)))).code).toBe("already_revoked");
  });

  it("lets only an owner open outside content, and only integrations managers see grants", async () => {
    setCurrentDemo("demo_admin");
    expect((await failure(externalSystemsApi.updateGrant(G(2), { scopes: ["mcp:read", "mcp:read_external_content"], acknowledge_external_content: true }))).kind).toBe("forbidden");
    setCurrentDemo("demo_sales");
    expect((await failure(externalSystemsApi.grants())).kind).toBe("forbidden");
  });

  it("revokes optimistically through the hook", async () => {
    const { result } = renderHook(() => ({ list: useMcpGrants(), revoke: useRevokeMcpGrant() }), { wrapper: makeWrapper() });
    await waitFor(() => expect(result.current.list.data).toBeTruthy());
    act(() => result.current.revoke.mutate(G(1)));
    await waitFor(() => expect(result.current.list.data?.find((g) => g.id === G(1))?.status).toBe("revoked"));
    await waitFor(() => expect(result.current.revoke.isSuccess).toBe(true));
  });
});

describe("partner connections", () => {
  it("connects public https servers for partners only, then discovers tools", async () => {
    const forwarder = PARTIES.find((p) => p.name.startsWith("Demo Atlas"))!;
    const buyer = PARTIES[0];
    const carrier = PARTIES.find((p) => p.role === "carrier")!;
    expect((await failure(externalSystemsApi.connectPartner({ party_id: buyer.id, server_url: "https://x.example" }))).fieldErrors).toHaveProperty("party_id");
    expect((await failure(externalSystemsApi.connectPartner({ party_id: carrier.id, server_url: "http://x.example" }))).fieldErrors).toHaveProperty("server_url");
    expect((await failure(externalSystemsApi.connectPartner({ party_id: forwarder.id, server_url: "https://y.example" }))).code).toBe("already_connected");
    const c = await externalSystemsApi.connectPartner({ party_id: carrier.id, server_url: "https://mcp.oceanic-line.example" });
    expect(c).toMatchObject({ status: "pending_auth", tools: [] });
    const authed = await externalSystemsApi.authorizePartner(c.id);
    expect(authed.status).toBe("active");
    expect(authed.tools.every((t) => !t.allowed)).toBe(true);
    expect((await failure(externalSystemsApi.authorizePartner(c.id))).code).toBe("already_authorized");
  });

  it("re-approving a changed tool clears the review; write tools are never allowed", async () => {
    const atlas = (await externalSystemsApi.partners()).find((c) => c.id === C(2))!;
    expect(atlas.status).toBe("needs_review");
    const fixed = await externalSystemsApi.setToolAllowed(C(2), "track_shipment", true, etagFor(atlas.version));
    expect(fixed.status).toBe("active");
    expect(callableTools(fixed)).toEqual(["track_shipment", "list_documents"]);
    expect((await failure(externalSystemsApi.setToolAllowed(C(2), "cancel_booking", true))).code).toBe("write_tool_never");
    expect((await failure(externalSystemsApi.setToolAllowed(C(2), "nope", true))).kind).toBe("not_found");
  });

  it("won't disconnect while approved work is queued", async () => {
    const blocked = await failure(externalSystemsApi.disconnectPartner(C(2)));
    expect(blocked.kind).toBe("has_dependents");
    expect(blocked.dependents[0]).toMatchObject({ count: 2 });
    const off = await externalSystemsApi.disconnectPartner(C(1));
    expect(off.status).toBe("disabled");
    expect(callableTools(off)).toEqual([]);
  });
});

describe("agent endpoints and log", () => {
  it("verifies only signed cards on the party's domain, by a person", async () => {
    expect((await externalSystemsApi.verifyEndpoint(E(2))).status).toBe("verified");
    expect((await failure(externalSystemsApi.verifyEndpoint(E(2)))).code).toBe("already_verified");
    expect((await failure(externalSystemsApi.verifyEndpoint(E(3)))).code).toBe("domain_mismatch");
    expect((await failure(externalSystemsApi.verifyEndpoint(E(4)))).code).toBe("signature_invalid");
    expect((await failure(externalSystemsApi.rejectEndpoint(E(4), "")))).toMatchObject({ kind: "validation" });
    expect((await externalSystemsApi.rejectEndpoint(E(4), "Ask them to re-sign the card")).status).toBe("rejected");
  });

  it("pages and filters the log, with a summary in the hook", async () => {
    const all = await externalSystemsApi.logs({ limit: 10 });
    expect(all.items).toHaveLength(10);
    expect(all.next_cursor).toBe("10");
    const errors = await externalSystemsApi.logs({ status: "blocked" });
    expect(errors.items.map((l) => l.connector_label)).toEqual(["Demo Atlas Global Logistics"]);
    const { result } = renderHook(() => useExternalLogs({ connector_type: "partner" }), { wrapper: makeWrapper() });
    await waitFor(() => expect(result.current.items.length).toBe(9));
    expect(result.current.summary.counts.error).toBe(1);
  });

  it("http adapter calls the expected paths", async () => {
    setApiMode("http");
    const calls: { url: string; init: RequestInit }[] = [];
    vi.stubGlobal("fetch", vi.fn(async (url: string, init: RequestInit) => (calls.push({ url, init }), new Response("{}", { status: 200 }))));
    await externalSystemsApi.setToolAllowed("c1", "track shipment", true, etagFor(2));
    await externalSystemsApi.logs({ status: "error" });
    expect(calls[0].url).toMatch(/\/external-systems\/partners\/c1\/tools\/track%20shipment$/);
    expect(calls[0].init.method).toBe("PUT");
    expect(calls[1].url).toMatch(/\/external-systems\/logs\?status=error$/);
  });
});
