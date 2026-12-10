import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { setApiMode } from "@/lib/api/core/config";
import { etagOf } from "@/lib/api/core/etag";
import { ApiError } from "@/lib/api/core/errors";
import { callOp, hasMockOp } from "@/lib/api/core/ops";
import { setCurrentDemo } from "@/lib/auth/demo";
import { mockAuditRows, resetSetupMocks } from "@/lib/api/setup/mock-kit";
import { eventAllowed, payloadText, roleFieldsOf, roleValueOf, splitSecret, stateOf, updateOf, urlProblem, webhooksApi, webhooksHttp, webhooksMock, type Webhook } from "@/lib/api/webhooks";
import { webhooksTable } from "@/lib/api/webhooks/mock";

const OPS = [
  "list_webhook_subscriptions",
  "get_webhook_subscription",
  "create_webhook_subscription",
  "update_webhook_subscription",
  "archive_webhook_subscription",
  "enable_webhook_subscription",
  "disable_webhook_subscription",
  "rotate_webhook_secret",
  "test_webhook_subscription",
  "list_webhook_deliveries",
  "get_webhook_delivery",
  "redeliver_webhook",
  "list_webhook_events",
] as const;
const ERP = "00000052-0000-4000-8000-000000000001";
const FINANCE = "00000052-0000-4000-8000-000000000002";
const FAILED_DELIVERY = "00000053-0000-4000-8000-000000000003";

