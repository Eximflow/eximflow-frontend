import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { setApiMode } from "@/lib/api/core/config";
import { ApiError } from "@/lib/api/core/errors";
import { callOp, hasMockOp } from "@/lib/api/core/ops";
import { setCurrentDemo } from "@/lib/auth/demo";
import { resetSetupMocks } from "@/lib/api/setup/mock-kit";
import { formatChange, formatCredits, pausedReasonKey, pluralCount, resetDate, setCreditsScenario, shareOf } from "@/lib/api/credits";

const OPS = ["get_credits", "list_credit_ledger", "get_credit_status", "request_credits", "get_credit_request"] as const;

async function code(p: Promise<unknown>): Promise<string | number | undefined> {
  try {
    await p;
    return 200;
  } catch (e) {
    return (e as ApiError).code ?? (e as ApiError).status;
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

describe("credits display rules", () => {
  it("shows at most two decimals and none when whole", () => {
    expect(formatCredits("1240.0000")).toBe("1,240");
    expect(formatCredits("212.5000")).toBe("212.5");
    expect(formatCredits("0.5")).toBe("0.5");
    expect(formatCredits("0.3333")).toBe("0.33");
    expect(formatCredits(null)).toBe("0");
  });
  it("signs ledger changes", () => {
    expect(formatChange("1500.0000")).toBe("+1,500");
    expect(formatChange("-3.0000")).toBe("−3");
    expect(formatChange("-259.5000")).toBe("−259.5");
  });
  it("picks the plural from the number shown", () => {
    expect(pluralCount("1.0000")).toBe(1);
    expect(pluralCount("212.5")).toBe(212.5);
  });
  it("resets one month after the cycle started", () => {
    expect(resetDate("2027-01-01T12:00:00Z", "en-GB")).toBe("1 Feb");
    expect(resetDate("2026-12-01T12:00:00Z", "en-GB")).toBe("1 Jan");
    expect(resetDate(null)).toBeNull();
  });
  it("works out a share of use", () => {
    expect(shareOf("140", "260")).toBeCloseTo(0.538, 3);
    expect(shareOf("1", "0")).toBe(0);
  });
});

describe("credits http adapter", () => {
  it("calls each operation's contract path", async () => {
    setApiMode("http");
    const calls: string[] = [];
    const headers: Headers[] = [];
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string, init: RequestInit = {}) => {
        const u = new URL(url, "http://x");
        headers.push(new Headers(init.headers));
        calls.push(`${init.method ?? "GET"} ${u.pathname.replace(/^\/api\/v1/, "")}${u.search}`);
        return new Response(JSON.stringify({ items: [], next_cursor: null }), { status: init.method === "POST" ? 201 : 200, headers: { "content-type": "application/json" } });
      }),
    );
    await callOp("get_credits");
    await callOp("list_credit_ledger", { query: { cursor: "50" } });
    await callOp("get_credit_status");
    await callOp("request_credits", { body: { reason: "More please" } });
    expect(headers[3].get("Idempotency-Key")).toBeTruthy();
    await callOp("get_credit_request", { path: { request_id: "r1" } });
    expect(calls).toEqual(["GET /billing/credits", "GET /billing/credits/ledger?cursor=50", "GET /billing/credits/status", "POST /billing/credits/requests", "GET /billing/credits/requests/r1"]);
  });
});

