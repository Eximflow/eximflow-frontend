/** Dashboards on the real API (#157): list_dashboards, create/update/archive/restore_dashboard. */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { setApiMode } from "@/lib/api/core/config";
import { setCurrentDemo } from "@/lib/auth/demo";
import { reportsHttp } from "../http";
import { reportsApi, resetReportsMock } from "../index";

type Call = { url: string; method: string; body: unknown; headers: Headers };

function stubFetch(respond: (c: Call) => { status?: number; body?: unknown }) {
  const calls: Call[] = [];
  vi.stubGlobal(
    "fetch",
    vi.fn(async (input: string | Request, init?: RequestInit) => {
      const url = typeof input === "string" ? input : input.url;
      const call: Call = { url, method: (init?.method ?? "GET").toUpperCase(), body: init?.body ? JSON.parse(String(init.body)) : undefined, headers: new Headers(init?.headers) };
      calls.push(call);
      const r = respond(call);
      return new Response(r.status === 204 ? null : JSON.stringify(r.body ?? {}), { status: r.status ?? 200, headers: { "content-type": "application/json" } });
    }),
  );
  return calls;
}

const widget = (over: Record<string, unknown> = {}) => ({
  id: "w1", kind: "kpi", title: null, report_key: "receivables-ageing", saved_view_id: null, filters: {}, measure: "outstanding_base",
  group_by: null, chart_kind: null, compare: null, size: "s", unavailable: false, ...over,
});
const dash = (over: Record<string, unknown> = {}) => ({
  id: "d1", name: "Monday review", description: null, scope: "team", owner_user_id: null, is_default: true, widgets: [widget()],
  created_at: "2026-12-01T00:00:00Z", updated_at: "2026-12-01T00:00:00Z", archived_at: null, version: 2, ...over,
});

beforeEach(() => {
  setApiMode("http");
  setCurrentDemo("demo_owner");
});
afterEach(() => {
  setApiMode(null);
  setCurrentDemo(null);
  vi.unstubAllGlobals();
});

describe("dashboards over HTTP", () => {
  it("ac1_list: lists the caller's and team dashboards, following the cursor", async () => {
    const calls = stubFetch((c) => (new URL(c.url, "http://x").searchParams.get("cursor") ? { body: { items: [dash({ id: "d2", scope: "user", is_default: false })], next_cursor: null } } : { body: { items: [dash()], next_cursor: "c2" } }));
    const list = await reportsHttp.listDashboards({ include_archived: false });
    expect(list.map((d) => d.id)).toEqual(["d1", "d2"]);
    expect(calls.every((c) => c.method === "GET" && new URL(c.url, "http://x").pathname.endsWith("/dashboards"))).toBe(true);
    // The backend's report key maps to the frontend's.
    expect(list[0].widgets[0]).toMatchObject({ report_key: "ageing", unavailable: false });
  });

  it("ac2_writes: create sends an Idempotency-Key; update and archive send If-Match; restore posts", async () => {
    const calls = stubFetch((c) => (c.method === "DELETE" ? { status: 204 } : { body: dash({ version: 3 }) }));
    const w = { ...(widget() as object), report_key: "ageing", unavailable: true, id: "pending-0" } as never;
    await reportsHttp.createDashboard({ name: "Monday review", scope: "team", is_default: true, widgets: [w] }, { idempotencyKey: "idem-1" });
    const created = calls[0];
    expect(created).toMatchObject({ method: "POST" });
    expect(created.headers.get("idempotency-key")).toBe("idem-1");
    const sent = (created.body as { widgets: Record<string, unknown>[] }).widgets[0];
    expect(sent).toMatchObject({ report_key: "receivables-ageing", id: null });
    expect(sent).not.toHaveProperty("unavailable");

    await reportsHttp.updateDashboard("d1", { name: "Renamed" }, '"2"');
    expect(calls[1]).toMatchObject({ method: "PATCH", body: { name: "Renamed" } });
    expect(calls[1].url).toContain("/dashboards/d1");
    expect(calls[1].headers.get("if-match")).toBe('"2"');

    await reportsHttp.archiveDashboard("d1", '"3"');
    expect(calls[2]).toMatchObject({ method: "DELETE" });
    expect(calls[2].headers.get("if-match")).toBe('"3"');

    await reportsHttp.restoreDashboard("d1", '"4"');
    expect(calls[3].method).toBe("POST");
    expect(calls[3].headers.get("if-match")).toBe('"4"');
    expect(calls[3].url).toContain("/dashboards/d1/restore");
  });

  it("keeps an unknown backend report key so the widget can say it isn't available", async () => {
    stubFetch(() => ({ body: dash({ widgets: [widget({ report_key: "brand-new-report" })] }) }));
    expect((await reportsHttp.getDashboard("d1")).widgets[0].report_key).toBe("brand-new-report");
  });
});

describe("dashboards in mock mode", () => {
  it("serves generated shapes (unavailable flag included)", async () => {
    setApiMode(null);
    resetReportsMock();
    const list = await reportsApi.listDashboards({});
    expect(list.length).toBeGreaterThan(0);
    expect(list[0]).toHaveProperty("version");
  });
});
