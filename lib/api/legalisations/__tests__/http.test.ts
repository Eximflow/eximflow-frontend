import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { setApiMode } from "@/lib/api/core/config";
import { setTokenSource } from "@/lib/auth/token";
import { legalisationsApi } from "..";

const calls: { url: string; method: string; body: unknown; headers: Headers }[] = [];

function stub(body: unknown = {}) {
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string, init: RequestInit) => {
      calls.push({ url, method: init.method ?? "GET", body: init.body ? JSON.parse(String(init.body)) : undefined, headers: new Headers(init.headers) });
      return new Response(JSON.stringify(body), { status: 200, headers: { "Content-Type": "application/json" } });
    }),
  );
}

let release: () => void;
beforeEach(() => {
  calls.length = 0;
  setApiMode("http");
  release = setTokenSource(async () => "fake:org_demo_meridian:demo_ops");
  stub([]);
});
afterEach(() => {
  setApiMode(null);
  release();
  vi.unstubAllGlobals();
});

const BASE = "http://localhost:3000/api/v1";
const last = () => calls[calls.length - 1];

describe("legalisations http adapter", () => {
  it("lists and creates on the shipment's path, the create with its Idempotency-Key", async () => {
    await legalisationsApi().list("s1");
    expect(last()).toMatchObject({ url: `${BASE}/shipments/s1/legalisations`, method: "GET" });
    await legalisationsApi().create("s1", { document_ids: ["d1", "d2"], destination_country: "AE", needed_by: "2026-12-20" }, { idempotencyKey: "k-1" });
    expect(last()).toMatchObject({ url: `${BASE}/shipments/s1/legalisations`, method: "POST", body: { document_ids: ["d1", "d2"], destination_country: "AE", needed_by: "2026-12-20" } });
    expect(last().headers.get("Idempotency-Key")).toBe("k-1");
  });

  it("ac4_if_match_job_etag: a step update sends the job's ETag, not the step's", async () => {
    await legalisationsApi().updateStep("s1", "job-1", "step-2", { status: "done", done_on: "2026-12-13", reference: "MEA-9", fee: { amount: "500.00", currency: "INR" } }, 'W/"7"');
    expect(last()).toMatchObject({ url: `${BASE}/shipments/s1/legalisations/job-1/steps/step-2`, method: "PATCH", body: { status: "done", done_on: "2026-12-13", reference: "MEA-9", fee: { amount: "500.00", currency: "INR" } } });
    expect(last().headers.get("If-Match")).toBe('W/"7"');
  });

  it("sends If-Match on the job's update and archive", async () => {
    await legalisationsApi().update("s1", "job-1", { steps: [{ kind: "apostille" }] }, 'W/"2"');
    expect(last()).toMatchObject({ url: `${BASE}/shipments/s1/legalisations/job-1`, method: "PATCH", body: { steps: [{ kind: "apostille" }] } });
    expect(last().headers.get("If-Match")).toBe('W/"2"');
    await legalisationsApi().archive("s1", "job-1", 'W/"3"');
    expect(last()).toMatchObject({ url: `${BASE}/shipments/s1/legalisations/job-1`, method: "DELETE" });
    expect(last().headers.get("If-Match")).toBe('W/"3"');
  });
});
