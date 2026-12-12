import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { setApiMode } from "@/lib/api/core/config";
import { hasMockOp } from "@/lib/api/core/ops";
import { setMockActor } from "@/lib/api/setup/mock-kit";
import { setTokenSource } from "@/lib/auth/token";
import { ownerProfitApi, ownerProfitFixture } from "..";
import { useOwnerProfit } from "../hooks";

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

describe("owner profit: http", () => {
  beforeEach(() => {
    calls.length = 0;
    setApiMode("http");
    release = setTokenSource(async () => "fake:org_demo_meridian:demo_owner");
    answer = ownerProfitFixture("month");
    stub();
  });

  it("ac1_profit_query_follows_period", async () => {
    await ownerProfitApi.get();
    expect(calls[calls.length - 1]).toMatchObject({ method: "GET" });
    expect(new URL(calls[calls.length - 1].url).pathname).toMatch(/\/dashboards\/owner\/profit$/);
    expect(new URL(calls[calls.length - 1].url).searchParams.get("period")).toBe("month");
    await ownerProfitApi.get("quarter");
    expect(new URL(calls[calls.length - 1].url).searchParams.get("period")).toBe("quarter");
    await ownerProfitApi.get("year");
    expect(new URL(calls[calls.length - 1].url).searchParams.get("period")).toBe("year");
  });
});

describe("owner profit: mock", () => {
  beforeEach(() => {
    setApiMode("mock");
  });

  it("importing the hooks alone registers the mock operation", () => {
    expect(useOwnerProfit).toBeTypeOf("function");
    expect(hasMockOp("owner_profit")).toBe(true);
  });

  it("ac5_mock_and_http_agree: the same typed call returns the same shape from the mock and from the wire", async () => {
    const fromMock = await ownerProfitApi.get("quarter");

    setApiMode("http");
    release = setTokenSource(async () => "fake:org_demo_meridian:demo_owner");
    calls.length = 0;
    answer = JSON.parse(JSON.stringify(fromMock));
    stub();
    const fromHttp = await ownerProfitApi.get("quarter");

    expect(fromHttp).toEqual(fromMock);
    expect(new URL(calls[0].url).searchParams.get("period")).toBe("quarter");
    // Synthetic content the card needs: base currency, decimal strings, one negative margin, one provisional row.
    expect(fromMock.currency).toBe("INR");
    expect(fromMock.period).toBe("quarter");
    expect(fromMock.amounts_visible).toBe(true);
    expect(fromMock.revenue).toMatch(/^\d+\.\d{4}$/);
    expect(fromMock.best.length).toBeLessThanOrEqual(5);
    expect(fromMock.worst.length).toBeLessThanOrEqual(5);
    // Backend order: best largest first, worst most negative first; percentages are 4-decimal strings.
    const margins = (rows: typeof fromMock.best) => rows.map((r) => Number(r.actual_margin));
    expect(margins(fromMock.best)).toEqual([...margins(fromMock.best)].sort((a, b) => b - a));
    expect(margins(fromMock.worst)).toEqual([...margins(fromMock.worst)].sort((a, b) => a - b));
    expect(fromMock.margin_pct).toMatch(/^-?\d+\.\d{4}$/);
    expect(fromMock.worst.some((r) => r.actual_margin?.startsWith("-"))).toBe(true);
    expect([...fromMock.best, ...fromMock.worst].some((r) => r.provisional)).toBe(true);
    expect(fromMock.best[0].href).toBe(`/shipments/${fromMock.best[0].shipment_id}/money`);
    expect(fromMock.date_from <= fromMock.date_to).toBe(true);
  });

  it("scales the figures with the period", async () => {
    const month = await ownerProfitApi.get("month");
    const year = await ownerProfitApi.get("year");
    expect(year.shipments).toBeGreaterThan(month.shipments);
    expect(year.period_label).toBe("This financial year");
  });

  it("a person without finance:read gets counts but no amounts or rows", async () => {
    setMockActor({ role: "sales" });
    const hidden = await ownerProfitApi.get("month");
    expect(hidden).toMatchObject({ amounts_visible: false, revenue: null, actual_margin: null, margin_pct: null, best: [], worst: [] });
    expect(hidden.shipments).toBeGreaterThan(0);
    // The backend cannot know these without the amounts.
    expect(hidden.provisional).toBeNull();
    expect(hidden.excluded).toBeNull();

    setMockActor({ role: "finance" });
    expect((await ownerProfitApi.get("month")).amounts_visible).toBe(true);
  });
});
