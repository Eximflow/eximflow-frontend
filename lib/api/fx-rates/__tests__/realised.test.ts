import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { callOp, hasMockOp, opMeta } from "@/lib/api/core/ops";
import { setApiMode } from "@/lib/api/core/config";
import { resetSetupMocks, setMockActor } from "@/lib/api/setup/mock-kit";
import { fails } from "@/lib/api/setup/__tests__/helpers";
import { db as moneyDb, resetAllMoneyMocks } from "@/lib/api/payments/mock";
import { realisedFxMock, REALISED_GROUPS, registerRealisedFxMockOps } from "@/lib/api/fx-rates";

const ALL_TIME = "2000-01-01";

beforeEach(() => {
  resetSetupMocks();
  resetAllMoneyMocks();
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

  it("serves the demo's foreign-currency receipts against an INR base, one with a missing rate", async () => {
    const r = await callOp("payments_realised_fx", { query: { date_from: ALL_TIME, group_by: "customer", lines: true } });
    const lines = r.lines!;
    expect(r.base_currency).toBe("INR");
    expect(r.group_by).toBe("customer");
    expect(lines.length).toBeGreaterThan(2);
    expect(r.totals).toMatchObject({ count: lines.length, missing: 1 });
    expect(new Set(lines.map((l) => l.invoice_currency)).size).toBeGreaterThan(1);
    // the ids are the demo's own invoices and receipts, so INV-02 and the receipt drawer find their line
    const s = moneyDb();
    for (const l of lines) {
      expect(s.invoices.some((i) => i.id === l.invoice_id)).toBe(true);
      expect(s.payments.some((p) => p.id === l.payment_id)).toBe(true);
    }
    const missing = lines.filter((l) => l.missing);
    expect(missing).toHaveLength(1);
    expect(missing[0]).toMatchObject({ gain: null, realised_rate: null, status: "realised_rate_missing" });
    expect(r.missing_rates).toEqual([{ currency: missing[0]!.invoice_currency, base_currency: "INR", on: missing[0]!.realised_on }]);
    expect(r.groups.length).toBeGreaterThan(0);
    expect(r.rates.length).toBeGreaterThan(0);
  });

  it("always returns lines (empty unless asked), like the backend", async () => {
    const r = await callOp("payments_realised_fx", { query: { date_from: ALL_TIME } });
    expect(r.lines).toEqual([]);
    expect(r.totals.count).toBeGreaterThan(0);
    expect(r.groups).toEqual([]);
  });

  it("filters by customer and by the receipt's value date", async () => {
    const all = (await callOp("payments_realised_fx", { query: { date_from: ALL_TIME, lines: true } })).lines!;
    const one = all[0]!;
    const byCustomer = await callOp("payments_realised_fx", { query: { date_from: ALL_TIME, customer_id: one.customer_id, lines: true } });
    expect(byCustomer.lines!.length).toBeGreaterThan(0);
    expect(byCustomer.lines!.every((l) => l.customer_id === one.customer_id)).toBe(true);
    const byDay = await callOp("payments_realised_fx", { query: { date_from: one.realised_on, date_to: one.realised_on, lines: true } });
    expect(byDay.lines!.some((l) => l.payment_id === one.payment_id)).toBe(true);
    expect(byDay.lines!.every((l) => l.realised_on === one.realised_on)).toBe(true);
    const none = await callOp("payments_realised_fx", { query: { date_from: "2000-01-01", date_to: "2000-01-31", group_by: "month" } });
    expect(none.totals).toMatchObject({ count: 0, gains: "0.00", losses: "0.00" });
    expect(none.groups).toEqual([]);
  });

  it("needs finance:read", async () => {
    setMockActor({ role: "viewer" });
    expect((await fails(callOp("payments_realised_fx", { query: {} }))).status).toBe(403);
    expect(() => realisedFxMock({})).toThrow();
  });
});
