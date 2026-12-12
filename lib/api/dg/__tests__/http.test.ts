import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { setApiMode } from "@/lib/api/core/config";
import { dgApi } from "../index";

const S = "5a1e0000-0000-4000-a000-000000000418";

interface Call {
  url: URL;
  method: string;
  headers: Record<string, string>;
  body: unknown;
}

function declaration(over: Record<string, unknown> = {}) {
  return { shipment_id: S, version: 3, status: "draft", lines: [], emergency_contact_name: null, emergency_contact_phone: null, signatory_name: null, signatory_position: null, place_of_signing: null, signed_at: null, packing_certificate_name: null, additional_information: null, document_id: null, generated_document_id: null, doc_number: null, approval_id: null, finalized_at: null, missing: ["emergency_contact_phone", "lines.1.technical_name"], updated_at: "2026-12-10T08:00:00Z", ...over };
}

function stub(responses: { status?: number; body: unknown; etag?: string }[]) {
  const calls: Call[] = [];
  let n = 0;
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string, init: RequestInit) => {
      calls.push({ url: new URL(url), method: init.method ?? "GET", headers: init.headers as Record<string, string>, body: init.body ? JSON.parse(init.body as string) : undefined });
      const r = responses[Math.min(n++, responses.length - 1)];
      return new Response(JSON.stringify(r.body), { status: r.status ?? 200, headers: { "Content-Type": r.status && r.status >= 400 ? "application/problem+json" : "application/json", ...(r.etag ? { ETag: r.etag } : {}) } });
    }),
  );
  return calls;
}

beforeEach(() => setApiMode("http"));
afterEach(() => {
  setApiMode(null);
  vi.unstubAllGlobals();
});

describe("DG declaration over http (#91)", () => {
  it("ac1_get_put_if_match", async () => {
    const calls = stub([{ body: declaration() }, { body: declaration({ version: 4, missing: [] }), etag: 'W/"4"' }]);
    const got = await dgApi.get(S);
    expect(`${calls[0].method} ${calls[0].url.pathname}`).toBe(`GET /api/v1/shipments/${S}/dg-declaration`);
    expect(got.missing).toEqual(["emergency_contact_phone", "lines.1.technical_name"]);
    const saved = await dgApi.save(S, { emergency_contact_phone: "+91 98200 11111" }, { ifMatch: 'W/"3"' });
    expect(`${calls[1].method} ${calls[1].url.pathname}`).toBe(`PUT /api/v1/shipments/${S}/dg-declaration`);
    expect(calls[1].headers["If-Match"]).toBe('W/"3"');
    expect(calls[1].body).toEqual({ emergency_contact_phone: "+91 98200 11111" });
    expect(saved.etag).toBe('W/"4"');
    expect(saved.data.missing).toEqual([]);
  });

  it("finalise drafts the DGD through generate_document, then rereads the declaration", async () => {
    const calls = stub([{ body: { document_type_code: "DGD" } }, { body: declaration({ status: "final", missing: [] }) }]);
    const r = await dgApi.finalize(S, { idempotencyKey: "k1" });
    expect(calls.map((c) => `${c.method} ${c.url.pathname}`)).toEqual(["POST /api/v1/documents/generate", `GET /api/v1/shipments/${S}/dg-declaration`]);
    expect(calls[0].body).toMatchObject({ type: "DGD", shipment_id: S });
    expect(r.declaration.status).toBe("final");
  });
});
