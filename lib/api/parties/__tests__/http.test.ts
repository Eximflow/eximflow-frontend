import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ApiError, etagFor, setApiMode } from "@/lib/api/core";
import { partiesApi } from "../index";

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

describe("parties http adapter", () => {
  it("lists with filters, cursor and limit; boards with group_by", async () => {
    const calls = stub(200, { items: [], next_cursor: null });
    await partiesApi.list({ role: "customer", country: "DE", q: "rhein", include_archived: true }, { cursor: "abc", limit: 25 });
    expect(calls[0].url.pathname).toBe("/api/v1/parties");
    expect(Object.fromEntries(calls[0].url.searchParams)).toEqual({ role: "customer", country: "DE", q: "rhein", include_archived: "true", cursor: "abc", limit: "25" });
    await partiesApi.board("country", { show_empty: true });
    expect(calls[1].url.search).toBe("?show_empty=true&group_by=country");
  });

  it("sends If-Match on versioned writes and an Idempotency-Key on creates", async () => {
    const calls = stub(200, { id: "p1" });
    await partiesApi.update("p1", { notes: "x" }, { ifMatch: etagFor(4) });
    expect(calls[0]).toMatchObject({ method: "PATCH", body: { notes: "x" } });
    expect(calls[0].url.pathname).toBe("/api/v1/parties/p1");
    expect(calls[0].headers["If-Match"]).toBe('W/"4"');
    await partiesApi.create({ legal_name: "A", roles: ["customer"], country: "DE" }, { idempotencyKey: "idem-1" });
    expect(calls[1].headers["Idempotency-Key"]).toBe("idem-1");
    await partiesApi.createBankAccount("p1", { label: "EUR", currency: "EUR", country: "DE", account_holder: "A", bank_name: "B", iban: "DE89370400440532013000" }, { idempotencyKey: "idem-2" });
    expect(calls[2].url.pathname).toBe("/api/v1/parties/p1/bank-accounts");
    expect(calls[2].headers["Idempotency-Key"]).toBe("idem-2");
  });

  it("archives with DELETE + If-Match and handles 204", async () => {
    const calls = stub(204);
    await expect(partiesApi.archive("p 1", { ifMatch: etagFor(2) })).resolves.toBeUndefined();
    expect(calls[0]).toMatchObject({ method: "DELETE" });
    expect(calls[0].url.pathname).toBe("/api/v1/parties/p%201");
    await partiesApi.archiveBankAccount("p1", "b1", { ifMatch: etagFor(3) });
    expect(calls[1].url.pathname).toBe("/api/v1/parties/p1/bank-accounts/b1");
    expect(calls[1].headers["If-Match"]).toBe('W/"3"');
  });

  it("calls the sub-resource paths from openapi.json", async () => {
    const calls = stub(200, []);
    await partiesApi.listContacts("p1");
    await partiesApi.restoreContact("p1", "c1");
    await partiesApi.listAddresses("p1");
    await partiesApi.verifyBankAccount("p1", "b1", { method: "call_back", note: "Called" });
    await partiesApi.listDocumentRequirements("p1", { includeArchived: true });
    await partiesApi.listFacts("p1");
    await partiesApi.confirmFact("m1", "ok");
    await partiesApi.rejectFact("m2");
    await partiesApi.summary("p1");
    expect(calls.map((c) => `${c.method} ${c.url.pathname}${c.url.search}`)).toEqual([
      "GET /api/v1/parties/p1/contacts",
      "POST /api/v1/parties/p1/contacts/c1/restore",
      "GET /api/v1/parties/p1/addresses",
      "POST /api/v1/parties/p1/bank-accounts/b1/verify",
      "GET /api/v1/parties/p1/document-requirements?include_archived=true",
      "GET /api/v1/parties/p1/memory",
      "POST /api/v1/memory/m1/confirm",
      "POST /api/v1/memory/m2/reject",
      "GET /api/v1/parties/p1/summary",
    ]);
    expect(calls[6].body).toEqual({ note: "ok" });
    expect(calls[7].body).toBeNull();
  });

  it("calls the real merge, credit-limit and exposure operations (no MOCK paths left)", async () => {
    const calls = stub(200, {});
    await partiesApi.mergePreview("dup", { intoPartyId: "p1", takeFromDuplicate: ["notes", "website"] });
    await partiesApi.merge("dup", { into_party_id: "p1", fields: { notes: "source" }, reverify_bank_accounts: false });
    await partiesApi.listCreditLimits("p1", { includeArchived: true });
    await partiesApi.createCreditLimit("p1", { amount: "5.00", currency: "USD", source: "internal" });
    await partiesApi.updateCreditLimit("p1", "l1", { amount: "1.00" }, { ifMatch: etagFor(1) });
    await partiesApi.archiveCreditLimit("p1", "l1", { ifMatch: etagFor(2) });
    await partiesApi.exposure("p1");
    expect(calls.map((c) => `${c.method} ${c.url.pathname}${c.url.search}`)).toEqual([
      "GET /api/v1/parties/dup/merge-preview?into_party_id=p1&take_from_duplicate=notes&take_from_duplicate=website",
      "POST /api/v1/parties/dup/merge",
      "GET /api/v1/parties/p1/credit-limits?include_archived=true",
      "POST /api/v1/parties/p1/credit-limits",
      "PATCH /api/v1/parties/p1/credit-limits/l1",
      "DELETE /api/v1/parties/p1/credit-limits/l1",
      "GET /api/v1/parties/p1/exposure",
    ]);
    expect(calls[4].headers["If-Match"]).toBe('W/"1"');
    expect(calls[5].headers["If-Match"]).toBe('W/"2"');
  });

  it("PATCHes a credit limit with exactly the fields CreditLimitUpdate allows (no source)", async () => {
    const calls = stub(200, {});
    await partiesApi.updateCreditLimit("p1", "l1", { amount: "2.00", currency: "USD", insurer_name: "Ins", policy_reference: null, valid_from: "2026-12-01", valid_to: null, conditions: null }, { ifMatch: etagFor(3) });
    expect(calls[0].body).toEqual({ amount: "2.00", currency: "USD", insurer_name: "Ins", policy_reference: null, valid_from: "2026-12-01", valid_to: null, conditions: null });
  });

  it("calls the screenings paths that aren't in openapi.json yet", async () => {
    const calls = stub(200, {});
    await partiesApi.listScreenings("p1");
    await partiesApi.recordScreening("p1", { lists: ["OFAC SDN"], screened_at: "2026-12-01T00:00:00Z", result: "clear" });
    expect(calls.map((c) => `${c.method} ${c.url.pathname}`)).toEqual(["GET /api/v1/parties/p1/screenings", "POST /api/v1/parties/p1/screenings"]);
  });

  it("turns problem+json into ApiError kinds (dependents on 409)", async () => {
    stub(409, { title: "Conflict", status: 409, detail: "Still used", details: { code: "has_dependents", dependents: [{ subject_type: "shipment", label: "Shipments", count: 1, refs: ["EXP-1"] }] } });
    const err = await partiesApi.archive("p1", { ifMatch: etagFor(1) }).catch((e) => e);
    expect(err).toBeInstanceOf(ApiError);
    expect(err.kind).toBe("has_dependents");
    expect(err.dependents[0].refs).toEqual(["EXP-1"]);
  });
});
