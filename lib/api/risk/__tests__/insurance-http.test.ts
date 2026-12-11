import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { etagFor, setApiMode } from "@/lib/api/core";
import { riskApi, resetRiskMock, setRiskMockActor } from "../index";
import { POLICY_IDS } from "../mock/fixtures";
import { SHIPMENTS } from "../mock/world";

interface Call {
  url: URL;
  method: string;
  headers: Record<string, string>;
  body: unknown;
}

function stub(body: unknown = {}, status = 200) {
  const calls: Call[] = [];
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string, init: RequestInit) => {
      calls.push({ url: new URL(url), method: init.method ?? "GET", headers: init.headers as Record<string, string>, body: typeof init.body === "string" ? JSON.parse(init.body) : undefined });
      return new Response(status === 204 ? null : JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });
    }),
  );
  return calls;
}

afterEach(() => {
  setApiMode(null);
  setRiskMockActor(null);
  vi.unstubAllGlobals();
});

describe("insurance on the real API", () => {
  beforeEach(() => setApiMode("http"));

  it("ac1_headers_per_operation", async () => {
    const calls = stub({ items: [], next_cursor: null });

    await riskApi.listPolicies({ kind: "marine_open", status: "active", include_archived: true, q: "hmi" }, { cursor: "20", limit: 10 });
    expect([calls[0].method, calls[0].url.pathname]).toEqual(["GET", "/api/v1/insurance-policies"]);
    expect(Object.fromEntries(calls[0].url.searchParams)).toEqual({ kind: "marine_open", status: "active", include_archived: "true", q: "hmi", cursor: "20", limit: "10" });

    await riskApi.getPolicy("p 1");
    expect(calls[1].url.pathname).toBe("/api/v1/insurance-policies/p%201");

    await riskApi.createPolicy({ kind: "credit", policy_no: "C-1", insurer_name: "Insurer", currency: "USD", valid_from: "2027-01-01", valid_to: "2027-12-31" }, { idempotencyKey: "idem-pol" });
    expect([calls[2].method, calls[2].url.pathname, calls[2].headers["Idempotency-Key"]]).toEqual(["POST", "/api/v1/insurance-policies", "idem-pol"]);

    await riskApi.updatePolicy("p1", { notes: "n" }, { ifMatch: etagFor(3) });
    expect([calls[3].method, calls[3].url.pathname, calls[3].headers["If-Match"]]).toEqual(["PATCH", "/api/v1/insurance-policies/p1", 'W/"3"']);

    stub({}, 204);
    const archiveCalls = stub({}, 204);
    await riskApi.archivePolicy("p1", { ifMatch: etagFor(4) });
    expect([archiveCalls[0].method, archiveCalls[0].url.pathname, archiveCalls[0].headers["If-Match"]]).toEqual(["DELETE", "/api/v1/insurance-policies/p1", 'W/"4"']);

    const restoreCalls = stub({ id: "p1" });
    await riskApi.restorePolicy("p1");
    expect([restoreCalls[0].method, restoreCalls[0].url.pathname]).toEqual(["POST", "/api/v1/insurance-policies/p1/restore"]);

    const dec = stub({ items: [], next_cursor: null });
    await riskApi.listDeclarations({ policy_id: "p1", shipment_id: "s1", status: "draft", q: "x" }, { limit: 5 });
    expect(dec[0].url.pathname).toBe("/api/v1/insurance-declarations");
    expect(Object.fromEntries(dec[0].url.searchParams)).toEqual({ policy_id: "p1", shipment_id: "s1", status: "draft", q: "x", limit: "5" });
    await riskApi.getDeclaration("d1");
    expect(dec[1].url.pathname).toBe("/api/v1/insurance-declarations/d1");

    // The server derives the shipment reference: it is never sent.
    await riskApi.createDeclaration(
      { policy_id: "p1", shipment_id: "s1", shipment_ref: "EXP-1", buyer_name: "b", origin: "o", destination: "d", mode: "sea", departure_date: "2027-02-01", goods_description: "g", incoterm: "FOB", invoice_value: { amount: "100000.00", currency: "USD" }, freight: { amount: "4000.00", currency: "USD" } },
      { idempotencyKey: "idem-dec" },
    );
    expect([dec[2].method, dec[2].url.pathname, dec[2].headers["Idempotency-Key"]]).toEqual(["POST", "/api/v1/insurance-declarations", "idem-dec"]);
    expect(dec[2].body).not.toHaveProperty("shipment_ref");
    expect(dec[2].body).toMatchObject({ shipment_id: "s1", incoterm: "FOB" });

    await riskApi.updateDeclaration("d1", { goods_description: "g2" }, { ifMatch: etagFor(2) });
    expect([dec[3].method, dec[3].url.pathname, dec[3].headers["If-Match"]]).toEqual(["PATCH", "/api/v1/insurance-declarations/d1", 'W/"2"']);

    await riskApi.transitionDeclaration("d1", { to: "certified", certificate_no: "CERT-1" }, { ifMatch: etagFor(3) });
    expect([dec[4].method, dec[4].url.pathname, dec[4].headers["If-Match"], dec[4].body]).toEqual(["POST", "/api/v1/insurance-declarations/d1/transitions", 'W/"3"', { to: "certified", certificate_no: "CERT-1" }]);
    await riskApi.transitionDeclaration("d1", { to: "cancelled", reason: "Shipment cancelled by the buyer." }, { ifMatch: etagFor(4) });
    expect(dec[5].body).toEqual({ to: "cancelled", reason: "Shipment cancelled by the buyer." });
    await riskApi.transitionDeclaration("d1", { to: "declared" }, { ifMatch: etagFor(1) });
    expect(dec[6].body).toEqual({ to: "declared" });

    const del = stub({}, 204);
    await riskApi.archiveDeclaration("d1", { ifMatch: etagFor(5) });
    expect([del[0].method, del[0].url.pathname, del[0].headers["If-Match"]]).toEqual(["DELETE", "/api/v1/insurance-declarations/d1", 'W/"5"']);
  });

  it("surfaces the backend's code on a refused declaration", async () => {
    stub({ title: "Conflict", status: 409, detail: "x", details: { code: "declaration_exists" } }, 409);
    await expect(riskApi.createDeclaration({ policy_id: "p", shipment_id: "s", buyer_name: "b", origin: "o", destination: "d", mode: "sea", departure_date: "2027-01-01", goods_description: "g", incoterm: "CIF", invoice_value: { amount: "1", currency: "USD" } })).rejects.toMatchObject({ code: "declaration_exists" });
  });
});

