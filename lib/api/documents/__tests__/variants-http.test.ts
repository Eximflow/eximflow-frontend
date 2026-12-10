import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { etagFor, setApiMode } from "@/lib/api/core";
import { resetMockGates } from "@/lib/api/me/mock";
import { setCurrentDemo } from "@/lib/auth/demo";
import { DOCUMENTS_MOCK_IDS as ids, documentsApi, recordsApi, resetDocumentsMock } from "../index";

interface Call {
  url: URL;
  method: string;
  headers: Record<string, string>;
  body: unknown;
}

const VARIANT = {
  id: "v1",
  document_type_code: "CI",
  party_id: "p1",
  party_name: "Buyer",
  party_country: "BR",
  locale: "es",
  template_id: null,
  options: { show_hs_codes: true, show_net_weight: true, show_origin_per_line: false, show_unit_prices: true, show_buyer_po: true, amount_in_words: true },
  wording: {},
  notes: null,
  version: 3,
  created_at: "2026-01-01T00:00:00Z",
  updated_at: "2026-01-01T00:00:00Z",
  archived_at: null,
};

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

beforeEach(() => {
  resetDocumentsMock();
  resetMockGates();
  setCurrentDemo(null);
});
afterEach(() => {
  setApiMode(null);
  vi.unstubAllGlobals();
});

describe("buyer variants adapter", () => {
  it("ac1_operations: list, create, update and archive call the operations with the right headers", async () => {
    setApiMode("http");
    const calls = stub(200, [VARIANT]);
    await documentsApi.variants("CI");
    stub(200, VARIANT);
    const writes = stub(200, VARIANT);
    await documentsApi.createVariant("CI", { party_id: "p1", locale: "es" }, { idempotencyKey: "key-1" });
    await documentsApi.updateVariant("CI", "v1", { locale: "fr" }, { ifMatch: etagFor(3) });
    const gone = stub(204);
    await documentsApi.archiveVariant("CI", "v1", { ifMatch: etagFor(3) });

    expect(`${calls[0].method} ${calls[0].url.pathname}`).toBe("GET /api/v1/templates/CI/variants");
    expect(`${writes[0].method} ${writes[0].url.pathname}`).toBe("POST /api/v1/templates/CI/variants");
    expect(writes[0].headers["Idempotency-Key"]).toBe("key-1");
    expect(writes[0].body).toEqual({ party_id: "p1", locale: "es" });
    expect(`${writes[1].method} ${writes[1].url.pathname}`).toBe("PATCH /api/v1/templates/CI/variants/v1");
    expect(writes[1].headers["If-Match"]).toBe('W/"3"');
    expect(`${gone[0].method} ${gone[0].url.pathname}`).toBe("DELETE /api/v1/templates/CI/variants/v1");
    expect(gone[0].headers["If-Match"]).toBe('W/"3"');
  });

  it("ac4_mock_shape: mock mode returns the contract's variant fields", async () => {
    setApiMode("mock");
    const list = await documentsApi.variants("CI");
    expect(list.length).toBeGreaterThan(0);
    expect(Object.keys(list[0]).sort()).toEqual(Object.keys(VARIANT).sort());
    expect(Object.keys(list[0].options).sort()).toEqual(Object.keys(VARIANT.options).sort());
    const created = await documentsApi.createVariant("PL", { party_id: ids.party("saigon"), locale: "en" });
    // All four wording slots are always there, null when unset (as the backend returns them).
    expect(Object.keys(list[0].wording).sort()).toEqual(["declaration", "footer", "marks_note", "payment_note"]);
    expect(Object.keys(created.wording).sort()).toEqual(["declaration", "footer", "marks_note", "payment_note"]);
    expect(created.wording.footer).toBeNull();
    const cleared = await documentsApi.updateVariant("PL", created.id, { wording: { footer: "Thanks" } }, { ifMatch: etagFor(1) });
    const back = await documentsApi.updateVariant("PL", created.id, { wording: { footer: null } }, { ifMatch: etagFor(2) });
    expect(cleared.wording.footer).toBe("Thanks");
    expect(back.wording).toEqual({ declaration: null, payment_note: null, marks_note: null, footer: null });
    expect(Object.keys(created).sort()).toEqual(Object.keys(VARIANT).sort());
    const bad = await documentsApi.updateVariant("PL", created.id, { wording: { footer: "{{ x }}" } }, { ifMatch: etagFor(3) }).catch((e: { code?: string }) => e);
    expect((bad as { code?: string }).code).toBe("variant_wording_invalid");
    const lang = await documentsApi.updateVariant("PL", created.id, { locale: "xx" }, { ifMatch: etagFor(3) }).catch((e: { code?: string; problem?: { details?: { available?: string[] } } }) => e);
    expect((lang as { code?: string }).code).toBe("language_unavailable");
    expect((lang as { problem: { details: { available: string[] } } }).problem.details.available).toContain("en");
  });

  it("the buyer picker asks for customers and consignees only, once each", async () => {
    setApiMode("http");
    const calls = stub(200, { items: [], next_cursor: null });
    await recordsApi().parties({ q: "rh", roles: ["customer", "consignee"] });
    expect(calls.map((c) => c.url.searchParams.get("role")).sort()).toEqual(["consignee", "customer"]);
  });
});
