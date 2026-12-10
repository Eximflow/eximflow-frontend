/** Remittance mapping (#334): the real backend refuses allocate / undo without If-Match, so the http adapter sends the remittance's version. */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { setApiMode } from "@/lib/api/core/config";
import { proceedsApi } from "@/lib/api/proceeds";

interface Call {
  url: string;
  method: string;
  headers: Record<string, string>;
}

function stubFetch() {
  const calls: Call[] = [];
  vi.stubGlobal(
    "fetch",
    vi.fn(async (input: string | Request, init?: RequestInit) => {
      const req = typeof input === "string" ? null : input;
      const headers = new Headers(init?.headers ?? req?.headers);
      calls.push({ url: req?.url ?? String(input), method: (init?.method ?? req?.method ?? "GET").toUpperCase(), headers: Object.fromEntries(headers.entries()) });
      return new Response(JSON.stringify({ id: "irm1", version: 4, allocations: [] }), { status: 200, headers: { "content-type": "application/json" } });
    }),
  );
  return calls;
}

beforeEach(() => setApiMode("http"));
afterEach(() => {
  setApiMode(null);
  vi.unstubAllGlobals();
});

describe("proceeds http: If-Match on remittance writes", () => {
  it("sends the remittance's ETag when mapping", async () => {
    const calls = stubFetch();
    await proceedsApi.allocateRemittance("irm1", { lines: [{ invoice_id: "inv1", amount: "10.00" }] }, 3, { idempotencyKey: "k1" });
    expect(calls[0]).toMatchObject({ method: "POST" });
    expect(calls[0].url).toMatch(/\/irms\/irm1\/allocations$/);
    expect(calls[0].headers["if-match"]).toBe('W/"3"');
    expect(calls[0].headers["idempotency-key"]).toBe("k1");
  });

  it("sends the remittance's ETag when undoing a mapping", async () => {
    const calls = stubFetch();
    await proceedsApi.undoRemittanceAllocation("irm1", "al1", 4, "wrong bill");
    expect(calls[0]).toMatchObject({ method: "DELETE" });
    expect(calls[0].url).toMatch(/\/irms\/irm1\/allocations\/al1\?reason=wrong\+bill$|reason=wrong%20bill$/);
    expect(calls[0].headers["if-match"]).toBe('W/"4"');
  });
});
