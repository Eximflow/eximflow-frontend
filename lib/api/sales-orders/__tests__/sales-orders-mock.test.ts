import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ApiError } from "@/lib/api/core/errors";
import { setApiMode } from "@/lib/api/core/config";
import { setTokenSource } from "@/lib/auth/token";
import { sid } from "@/lib/api/sales/fixtures/directory";
import { resetSalesMock, salesDb } from "@/lib/api/sales/mock/db";
import { requestAiDraft } from "@/lib/api/sales/ai-drafts";
import { salesOrdersApi } from "../mock";
import { mockShipmentsApi } from "@/lib/api/shipments/mock/adapter";
import { registerShipmentsMockOps } from "@/lib/api/shipments/mock/register";
import { findShipmentContext } from "@/lib/api/shipment-ops/context";

const SO = (n: number) => sid("so", n);

async function fails(p: Promise<unknown>): Promise<ApiError> {
  const err = await p.then(
    () => null,
    (e: unknown) => e,
  );
  expect(err).toBeInstanceOf(ApiError);
  return err as ApiError;
}

const get = (n: number) => salesOrdersApi.get(SO(n));

beforeEach(() => {
  setApiMode("mock");
  resetSalesMock();
});
afterEach(() => setApiMode(null));

describe("sales orders mock: reads", () => {
  it("lists and boards with per-currency totals", async () => {
    expect((await salesOrdersApi.list({})).items).toHaveLength(10);
    expect((await salesOrdersApi.list({ q: "ANT/PO" })).items.map((s) => s.ref)).toEqual(["SO-26-0042", "SO-26-0029"]);
    const b = await salesOrdersApi.board({ group_by: "stage" });
    expect(b.groups.map((g) => g.key)).toEqual(["draft", "pi_issued", "confirmed", "partially_shipped", "shipped", "closed", "cancelled"]);
    expect(b.groups.find((g) => g.key === "confirmed")!.totals.map((t) => t.currency)).toEqual(["AUD", "USD"]);
  });

  it("reports fulfilment per line: ordered, allocated, shipped, balance, purchased", async () => {
    const f = await salesOrdersApi.fulfilment(SO(2));
    expect(f.lines[0]).toMatchObject({ ordered: "75000", allocated: "60000", shipped: "40000", balance: "35000", unallocated: "15000", purchased: "75000" });
    expect(f.lines[0].shipments.map((s) => [s.ref, s.shipped])).toEqual([
      ["EXP-0418", true],
      ["EXP-0431", false],
    ]);
    expect(f.fully_shipped).toBe(false);
    expect((await salesOrdersApi.fulfilment(SO(3))).fully_shipped).toBe(true);
  });

  it("lists the documents an order needs from the packs, buyer and LC", async () => {
    const r = await salesOrdersApi.requiredDocuments(SO(1));
    expect(r.documents.map((d) => d.document_type_code)).toEqual(expect.arrayContaining(["CI", "PL", "BL", "COO", "BOE"]));
    expect(r.facts).toMatchObject({ destination_country: "AE", lc_present: true });
    expect((await salesOrdersApi.requiredDocuments(SO(1), "air")).documents.find((d) => d.document_type_code === "BL")!.name).toBe("Air waybill");
  });
});

