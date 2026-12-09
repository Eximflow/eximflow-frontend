import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { callOp, hasMockOp, opMeta } from "@/lib/api/core/ops";
import { setApiMode } from "@/lib/api/core/config";
import { resetSetupMocks, setMockActor } from "@/lib/api/setup/mock-kit";
import { fails } from "@/lib/api/setup/__tests__/helpers";
import { realisedFxMock, REALISED_GROUPS, registerRealisedFxMockOps } from "@/lib/api/fx-rates";

beforeEach(() => {
  resetSetupMocks();
  setApiMode("mock");
  registerRealisedFxMockOps();
});

afterEach(() => {
  setApiMode(null);
  vi.unstubAllGlobals();
});

describe("payments_realised_fx (#169)", () => {
  it("calls GET /payments/realised-fx with the query params over http", async () => {
    const seen: string[] = [];
    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
        seen.push(`${init?.method ?? "GET"} ${typeof input === "string" ? input : input instanceof URL ? input.href : input.url}`);
        return new Response(JSON.stringify(realisedFxMock({})), { status: 200, headers: { "content-type": "application/json" } });
      }),
    );
    setApiMode("http");
    await callOp("payments_realised_fx", { query: { date_from: "2026-11-01", date_to: "2026-11-30", group_by: "customer", lines: true } });
    expect(seen).toHaveLength(1);
    expect(seen[0]).toMatch(/^GET .*\/payments\/realised-fx\?/);
    for (const part of ["date_from=2026-11-01", "date_to=2026-11-30", "group_by=customer", "lines=true"]) expect(seen[0]).toContain(part);
  });

  it("is the GET /payments/realised-fx operation with a mock registered", () => {
    expect(opMeta("payments_realised_fx")).toMatchObject({ method: "GET", path: "/payments/realised-fx" });
    expect(opMeta("payments_realised_fx").screens).toContain("FX-01");
    expect(hasMockOp("payments_realised_fx")).toBe(true);
    expect(REALISED_GROUPS).toEqual(["month", "customer", "shipment", "invoice", "payment"]);
  });

  it("serves USD and EUR receipts against an INR base, one with a missing rate", async () => {
    const r = await callOp("payments_realised_fx", { query: { group_by: "customer", lines: true } });
    expect(r.base_currency).toBe("INR");
    expect(r.group_by).toBe("customer");
    expect(r.totals).toMatchObject({ gains: "19500.00", losses: "-1200.00", net: "18300.00", count: 4, missing: 1 });
    expect(r.groups.map((g) => g.label).sort()).toEqual(["Synthetic Buyer GmbH", "Synthetic Buyer Inc"]);
    expect(new Set(r.lines!.map((l) => l.invoice_currency))).toEqual(new Set(["USD", "EUR"]));
    const missing = r.lines!.find((l) => l.missing)!;
    expect(missing).toMatchObject({ gain: null, realised_rate: null, status: "realised_rate_missing" });
    expect(r.missing_rates).toEqual([{ currency: "EUR", base_currency: "INR", on: missing.realised_on }]);
    expect(r.rates.length).toBeGreaterThan(0);
  });

  it("filters by currency and range, and leaves the lines out unless asked", async () => {
    const usd = await callOp("payments_realised_fx", { query: { currency: "USD" } });
    expect(usd.lines).toBeUndefined();
    expect(usd.totals).toMatchObject({ count: 2, missing: 0, net: "13800.00" });
    const none = await callOp("payments_realised_fx", { query: { date_from: "2020-01-01", date_to: "2020-01-31", group_by: "month" } });
    expect(none.totals).toMatchObject({ count: 0, gains: "0.00", losses: "0.00" });
    expect(none.groups).toEqual([]);
  });

  it("needs finance:read", async () => {
    setMockActor({ role: "viewer" });
    expect((await fails(callOp("payments_realised_fx", { query: {} }))).status).toBe(403);
    expect(() => realisedFxMock({})).toThrow();
  });
});
