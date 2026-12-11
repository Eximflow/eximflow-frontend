import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { callOp, hasMockOp, setApiMode } from "@/lib/api/core";
import { resetSetupMocks, setMockActor } from "@/lib/api/setup/mock-kit";
import { fails } from "@/lib/api/setup/__tests__/helpers";
import { accountingHttp, accountingMock as m, activeLedgerOf, canRetry, mappingsUpdateBody, withMapped } from "@/lib/api/accounting";
import { mockAccountingMappingsVersion } from "@/lib/api/accounting/mock";

type Call = { url: string; method: string; headers: Record<string, string>; body: unknown };
let calls: Call[] = [];

function stubFetch(respond: (c: Call) => Response) {
  calls = [];
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string, init: RequestInit) => {
      const c: Call = { url: String(url), method: init.method ?? "GET", headers: init.headers as Record<string, string>, body: init.body === undefined ? undefined : JSON.parse(String(init.body)) };
      calls.push(c);
      return respond(c);
    }),
  );
}
const ok = (body: unknown) => new Response(JSON.stringify(body), { status: 200, headers: { "content-type": "application/json" } });

beforeEach(() => resetSetupMocks());
afterEach(() => {
  setApiMode(null);
  vi.unstubAllGlobals();
});

describe("accounting adapters", () => {
  it("every web-facing operation has a mock handler", () => {
    for (const id of ["get_accounting_status", "connect_accounting", "disconnect_accounting", "list_accounting_options", "get_accounting_mappings", "set_accounting_mappings", "list_accounting_sync_log", "retry_accounting_sync_item"] as const) expect(hasMockOp(id)).toBe(true);
  });

  it("http calls the real paths with If-Match on the mapping", async () => {
    setApiMode("http");
    stubFetch(() => ok({}));
    await accountingHttp.connect("xero");
    await accountingHttp.saveMappings("xero", { accounts: {} }, 3);
    await accountingHttp.syncLog("xero", { status: "failed" });
    await accountingHttp.retry("xero", "item-1");
    await accountingHttp.disconnect("xero");
    expect(calls.map((c) => `${c.method} ${new URL(c.url, "http://x").pathname.replace(/^.*\/api\/v1/, "")}`)).toEqual([
      "POST /integrations/accounting/xero/connect",
      "PUT /integrations/accounting/xero/mappings",
      "GET /integrations/accounting/xero/sync-log",
      "POST /integrations/accounting/xero/sync-log/item-1/retry",
      "DELETE /integrations/accounting/xero",
    ]);
    expect(Object.values(calls[1].headers)).toContain('W/"3"');
    expect(new URL(calls[2].url, "http://x").searchParams.get("status")).toBe("failed");
  });

  it("http rethrows a 404 that is not provider_not_connected", async () => {
    setApiMode("http");
    stubFetch(() => new Response(JSON.stringify({ title: "Not found", status: 404 }), { status: 404, headers: { "content-type": "application/problem+json" } }));
    expect((await fails(accountingHttp.status("xero"))).status).toBe(404);
  });

  it("http turns 404 provider_not_connected into the not_connected state", async () => {
    setApiMode("http");
    stubFetch(() => new Response(JSON.stringify({ title: "Not found", status: 404, details: { code: "provider_not_connected" } }), { status: 404, headers: { "content-type": "application/problem+json" } }));
    const s = await accountingHttp.status("quickbooks");
    expect(s.status).toBe("not_connected");
    expect(s.counts).toEqual({ pending: 0, waiting: 0, failed: 0, done_today: 0 });
  });

  it("mock and http answer the same shape for status", async () => {
    setApiMode("mock");
    const mock = await m.status("xero");
    setApiMode("http");
    stubFetch(() => ok(mock));
    expect(Object.keys(await accountingHttp.status("xero")).sort()).toEqual(Object.keys(mock).sort());
  });
});

describe("accounting mock rules", () => {
  it("one ledger at a time: the 409 names the active one", async () => {
    const err = await fails(m.connect("zoho_books"));
    expect(err.status).toBe(409);
    expect(err.code).toBe("accounting_already_connected");
    expect(activeLedgerOf(err)).toBe("xero");
    await m.disconnect("xero");
    await m.connect("zoho_books");
    expect((await m.status("zoho_books")).status).toBe("connected");
  });

  it("status of a never-connected provider is not_connected; its other reads are 404", async () => {
    expect((await m.status("quickbooks")).status).toBe("not_connected");
    expect((await fails(m.mappings("quickbooks"))).status).toBe(404);
  });

  it("mapping needs the current version and queues waiting entries once nothing is missing", async () => {
    const before = await m.mappings("xero");
    expect(before.missing).toEqual(["account:credit_notes", "account:debit_notes", "account:bank_charges", "bank_account:default"]);
    expect((await fails(m.saveMappings("xero", mappingsUpdateBody(before), before.version + 1))).status).toBe(412);
    let body = mappingsUpdateBody(before);
    for (const k of ["credit_notes", "debit_notes", "bank_charges"]) body = withMapped(body, "accounts", k, { external_id: `xero-${k}`, external_name: k });
    body = withMapped(body, "bank_accounts", "default", { external_id: "xero-bank", external_name: "Bank" });
    const saved = await m.saveMappings("xero", body, before.version);
    expect(saved.version).toBe(before.version + 1);
    expect(saved.missing).toEqual([]);
    expect(mockAccountingMappingsVersion("xero")).toBe(saved.version);
    const log = await m.syncLog("xero", {});
    expect(log.items.some((i) => i.status === "waiting")).toBe(false);
  });

  it("every save queues waiting entries again, and QuickBooks also needs the sales item", async () => {
    const before = await m.mappings("xero");
    await m.saveMappings("xero", mappingsUpdateBody(before), before.version);
    expect((await m.syncLog("xero", {})).items.some((i) => i.status === "waiting")).toBe(false);
    await m.disconnect("xero");
    await m.connect("quickbooks");
    expect((await m.mappings("quickbooks")).missing).toContain("item:sales");
    expect((await m.mappings("quickbooks")).missing).toContain("tax:default");
  });

  it("mapping and retry need integrations:manage; reading needs finance:read; options need manage", async () => {
    setMockActor({ role: "finance" });
    await m.status("xero");
    expect((await fails(m.options("xero"))).status).toBe(403);
    expect((await fails(m.connect("xero"))).status).toBe(403);
    expect((await fails(m.saveMappings("xero", {}, 3))).status).toBe(403);
    setMockActor({ role: "viewer" });
    expect((await fails(m.status("xero"))).status).toBe(403);
  });

  it("retry only for failed or waiting entries (409 item_not_retryable)", async () => {
    const log = await m.syncLog("xero", {});
    const done = log.items.find((i) => i.status === "done")!;
    const failed = log.items.find((i) => i.status === "failed")!;
    expect(canRetry(done)).toBe(false);
    const err = await fails(m.retry("xero", done.id));
    expect(err.status).toBe(409);
    expect(err.code).toBe("item_not_retryable");
    expect((await m.retry("xero", failed.id)).status).toBe("pending");
  });

  it("callOp in mock mode reaches the same handlers", async () => {
    setApiMode("mock");
    const s = await callOp("get_accounting_status", { path: { provider: "xero" } });
    expect(s.external_org_name).toBe("Meridian Exports Ltd");
  });
});