describe("sales orders mock: edits, PI and transitions", () => {
  it("changes prices only on a draft; other fields while open", async () => {
    const draft = await get(5);
    const saved = await salesOrdersApi.update(SO(5), { freight_amount: null, discount_pct: "2" }, draft.version);
    expect(saved.discount_pct).toBe("2");
    expect(saved.advance_amount).toBe(saved.total_amount && (Number(saved.total_amount) / 2).toFixed(2));

    const pi = await get(4);
    expect((await fails(salesOrdersApi.update(SO(4), { discount_pct: "2" }, pi.version))).message).toBe("This sales order can't be changed once it is pi issued.");
    const po = await salesOrdersApi.update(SO(4), { customer_po_number: "THI-PO-2231-A" }, pi.version);
    expect(po.customer_po_number).toBe("THI-PO-2231-A");
    expect((await fails(salesOrdersApi.update(SO(4), { notes: "x" }, pi.version))).status).toBe(412);
  });

  it("issues the PI once, with a number and a drafted document", async () => {
    const so = await salesOrdersApi.issueProforma(SO(5), { pi_date: "2026-12-02" }, (await get(5)).version);
    expect(so).toMatchObject({ status: "pi_issued", pi_date: "2026-12-02" });
    expect(so.pi_number).toMatch(/^PI-\d\d-0079$/);
    expect(so.proforma_document).toMatchObject({ document_type_code: "PI", status: "proposed", document_version: 1 });
    expect((await fails(salesOrdersApi.issueProforma(SO(5), null))).message).toBe(`Proforma invoice ${so.pi_number} is already issued.`);
  });

  it("follows the status table with reasons for cancelling", async () => {
    const confirmed = await salesOrdersApi.transition(SO(4), { to: "confirmed" });
    expect(confirmed.confirmed_at).toBeTruthy();
    expect((await fails(salesOrdersApi.transition(SO(1), { to: "cancelled" }))).message).toBe("Give a reason.");
    expect((await fails(salesOrdersApi.transition(SO(2), { to: "cancelled", reason: "x" }))).message).toBe("A sales order can't move from Partially shipped to Cancelled.");
    const cancelled = await salesOrdersApi.transition(SO(1), { to: "cancelled", reason: "Buyer's LC expired" });
    expect(cancelled).toMatchObject({ status: "cancelled", status_reason: "Buyer's LC expired" });
  });

  it("archives only hand-typed drafts", async () => {
    expect((await fails(salesOrdersApi.archive(SO(1), (await get(1)).version))).message).toMatch(/came from an accepted quotation/);
    await salesOrdersApi.archive(SO(5), (await get(5)).version);
    expect((await salesOrdersApi.list({})).items.some((s) => s.id === SO(5))).toBe(false);
    expect((await salesOrdersApi.restore(SO(5))).archived_at).toBeNull();
  });
});

describe("sales orders mock: amendments (SO-04)", () => {
  it("records a new version and redrafts the PI", async () => {
    const so = await get(2);
    const line = so.lines[0];
    const amended = await salesOrdersApi.amend(SO(2), { reason: "Buyer's revised PO 55120-B", changes: { lines: [{ id: line.id, product_id: line.product_id, description: line.description, quantity: "80000", unit: line.unit, unit_price: line.unit_price, discount_pct: line.discount_pct }] } }, so.version);
    expect(amended.amendment_no).toBe(2);
    expect(amended.lines[0].quantity).toBe("80000");
    expect(Number(amended.total_amount)).toBeGreaterThan(Number(so.total_amount));
    expect(amended.proforma_document?.document_version).toBe((so.proforma_document?.document_version ?? 0) + 1);
    const v = await salesOrdersApi.versions(SO(2));
    expect(v.versions.map((x) => x.version_no)).toEqual([0, 1, 2]);
    expect(v.versions[2].changes).toHaveProperty(["lines.1.quantity"]);
  });

  it("refuses quantities below what is committed, product changes in use, and empty amendments", async () => {
    const so = await get(2);
    const line = so.lines[0];
    const base = { id: line.id, product_id: line.product_id, description: line.description, unit: line.unit, unit_price: line.unit_price, discount_pct: line.discount_pct };
    const below = await fails(salesOrdersApi.amend(SO(2), { reason: "r", changes: { lines: [{ ...base, quantity: "50000" }] } }, so.version));
    expect(below.code).toBe("quantity_below_committed");
    expect(below.problem.details?.minimum).toBe("60000");
    const product = await fails(salesOrdersApi.amend(SO(2), { reason: "r", changes: { lines: [{ ...base, product_id: sid("p", 1), quantity: "75000" }] } }, so.version));
    expect(product.code).toBe("line_in_use");
    const nothing = await fails(salesOrdersApi.amend(SO(2), { reason: "r", changes: { notes: so.notes } }, so.version));
    expect(nothing.code).toBe("amend_nothing");
    expect((await fails(salesOrdersApi.amend(SO(6), { reason: "r", changes: { notes: "x" } }, (await get(6)).version))).code).toBe("amend_status");
  });
});

