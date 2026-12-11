import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { setApiMode } from "@/lib/api/core";
import { jobWorkApi } from "../api";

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

describe("job work http adapter", () => {
  it("lists with the status and job worker filters", async () => {
    const calls = stub(200, { items: [], next_cursor: null });
    await jobWorkApi.page({ status: "issued", job_worker_id: "w1", cursor: "c1" });
    expect(calls[0].method).toBe("GET");
    expect(calls[0].url.pathname).toBe("/api/v1/job-work-orders");
    expect(Object.fromEntries(calls[0].url.searchParams)).toMatchObject({ status: "issued", job_worker_id: "w1", cursor: "c1" });
  });

  it("creates with an Idempotency-Key", async () => {
    const calls = stub(201, { id: "o1" });
    await jobWorkApi.create({ job_worker_id: "w", process: "Dyeing", output_product_id: "p", output_quantity: "10", output_unit: "MTR", allowed_loss_pct: "3" }, { idempotencyKey: "k1" });
    expect(calls[0]).toMatchObject({ method: "POST", body: { process: "Dyeing" } });
    expect(calls[0].headers["Idempotency-Key"]).toBe("k1");
  });

  it("edits a draft with If-Match", async () => {
    const calls = stub(200, { id: "o1" });
    await jobWorkApi.update("o1", { process: "Calendering" }, 3);
    expect(calls[0]).toMatchObject({ method: "PATCH" });
    expect(calls[0].url.pathname).toBe("/api/v1/job-work-orders/o1");
    expect(calls[0].headers["If-Match"]).toBe('W/"3"');
  });

  it("issues material and receives output on the sub-resources, with If-Match", async () => {
    const calls = stub(201, { id: "o1" });
    await jobWorkApi.issue("o1", { product_id: "p", quantity: "5000", unit: "KGM", goods_class: "input", issued_on: "2026-01-01", lot_id: "l1" }, 2, { idempotencyKey: "k2" });
    await jobWorkApi.receive("o1", { received_on: "2026-01-02", lines: [{ kind: "output", product_id: "p", quantity: "4750", unit: "KGM", consumptions: [{ issue_id: "i1", quantity: "4750", unit: "KGM", loss_quantity: "190" }] }] }, 3);
    expect(calls[0].url.pathname).toBe("/api/v1/job-work-orders/o1/issues");
    expect(calls[0].headers["If-Match"]).toBe('W/"2"');
    expect(calls[0].headers["Idempotency-Key"]).toBe("k2");
    expect(calls[1].url.pathname).toBe("/api/v1/job-work-orders/o1/receipts");
    expect(calls[1].body).toMatchObject({ lines: [{ kind: "output" }] });
  });

  it("transitions and links bills without an Idempotency-Key", async () => {
    const calls = stub(200, { id: "o1" });
    await jobWorkApi.transition("o1", "cancelled", "Buyer cancelled", 4);
    await jobWorkApi.linkBill("o1", "b1", 5);
    await jobWorkApi.unlinkBill("o1", "b1", 6);
    expect(calls[0]).toMatchObject({ method: "POST", body: { to: "cancelled", reason: "Buyer cancelled" } });
    expect(calls[0].url.pathname).toBe("/api/v1/job-work-orders/o1/transitions");
    expect(calls[0].headers["Idempotency-Key"]).toBeUndefined();
    expect(calls[1]).toMatchObject({ method: "POST", body: { vendor_bill_id: "b1" } });
    expect(calls[2]).toMatchObject({ method: "DELETE" });
    expect(calls[2].url.pathname).toBe("/api/v1/job-work-orders/o1/bills/b1");
    expect(calls[2].headers["If-Match"]).toBe('W/"6"');
  });
});
