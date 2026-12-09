import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { setApiMode } from "@/lib/api/core/config";
import { shippingInstructionsApi } from "@/lib/api/shipping-instructions";

interface Call {
  url: URL;
  method: string;
  headers: Record<string, string>;
  body: unknown;
}

const S = "5a1e0000-0000-4000-a000-000000000418";

/** A server answering GET/PUT with a versioned SI whose consignee edit has a master value. */
function stubServer() {
  const calls: Call[] = [];
  const state = { version: 2, consignee: "Edited consignee", edited: ["consignee"] as string[] };
  const read = () => ({ shipment_id: S, version: state.version, status: "draft", consignee: state.consignee, edited_fields: state.edited, master_values: { consignee: "Master consignee" } });
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string, init: RequestInit) => {
      const body = init.body ? (JSON.parse(init.body as string) as Record<string, unknown>) : undefined;
      calls.push({ url: new URL(url), method: init.method ?? "GET", headers: init.headers as Record<string, string>, body });
      if (init.method === "PUT" && body) {
        // A value equal to its master value clears the edit (server-side rule).
        state.consignee = body.consignee as string;
        state.edited = state.consignee === "Master consignee" ? [] : state.edited;
        state.version += 1;
      }
      return new Response(JSON.stringify(read()), { status: 200, headers: { "Content-Type": "application/json", ETag: `W/"${state.version}"` } });
    }),
  );
  return calls;
}

beforeEach(() => setApiMode("http"));
afterEach(() => {
  setApiMode(null);
  vi.unstubAllGlobals();
});

describe("shipping-instructions http adapter", () => {
  it("ac1_get_put: loads with get_shipping_instructions and saves with put_shipping_instructions and If-Match", async () => {
    const calls = stubServer();
    const si = await shippingInstructionsApi.get(S);
    expect(`${calls[0].method} ${calls[0].url.pathname}`).toBe(`GET /api/v1/shipments/${S}/shipping-instructions`);
    expect(si.status).toBe("draft");
    const saved = await shippingInstructionsApi.save(S, { notify: "Notify me" }, { ifMatch: 'W/"2"' });
    expect(`${calls[1].method} ${calls[1].url.pathname}`).toBe(`PUT /api/v1/shipments/${S}/shipping-instructions`);
    expect(calls[1].headers["If-Match"]).toBe('W/"2"');
    expect(calls[1].body).toEqual({ notify: "Notify me" });
    expect(saved.etag).toBe('W/"3"');
  });

  it("ac2_reset_sends_master: putting the master value clears the edit", async () => {
    const calls = stubServer();
    const si = await shippingInstructionsApi.get(S);
    const master = si.master_values.consignee as string;
    const saved = await shippingInstructionsApi.save(S, { consignee: master }, { ifMatch: 'W/"2"' });
    expect(calls[1].body).toEqual({ consignee: "Master consignee" });
    expect(saved.data.edited_fields).not.toContain("consignee");
  });
});
