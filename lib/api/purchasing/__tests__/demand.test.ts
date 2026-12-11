import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ApiError, setApiMode } from "@/lib/api/core";
import { resetProductsMock, setMockPermissions } from "@/lib/api/products";
import { pid } from "@/lib/api/products/fixtures";
import { resetPurchasingMock } from "../index";
import { buildDemandPoBody, closeMockDemandOrder, demandApi, orderCount, prefillDemandPo, resetDemandMock, validateShares, type DemandComponent, type DemandLineDraft } from "../demand";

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
      return new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });
    }),
  );
  return calls;
}

const SO_A = "so000000-0000-4000-8000-000000000001";
const SO_B = "so000000-0000-4000-8000-000000000002";
const SO_C = "so000000-0000-4000-8000-000000000008";

async function err(p: Promise<unknown>): Promise<ApiError> {
  try {
    await p;
  } catch (e) {
    return e as ApiError;
  }
  throw new Error("expected an error");
}

/** The cotton poplin component with its two rows (SO-26-0042 open 200, SO-26-0038 open 300 and flagged). */
async function poplin(): Promise<DemandComponent> {
  setApiMode("mock");
  const page = await demandApi().page({ component_product_id: pid(7) });
  return page.items[0];
}

beforeEach(() => {
  setApiMode("mock");
  setMockPermissions(null);
  resetProductsMock();
  resetPurchasingMock();
  resetDemandMock();
});
afterEach(() => {
  setApiMode(null);
  vi.unstubAllGlobals();
});

describe("http_calls_operations", () => {
  beforeEach(() => setApiMode("http"));

  it("lists with the filters, the cursor and include_covered", async () => {
    const calls = stub(200, { items: [], next_cursor: null });
    await demandApi().page({ component_product_id: "c1", sales_order_id: SO_A, needs_review: true, include_covered: true, cursor: "50", limit: 25 });
    expect(calls[0].method).toBe("GET");
    expect(calls[0].url.pathname).toBe("/api/v1/purchasing/demand");
    expect(Object.fromEntries(calls[0].url.searchParams)).toEqual({ component_product_id: "c1", sales_order_id: SO_A, needs_review: "true", include_covered: "true", cursor: "50", limit: "25" });
  });

  it("an unfiltered list sends include_covered=false and no other filter", async () => {
    const calls = stub(200, { items: [], next_cursor: null });
    await demandApi().page();
    expect(Object.fromEntries(calls[0].url.searchParams)).toEqual({ include_covered: "false", limit: "50" });
  });

  it("raises a purchase order with an Idempotency-Key and the decimal-string body", async () => {
    const calls = stub(201, { purchase_order: { id: "po1", ref: "PO-26-0042" }, shares: [] });
    const body = { supplier_id: "s1", currency: "INR", lines: [{ product_id: "c2", quantity: "600", unit: "C62", unit_price: "1.2000", shares: [{ component_demand_id: "d1", quantity: "200" }] }] };
    const r = await demandApi().raisePo(body, { idempotencyKey: "k1" });
    expect(r.purchase_order.id).toBe("po1");
    expect(calls[0]).toMatchObject({ method: "POST", body });
    expect(calls[0].url.pathname).toBe("/api/v1/purchasing/demand/purchase-orders");
    expect(calls[0].headers["Idempotency-Key"]).toBe("k1");
  });

  it("clears a review flag with an optional note", async () => {
    const calls = stub(200, { id: "d2" });
    await demandApi().clearReview("d2", "BOM change accepted");
    expect(calls[0]).toMatchObject({ method: "POST", body: { note: "BOM change accepted" } });
    expect(calls[0].url.pathname).toBe("/api/v1/purchasing/demand/d2/review");
    await demandApi().clearReview("d3");
    expect(calls[1].body).toEqual({});
  });

  it("reads an order's procurement", async () => {
    const calls = stub(200, { sales_order_id: SO_A, coverage_pct: "75.0", rows: [] });
    const r = await demandApi().procurement(SO_A);
    expect(r.coverage_pct).toBe("75.0");
    expect(calls[0].url.pathname).toBe(`/api/v1/orders/sales-orders/${SO_A}/procurement`);
  });
});

