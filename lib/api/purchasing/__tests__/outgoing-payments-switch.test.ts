import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { callOp, setApiMode } from "@/lib/api/core";
import type { ApiError } from "@/lib/api/core/errors";
import { resetProductsMock, setMockPermissions } from "@/lib/api/products";
import { setTokenSource } from "@/lib/auth/token";
import { httpPurchasingApi, mockPurchasingApi, purchasingApi, resetPurchasingMock } from "../index";
import { poId } from "../fixtures";

async function err(p: Promise<unknown>): Promise<ApiError> {
  try {
    await p;
  } catch (e) {
    return e as ApiError;
  }
  throw new Error("expected an error");
}

describe("outgoing payments: mock mode (typed operations, schema-typed fixtures)", () => {
  beforeEach(() => {
    resetProductsMock();
    resetPurchasingMock();
    setMockPermissions(null);
    setApiMode("mock");
  });
  afterEach(() => setApiMode(null));

  it("AC1/AC5: lists an order's payments with their labels", async () => {
    const page = await callOp("list_outgoing_payments", { query: { purchase_order_id: poId(2) } });
    expect(page.items).toHaveLength(1);
    expect(page.items[0]).toMatchObject({ kind: "advance", kind_label: "Advance", status: "drafted", status_label: "Draft", method: "bank_transfer", method_label: "Bank transfer", purchase_order_ref: "PO-26-0032" });
    expect((await callOp("list_outgoing_payments", { query: { purchase_order_id: poId(2), status: ["recorded"] } })).items).toHaveLength(0);
  });

  it("AC2: create saves a draft with record:false and records with record:true", async () => {
    const po = await callOp("get_purchase_order", { path: { purchase_order_id: poId(10) } });
    const base = { kind: "advance", payee_party_id: po.supplier_id!, purchase_order_id: po.id, amount: "20000", currency: po.currency, payment_date: "2026-12-01", method: "bank_transfer", bank_reference: "HDFC/TT/88213" } as const;
    const draft = await callOp("create_outgoing_payment", { body: { ...base, record: false } });
    expect(draft).toMatchObject({ status: "drafted", amount: "20000.00", recorded_at: null });
    const rec = await callOp("create_outgoing_payment", { body: { ...base, record: true } });
    expect(rec).toMatchObject({ status: "recorded", status_label: "Recorded", bank_reference: "HDFC/TT/88213" });
    expect(rec.recorded_at).toBeTruthy();
    expect((await err(callOp("create_outgoing_payment", { body: { ...base, amount: "900000000", record: false } }))).code).toBe("exceeds_purchase_order");
    expect((await err(callOp("create_outgoing_payment", { body: { ...base, payee_party_id: poId(1), record: false } }))).status).toBeGreaterThanOrEqual(400);
  });

  it("AC3: a draft is edited (If-Match), recorded, then locked; cancel needs a reason", async () => {
    const [draft] = (await callOp("list_outgoing_payments", { query: { purchase_order_id: poId(2), status: ["drafted"] } })).items;
    expect((await err(callOp("update_outgoing_payment", { path: { outgoing_payment_id: draft.id }, body: { notes: "x" } }))).status).toBe(428);
    const edited = await callOp("update_outgoing_payment", { path: { outgoing_payment_id: draft.id }, body: { bank_reference: "UTR 1", amount: "1000" }, ifMatch: `W/"${draft.version}"` });
    expect(edited).toMatchObject({ bank_reference: "UTR 1", amount: "1000.00", version: draft.version + 1 });
    const rec = await callOp("transition_outgoing_payment", { path: { outgoing_payment_id: draft.id }, body: { to: "recorded" }, ifMatch: `W/"${edited.version}"` });
    expect(rec.status).toBe("recorded");
    expect((await err(callOp("update_outgoing_payment", { path: { outgoing_payment_id: draft.id }, body: { amount: "5" }, ifMatch: `W/"${rec.version}"` }))).code).toBe("outgoing_payment_locked");
    expect((await callOp("update_outgoing_payment", { path: { outgoing_payment_id: draft.id }, body: { notes: "debit advice attached" }, ifMatch: `W/"${rec.version}"` })).notes).toBe("debit advice attached");

    const second = await callOp("create_outgoing_payment", { body: { kind: "payment", payee_party_id: draft.payee_party_id, purchase_order_id: poId(2), amount: "10", currency: "INR", payment_date: "2026-12-01", method: "cash", record: false } });
    const at = (v: number) => ({ ifMatch: `W/"${v}"` });
    expect((await err(callOp("transition_outgoing_payment", { path: { outgoing_payment_id: second.id }, body: { to: "cancelled" }, ...at(second.version) }))).code).toBe("reason_required");
    const cancelled = await callOp("transition_outgoing_payment", { path: { outgoing_payment_id: second.id }, body: { to: "cancelled", reason: "Entered twice" }, ...at(second.version) });
    expect(cancelled).toMatchObject({ status: "cancelled", cancel_reason: "Entered twice" });
    expect((await callOp("get_outgoing_payment", { path: { outgoing_payment_id: second.id } })).status).toBe("cancelled");
  });

  it("hides payments from roles that can't see costs", async () => {
    setMockPermissions(["trade:read", "master:read"]);
    expect((await err(callOp("list_outgoing_payments", { query: { purchase_order_id: poId(2) } }))).kind).toBe("costs_hidden");
  });

  it("writes need finance:write; trade:write alone gets 403", async () => {
    setMockPermissions(["trade:read", "trade:write", "master:read"]);
    const [p] = (await callOp("list_outgoing_payments", { query: { purchase_order_id: poId(2) } })).items;
    const body = { kind: "advance", payee_party_id: p.payee_party_id, purchase_order_id: poId(2), amount: "1", currency: "INR", payment_date: "2026-12-01", method: "cash", record: false } as const;
    expect((await err(callOp("create_outgoing_payment", { body }))).status).toBe(403);
    expect((await err(callOp("update_outgoing_payment", { path: { outgoing_payment_id: p.id }, body: { notes: "x" }, ifMatch: `W/"${p.version}"` }))).status).toBe(403);
    expect((await err(callOp("transition_outgoing_payment", { path: { outgoing_payment_id: p.id }, body: { to: "recorded" }, ifMatch: `W/"${p.version}"` }))).status).toBe(403);
  });

  it("a recorded payment can be cancelled with a reason", async () => {
    const [rec] = (await callOp("list_outgoing_payments", { query: { purchase_order_id: poId(5), status: ["recorded"] } })).items;
    const out = await callOp("transition_outgoing_payment", { path: { outgoing_payment_id: rec.id }, body: { to: "cancelled", reason: "Bank returned it" }, ifMatch: `W/"${rec.version}"` });
    expect(out).toMatchObject({ status: "cancelled", status_label: "Cancelled", cancel_reason: "Bank returned it" });
  });

  it("the purchasing adapter follows the mode", () => {
    expect(purchasingApi()).toBe(mockPurchasingApi);
  });
});

