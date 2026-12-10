/** Supplier bills (#14): every operation in both modes. The http adapter is the typed call; the mock answers the same shapes. */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { setApiMode } from "@/lib/api/core/config";
import { isApiError } from "@/lib/api/core/errors";
import { setMockPermissions } from "@/lib/api/products/mock-kit";
import { poId } from "@/lib/api/purchasing/fixtures";
import { mockPurchaseOrder } from "@/lib/api/purchasing/mock";
import { setCurrentDemo } from "@/lib/auth/demo";
import { resetSupplierBillMock, supplierBillsApi } from "@/lib/api/supplier-bills";

beforeEach(() => {
  setApiMode("mock");
  setCurrentDemo("demo_owner");
  resetSupplierBillMock();
});
afterEach(() => {
  setApiMode(null);
  setCurrentDemo(null);
  setMockPermissions(null);
  vi.unstubAllGlobals();
});

function newBill(po = poId(6), over: Record<string, unknown> = {}) {
  const order = mockPurchaseOrder(po)!;
  return { purchase_order_id: po, supplier_bill_number: "T-100", bill_date: "2026-12-01", lines: order.lines.map((l) => ({ purchase_order_line_id: l.id, quantity: l.quantity, unit: l.unit, unit_price: l.unit_price! })), ...over };
}

describe("mock mode", () => {
  it("list_vendor_bills filters by purchase order, status and match status", async () => {
    const all = await supplierBillsApi.list({ kind: "goods" });
    expect(all.items.length).toBeGreaterThanOrEqual(3);
    const forPo = await supplierBillsApi.list({ purchase_order_id: poId(6) });
    expect(forPo.items.every((b) => b.purchase_order_id === poId(6))).toBe(true);
    const drafts = await supplierBillsApi.list({ status: ["draft"] });
    expect(drafts.items.every((b) => b.status === "draft")).toBe(true);
    const bad = await supplierBillsApi.list({ match_status: ["mismatch"] });
    expect(bad.items.length).toBeGreaterThan(0);
    expect(bad.items.every((b) => b.match_status === "mismatch")).toBe(true);
  });

  it("get_vendor_bill returns the lines and the match issues", async () => {
    const mismatch = (await supplierBillsApi.list({ match_status: ["mismatch"] })).items[0];
    const bill = await supplierBillsApi.get(mismatch.id);
    expect(bill.lines.length).toBeGreaterThan(0);
    expect(bill.issues.map((i) => i.code)).toContain("qty_over_ordered");
  });

  it("create_vendor_bill matches against the order and refuses a duplicate number", async () => {
    const bill = await supplierBillsApi.create(newBill() as never, { idempotencyKey: "k1" });
    expect(bill).toMatchObject({ status: "draft", match_status: "matched", currency: "USD", purchase_order_id: poId(6) });
    expect(bill.total_amount).toBe("6850.00");
    await expect(supplierBillsApi.create(newBill() as never)).rejects.toSatisfy((e) => isApiError(e) && /duplicate_bill/.test(JSON.stringify(e.problem)));
  });

  it("update_vendor_bill re-matches, bumps the version and refuses a stale If-Match", async () => {
    const bill = await supplierBillsApi.create(newBill() as never);
    const line = bill.lines[0];
    const over = await supplierBillsApi.update(bill.id, { lines: [{ purchase_order_line_id: line.purchase_order_line_id!, quantity: "1200", unit_price: line.unit_price }], freight_amount: "600" }, bill.version);
    expect(over.version).toBe(bill.version + 1);
    expect(over.match_status).toBe("mismatch");
    expect(over.issues.map((i) => i.code)).toContain("qty_over_ordered");
    await expect(supplierBillsApi.update(bill.id, { notes: "x" }, bill.version)).rejects.toSatisfy((e) => isApiError(e, "precondition_failed"));
  });

  it("match_vendor_bill re-runs the match", async () => {
    const bill = await supplierBillsApi.create(newBill() as never);
    const again = await supplierBillsApi.match(bill.id, bill.version);
    expect(again.match_status).toBe(bill.match_status);
    expect(again.version).toBe(bill.version + 1);
  });

  it("transition_vendor_bill approves a matched bill; a mismatch needs a reason; cancel needs a reason", async () => {
    const ok = await supplierBillsApi.create(newBill() as never);
    const approved = await supplierBillsApi.transition(ok.id, { to: "approved" }, ok.version);
    expect(approved.status).toBe("approved");
    expect(approved.approved_at).toBeTruthy();

    const mismatch = (await supplierBillsApi.list({ match_status: ["mismatch"], status: ["draft"] })).items[0];
    await expect(supplierBillsApi.transition(mismatch.id, { to: "approved" }, mismatch.version)).rejects.toSatisfy((e) => isApiError(e) && /bill_mismatch/.test(JSON.stringify(e.problem)));
    const forced = await supplierBillsApi.transition(mismatch.id, { to: "approved", reason: "Supplier agreed a price rise" }, mismatch.version);
    expect(forced).toMatchObject({ status: "approved", approval_note: "Supplier agreed a price rise" });

    await expect(supplierBillsApi.transition(approved.id, { to: "cancelled" }, approved.version)).rejects.toBeTruthy();
    const cancelled = await supplierBillsApi.transition(approved.id, { to: "cancelled", reason: "Wrong order" }, approved.version);
    expect(cancelled).toMatchObject({ status: "cancelled", status_reason: "Wrong order" });
  });

  it("a role that can't see costs gets 403 costs_hidden on lists and records", async () => {
    setMockPermissions(["trade:read"]);
    await expect(supplierBillsApi.list()).rejects.toSatisfy((e) => isApiError(e, "costs_hidden"));
  });
});

