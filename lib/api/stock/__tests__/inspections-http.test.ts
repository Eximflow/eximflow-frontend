import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { setApiMode } from "@/lib/api/core";
import { setTokenSource } from "@/lib/auth/token";
import { httpStockApi, type InspectionCreate } from "../index";

const calls: { url: string; method: string; headers: Record<string, string>; body: unknown }[] = [];
let release: () => void;
const BASE = "http://localhost:3000/api/v1";
const last = () => calls[calls.length - 1];
const json = (body: unknown) => new Response(JSON.stringify(body), { status: 200, headers: { "Content-Type": "application/json" } });

beforeEach(() => {
  calls.length = 0;
  setApiMode("http");
  release = setTokenSource(async () => "fake:org_demo_meridian:demo_ops");
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string, init: RequestInit) => {
      calls.push({ url, method: init.method ?? "GET", headers: Object.fromEntries(new Headers(init.headers).entries()), body: init.body ? JSON.parse(String(init.body)) : undefined });
      return json({ items: [], next_cursor: null, id: "i1" });
    }),
  );
});
afterEach(() => {
  setApiMode(null);
  release();
  vi.unstubAllGlobals();
});

describe("inspections http adapter (QC-01)", () => {
  it("lists a lot's inspections with list_inspections?lot_id=", async () => {
    await httpStockApi.inspections({ lot_id: "l1", limit: 50 });
    const u = new URL(last().url);
    expect(last().method).toBe("GET");
    expect(u.origin + u.pathname).toBe(`${BASE}/inspections`);
    expect([u.searchParams.get("lot_id"), u.searchParams.get("limit")]).toEqual(["l1", "50"]);
  });

  it("reads one inspection", async () => {
    await httpStockApi.inspection("i 1");
    expect(new URL(last().url).pathname).toBe("/api/v1/inspections/i%201");
  });

  it("records a check with an Idempotency-Key and the body as given (no outcome is sent)", async () => {
    const body: InspectionCreate = { product_id: "p1", inspection_type: "incoming", lot_id: "l1", results_source: "internal_lab", results: [{ spec_parameter_id: "sp1", result: "99.9", remarks: null, confirmed: false }] };
    await httpStockApi.createInspection(body, { idempotencyKey: "k-1" });
    expect(last().method).toBe("POST");
    expect(new URL(last().url).pathname).toBe("/api/v1/inspections");
    expect(last().headers["idempotency-key"]).toBe("k-1");
    expect(last().body).toEqual(body);
    expect(JSON.stringify(last().body)).not.toMatch(/outcome|pass|fail/);
  });

  it("completes and decides with If-Match and no Idempotency-Key", async () => {
    await httpStockApi.updateInspection("i1", { status: "completed", disposition: "accepted", disposition_reason: "Agreed" }, 3);
    expect(last().method).toBe("PATCH");
    expect(new URL(last().url).pathname).toBe("/api/v1/inspections/i1");
    expect(last().headers["if-match"]).toBe('W/"3"');
    expect(last().headers["idempotency-key"]).toBeUndefined();
    expect(last().body).toEqual({ status: "completed", disposition: "accepted", disposition_reason: "Agreed" });
  });
});
