import { beforeEach, describe, expect, it } from "vitest";
import { ApiError, apiErrorFrom, callOp } from "@/lib/api/core";
import { anyCatchAllYes, balanceOf, isOrderStatus, licenceVerdict, panelVisible, problemKey, resetExportControlsMock, unresolvedProblems, type ExportLicence } from "../index";

beforeEach(() => resetExportControlsMock());

const conflict = (details: Record<string, unknown>, status = 409) => apiErrorFrom({ title: "Conflict", status, detail: null, details });
const licence = (o: Partial<ExportLicence>): ExportLicence => ({ regime: "ear", status: "valid", kind: "individual", end_users: [{ name: "Sahara Telecom", country: "AE" }], items: [{ code: "5A002" }], countries: ["AE"], value_balance: "100", quantity_balance: null, currency: "USD", quantity_unit: null, ...o }) as ExportLicence;

describe("the order-confirm 409", () => {
  it("reads the lines the server listed", () => {
    const err = conflict({ code: "export_control_unresolved", problems: [{ line_id: "l1", line_no: 2, product_id: "p1", regime: "ear", status: "needs_decision" }, { line_id: "l2", line_no: 3, product_id: null, regime: "scomet", status: "weird" }] });
    expect(err).toBeInstanceOf(ApiError);
    expect(unresolvedProblems(err)).toEqual([
      { line_id: "l1", line_no: 2, product_id: "p1", regime: "ear", status: "needs_decision" },
      { line_id: "l2", line_no: 3, product_id: null, regime: "scomet", status: "weird" },
    ]);
  });

  it("is defensive about a malformed list and ignores every other error", () => {
    expect(unresolvedProblems(conflict({ code: "export_control_unresolved" }))).toEqual([]);
    expect(unresolvedProblems(conflict({ code: "export_control_unresolved", problems: [null, 3, { line_no: 1 }] }))).toEqual([]);
    expect(unresolvedProblems(conflict({ code: "order_not_open" }))).toBeNull();
    expect(unresolvedProblems(conflict({ code: "export_control_unresolved" }, 422))).toBeNull();
    expect(unresolvedProblems(new Error("x"))).toBeNull();
  });

  it("keys a row by line and regime; unknown statuses are not order statuses", () => {
    expect(problemKey({ line_id: "a", regime: "ear" })).toBe("a:ear");
    expect(isOrderStatus("needs_decision")).toBe(true);
    expect(isOrderStatus("needs_order_line")).toBe(false);
  });
});