type Call = { url: string; method: string; headers: Record<string, string>; body: unknown };

function stubFetch(answer: unknown) {
  const calls: Call[] = [];
  vi.stubGlobal(
    "fetch",
    vi.fn(async (input: string | Request, init?: RequestInit) => {
      const req = typeof input === "string" ? null : input;
      const headers = new Headers(init?.headers ?? req?.headers);
      calls.push({ url: req?.url ?? String(input), method: (init?.method ?? req?.method ?? "GET").toUpperCase(), headers: Object.fromEntries(headers.entries()), body: init?.body ? JSON.parse(String(init.body)) : undefined });
      return new Response(JSON.stringify(answer), { status: 200, headers: { "content-type": "application/json" } });
    }),
  );
  return calls;
}

describe("http mode", () => {
  beforeEach(() => setApiMode("http"));

  it("lists with the filters as query parameters", async () => {
    const calls = stubFetch({ items: [], next_cursor: null });
    await supplierBillsApi.list({ purchase_order_id: poId(6), status: ["draft", "approved"], match_status: ["mismatch"], due_by: "2026-12-31", kind: "goods" });
    expect(calls[0].method).toBe("GET");
    const url = new URL(calls[0].url, "http://x");
    expect(url.pathname).toMatch(/\/api\/v1\/vendor-bills$/);
    expect(url.searchParams.get("purchase_order_id")).toBe(poId(6));
    expect(url.searchParams.getAll("status")).toEqual(["draft", "approved"]);
    expect(url.searchParams.get("due_by")).toBe("2026-12-31");
  });

  it("creates with an Idempotency-Key, edits and re-matches with If-Match, transitions with a reason", async () => {
    const calls = stubFetch({ id: "vb1" });
    await supplierBillsApi.create(newBill() as never, { idempotencyKey: "abc" });
    expect(calls[0]).toMatchObject({ method: "POST" });
    expect(calls[0].url).toMatch(/\/api\/v1\/vendor-bills$/);
    expect(calls[0].headers["idempotency-key"]).toBe("abc");

    await supplierBillsApi.get("vb1");
    expect(calls[1].url).toMatch(/\/api\/v1\/vendor-bills\/vb1$/);

    await supplierBillsApi.update("vb1", { notes: "n" }, 3);
    expect(calls[2]).toMatchObject({ method: "PATCH", body: { notes: "n" } });
    expect(calls[2].headers["if-match"]).toBe('W/"3"');

    await supplierBillsApi.match("vb1", 4);
    expect(calls[3]).toMatchObject({ method: "POST" });
    expect(calls[3].url).toMatch(/\/vendor-bills\/vb1\/match$/);
    expect(calls[3].headers["if-match"]).toBe('W/"4"');

    await supplierBillsApi.transition("vb1", { to: "cancelled", reason: "Duplicate" }, 5);
    expect(calls[4]).toMatchObject({ method: "POST", body: { to: "cancelled", reason: "Duplicate" } });
    expect(calls[4].url).toMatch(/\/vendor-bills\/vb1\/transitions$/);
    expect(calls[4].headers["if-match"]).toBe('W/"5"');
  });
});
