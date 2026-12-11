import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { setApiMode } from "@/lib/api/core/config";
import { setMockActor } from "@/lib/api/setup/mock-kit";
import { setTokenSource } from "@/lib/auth/token";
import { ownerDashboardApi, ownerDashboardFixture } from "..";

const calls: { url: string; method: string }[] = [];
let answer: unknown = {};
function stub() {
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string, init: RequestInit) => {
      calls.push({ url, method: init.method ?? "GET" });
      return new Response(JSON.stringify(answer), { status: 200, headers: { "Content-Type": "application/json" } });
    }),
  );
}

let release: () => void = () => {};
afterEach(() => {
  setApiMode(null);
  setMockActor(null);
  release();
  vi.unstubAllGlobals();
});

describe("owner dashboard: http", () => {
  beforeEach(() => {
    calls.length = 0;
    setApiMode("http");
    release = setTokenSource(async () => "fake:org_demo_meridian:demo_owner");
    answer = ownerDashboardFixture("month");
    stub();
  });

  it("ac1_calls_owner_dashboard_with_period", async () => {
    await ownerDashboardApi.get();
    expect(calls[calls.length - 1]).toMatchObject({ method: "GET" });
    expect(calls[calls.length - 1].url).toContain("/dashboards/owner");
    expect(new URL(calls[calls.length - 1].url).searchParams.get("period")).toBe("month");

    await ownerDashboardApi.get("quarter");
    expect(new URL(calls[calls.length - 1].url).searchParams.get("period")).toBe("quarter");
    await ownerDashboardApi.get("year");
    expect(new URL(calls[calls.length - 1].url).searchParams.get("period")).toBe("year");
  });
});

describe("owner dashboard: mock", () => {
  beforeEach(() => {
    setApiMode("mock");
  });

  it("ac7_mock_and_http_agree: the same typed call returns the same shape from the mock and from the wire", async () => {
    const fromMock = await ownerDashboardApi.get("quarter");

    setApiMode("http");
    release = setTokenSource(async () => "fake:org_demo_meridian:demo_owner");
    calls.length = 0;
    // The wire answers with what the mock built (same JSON), so the adapters are compared on shape and on the call.
    answer = JSON.parse(JSON.stringify(fromMock));
    stub();
    const fromHttp = await ownerDashboardApi.get("quarter");

    expect(fromHttp).toEqual(fromMock);
    expect(new URL(calls[0].url).searchParams.get("period")).toBe("quarter");
    // The five #652 blocks are present and required, in the contract's order.
    expect(fromMock.pipeline.map((p) => p.stage)).toEqual(["quoted", "ordered", "in_production", "ready_to_ship", "on_the_water"]);
    expect(fromMock.top_buyers.length).toBeLessThanOrEqual(5);
    expect(fromMock.turnover.fiscal_year_from).toMatch(/^\d{4}-\d{2}-01$/);
    expect(fromMock.attention.href).toBe("/alerts");
    // INR base, USD and EUR amounts, and one buyer whose currency has no listed rate.
    expect(fromMock.base_currency).toBe("INR");
    expect(fromMock.turnover.period.amounts.map((a) => a.currency).sort()).toEqual(["EUR", "USD"]);
    expect(fromMock.top_buyers.some((b) => b.turnover.base === null && (b.turnover.missing_rates ?? []).length > 0)).toBe(true);
  });

  it("scales the period figures with the period", async () => {
    const month = await ownerDashboardApi.get("month");
    const year = await ownerDashboardApi.get("year");
    expect(month.cash.period).toBe("month");
    expect(year.cash.period).toBe("year");
    expect(Number(year.turnover.period.amounts.find((a) => a.currency === "USD")!.amount)).toBeGreaterThan(Number(month.turnover.period.amounts.find((a) => a.currency === "USD")!.amount));
  });

  it("without finance:read the amounts are null and the counts stay", async () => {
    setMockActor({ role: "sales" });
    const d = await ownerDashboardApi.get("month");
    expect(d.amounts_visible).toBe(false);
    expect(d.turnover.period.amounts.every((a) => a.amount === null)).toBe(true);
    expect(d.top_buyers.length).toBeGreaterThan(0);
    expect(d.pipeline.every((p) => p.count > 0)).toBe(true);
    setMockActor({ role: "finance" });
    expect((await ownerDashboardApi.get("month")).amounts_visible).toBe(true);
  });
});