describe("credits mock handlers", () => {
  it("registers every operation", () => {
    for (const op of OPS) expect(hasMockOp(op), op).toBe(true);
  });
  it("answers each state", async () => {
    for (const s of ["ok", "low", "exhausted", "not_metered"] as const) {
      setCreditsScenario(s);
      const status = await callOp("get_credit_status");
      expect(status.state).toBe(s);
    }
    setCreditsScenario("low");
    expect((await callOp("get_credit_status")).balance).toBe("212.5000");
    setCreditsScenario("not_metered");
    expect((await callOp("get_credits")).balance).toBeNull();
    expect((await callOp("list_credit_ledger", { query: {} })).items).toEqual([]);
  });
  it("pages the ledger by cursor", async () => {
    const first = await callOp("list_credit_ledger", { query: {} });
    expect(first.items).toHaveLength(50);
    expect(first.next_cursor).toBe("50");
    const second = await callOp("list_credit_ledger", { query: { cursor: first.next_cursor } });
    expect(second.items).toHaveLength(6);
    expect(second.next_cursor).toBeNull();
    expect(second.items.map((e) => e.kind)).toEqual(expect.arrayContaining(["grant", "top_up", "usage", "expiry"]));
  });
  it("takes one open request at a time and refuses when credits are off", async () => {
    expect(await code(callOp("request_credits", { body: { reason: "  " } }))).toBe("invalid");
    const r = await callOp("request_credits", { body: { reason: "Onboarding a team" } });
    expect(r.reference).toMatch(/^CR-[0-9A-F]{8}$/);
    expect(r.reference).toBe(`CR-${r.id.replace(/-/g, "").slice(0, 8).toUpperCase()}`);
    expect((await callOp("get_credit_status")).open_request?.reference).toBe(r.reference);
    expect(await code(callOp("request_credits", { body: { reason: "Again" } }))).toBe("credit_request_open");
    expect((await callOp("get_credit_request", { path: { request_id: r.id } })).status).toBe("open");
    resetSetupMocks();
    setCreditsScenario("not_metered");
    expect(await code(callOp("request_credits", { body: { reason: "Hi" } }))).toBe("credits_not_enabled");
  });
  it("keeps the page and ledger to settings:manage; the status, sending a request and reading one are open to every member", async () => {
    setCurrentDemo("demo_viewer");
    expect(await code(callOp("get_credits"))).toBe("permission_denied");
    expect(await code(callOp("list_credit_ledger", { query: {} }))).toBe("permission_denied");
    expect((await callOp("get_credit_status")).state).toBe("ok");
    const r = await callOp("request_credits", { body: { reason: "A viewer asks" } });
    expect((await callOp("get_credit_request", { path: { request_id: r.id } })).reference).toBe(r.reference);
    expect(await code(callOp("get_credit_request", { path: { request_id: "00000000-0000-4000-8000-000000000000" } }))).toBe("credit_request_not_found");
  });
  it("answers used-up workspaces that keep running AI", async () => {
    setCreditsScenario("exhausted_continues");
    const o = await callOp("get_credits");
    expect(o.state).toBe("exhausted");
    expect(o.pauses_at_zero).toBe(false);
    setCreditsScenario("exhausted");
    expect((await callOp("get_credits")).pauses_at_zero).toBe(true);
  });
  it("sorts usage by feature, biggest first, and names one unit on the rate card", async () => {
    const o = await callOp("get_credits");
    const credits = o.by_feature.map((f) => Number(f.credits));
    expect(credits).toEqual([...credits].sort((x, y) => y - x));
    expect(o.rates.find((r) => r.meter === "document_pages_read")?.unit_label).toBe("page");
  });
});

describe("paused reason (#529)", () => {
  const REASONS = ["allowance_exhausted", "credits_exhausted", "credits_cap_reached", "ai_off_for_deployment", "feature_off_for_deployment", "ai_off_for_workspace", "feature_off_for_workspace", "shadow_for_deployment", "shadow_for_workspace", "shadow_unsupported", "platform_override"];
  it("maps every reason to its own key; on, null and unknown have none", () => {
    expect(new Set(REASONS.map(pausedReasonKey)).size).toBe(REASONS.length);
    for (const r of REASONS) expect(pausedReasonKey(r)).toBe(r === "credits_exhausted" ? "credits.paused" : `credits.pausedFor.${r}`);
    for (const r of ["on", null, undefined, "", "brand_new"]) expect(pausedReasonKey(r)).toBeNull();
  });
  it("mock sends a reason only on the paused demo state", async () => {
    setCreditsScenario("exhausted");
    expect((await callOp("get_credit_status")).paused_reason).toBe("credits_exhausted");
    expect((await callOp("get_credits")).paused_reason).toBe("credits_exhausted");
    for (const s of ["ok", "low", "exhausted_continues", "not_metered"] as const) {
      setCreditsScenario(s);
      expect((await callOp("get_credit_status")).paused_reason).toBeNull();
    }
  });
  it("http passes the field through unchanged, like the mock", async () => {
    setApiMode("http");
    vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify({ state: "exhausted", balance: "0.0000", cycle_started_at: null, cycle_credited: null, open_request: null, pauses_at_zero: true, paused_reason: "credits_cap_reached" }), { status: 200, headers: { "content-type": "application/json" } })));
    expect((await callOp("get_credit_status")).paused_reason).toBe("credits_cap_reached");
  });
});