describe("insurance in mock mode", () => {
  beforeEach(() => {
    resetRiskMock();
    setRiskMockActor(null);
    setApiMode("mock");
  });

  it("ac5_mock_shapes", async () => {
    const policy = await riskApi.getPolicy(POLICY_IDS.open);
    const fields = ["id", "kind", "policy_no", "insurer_party_id", "insurer_name", "broker_name", "currency", "valid_from", "valid_to", "status", "marine", "credit", "notes", "declared_total", "declarations_count", "open_claims_count", "version", "archived_at", "created_at", "updated_at"];
    expect(Object.keys(policy).sort()).toEqual([...fields].sort());

    // Create without a shipment reference: the mock derives it from the shipment, as the server does.
    // Free a shipment by archiving its draft, then declare it again without sending a reference.
    const s = SHIPMENTS[3];
    const draft = (await riskApi.listDeclarations({ shipment_id: s.id })).items[0];
    await riskApi.archiveDeclaration(draft.id, { ifMatch: etagFor(draft.version) });
    const decl = await riskApi.createDeclaration({ policy_id: POLICY_IDS.open, shipment_id: s.id, buyer_name: "b", origin: "o", destination: "d", mode: "sea", departure_date: s.etd, goods_description: "g", incoterm: "FOB", invoice_value: { amount: "100000.00", currency: "USD" }, freight: { amount: "4000.00", currency: "USD" } });
    const decFields = ["id", "ref", "policy_id", "policy_no", "shipment_id", "shipment_ref", "buyer_name", "origin", "destination", "mode", "departure_date", "goods_description", "incoterm", "invoice_value", "freight", "cif_value", "uplift_pct", "insured_value", "rate_pct", "premium", "status", "certificate_no", "declared_at", "declared_by_name", "late", "over_limit", "over_limit_kind", "cancel_reason", "version", "archived_at", "created_at", "updated_at"];
    expect(Object.keys(decl).sort()).toEqual([...decFields].sort());
    expect(decl.shipment_ref).toBe(s.ref);

    // Restore brings an archived policy back (no If-Match), like restore_insurance_policy.
    const fresh = await riskApi.createPolicy({ kind: "marine_open", policy_no: "RESTORE/1", insurer_name: policy.insurer_name, currency: "USD", valid_from: "2027-01-01", valid_to: "2027-12-31", marine: policy.marine }, { idempotencyKey: "k-restore" });
    await riskApi.archivePolicy(fresh.id, { ifMatch: etagFor(fresh.version) });
    expect((await riskApi.listPolicies({ include_archived: true })).items.find((p) => p.id === fresh.id)?.archived_at).toBeTruthy();
    const restored = await riskApi.restorePolicy(fresh.id);
    expect(restored.archived_at).toBeNull();
    expect(Object.keys(restored).sort()).toEqual([...fields].sort());
  });
});