describe("sales orders mock: cancel and short-close (SO-05)", () => {
  it("cancels part of the open balance, then short-closes the rest", async () => {
    const so = await get(8);
    const line = so.lines[0]; // 6,000 ordered, 3,000 on EXP-0427
    const tooMuch = await fails(salesOrdersApi.cancelLine(SO(8), line.id, { qty: "4000", reason: "Range cut" }));
    expect(tooMuch.message).toBe("Only 3000 pcs of line 1 is open to cancel.");
    const part = await salesOrdersApi.cancelLine(SO(8), line.id, { qty: "1000", reason: "Range cut" });
    expect(part.lines[0].cancelled_qty).toBe("1000");
    const closed = await salesOrdersApi.cancelLine(SO(8), line.id, { reason: "Short-close" });
    expect(closed.lines[0].cancelled_qty).toBe("3000");
    const f = await salesOrdersApi.fulfilment(SO(8));
    expect(f.lines[0].cancellations.map((c) => [c.kind, c.quantity])).toEqual([
      ["cancel", "1000"],
      ["short_close", "2000"],
    ]);
    expect((await fails(salesOrdersApi.cancelLine(SO(8), line.id, { reason: "again" }))).code).toBe("nothing_to_cancel");
    expect((await fails(salesOrdersApi.cancelLine(SO(5), (await get(5)).lines[0].id, { reason: "x" }))).code).toBe("cancel_status");
  });
});

describe("sales orders mock: purchase orders and shipments", () => {
  it("never purchases the cancelled portion of supplier lines", async () => {
    const order = await get(8);
    salesDb().salesOrders.update(order.id, { lines: order.lines.map((l, i) => ({ ...l, quantity: "8.25", cancelled_qty: i ? "8.25" : "2.50" })) });
    const split = await salesOrdersApi.createPurchaseOrders(order.id, null);
    expect(split.purchase_orders[0].lines.map((l) => l.quantity)).toEqual(["5.75"]);
  });

  it("creates one PO per supplier and skips lines already ordered", async () => {
    const split = await salesOrdersApi.createPurchaseOrders(SO(8), null);
    expect(split.purchase_orders).toHaveLength(1);
    expect(split.purchase_orders[0]).toMatchObject({ supplier_name: "Deccan Steelcraft Works", currency: "AUD", status: "draft", sales_order_id: SO(8) });
    expect(split.purchase_orders[0].lines).toHaveLength(2);
    expect((await get(8)).purchase_orders.map((p) => p.ref)).toContain(split.purchase_orders[0].ref);
    expect((await fails(salesOrdersApi.createPurchaseOrders(SO(8), null))).message).toMatch(/No lines are ready/);
    expect((await fails(salesOrdersApi.createPurchaseOrders(SO(5), null))).message).toBe("Confirm the sales order before ordering from suppliers.");
  });

  it("copies only unallocated quantities and refuses a second copy once exhausted", async () => {
    const order = await get(2);
    const body = { mode: "sea", copy_lines: true } as const;
    const shipment = await salesOrdersApi.createShipment(order.id, body);
    const file = await mockShipmentsApi.get(shipment.id);
    expect(file.lines).toHaveLength(1);
    expect(file.lines[0]).toMatchObject({ sales_order_line_id: order.lines[0].id, quantity: "15000" });
    expect((await salesOrdersApi.fulfilment(order.id)).lines[0]).toMatchObject({ allocated: "75000", unallocated: "0" });
    expect((await fails(salesOrdersApi.createShipment(order.id, body))).code).toBe("sales_order_fully_allocated");
  });

  it("creates a shipment from picked quantities within the unallocated balance", async () => {
    expect((await fails(salesOrdersApi.createShipment(SO(4), { mode: "sea", copy_lines: true }))).code).toBe("sales_order_not_confirmed");
    const so = await get(8);
    const over = await fails(salesOrdersApi.createShipment(SO(8), { mode: "sea", copy_lines: false }, [{ sales_order_id: SO(8), line_id: so.lines[0].id, quantity: "3500" }]));
    expect(over.message).toBe("Only 3000 pcs of line 1 is left to ship.");
    const shipment = await salesOrdersApi.createShipment(SO(8), { mode: "sea", copy_lines: false }, [{ sales_order_id: SO(8), line_id: so.lines[0].id, quantity: "1000" }]);
    expect(shipment).toMatchObject({ sales_order_id: SO(8), destination_country: "AU", incoterm: "CIF", value_currency: "AUD", phase: "planning" });
    // Numbered by the shipments mock (no clash with its EXP- fixtures), which then knows the shipment and its cargo.
    expect(shipment.ref).toMatch(/^EXP-\d{4}$/);
    const file = await mockShipmentsApi.get(shipment.id);
    expect(file.ref).toBe(shipment.ref);
    expect(file.lines.map((l) => [l.quantity, l.quantity_unit, l.sales_order_line_id])).toEqual([["1000", "pcs", so.lines[0].id]]);
    // …and so do booking, containers and the packing list (the shipment-ops mocks).
    registerShipmentsMockOps();
    expect(findShipmentContext(shipment.ref)).toMatchObject({ id: shipment.id, ref: shipment.ref, lines: [{ quantity: "1000" }] });
    expect((await salesOrdersApi.fulfilment(SO(8))).lines[0].allocated).toBe("4000");
  });
});