async function status(p: Promise<unknown>): Promise<number> {
  try {
    await p;
    return 200;
  } catch (e) {
    return (e as ApiError).status;
  }
}
async function code(p: Promise<unknown>): Promise<string | undefined> {
  try {
    await p;
    return undefined;
  } catch (e) {
    return (e as ApiError).problem.details?.code as string | undefined;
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

describe("webhooks logic", () => {
  it("splits the secret from the subscription", () => {
    const { webhook, secret } = splitSecret({ ...({} as Webhook), id: "w", secret: "whsec_x" });
    expect(secret).toBe("whsec_x");
    expect(webhook).not.toHaveProperty("secret");
  });
  it("derives the shown state and role values", () => {
    expect(stateOf({ status: "active", disabled_reason: null, archived_at: null })).toBe("active");
    expect(stateOf({ status: "disabled", disabled_reason: "failing", archived_at: null })).toBe("failing");
    expect(stateOf({ status: "disabled", disabled_reason: "manual", archived_at: null })).toBe("disabled");
    expect(stateOf({ status: "active", disabled_reason: null, archived_at: "2026-01-01T00:00:00Z" })).toBe("archived");
    expect(roleValueOf({ role: "finance", custom_role_id: null })).toBe("role:finance");
    expect(roleValueOf({ role: null, custom_role_id: "c1" })).toBe("custom:c1");
    expect(roleFieldsOf("role:operations")).toEqual({ role: "operations" });
    expect(roleFieldsOf("custom:c1")).toEqual({ custom_role_id: "c1" });
    expect(eventAllowed({ requires: "finance:read" }, new Set(["trade:read"]))).toBe(false);
    expect(eventAllowed({ requires: "finance:read" }, null)).toBe(true);
  });
  it("checks URLs and sends only changed fields", () => {
    expect(urlProblem("")).toBe("required");
    expect(urlProblem("http://hooks.example.com")).toBe("https");
    expect(urlProblem("https://u:p@hooks.example.com")).toBe("credentials");
    expect(urlProblem("https://hooks.example.com/x")).toBeNull();
    const w = { url: "https://a.example.com", description: null, event_types: ["b", "a"], acts_as: { role: "viewer", custom_role_id: null, label: "Viewer" } } as unknown as Webhook;
    expect(updateOf(w, { url: "https://a.example.com", description: "", event_types: ["a", "b"], roleValue: "role:viewer" })).toBeNull();
    expect(updateOf(w, { url: "https://b.example.com", description: "x", event_types: ["a"], roleValue: "role:sales" })).toEqual({ url: "https://b.example.com", description: "x", event_types: ["a"], role: "sales" });
    expect(payloadText({ a: "<b>" })).toBe('{\n  "a": "<b>"\n}');
  });
});

describe("webhooks http adapter", () => {
  it("calls each operation's contract path, If-Match on edit and no Idempotency-Key on create or rotate", async () => {
    setApiMode("http");
    const calls: { url: string; method: string; headers: Headers; body?: unknown }[] = [];
    const sub = { id: "w1", version: 4 };
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string, init: RequestInit = {}) => {
        const u = new URL(url, "http://x");
        calls.push({ url: u.pathname + u.search, method: init.method ?? "GET", headers: new Headers(init.headers), body: init.body ? JSON.parse(String(init.body)) : undefined });
        const body = /\/deliveries(\?|$)/.test(u.pathname + u.search) || /\/webhook-subscriptions$/.test(u.pathname) && (init.method ?? "GET") === "GET" ? { items: [], next_cursor: null } : u.pathname.endsWith("/webhook-events") ? [] : { ...sub, secret: "whsec_test" };
        return new Response(JSON.stringify(body), { status: init.method === "POST" ? 201 : 200, headers: { "content-type": "application/json" } });
      }),
    );
    await webhooksHttp.list({ include_archived: true });
    await webhooksHttp.get("w1");
    await webhooksHttp.create({ url: "https://hooks.example.com/eximflow", event_types: ["shipment.created"], role: "operations" });
    await webhooksHttp.update("w1", { description: "x" }, etagOf(sub));
    await webhooksHttp.archive("w1");
    await webhooksHttp.enable("w1");
    await webhooksHttp.disable("w1");
    await webhooksHttp.rotateSecret("w1", 12);
    await webhooksHttp.test("w1");
    await webhooksHttp.deliveries("w1", { status: "failed", cursor: "50" });
    await webhooksHttp.delivery("d1");
    await webhooksHttp.redeliver("d1");
    await webhooksHttp.events();
    expect(calls.map((c) => `${c.method} ${c.url.replace(/^\/api\/v1/, "")}`)).toEqual([
      "GET /webhook-subscriptions?include_archived=true",
      "GET /webhook-subscriptions/w1",
      "POST /webhook-subscriptions",
      "PATCH /webhook-subscriptions/w1",
      "DELETE /webhook-subscriptions/w1",
      "POST /webhook-subscriptions/w1/enable",
      "POST /webhook-subscriptions/w1/disable",
      "POST /webhook-subscriptions/w1/rotate-secret",
      "POST /webhook-subscriptions/w1/test",
      "GET /webhook-subscriptions/w1/deliveries?status=failed&cursor=50",
      "GET /webhook-deliveries/d1",
      "POST /webhook-deliveries/d1/redeliver",
      "GET /webhook-events",
    ]);
    expect(calls[2].headers.has("Idempotency-Key")).toBe(false);
    expect(calls[7].headers.has("Idempotency-Key")).toBe(false);
    expect(calls[3].headers.get("If-Match")).toBe(etagOf(sub));
    expect(calls[7].body).toEqual({ overlap_hours: 12 });
    expect(calls[2].body).toEqual({ url: "https://hooks.example.com/eximflow", event_types: ["shipment.created"], role: "operations" });
  });
});