describe("outgoing payments: http mode sends the real operations", () => {
  const calls: { url: string; method: string; body: unknown; headers: Headers }[] = [];
  let release: () => void;
  beforeEach(() => {
    calls.length = 0;
    setApiMode("http");
    release = setTokenSource(async () => "fake:org_demo_meridian:demo_ops");
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string, init: RequestInit) => {
        calls.push({ url, method: init.method ?? "GET", body: init.body ? JSON.parse(String(init.body)) : undefined, headers: new Headers(init.headers) });
        return new Response(JSON.stringify({ items: [], next_cursor: null }), { status: 200, headers: { "Content-Type": "application/json" } });
      }),
    );
  });
  afterEach(() => {
    setApiMode(null);
    release();
    vi.unstubAllGlobals();
  });
  const BASE = "http://localhost:3000/api/v1";
  const last = () => calls[calls.length - 1];

  it("AC1: lists by purchase order", async () => {
    await httpPurchasingApi.payments("po-1");
    expect(last()).toMatchObject({ method: "GET" });
    expect(last().url).toContain(`${BASE}/outgoing-payments?`);
    expect(last().url).toContain("purchase_order_id=po-1");
  });

  it("AC2: creates with an Idempotency-Key and the record flag", async () => {
    const body = { kind: "advance", payee_party_id: "p", purchase_order_id: "po-1", amount: "11520.00", currency: "USD", payment_date: "2026-12-01", method: "bank_transfer", record: false } as const;
    await httpPurchasingApi.createPayment(body, { idempotencyKey: "k-1" });
    expect(last()).toMatchObject({ url: `${BASE}/outgoing-payments`, method: "POST", body });
    expect(last().headers.get("Idempotency-Key")).toBe("k-1");
    await httpPurchasingApi.createPayment({ ...body, record: true });
    expect(last().body).toMatchObject({ record: true });
  });

  it("AC3: edits with If-Match, records and cancels through transitions", async () => {
    await httpPurchasingApi.updatePayment("op-1", { notes: "n" }, 3);
    expect(last()).toMatchObject({ url: `${BASE}/outgoing-payments/op-1`, method: "PATCH", body: { notes: "n" } });
    expect(last().headers.get("If-Match")).toBe('W/"3"');
    await httpPurchasingApi.transitionPayment("op-1", { to: "recorded" }, 4);
    expect(last()).toMatchObject({ url: `${BASE}/outgoing-payments/op-1/transitions`, method: "POST", body: { to: "recorded" } });
    expect(last().headers.get("If-Match")).toBe('W/"4"');
    await httpPurchasingApi.transitionPayment("op-1", { to: "cancelled", reason: "Wrong supplier" }, 5);
    expect(last().body).toEqual({ to: "cancelled", reason: "Wrong supplier" });
  });

  it("AC4: no approval or /cancel calls remain", async () => {
    await httpPurchasingApi.transitionPayment("op-1", { to: "cancelled", reason: "r" }, 1);
    expect(calls.every((c) => !c.url.includes("/approvals") && !c.url.endsWith("/cancel"))).toBe(true);
  });
});
