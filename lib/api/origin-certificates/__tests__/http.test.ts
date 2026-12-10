import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { setApiMode } from "@/lib/api/core/config";
import { setTokenSource } from "@/lib/auth/token";
import { originCertificatesApi } from "..";
import type { OriginCertificate } from "..";

const calls: { url: string; method: string; body: unknown; headers: Headers }[] = [];

function stub(body: unknown) {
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
});
afterEach(() => {
  setApiMode(null);
  release();
  vi.unstubAllGlobals();
});

const BASE = "http://localhost:3000/api/v1";
const last = () => calls[calls.length - 1];
const cert = { id: "c1", shipment_id: "s1", version: 3, status: "applied" } as OriginCertificate;

describe("origin certificates http adapter", () => {
  it("ac1_list: reads the shipment's certificates and the pack's forms for the pair", async () => {
    stub([]);
    await originCertificatesApi.list("s1");
    expect(last()).toMatchObject({ url: `${BASE}/shipments/s1/origin-certificates`, method: "GET" });
    await originCertificatesApi.forms("s1");
    expect(last().url).toBe(`${BASE}/shipments/s1/origin-forms`);
    await originCertificatesApi.forms("s1", { exporting_country: "IN", importing_country: "DE" });
    expect(last().url).toBe(`${BASE}/shipments/s1/origin-forms?exporting_country=IN&importing_country=DE`);
  });

  it("creates with an Idempotency-Key and updates with If-Match", async () => {
    stub({});
    await originCertificatesApi.create("s1", { kind: "non_preferential", form_code: "OTHER", form_name: "CoO", lines: [{ shipment_line_id: "l1" }] }, "k-1");
    expect(last()).toMatchObject({ url: `${BASE}/shipments/s1/origin-certificates`, method: "POST" });
    expect(last().headers.get("Idempotency-Key")).toBe("k-1");
    await originCertificatesApi.update(cert, { form_name: "New" });
    expect(last()).toMatchObject({ url: `${BASE}/shipments/s1/origin-certificates/c1`, method: "PATCH", body: { form_name: "New" } });
    expect(last().headers.get("If-Match")).toBe('W/"3"');
  });

  it("ac4_transition_bodies: sends each target's own body with If-Match", async () => {
    stub({});
    const url = `${BASE}/shipments/s1/origin-certificates/c1/transitions`;
    await originCertificatesApi.transition(cert, { to: "applied", applied_on: "2026-12-10", application_ref: "APP-1" });
    expect(last()).toMatchObject({ url, method: "POST", body: { to: "applied", applied_on: "2026-12-10", application_ref: "APP-1" } });
    expect(last().headers.get("If-Match")).toBe('W/"3"');
    await originCertificatesApi.transition(cert, { to: "issued", certificate_no: "COC-1", issued_on: "2026-12-12", issued_document_id: "d1" });
    expect(last().body).toEqual({ to: "issued", certificate_no: "COC-1", issued_on: "2026-12-12", issued_document_id: "d1" });
    await originCertificatesApi.transition(cert, { to: "rejected", reason: "Wrong HS" });
    expect(last().body).toEqual({ to: "rejected", reason: "Wrong HS" });
    await originCertificatesApi.transition(cert, { to: "cancelled", reason: "Shipment cancelled" });
    expect(last().body).toEqual({ to: "cancelled", reason: "Shipment cancelled" });
  });
});