describe("webhooks mock adapter (ac6)", () => {
  it("registers all 13 operations", () => {
    for (const op of OPS) expect(hasMockOp(op), op).toBe(true);
    expect(webhooksApi).toBe(webhooksHttp);
  });

  it("lists synthetic subscriptions (example.com), archived only when asked, with a failing one that auto-disabled", async () => {
    const page = await callOp("list_webhook_subscriptions", { query: {} });
    expect(page.items.some((w) => w.archived_at)).toBe(false);
    for (const w of page.items) expect(new URL(w.url).hostname.endsWith("example.com")).toBe(true);
    const failing = page.items.find((w) => w.id === FINANCE)!;
    expect(failing).toMatchObject({ status: "disabled", disabled_reason: "failing" });
    expect(failing.consecutive_failures).toBeGreaterThan(0);
    const all = await callOp("list_webhook_subscriptions", { query: { include_archived: true } });
    expect(all.items.some((w) => w.archived_at)).toBe(true);
    for (const w of all.items) expect(w).not.toHaveProperty("secret");
  });

  it("returns the secret once and never stores it", async () => {
    const created = await webhooksMock.create({ url: "https://hooks.example.com/new", event_types: ["shipment.created"], role: "operations", description: "New feed" });
    expect(created.secret).toMatch(/^whsec_/);
    expect(created.secret_hint).toBe(`whsec_…${created.secret.slice(-4)}`);
    expect(created.acts_as).toMatchObject({ role: "operations", label: "Operations" });
    const again = await callOp("get_webhook_subscription", { path: { webhook_subscription_id: created.id } });
    expect(again).not.toHaveProperty("secret");
    expect(JSON.stringify(webhooksTable.all())).not.toContain(created.secret);
    expect(JSON.stringify(mockAuditRows())).not.toContain(created.secret);
    const rotated = await webhooksMock.rotateSecret(created.id, 6);
    expect(rotated.secret).not.toBe(created.secret);
    expect(new Date(rotated.previous_secret_expires_at!).getTime() - Date.now()).toBeLessThanOrEqual(6 * 3_600_000 + 1000);
    expect(JSON.stringify(webhooksTable.all())).not.toContain(rotated.secret);
    expect(await status(webhooksMock.rotateSecret(created.id, 999))).toBe(422);
  });

  it("enforces If-Match on edits (428 without, 412 when stale)", async () => {
    const w = await webhooksMock.get(ERP);
    expect(await status(webhooksMock.update(ERP, { description: "x" }, ""))).toBe(428);
    expect(await status(webhooksMock.update(ERP, { description: "x" }, etagOf({ version: w.version + 5 })))).toBe(412);
    const saved = await webhooksMock.update(ERP, { description: "ERP feed" }, etagOf(w));
    expect(saved).toMatchObject({ description: "ERP feed", version: w.version + 1 });
    expect(await status(webhooksMock.update(ERP, { description: "again" }, etagOf(w)))).toBe(412);
  });

  it("checks the role like the backend: no owner, not wider than the creator, able to read every event", async () => {
    expect(await code(webhooksMock.create({ url: "https://hooks.example.com/a", event_types: ["invoice.finalized"], role: "operations" }))).toBe("event_not_readable");
    expect(await code(webhooksMock.create({ url: "https://hooks.example.com/a", event_types: ["shipment.created"], role: "owner" }))).toBe("webhook_role_owner");
    expect(await code(webhooksMock.create({ url: "http://hooks.example.com/a", event_types: ["shipment.created"] }))).toBe("webhook_url_scheme");
    expect(await code(webhooksMock.create({ url: "https://hooks.example.com/a", event_types: ["nope.event"] }))).toBe("unknown_event");
    setCurrentDemo("demo_admin");
    // An admin can't make a subscription that acts as finance (finance:write, bank:reveal are outside an admin's access).
    expect(await status(webhooksMock.create({ url: "https://hooks.example.com/a", event_types: ["invoice.finalized"], role: "finance" }))).toBe(403);
    const ok = await webhooksMock.create({ url: "https://hooks.example.com/a", event_types: ["party.created"] });
    expect(ok.acts_as.role).toBe("viewer");
  });

  it("enables, disables, archives, tests and redelivers with the backend's guards", async () => {
    const enabled = await webhooksMock.enable(FINANCE);
    expect(enabled).toMatchObject({ status: "active", disabled_reason: null, consecutive_failures: 0 });
    const off = await webhooksMock.disable(ERP);
    expect(off).toMatchObject({ status: "disabled", disabled_reason: "manual" });
    expect(await code(webhooksMock.test(ERP))).toBe("webhook_disabled");
    await webhooksMock.enable(ERP);
    const test = await webhooksMock.test(ERP);
    expect(test).toMatchObject({ event_type: "webhook.test", source: "test", status: "pending" });
    const again = await webhooksMock.redeliver(FAILED_DELIVERY);
    const original = await webhooksMock.delivery(FAILED_DELIVERY);
    expect(again).toMatchObject({ source: "redelivery", redelivery_of_id: FAILED_DELIVERY, event_id: original.event_id });
    const archived = await webhooksMock.archive(ERP);
    expect(archived.archived_at).toBeTruthy();
    expect(await code(webhooksMock.update(ERP, { description: "x" }, etagOf(archived)))).toBe("webhook_archived");
  });

  it("pages deliveries, filters by status and returns a delivery's payload and attempts", async () => {
    const first = await webhooksMock.deliveries(ERP);
    expect(first.items).toHaveLength(50);
    expect(first.items[0]).not.toHaveProperty("payload");
    const second = await webhooksMock.deliveries(ERP, { cursor: first.next_cursor });
    expect(second.items.length).toBeGreaterThan(0);
    const failed = await webhooksMock.deliveries(ERP, { status: "failed" });
    expect(failed.items.map((d) => d.id)).toEqual([FAILED_DELIVERY]);
    const detail = await webhooksMock.delivery(FAILED_DELIVERY);
    expect(detail.attempt_log).toHaveLength(3);
    expect(detail.last_status_code).toBe(502);
    expect(detail.payload).toMatchObject({ type: "shipment.track_changed", schema_version: expect.any(String) });
  });

  it("checks permissions like the backend: subscriptions need integrations:manage, the catalogue only tenant:read", async () => {
    setCurrentDemo("demo_viewer");
    expect(await status(webhooksMock.list())).toBe(403);
    expect(await status(webhooksMock.get(ERP))).toBe(403);
    expect(await status(webhooksMock.deliveries(ERP))).toBe(403);
    expect(await status(webhooksMock.create({ url: "https://hooks.example.com/a", event_types: ["party.created"] }))).toBe(403);
    expect(await status(webhooksMock.redeliver(FAILED_DELIVERY))).toBe(403);
    expect(await status(webhooksMock.events())).toBe(200);
    const events = await callOp("list_webhook_events");
    expect(events.every((e) => e.key && e.label && e.requires && e.sample)).toBe(true);
  });
});

describe("webhooks hooks", () => {
  it("hand the secret to onSecret and keep it out of the mutation result and cache", async () => {
    const { renderHook, act: hookAct } = await import("@testing-library/react");
    const { QueryClient, QueryClientProvider } = await import("@tanstack/react-query");
    const { useCreateWebhook } = await import("@/lib/api/webhooks/hooks");
    const qc = new QueryClient();
    const got: string[] = [];
    const { result } = renderHook(() => useCreateWebhook((s) => got.push(s.secret)), { wrapper: ({ children }) => <QueryClientProvider client={qc}>{children}</QueryClientProvider> });
    let returned: unknown;
    await hookAct(async () => {
      returned = await result.current.mutateAsync({ url: "https://hooks.example.com/h", event_types: ["party.created"] });
    });
    expect(got).toHaveLength(1);
    expect(got[0]).toMatch(/^whsec_/);
    expect(returned).not.toHaveProperty("secret");
    expect(JSON.stringify(qc.getMutationCache().getAll().map((m) => m.state))).not.toContain(got[0]);
    expect(JSON.stringify(qc.getQueryCache().getAll().map((q) => q.state))).not.toContain(got[0]);
  });
});
