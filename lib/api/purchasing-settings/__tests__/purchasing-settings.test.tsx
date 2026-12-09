import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { setApiMode } from "@/lib/api/core/config";
import { etagOf } from "@/lib/api/core/etag";
import { hasMockOp } from "@/lib/api/core/ops";
import { fails } from "@/lib/api/setup/__tests__/helpers";
import { mockAuditRows, resetSetupMocks, setMockActor } from "@/lib/api/setup/mock-kit";
import { blankFields, formOf, purchasingSettingsHttp, purchasingSettingsMock as m, trimDecimal, updateOf } from "@/lib/api/purchasing-settings";
import { setCurrentDemo } from "@/lib/auth/demo";

const BODY = { price_tolerance_pct: "3", quantity_tolerance_pct: "0", amount_tolerance_pct: "1", over_receipt_pct: "5", default_match_type: "two_way", expiry_alert_days: 45 } as const;

beforeEach(() => {
  resetSetupMocks();
  setCurrentDemo("demo_owner");
});
afterEach(() => {
  setCurrentDemo(null);
  setMockActor(null);
  setApiMode(null);
  vi.unstubAllGlobals();
});

describe("purchasing settings form logic", () => {
  it("trims server decimals as strings", () => {
    expect([trimDecimal("2.5000"), trimDecimal("0.0000"), trimDecimal("5.0000"), trimDecimal("12.3400"), trimDecimal("7")]).toEqual(["2.5", "0", "5", "12.34", "7"]);
  });
  it("builds the PUT body with strings and an integer", () => {
    const f = formOf({ price_tolerance_pct: "2.5000", quantity_tolerance_pct: "0.0000", amount_tolerance_pct: "1.0000", over_receipt_pct: "5.0000", default_match_type: "three_way", expiry_alert_days: 30, version: 3 });
    expect(updateOf(f)).toEqual({ price_tolerance_pct: "2.5", quantity_tolerance_pct: "0", amount_tolerance_pct: "1", over_receipt_pct: "5", default_match_type: "three_way", expiry_alert_days: 30 });
    expect(blankFields({ ...f, price_tolerance_pct: "", expiry_alert_days: " " })).toEqual(["price_tolerance_pct", "expiry_alert_days"]);
  });
});

describe("purchasing settings http adapter", () => {
  it("calls the contract paths, strings in the body and If-Match on the PUT", async () => {
    setApiMode("http");
    const calls: { url: string; method: string; headers: Headers; body?: unknown }[] = [];
    const rec = { ...BODY, version: 3 };
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string, init: RequestInit = {}) => {
        calls.push({ url: new URL(url, "http://x").pathname, method: init.method ?? "GET", headers: new Headers(init.headers), body: init.body ? JSON.parse(String(init.body)) : undefined });
        return new Response(JSON.stringify(rec), { status: 200, headers: { "content-type": "application/json" } });
      }),
    );
    await purchasingSettingsHttp.get();
    await purchasingSettingsHttp.set({ ...BODY }, etagOf(rec));
    expect(calls.map((c) => `${c.method} ${c.url.replace(/^\/api\/v1/, "")}`)).toEqual(["GET /settings/purchasing", "PUT /settings/purchasing"]);
    expect(calls[1].headers.get("If-Match")).toBe('W/"3"');
    expect(calls[1].body).toEqual(BODY);
    expect(typeof (calls[1].body as typeof BODY).price_tolerance_pct).toBe("string");
  });
});

describe("purchasing settings mock adapter", () => {
  it("registers both operations", () => {
    expect(hasMockOp("get_purchasing_settings")).toBe(true);
    expect(hasMockOp("set_purchasing_settings")).toBe(true);
  });
  it("returns synthetic defaults", async () => {
    expect(await m.get()).toEqual({ price_tolerance_pct: "2.5000", quantity_tolerance_pct: "0.0000", amount_tolerance_pct: "1.0000", over_receipt_pct: "5.0000", default_match_type: "three_way", expiry_alert_days: 30, version: 3 });
  });
  it("enforces If-Match and bumps the version", async () => {
    const cur = await m.get();
    expect((await fails(m.set({ ...BODY }, 'W/"2"'))).status).toBe(412);
    expect((await fails(m.set({ ...BODY }, ""))).status).toBe(428);
    const saved = await m.set({ ...BODY }, etagOf(cur));
    expect(saved).toMatchObject({ price_tolerance_pct: "3", default_match_type: "two_way", expiry_alert_days: 45, version: 4 });
    expect((await m.get()).version).toBe(4);
    expect(mockAuditRows().some((r) => (r.summary ?? "").startsWith("Purchasing settings"))).toBe(true);
  });
  it("answers 422 on the field and checks permissions", async () => {
    const cur = await m.get();
    expect((await fails(m.set({ ...BODY, price_tolerance_pct: "150" }, etagOf(cur)))).fieldErrors.price_tolerance_pct).toMatch(/0 to 100/);
    expect((await fails(m.set({ ...BODY, expiry_alert_days: -1 }, etagOf(cur)))).fieldErrors.expiry_alert_days).toMatch(/days/);
    expect((await fails(m.set({ ...BODY, expiry_alert_days: 366 }, etagOf(cur)))).status).toBe(422);
    setMockActor({ role: "sales" });
    expect((await fails(m.set({ ...BODY }, etagOf(cur)))).status).toBe(403);
    setMockActor({ role: "viewer" });
    expect((await m.get()).version).toBe(3); // a viewer may read (trade:read)
    expect((await fails(m.set({ ...BODY }, etagOf(cur)))).status).toBe(403);
  });
});