describe("licence choice", () => {
  it("ac2_only_valid_licences_covering_the_country_with_balance_can_be_picked", () => {
    const ctx = { regime: "ear", country: "AE", code: "5A002", productId: "p1" };
    expect(licenceVerdict(licence({}), ctx)).toEqual({ ok: true });
    expect(licenceVerdict(licence({ status: "expired" }), ctx)).toEqual({ ok: false, why: "expired" });
    expect(licenceVerdict(licence({ status: "not_yet_valid" }), ctx)).toEqual({ ok: false, why: "not_valid" });
    expect(licenceVerdict(licence({ status: "exhausted" }), ctx)).toEqual({ ok: false, why: "exhausted" });
    expect(licenceVerdict(licence({ countries: ["SG"] }), ctx)).toEqual({ ok: false, why: "country" });
    expect(licenceVerdict(licence({}), { ...ctx, regime: "scomet" })).toEqual({ ok: false, why: "regime" });
  });

  it("mirrors the backend covers(): no countries or no destination is not covered", () => {
    const ctx = { regime: "ear", country: "AE", code: "5A002" };
    expect(licenceVerdict(licence({ countries: [] }), ctx)).toEqual({ ok: false, why: "country" });
    expect(licenceVerdict(licence({}), { ...ctx, country: null })).toEqual({ ok: false, why: "country" });
  });

  it("an individual licence must name its end users; the order's end user must be one of them", () => {
    const ctx = { regime: "ear", country: "AE", code: "5A002" };
    expect(licenceVerdict(licence({ end_users: [] }), ctx)).toEqual({ ok: false, why: "end_users" });
    expect(licenceVerdict(licence({ kind: "general", end_users: [], items: [] }), ctx)).toEqual({ ok: true });
    const named = licence({ end_users: [{ name: "X", party_id: "u1" }] });
    expect(licenceVerdict(named, { ...ctx, endUserId: "u1" })).toEqual({ ok: true });
    expect(licenceVerdict(named, { ...ctx, endUserId: "u2" })).toEqual({ ok: false, why: "end_users" });
    expect(licenceVerdict(named, ctx)).toEqual({ ok: false, why: "end_users" });
  });

  it("the item must be named by the licence (code or product), unless it is a general licence", () => {
    const ctx = { regime: "ear", country: "AE", code: "5A002", productId: "p1" };
    expect(licenceVerdict(licence({ items: [{ code: "9A001" }] }), ctx)).toEqual({ ok: false, why: "items" });
    expect(licenceVerdict(licence({ items: [{ product_id: "p1" }] }), ctx)).toEqual({ ok: true });
    expect(licenceVerdict(licence({ items: [], kind: "global" }), ctx)).toEqual({ ok: false, why: "items" });
  });

  it("shows the value balance, else the quantity balance", () => {
    expect(balanceOf(licence({}))).toEqual({ amount: "100", unit: "USD" });
    expect(balanceOf(licence({ value_balance: null, quantity_balance: "40", quantity_unit: "PCS" }))).toEqual({ amount: "40", unit: "PCS" });
    expect(balanceOf(licence({ value_balance: null }))).toBeNull();
  });

  it("any yes among the catch-all answers is a flag", () => {
    expect(anyCatchAllYes({ military_end_use: false, wmd_concern: false, sanctioned_end_user: false })).toBe(false);
    expect(anyCatchAllYes({ wmd_concern: true })).toBe(true);
  });
});

describe("mock mode", () => {
  it("panel_is_hidden_for_orders_without_controlled_lines_and_the_decision_flow_works", async () => {
    expect(panelVisible(undefined)).toBe(false);
    expect(panelVisible({ lines: [] } as never)).toBe(false);
    expect(panelVisible({ lines: [{ status: "ok", decision: null }] } as never)).toBe(false);
    expect(panelVisible({ lines: [{ status: "ok", decision: {} }] } as never)).toBe(true);
    expect(panelVisible({ lines: [{ status: "needs_decision", decision: null }] } as never)).toBe(true);
  });

  it("refuses a decision without a licence or a reason", async () => {
    const { salesDb } = await import("@/lib/api/sales");
    const so = salesDb().salesOrders.list({})[0];
    salesDb().salesOrders.update(so.id, { lines: so.lines.map((l, i) => (i === 0 ? { ...l, description: "Encryption module" } : l)) } as never);
    const line = so.lines[0];
    const status = await callOp("get_sales_order_export_control", { path: { order_id: so.id } });
    expect(status.lines[0]).toMatchObject({ status: "needs_decision", regime: "ear", code: "5A002" });
    const put = (body: object) => callOp("put_sales_order_line_export_control", { path: { order_id: so.id, line_id: line.id, regime: "ear" }, body: body as never });
    await expect(put({ licence_required: true, override: false })).rejects.toMatchObject({ status: 422 });
    await expect(put({ licence_required: false, override: false })).rejects.toMatchObject({ status: 422 });
    const ok = await put({ licence_required: false, reason: "Mass-market exception", override: false });
    expect(ok.version).toBe(1);
    expect((await callOp("get_sales_order_export_control", { path: { order_id: so.id } })).ok).toBe(true);

    // Replacing the decision needs If-Match with its version: a stale one is a 412.
    const replace = (ifMatch: string, reason: string) => callOp("put_sales_order_line_export_control", { path: { order_id: so.id, line_id: line.id, regime: "ear" }, body: { licence_required: false, reason, override: false }, ifMatch });
    await expect(replace('W/"7"', "Again")).rejects.toMatchObject({ status: 412 });
    expect((await replace('W/"1"', "Again")).version).toBe(2);
  });
});
