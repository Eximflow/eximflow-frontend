import { beforeEach, describe, expect, it } from "vitest";
import { callOp, setApiMode } from "@/lib/api/core";
import type { ApiError } from "@/lib/api/core/errors";
import { mockProductsApi, resetProductsMock, setMockPermissions } from "@/lib/api/products";
import { pid } from "@/lib/api/products/fixtures";
import { BUYERS, SUPPLIERS } from "@/lib/api/products/parties";
import { mockPurchasingApi as api, resetPurchasingMock } from "../index";
import { moveOnBoard } from "../hooks";
import { poId } from "../fixtures";

async function err(p: Promise<unknown>): Promise<ApiError> {
  try {
    await p;
  } catch (e) {
    return e as ApiError;
  }
  throw new Error("expected an error");
}

const line = (n: number, quantity: string, unit: string, unit_price: string | null = null) => ({ product_id: pid(n), description: `Product ${n}`, quantity, unit, unit_price, discount_pct: "0" });

beforeEach(() => {
  resetProductsMock();
  resetPurchasingMock();
  setMockPermissions(null);
});

describe("purchase orders mock: reads", () => {
  it("lists newest first with filters; amounts computed exactly", async () => {
    const page = await api.list();
    expect(page.items.some((p) => p.archived_at)).toBe(false);
    expect((await api.list({ status: ["draft"] })).items.map((p) => p.ref).sort()).toEqual(["PO-26-0031", "PO-26-0039"]);
    expect((await api.list({ supplier_id: SUPPLIERS[1].id })).items).toHaveLength(2);
    expect((await api.list({ q: "pepper" })).items.map((p) => p.ref)).toEqual(["PO-26-0032"]);
    const acetic = await api.get(poId(10));
    expect(acetic).toMatchObject({ pricing_status: "complete", subtotal_amount: "975000.00", discount_total: "9750.00", total_amount: "965250.00", minor_units: 2, supplier_name: "Demo Narmada Solvents Pvt Ltd" });
    const dye = await api.get(poId(6));
    expect(dye).toMatchObject({ insurance_total: "12.02", total_amount: "7282.02" });
    expect(dye.lines[0]).toMatchObject({ line_no: 1, line_total: "6850.00" });
  });

  it("a draft without prices is incomplete, with what's missing", async () => {
    const towels = await api.get(poId(9));
    expect(towels).toMatchObject({ pricing_status: "incomplete", pricing_missing: ["price:1"], total_amount: null });
  });

  it("hides every amount from roles that can't see costs", async () => {
    setMockPermissions(["trade:read", "master:read"]);
    const po = await api.get(poId(10));
    expect(po).toMatchObject({ costs_visible: false, total_amount: null, subtotal_amount: null, discount_pct: null });
    expect(po.lines[0]).toMatchObject({ unit_price: null, line_total: null, quantity: "20000" });
    expect((await err(api.payments(poId(2)))).kind).toBe("costs_hidden");
  });

  it("groups a board by status with per-currency totals", async () => {
    const b = await api.board({ group_by: "stage", show_empty: true });
    expect(b.groups.map((g) => g.key)).toEqual(["draft", "issued", "acknowledged", "in_production", "ready", "dispatched", "closed", "cancelled"]);
    const issued = b.groups.find((g) => g.key === "issued")!;
    expect(issued).toMatchObject({ count: 2, label: "Issued" });
    expect(issued.totals).toEqual([{ currency: "INR", amount: "9533250.00" }]);
    const moved = moveOnBoard(b, poId(2), "acknowledged");
    expect(moved.groups.find((g) => g.key === "issued")!.count).toBe(1);
    expect(moved.groups.find((g) => g.key === "acknowledged")!.items[0].id).toBe(poId(2));
    const bySupplier = await api.board({ group_by: "supplier" });
    expect(bySupplier.groups.map((g) => g.label)).toEqual([...bySupplier.groups.map((g) => g.label)].sort((a, b) => a.localeCompare(b)));
  });
});