describe("prefill_demand_po", () => {
  it("one line per component: quantity is the sum of the suggestions, a share per selected row", async () => {
    const c = await poplin();
    expect(c).toMatchObject({ open_qty: "500.0000", available: "150.0000", on_order: "100.0000", suggested_qty: "250.0000" });
    const [a, b] = c.rows;
    expect([a.suggested_qty, b.suggested_qty]).toEqual(["0.0000", "250.0000"]);
    // Only the row that still needs buying: the line is what is suggested and the share is that row's suggestion.
    const one = prefillDemandPo([c], new Set([b.id]));
    expect(one.lines).toHaveLength(1);
    expect(one.lines[0]).toMatchObject({ productId: pid(7), unit: "MTR", quantity: "250", shares: [{ demandId: b.id, salesOrderRef: "SO-26-0038", quantity: "250", openQty: "300.0000" }] });
    expect(one.supplierId).toBe(c.preferred_supplier_id);
    expect(validateShares(one.lines)).toEqual([]);
  });

  it("a row with nothing suggested starts at a share of 0, so nothing already covered is bought again", async () => {
    const c = await poplin();
    const both = prefillDemandPo([c], new Set(c.rows.map((r) => r.id)));
    expect(both.lines[0].shares.map((s) => s.quantity)).toEqual(["0", "250"]);
    expect(both.lines[0].quantity).toBe("250"); // the sum of the suggestions
    expect(validateShares(both.lines)).toEqual([]);
    expect(orderCount(both.lines)).toBe(1); // the zero share isn't sent
    const [a] = c.rows;
    const zero = prefillDemandPo([c], new Set([a.id]));
    expect(zero.lines[0]).toMatchObject({ quantity: "0" });
    expect(orderCount(zero.lines)).toBe(0);
    // A share is the smaller of the suggestion and the open quantity.
    const capped = prefillDemandPo([{ ...c, rows: [{ ...c.rows[1], suggested_qty: "999.0000", open_qty: "300.0000" }] }], new Set([c.rows[1].id]));
    expect(capped.lines[0].shares[0].quantity).toBe("300");
  });

  it("takes the supplier only when every selected component prefers the same one", async () => {
    setApiMode("mock");
    const page = await demandApi().page();
    const [poplinC, dye] = page.items.sort((x, y) => x.component_sku.localeCompare(y.component_sku));
    const all = new Set(page.items.flatMap((c) => c.rows.map((r) => r.id)));
    expect(poplinC.preferred_supplier_id).not.toBe(dye.preferred_supplier_id);
    expect(prefillDemandPo(page.items, all).supplierId).toBe("");
    expect(prefillDemandPo([dye], new Set(dye.rows.map((r) => r.id))).supplierId).toBe(dye.preferred_supplier_id);
  });

  it("builds the body with decimal strings, leaves zero shares out and sends the price only when entered", async () => {
    const c = await poplin();
    const d = prefillDemandPo([c], new Set(c.rows.map((r) => r.id)));
    const lines: DemandLineDraft[] = [{ ...d.lines[0], quantity: "600", unitPrice: "1.2", shares: [{ ...d.lines[0].shares[0], quantity: "0" }, { ...d.lines[0].shares[1], quantity: "300" }] }];
    const body = buildDemandPoBody({ supplier_id: "s1", currency: "INR" }, lines);
    expect(body).toEqual({ supplier_id: "s1", currency: "INR", lines: [{ product_id: pid(7), quantity: "600", unit: "MTR", unit_price: "1.2", shares: [{ component_demand_id: c.rows[1].id, quantity: "300" }] }] });
    expect(buildDemandPoBody({ supplier_id: "s1", currency: "INR" }, [{ ...lines[0], unitPrice: "" }]).lines[0].unit_price).toBeNull();
  });
});

describe("validate_shares", () => {
  const share = (quantity: string, openQty = "200.0000") => ({ demandId: "d", salesOrderId: SO_A, salesOrderRef: "SO-26-0042", openQty, quantity });
  const line = (quantity: string, shares: ReturnType<typeof share>[]): DemandLineDraft => ({ productId: "p", sku: "S", name: "N", unit: "C62", quantity, unitPrice: "", shares });

  it("accepts shares within their open quantity and within the line", () => {
    expect(validateShares([line("600", [share("200"), share("300", "300")])])).toEqual([]);
    expect(validateShares([line("100", [])])).toEqual([]);
  });

  it("flags a share above the row's open quantity", () => {
    expect(validateShares([line("600", [share("201")])])).toEqual([{ line: 0, share: 0, code: "share_exceeds_open" }]);
  });

  it("flags shares adding up to more than the line, and a missing line quantity", () => {
    expect(validateShares([line("350", [share("200"), share("200", "300")])])).toEqual([{ line: 0, share: null, code: "shares_exceed_line" }]);
    expect(validateShares([line("", [share("1")])]).map((i) => i.code)).toContain("line_quantity_positive");
    expect(validateShares([line("0", [])]).map((i) => i.code)).toEqual(["line_quantity_positive"]);
  });

  it("treats a blank or zero share as 'not shared' and a negative or non-numeric one as invalid", () => {
    expect(validateShares([line("10", [share(""), share("0")])])).toEqual([]);
    expect(validateShares([line("10", [share("-1"), share("x")])]).map((i) => i.code)).toEqual(["share_invalid", "share_invalid"]);
  });
});

