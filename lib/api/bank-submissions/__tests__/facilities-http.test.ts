import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ApiError, setApiMode } from "@/lib/api/core";
import { bankSubmissionsHttp as api } from "../http";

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
      return new Response(status === 204 ? null : JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });
    }),
  );
  return calls;
}

beforeEach(() => setApiMode("http"));
afterEach(() => {
  setApiMode(null);
  vi.unstubAllGlobals();
});

describe("bank facilities over the generated operations", () => {
  it("lists with include_archived and reads one", async () => {
    const calls = stub(200, { items: [], next_cursor: null });
    await api.facilities({ include_archived: true });
    expect(calls[0]).toMatchObject({ method: "GET" });
    expect(calls[0].url.pathname).toBe("/api/v1/bank-facilities");
    expect(calls[0].url.searchParams.get("include_archived")).toBe("true");
    await api.facility("f1");
    expect(calls[1].url.pathname).toBe("/api/v1/bank-facilities/f1");
  });

  it("creates with an Idempotency-Key and the neutral kind", async () => {
    const calls = stub(201, { id: "f1" });
    await api.createFacility({ bank_id: "b1", kind: "pre_shipment_fc", name: "PCFC – USD", currency: "USD", limit_amount: "500000" }, { idempotencyKey: "k-1" });
    expect(calls[0]).toMatchObject({ method: "POST", body: { kind: "pre_shipment_fc" } });
    expect(calls[0].url.pathname).toBe("/api/v1/bank-facilities");
    expect(calls[0].headers["Idempotency-Key"]).toBe("k-1");
  });

  it("updates and archives with If-Match", async () => {
    const calls = stub(200, { id: "f1" });
    await api.updateFacility("f1", { name: "X" }, 3);
    expect(calls[0]).toMatchObject({ method: "PATCH", body: { name: "X" } });
    expect(calls[0].headers["If-Match"]).toBe('W/"3"');
    const del = stub(204);
    await api.archiveFacility("f1", 4);
    expect(del[0]).toMatchObject({ method: "DELETE" });
    expect(del[0].url.pathname).toBe("/api/v1/bank-facilities/f1");
    expect(del[0].headers["If-Match"]).toBe('W/"4"');
  });

  it("adds a drawdown with allow_excess and an Idempotency-Key", async () => {
    const calls = stub(201, { id: "f1" });
    await api.addDrawdown("f1", { amount: "400000", drawn_on: "2026-12-01" }, { idempotencyKey: "k-2" });
    expect(calls[0].url.pathname).toBe("/api/v1/bank-facilities/f1/drawdowns");
    expect(calls[0].body).toMatchObject({ amount: "400000", allow_excess: false });
    expect(calls[0].headers["Idempotency-Key"]).toBe("k-2");
    await api.addDrawdown("f1", { amount: "400000", drawn_on: "2026-12-01", allow_excess: true });
    expect(calls[1].body).toMatchObject({ allow_excess: true });
  });

  it("repays a drawdown", async () => {
    const calls = stub(200, { id: "f1" });
    await api.repayDrawdown("f1", "d1", { repaid_on: "2026-12-05" });
    expect(calls[0]).toMatchObject({ method: "POST", body: { repaid_on: "2026-12-05" } });
    expect(calls[0].url.pathname).toBe("/api/v1/bank-facilities/f1/drawdowns/d1/repay");
  });

  it("surfaces the stable codes", async () => {
    stub(422, { title: "Unprocessable", status: 422, detail: "Only 380000 is available.", details: { code: "facility_limit_exceeded" } });
    const err = await api.addDrawdown("f1", { amount: "1", drawn_on: "2026-12-01" }).catch((e) => e);
    expect(err).toBeInstanceOf(ApiError);
    expect((err as ApiError).code).toBe("facility_limit_exceeded");
    stub(409, { title: "Conflict", status: 409, detail: "Outstanding.", details: { code: "facility_has_outstanding" } });
    expect(((await api.archiveFacility("f1", 1).catch((e) => e)) as ApiError).code).toBe("facility_has_outstanding");
  });
});
