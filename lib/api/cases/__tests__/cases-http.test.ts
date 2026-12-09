import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ApiError, etagFor, setApiMode } from "@/lib/api/core";
import { casesApi } from "..";

interface Call {
  url: URL;
  method: string;
  headers: Record<string, string>;
  body: unknown;
}

function stub(status = 200, body: unknown = {}) {
  const calls: Call[] = [];
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string, init: RequestInit) => {
      calls.push({ url: new URL(url), method: init.method ?? "GET", headers: init.headers as Record<string, string>, body: init.body ? JSON.parse(init.body as string) : undefined });
      return new Response(JSON.stringify(body), { status, headers: { "Content-Type": status >= 400 ? "application/problem+json" : "application/json" } });
    }),
  );
  return calls;
}

beforeEach(() => setApiMode("http"));
afterEach(() => {
  setApiMode(null);
  vi.unstubAllGlobals();
});

describe("cases http adapter", () => {
  it("lists with the contract's filters", async () => {
    const calls = stub(200, { items: [], next_cursor: null });
    await casesApi.list({ status: ["open", "waiting_on_us"], owner_id: "u1", priority: "high", overdue: true, q: "BL", limit: 50 });
    expect(calls[0].method).toBe("GET");
    expect(calls[0].url.pathname).toBe("/api/v1/cases");
    expect(calls[0].url.searchParams.getAll("status")).toEqual(["open", "waiting_on_us"]);
    expect(Object.fromEntries(calls[0].url.searchParams)).toMatchObject({ owner_id: "u1", priority: "high", overdue: "true", q: "BL", limit: "50" });
  });

  it("opens a case from a conversation on the thread's path", async () => {
    const calls = stub(201, { id: "c1" });
    await casesApi.createFromThread("t1", { category: "documents", priority: "high", subject: "BL draft consignee wrong" });
    expect(calls[0]).toMatchObject({ method: "POST", body: { category: "documents", priority: "high", subject: "BL draft consignee wrong" } });
    expect(calls[0].url.pathname).toBe("/api/v1/inbox/threads/t1/case");
  });

  it("surfaces the 409 code when the conversation already has a case", async () => {
    stub(409, { type: "about:blank", title: "Conflict", status: 409, detail: "This conversation already has a case.", code: "thread_already_has_case" });
    const err = await casesApi.createFromThread("t1", { category: "other", priority: "normal" }).catch((e) => e as ApiError);
    expect(err).toBeInstanceOf(ApiError);
    expect((err as ApiError).status).toBe(409);
    expect((err as ApiError).code).toBe("thread_already_has_case");
  });

  it("sends If-Match on update, transition and settings, not on links", async () => {
    const calls = stub(200, { id: "c1" });
    await casesApi.update("c1", { priority: "urgent" }, etagFor(3));
    await casesApi.transition("c1", { to: "resolved", resolution_note: "Corrected BL draft v2 sent" }, etagFor(4));
    await casesApi.updateSettings({ response_hours: { urgent: 2 } }, etagFor(1));
    await casesApi.addLink("c1", { subject_type: "shipment", subject_id: "s1" });
    await casesApi.removeLink("c1", "l1");
    expect(calls.map((c) => [c.method, c.url.pathname])).toEqual([
      ["PATCH", "/api/v1/cases/c1"],
      ["POST", "/api/v1/cases/c1/transitions"],
      ["PUT", "/api/v1/settings/cases"],
      ["POST", "/api/v1/cases/c1/links"],
      ["DELETE", "/api/v1/cases/c1/links/l1"],
    ]);
    const lower = (h: Record<string, string>) => Object.fromEntries(Object.entries(h).map(([k, v]) => [k.toLowerCase(), v]));
    expect(lower(calls[0].headers)["if-match"]).toBe(etagFor(3));
    expect(lower(calls[1].headers)["if-match"]).toBe(etagFor(4));
    expect(lower(calls[2].headers)["if-match"]).toBe(etagFor(1));
    expect(lower(calls[3].headers)["if-match"]).toBeUndefined();
    expect(calls[1].body).toEqual({ to: "resolved", resolution_note: "Corrected BL draft v2 sent" });
  });

  it("creates with an Idempotency-Key and reads settings and one case", async () => {
    const calls = stub(200, { id: "c1" });
    await casesApi.create({ party_id: "p1", category: "quality", priority: "normal", subject: "Moisture above spec" }, { idempotencyKey: "idem-1" });
    await casesApi.get("c1");
    await casesApi.getSettings();
    const lower = (h: Record<string, string>) => Object.fromEntries(Object.entries(h).map(([k, v]) => [k.toLowerCase(), v]));
    expect(lower(calls[0].headers)["idempotency-key"]).toBe("idem-1");
    expect(calls.slice(1).map((c) => c.url.pathname)).toEqual(["/api/v1/cases/c1", "/api/v1/settings/cases"]);
  });
});
