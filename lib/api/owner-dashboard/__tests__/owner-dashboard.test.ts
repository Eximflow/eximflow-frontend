import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { quotationsApi } from "@/lib/api/quotations";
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

  it("counts only live sent quotations in the Quoted drill-down", async () => {
    const sent = await quotationsApi.list({ status: ["sent"] });
    const dashboard = await ownerDashboardApi.get("month");
    expect(sent.items.length).toBeGreaterThan(0);
    expect(dashboard.pipeline.find((row) => row.stage === "quoted")).toMatchObject({
      count: sent.items.length,
      href: "/sales/quotations?status=sent",
    });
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

  it("sf7_backend_facts: the mock keeps the shapes owner_dashboard_service.py sends", async () => {
    const month = await ownerDashboardApi.get("month");
    const year = await ownerDashboardApi.get("year");
    // The `current` ageing bucket is never sent.
    expect(month.overdue.buckets.map((b) => b.bucket)).not.toContain("current");
    // Cash starts at the period start (first of the month; the fiscal year's 1 April for year).
    expect(month.cash.date_from).toMatch(/^\d{4}-\d{2}-01$/);
    expect(month.cash.date_from <= month.cash.date_to).toBe(true);
    expect(year.cash.date_from).toBe(year.turnover.fiscal_year_from);
    // period=year is the fiscal year, and says so.
    expect(year.turnover.period).toEqual(year.turnover.fiscal_year);
    expect(year.cash.period_label).toBe("This financial year");
    // Dates are workspace days and agree with days_left.
    const today = month.as_of;
    for (const i of month.proceeds.items) expect(Math.round((Date.parse(i.deadline) - Date.parse(today)) / 86_400_000)).toBe(i.days_left);
    // Ordered and in-production both go to the sales orders list; the 90+ alert goes to the ageing report.
    expect(month.pipeline.filter((p) => ["ordered", "in_production"].includes(p.stage)).map((p) => p.href)).toEqual(["/sales/orders", "/sales/orders"]);
    expect(month.alerts.find((a) => a.code === "overdue_90_plus")!.link.href).toBe("/payments/ageing?bucket=90_plus");

    // Without finance:read: the order book still has amounts (ADR 0025), everything else is null, and no missing rates for hidden figures.
    setMockActor({ role: "sales" });
    const hidden = await ownerDashboardApi.get("month");
    expect(hidden.amounts_visible).toBe(false);
    expect(hidden.order_book.value.amounts.every((a) => a.amount !== null)).toBe(true);
    expect(hidden.cash.received.amounts.every((a) => a.amount === null)).toBe(true);
    expect(hidden.cash.received.missing_rates).toEqual([]);
    expect(hidden.top_buyers.every((b) => b.turnover.missing_rates?.length === 0)).toBe(true);
  });

  it("sf8_forbidden_problem_names_both_permissions", async () => {
    // No built-in role lacks both, so the 403 is built the way the mock does it, from a role with neither.
    const { ownerDashboardMock } = await import("../mock");
    const kit = await import("@/lib/api/setup/mock-kit");
    setMockActor({ role: "viewer" });
    const spy = vi.spyOn(kit, "actorCan").mockReturnValue(false);
    const err = await ownerDashboardMock.get("month").catch((e) => e);
    spy.mockRestore();
    expect(err).toMatchObject({ status: 403 });
    expect(err.problem.details).toMatchObject({ permission: "finance:read", permissions: ["finance:read", "trade:read"] });
    expect(err.problem.detail).toContain("Ask an owner or admin");
  });
});