describe("SO-06 combined shipment and SO-02f payments", () => {
  it("ships lines of two open orders of the same buyer on one shipment, and refuses another buyer's", async () => {
    const [a, b] = [await get(2), await get(9)];
    const picks = [
      { sales_order_id: SO(2), line_id: a.lines[0].id, quantity: "5000" },
      { sales_order_id: SO(9), line_id: b.lines[0].id, quantity: "12000" },
    ];
    const shipment = await salesOrdersApi.createShipment(SO(2), { mode: "sea", copy_lines: false }, picks);
    expect(shipment.customer_id).toBe(a.customer_id);
    expect((await salesOrdersApi.fulfilment(SO(2))).lines[0].allocated).toBe("65000");
    expect((await salesOrdersApi.fulfilment(SO(9))).lines[0].unallocated).toBe("0");
    const other = await get(8);
    const mixed = await fails(salesOrdersApi.createShipment(SO(2), { mode: "sea", copy_lines: false }, [picks[0], { sales_order_id: SO(8), line_id: other.lines[0].id, quantity: "10" }]));
    expect(mixed.code).toBe("buyer_mismatch");
  });

  it("lists the order's invoices: one per shipped shipment, the advance PI, and the LC for an LC order", async () => {
    const open = await salesOrdersApi.payments(SO(2));
    expect(open.invoices.map((i) => [i.kind, i.status, i.total_amount])).toEqual([["commercial", "open", expect.any(String)]]);
    expect(open.letters_of_credit).toEqual([]);
    const lc = await salesOrdersApi.payments(SO(1));
    expect(lc.letters_of_credit).toHaveLength(1);
    expect(lc.letters_of_credit[0]).toMatchObject({ status: "accepted", currency: "USD" });
    const advance = await salesOrdersApi.payments(SO(4));
    expect(advance.invoices.map((i) => [i.kind, i.ref, i.status])).toEqual([["proforma", "PI-26-0078", "open"]]);
    expect((await salesOrdersApi.payments(SO(6))).invoices.every((i) => i.status === "paid")).toBe(true);
  });
});