describe("purchase orders mock: writes", () => {
  it("creates a draft; refuses a non-supplier, an archived product, a contradiction", async () => {
    const po = await api.create({ supplier_id: SUPPLIERS[4].id, currency: "EUR", incoterm: "FCA", incoterm_place: "Izmir", lines: [line(10, "10", "C62", "210")], insurance_cover_pct: "110", trade_direction: "import", trade_flow: "direct" });
    expect(po).toMatchObject({ status: "draft", currency: "EUR", total_amount: "2100.00", version: 1 });
    expect(po.order_date).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    expect((await err(api.create({ supplier_id: BUYERS[0].id, currency: "EUR", lines: [line(10, "1", "C62")], insurance_cover_pct: "110", trade_direction: "export", trade_flow: "direct" }))).code).toBe("not_a_supplier");
    expect((await err(api.create({ supplier_id: SUPPLIERS[2].id, currency: "INR", lines: [line(16, "1", "MTR")], insurance_cover_pct: "110", trade_direction: "export", trade_flow: "direct" }))).code).toBe("product_not_found");
    expect((await err(api.create({ supplier_id: SUPPLIERS[4].id, currency: "EUR", incoterm: "FOB", freight_amount: "50", lines: [line(10, "1", "C62", "1")], insurance_cover_pct: "110", trade_direction: "export", trade_flow: "direct" }))).code).toBe("freight_not_allowed");
  });

  it("only drafts change lines; supplier dates change while open; acknowledging moves issued on", async () => {
    const draft = await api.get(poId(9));
    const priced = await api.update(draft.id, { lines: [{ ...line(8, "24000", "C62", "71.50"), description: "Terry towel" }] }, draft.version);
    expect(priced).toMatchObject({ pricing_status: "complete", total_amount: "1716000.00" });
    expect(priced.lines[0].sales_order_line_id).toBe(draft.lines[0].sales_order_line_id);

    const issued = await api.get(poId(2));
    expect((await err(api.update(issued.id, { payment_terms: "60 days" }, issued.version))).code).toBe("not_editable");
    const ack = await api.update(issued.id, { acknowledged_on: "2026-11-30", cargo_ready_date: "2026-12-20" }, issued.version);
    expect(ack).toMatchObject({ status: "acknowledged", acknowledged_on: "2026-11-30", cargo_ready_date: "2026-12-20", version: issued.version + 1 });
    const closed = await api.get(poId(7));
    expect((await err(api.update(closed.id, { notes: "x" }, closed.version))).code).toBe("not_editable");
    const dispatched = await api.get(poId(6));
    expect((await err(api.update(dispatched.id, { acknowledged_on: "2026-11-30" }, dispatched.version))).code).toBe("ack_status");
    expect((await err(api.update(issued.id, { notes: "x" }, issued.version))).status).toBe(412);
  });

  it("moves through the status table; cancelling needs a reason", async () => {
    const draft = await api.get(poId(1));
    const issued = await api.transition(draft.id, { to: "issued" }, draft.version);
    expect(issued.status).toBe("issued");
    expect((await err(api.transition(draft.id, { to: "closed" }, issued.version))).code).toBe("bad_transition");
    expect((await err(api.transition(draft.id, { to: "cancelled" }, issued.version))).code).toBe("reason_required");
    const cancelled = await api.transition(draft.id, { to: "cancelled", reason: "Supplier can't meet the date" }, null);
    expect(cancelled).toMatchObject({ status: "cancelled", status_reason: "Supplier can't meet the date" });
  });

  it("archives drafts only; restore for owners and admins", async () => {
    const issued = await api.get(poId(2));
    expect((await err(api.archive(issued.id, issued.version))).code).toBe("not_a_draft");
    const draft = await api.get(poId(1));
    await api.archive(draft.id, draft.version);
    expect((await api.list()).items.map((p) => p.id)).not.toContain(draft.id);
    setMockPermissions(["trade:read", "trade:write"]);
    expect((await err(api.restore(draft.id))).status).toBe(403);
    setMockPermissions(null);
    expect((await api.restore(draft.id)).archived_at).toBeNull();
  });

  it("open purchase orders block archiving their products", async () => {
    const pepper = await mockProductsApi.get(pid(4));
    const e = await err(mockProductsApi.archive(pepper.id, pepper.version));
    expect(e.dependents.find((d) => d.subject_type === "purchase_order")?.refs).toEqual(["PO-26-0032"]);
  });

  it("is reachable through callOp, with If-Match on PATCH", async () => {
    setApiMode("mock");
    const po = await callOp("get_purchase_order", { path: { purchase_order_id: poId(3) } });
    expect(po.ref).toBe("PO-26-0033");
    expect((await err(callOp("update_purchase_order", { path: { purchase_order_id: poId(3) }, body: { notes: "x" } }))).status).toBe(428);
    setApiMode(null);
  });
});
