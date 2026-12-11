import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { setApiMode } from "@/lib/api/core";
import { guaranteesHttp as api } from "../http";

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
      return new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });
    }),
  );
  return calls;
}

beforeEach(() => setApiMode("http"));
afterEach(() => {
  setApiMode(null);
  vi.unstubAllGlobals();
});

describe("bank guarantees over the generated operations", () => {
  it("list_bank_guarantees sends the filters", async () => {
    const calls = stub(200, { items: [], next_cursor: null });
    await api.list({ direction: "issued", status: "active", expiring_within_days: 30, limit: 50 });
    expect(calls[0]).toMatchObject({ method: "GET" });
    expect(calls[0].url.pathname).toBe("/api/v1/bank-guarantees");
    expect(calls[0].url.searchParams.get("direction")).toBe("issued");
    expect(calls[0].url.searchParams.get("status")).toBe("active");
    expect(calls[0].url.searchParams.get("expiring_within_days")).toBe("30");
  });

  it("get_bank_guarantee reads one", async () => {
    const calls = stub(200, { id: "g1" });
    await api.get("g1");
    expect(calls[0].url.pathname).toBe("/api/v1/bank-guarantees/g1");
  });

  it("create_bank_guarantee posts with an Idempotency-Key", async () => {
    const calls = stub(201, { id: "g1" });
    await api.create({ direction: "issued", instrument: "guarantee", purpose: "advance_payment", rules: "none", amount: "30000", currency: "USD", issue_date: "2026-12-01", expiry_date: "2027-03-31", applicant_id: "a", beneficiary_id: "b", issuing_bank_id: "c", lc_id: null }, { idempotencyKey: "k-1" });
    expect(calls[0]).toMatchObject({ method: "POST", body: { purpose: "advance_payment", lc_id: null } });
    expect(calls[0].url.pathname).toBe("/api/v1/bank-guarantees");
    expect(calls[0].headers["Idempotency-Key"]).toBe("k-1");
  });

  it("update_bank_guarantee patches with If-Match", async () => {
    const calls = stub(200, { id: "g1" });
    await api.update("g1", { bank_ref: "X" }, 3);
    expect(calls[0]).toMatchObject({ method: "PATCH", body: { bank_ref: "X" } });
    expect(calls[0].headers["If-Match"]).toBe('W/"3"');
  });

  it("add_bank_guarantee_event posts to /events with If-Match", async () => {
    const calls = stub(200, { id: "g1" });
    await api.addEvent("g1", { kind: "reduction", on_date: "2027-01-15", amount: "15000" }, 4);
    expect(calls[0]).toMatchObject({ method: "POST", body: { kind: "reduction", amount: "15000" } });
    expect(calls[0].url.pathname).toBe("/api/v1/bank-guarantees/g1/events");
    expect(calls[0].headers["If-Match"]).toBe('W/"4"');
  });

  it("transition_bank_guarantee posts to /transitions with the reason", async () => {
    const calls = stub(200, { id: "g1" });
    await api.transition("g1", { to: "cancelled", reason: "Not needed" }, 5);
    expect(calls[0]).toMatchObject({ method: "POST", body: { to: "cancelled", reason: "Not needed" } });
    expect(calls[0].url.pathname).toBe("/api/v1/bank-guarantees/g1/transitions");
    expect(calls[0].headers["If-Match"]).toBe('W/"5"');
  });
});