describe("credit check and proforma draft", () => {
  it("serves get_exposure in the buyer's currency", async () => {
    const x = await salesOrdersApi.creditExposure(sid("c", 2));
    expect(x).toMatchObject({ base_currency: "USD", status: "within_limit", unconverted: [] });
    expect(x.limits[0]).toMatchObject({ amount: "180000.00", base_amount: "180000.00" });
    expect(x.open_orders[0].count).toBe(1);
    expect((await fails(salesOrdersApi.creditExposure("nobody"))).kind).toBe("not_found");
  });

  it("drafts PI terms from the payment terms (MOCK POST /ai/drafts)", async () => {
    const draft = await requestAiDraft({ kind: "proforma", subject: { type: "sales_order", id: SO(5) } });
    expect(draft.fields.map((f) => f.path)).toEqual(["latest_ship_date"]);
    const lc = await requestAiDraft({ kind: "proforma", subject: { type: "sales_order", id: SO(4) } });
    expect(lc.kind).toBe("proforma");
    expect((await fails(requestAiDraft({ kind: "proforma", subject: { type: "sales_order", id: SO(6) } }))).code).toBe("not_a_draft");
  });
});

describe("sales orders http adapter", () => {
  let release: () => void;
  beforeEach(() => {
    setApiMode("http");
    release = setTokenSource(async () => "t");
  });
  afterEach(() => {
    release();
    vi.unstubAllGlobals();
  });

  it("posts only the remaining half of a 20,000 KGM order at the line price", async () => {
    const writes: unknown[] = [];
    vi.stubGlobal("fetch", vi.fn(async (url: string, init: RequestInit) => {
      if (init.body) writes.push(JSON.parse(String(init.body)));
      if (url.endsWith("/sales-orders/so1")) {
        return Response.json({ id: "so1", currency: "USD", lines: [
          { id: "l1", product_id: "p1", description: "Cotton", unit: "KGM", quantity: "20000", unit_price: "1.43", discount_pct: "0" },
        ] });
      }
      return Response.json({ id: "sh2", version: 1 });
    }));
    await salesOrdersApi.createShipment("so1", { mode: "sea", copy_lines: false }, [
      { sales_order_id: "so1", line_id: "l1", quantity: "10000" },
    ]);
    expect(writes).toEqual([
      expect.objectContaining({ copy_lines: false }),
      expect.objectContaining({ sales_order_line_id: "l1", quantity: "10000", quantity_unit: "KGM", value_amount: "14300.00", value_currency: "USD" }),
    ]);
  });

  it("calls amend, cancel-line and the shipment composite with the right paths and If-Match", async () => {
    const calls: { url: string; init: RequestInit }[] = [];
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string, init: RequestInit) => {
        calls.push({ url, init });
        let body: unknown = { id: "so1", version: 1 };
        if (url.includes("/shipments")) body = { id: "sh1", version: 1 };
        if (/sales-orders\/so1$/.test(url)) body = { id: "so1", currency: "USD", lines: [{ id: "l1", product_id: "p1", description: "Valve", unit: "pcs", unit_price: "2.00", discount_pct: "0" }] };
        return new Response(JSON.stringify(body), { status: 200, headers: { "Content-Type": "application/json" } });
      }),
    );
    await salesOrdersApi.amend("so1", { reason: "r", changes: { notes: "n" } }, 3);
    expect(calls[0].url).toMatch(/\/orders\/sales-orders\/so1\/amend$/);
    expect(new Headers(calls[0].init.headers).get("If-Match")).toBe('W/"3"');

    await salesOrdersApi.cancelLine("so1", "l1", { reason: "r", qty: "5" });
    expect(calls[1].url).toMatch(/\/sales-orders\/so1\/lines\/l1\/cancel$/);

    await salesOrdersApi.createShipment("so1", { mode: "sea", copy_lines: true }, [{ sales_order_id: "so1", line_id: "l1", quantity: "10" }]);
    const create = calls[2];
    expect(create.url).toMatch(/\/sales-orders\/so1\/shipments$/);
    expect(JSON.parse(String(create.init.body))).toMatchObject({ copy_lines: false });
    const add = calls.find((c) => /\/shipments\/sh1\/lines$/.test(c.url))!;
    expect(JSON.parse(String(add.init.body))).toMatchObject({ sales_order_line_id: "l1", quantity: "10", quantity_unit: "pcs", value_amount: "20.00", value_currency: "USD" });
    expect(new Headers(add.init.headers).get("If-Match")).toBe('W/"1"');
  });
});