describe("mock_same_shape_and_effects", () => {
  it("lists components by SKU with their rows, hides covered rows unless asked, and pages by component", async () => {
    const page = await demandApi().page();
    expect(page.items.map((c) => c.component_sku)).toEqual(["DYE-RR-195", "TEX-CPW-58"]);
    const dye = page.items[0];
    expect(dye.rows.map((r) => r.sales_order_ref)).toEqual(["SO-26-0042", "SO-26-0040"]); // SO-26-0042's first 40 are covered, so left out
    expect(Object.keys(dye.rows[0]).sort()).toEqual(["bom_id", "bom_revision", "component_name", "component_product_id", "component_sku", "covered_qty", "id", "line_no", "need_by", "needs_review", "open_qty", "product_id", "product_sku", "required_qty", "review_reason", "reviewed_at", "sales_order_id", "sales_order_line_id", "sales_order_ref", "suggested_qty", "unit"]);
    expect((await demandApi().page({ include_covered: true })).items[0].rows).toHaveLength(3);
    expect((await demandApi().page({ needs_review: true })).items.flatMap((c) => c.rows).every((r) => r.needs_review)).toBe(true);
    const first = await demandApi().page({ limit: 1 });
    expect(first.items).toHaveLength(1);
    expect(first.next_cursor).toBe("1");
    expect((await demandApi().page({ limit: 1, cursor: first.next_cursor })).items[0].component_sku).toBe("TEX-CPW-58");
    expect((await demandApi().page({ sales_order_id: SO_C })).items.map((c) => c.component_sku)).toEqual(["DYE-RR-195"]);
    // An order the demo created has no components yet: an empty page, not a 404.
    expect(await demandApi().page({ sales_order_id: "00000000-0000-4000-8000-0000000000ff" })).toEqual({ items: [], next_cursor: null });
  });

  it("raising a purchase order drafts it, covers the shares and recomputes open and suggested", async () => {
    const c = await poplin();
    const [a, b] = c.rows;
    const result = await demandApi().raisePo({
      supplier_id: "pty_mekong",
      currency: "INR",
      lines: [{ product_id: pid(7), quantity: "600", unit: "MTR", unit_price: "1.2", shares: [{ component_demand_id: a.id, quantity: "200" }, { component_demand_id: b.id, quantity: "300" }] }],
    });
    expect(result.purchase_order).toMatchObject({ status: "draft", supplier_id: "pty_mekong" });
    expect(result.purchase_order.ref).toMatch(/^PO-26-\d+$/);
    expect(result.shares.map((s) => [s.component_demand_id, s.quantity])).toEqual([[a.id, "200.0000"], [b.id, "300.0000"]]);
    const after = (await demandApi().page({ component_product_id: pid(7), include_covered: true })).items[0];
    expect(after.rows.map((r) => [r.covered_qty, r.open_qty])).toEqual([["200.0000", "0.0000"], ["300.0000", "0.0000"]]);
    expect(after.on_order).toBe("200.0000"); // the 100 beyond the shares count as stock on order
    expect(after.suggested_qty).toBe("0.0000");
    // Fully covered: gone from the default list.
    expect((await demandApi().page({ component_product_id: pid(7) })).items).toEqual([]);
  });

  it("refuses what the backend refuses, with its stable codes, line_no and row ids", async () => {
    const c = await poplin();
    const [a, b] = c.rows;
    const dye = (await demandApi().page({ component_product_id: pid(3), include_covered: true })).items[0];
    const line = (shares: { id: string; q: string }[], over: Partial<{ quantity: string; unit: string }> = {}) => ({ product_id: pid(7), quantity: over.quantity ?? "1000", unit: over.unit ?? "MTR", shares: shares.map((s) => ({ component_demand_id: s.id, quantity: s.q })) });
    const raise = (lines: ReturnType<typeof line>[]) => demandApi().raisePo({ supplier_id: "pty_mekong", currency: "INR", lines });
    const failure = async (p: Promise<unknown>) => {
      const e = await err(p);
      return { code: e.code, details: e.problem.details };
    };
    expect(await failure(raise([line([{ id: a.id, q: "201" }])]))).toMatchObject({ code: "share_exceeds_open", details: { component_demand_id: a.id } });
    expect(await failure(raise([line([{ id: a.id, q: "200" }, { id: b.id, q: "300" }], { quantity: "400" })]))).toMatchObject({ code: "shares_exceed_line", details: { line_no: 1 } });
    expect(await failure(raise([line([{ id: dye.rows[0].id, q: "1" }])]))).toMatchObject({ code: "share_product_mismatch", details: { line_no: 1 } });
    expect(await failure(raise([line([{ id: a.id, q: "1" }]), line([{ id: a.id, q: "1" }])]))).toMatchObject({ code: "demand_repeated", details: { component_demand_ids: [a.id] } });
    expect(await failure(raise([line([{ id: a.id, q: "1" }], { unit: "KGM" })]))).toMatchObject({ code: "line_unit_not_component_unit", details: { line_no: 1 } });
    const ghost = "00000000-0000-7000-8000-000000000999";
    const gone = await err(raise([line([{ id: ghost, q: "1" }])]));
    expect(gone.status).toBe(404);
    expect(gone).toMatchObject({ code: "demand_not_found", problem: { details: { component_demand_ids: [ghost] } } });
    // The checks run in the backend's order: a repeated row beats an unknown one, a unit beats the line total.
    expect((await err(raise([line([{ id: ghost, q: "1" }, { id: ghost, q: "1" }])]))).code).toBe("demand_repeated");
    expect((await err(raise([line([{ id: a.id, q: "500" }], { quantity: "1", unit: "KGM" })]))).code).toBe("line_unit_not_component_unit");
    // SO-26-0042 and SO-26-0040 sit in different legal entities.
    const open = dye.rows.filter((r) => r.open_qty !== "0.0000");
    const mixed = await err(demandApi().raisePo({ supplier_id: "pty_andes", currency: "INR", lines: [{ product_id: pid(3), quantity: "100", unit: "KGM", shares: open.map((r) => ({ component_demand_id: r.id, quantity: "1" })) }] }));
    expect(mixed.code).toBe("demand_mixed_entities");
    // A covered row can't take a share: it exceeds the (zero) open quantity.
    const covered = dye.rows.find((r) => r.open_qty === "0.0000")!;
    expect((await err(demandApi().raisePo({ supplier_id: "pty_andes", currency: "INR", lines: [{ product_id: pid(3), quantity: "5", unit: "KGM", shares: [{ component_demand_id: covered.id, quantity: "1" }] }] }))).code).toBe("share_exceeds_open");
  });

  it("an order that stopped being open for buying is demand_not_open, and its rows leave the list", async () => {
    const c = await poplin();
    closeMockDemandOrder(SO_B);
    const e = await err(demandApi().raisePo({ supplier_id: "pty_mekong", currency: "INR", lines: [{ product_id: pid(7), quantity: "10", unit: "MTR", shares: [{ component_demand_id: c.rows[1].id, quantity: "10" }] }] }));
    expect(e).toMatchObject({ status: 409, code: "demand_not_open", problem: { details: { component_demand_ids: [c.rows[1].id] } } });
    expect((await demandApi().page({ component_product_id: pid(7) })).items[0].rows.map((r) => r.sales_order_ref)).toEqual(["SO-26-0042"]);
  });

  it("marking a row reviewed clears its flag; a second time is demand_not_flagged; reading needs trade:read and writing trade:write", async () => {
    const c = await poplin();
    const flagged = c.rows[1];
    expect(flagged).toMatchObject({ needs_review: true, review_reason: "bom_revised", bom_revision: 2 });
    const done = await demandApi().clearReview(flagged.id, "Accepted");
    expect(done).toMatchObject({ id: flagged.id, needs_review: false, review_reason: null });
    expect(done.reviewed_at).toBeTruthy();
    expect((await err(demandApi().clearReview(flagged.id))).code).toBe("demand_not_flagged");
    expect((await err(demandApi().clearReview("00000000-0000-7000-8000-000000000999"))).status).toBe(404);
    setMockPermissions(["trade:read"]);
    expect((await err(demandApi().clearReview(c.rows[0].id))).status).toBe(403);
    setMockPermissions(["parties:read"]);
    expect((await err(demandApi().page())).status).toBe(403);
  });

  it("an order's procurement carries its coverage and rows; an order with no components has null coverage", async () => {
    const p = await demandApi().procurement(SO_A);
    expect(p.sales_order_id).toBe(SO_A);
    expect(p.rows.map((r) => r.sales_order_ref)).toEqual(["SO-26-0042", "SO-26-0042", "SO-26-0042"]);
    expect(p.coverage_pct).toBe("33.3");
    const empty = await demandApi().procurement("so000000-0000-4000-8000-000000000009"); // also an order the demo created: no 404
    expect(empty).toMatchObject({ coverage_pct: null, rows: [] });
    const c = await poplin();
    await demandApi().raisePo({ supplier_id: "pty_mekong", currency: "INR", lines: [{ product_id: pid(7), quantity: "200", unit: "MTR", shares: [{ component_demand_id: c.rows[0].id, quantity: "200" }] }] });
    expect((await demandApi().procurement(SO_A)).coverage_pct).toBe("66.7");
  });
});
