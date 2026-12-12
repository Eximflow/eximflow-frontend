import { test } from "@playwright/test";
import { etagFor } from "@/lib/api/core/etag";
import { aiOff, api, expect, expectToast, headerAction, signIn, uniq } from "./support";

/**
 * Buying and stock on the real backend (acceptance step 5, PO-*, GRN-01, STK-01..03, QC-01, CST-01/02): a supplier
 * purchase order raised from a confirmed sales order, issued, acknowledged with a cargo-ready date, goods received
 * into a warehouse (a lot with batch, manufacture and expiry dates), two inspections on that lot (one passes, one
 * fails and is accepted under a concession) and the supplier's bill matched against the order and the receipt.
 *
 * Everything is arranged with `api()` and the actions under test go through the UI. A fresh product (with a
 * specification), a fresh confirmed sales order and a fresh purchase order are made per run, so no seeded record is
 * consumed or changed (the seed's warehouse is only read). The tests share them on purpose (serial mode): each step
 * leaves the state the next one needs, as in the acceptance flow. AI is off.
 *
 * Rules checked against the backend, not the mock:
 * - "Create purchase orders" on a confirmed sales order drafts one purchase order per supplier of its lines, priced at
 *   the lines' unit costs and linked by `sales_order_id` (`SalesOrderService.create_purchase_orders`).
 * - Recording the supplier's confirmation on an issued order moves it to `acknowledged` (`PurchaseOrderService.update`).
 * - A three-way bill matches against what was accepted; a unit price above the order's is a `price_over` mismatch (the
 *   workspace's price tolerance is 0), so approving needs a reason. The decision is kept (`approval_note`) and the
 *   match stays `mismatch`: the approval is the person's call, the match result is not rewritten.
 */
test.describe.configure({ mode: "serial" });

const WS = "meridian";
const purchasing = () => api(WS, "purchasing");
const ops = () => api(WS, "ops");
const finance = () => api(WS, "finance");
const owner = () => api(WS, "owner");

const QTY = "100";
const COST = "8.0000";
const BILLED_PRICE = "8.40"; // 5% above the order's 8.00
const SUFFIX = Date.now().toString(36).toUpperCase();
const BATCH = `BN-${SUFFIX}`;

/** A date-only value `days` from now in UTC. Used for past manufacture and far-future expiry dates, so a UTC/IST difference is harmless. */
const inDays = (days: number) => new Date(Date.now() + days * 86_400_000).toISOString().slice(0, 10);

interface Arranged {
  product: { id: string; sku: string; name: string };
  supplier: { id: string; name: string };
  order: { id: string; ref: string };
}
let arranged: Arranged;
let po: { id: string; ref: string; version: number };
let lot: { id: string; ref: string };
let restoreAi: () => Promise<void>;

const page_ = <T>(res: T): unknown[] => ("items" in (res as object) ? (res as { items: unknown[] }).items : []);

async function detail() {
  return purchasing().get("/orders/purchase-orders/{purchase_order_id}", { path: { purchase_order_id: po.id } });
}

test.beforeAll(async () => {
  restoreAi = await aiOff(WS);

  const customers = await owner().get("/parties", { query: { q: "Al Noor" } });
  const customer = (page_(customers) as { id: string; legal_name: string; display_name?: string | null }[]).find((p) => (p.display_name || p.legal_name) === "Al Noor Foodstuff");
  if (!customer) throw new Error("The demo seed has no Al Noor Foodstuff party");
  const suppliers = await owner().get("/parties", { query: { role: "supplier", limit: 50 } });
  const supplier = (page_(suppliers) as { id: string; legal_name: string; display_name?: string | null }[])[0];
  if (!supplier) throw new Error("The demo seed has no supplier party");

  // A fresh product shaped like the seeded yarn (same HS code, origin and unit), so confirming the order passes its checks.
  const yarnList = await owner().get("/products", { query: { q: "TEX-CY-30" } });
  const yarn = (page_(yarnList) as { sku: string; unit: string; hs_code: string | null; hs_country: string | null; origin_country: string | null; category: "textiles" | null }[]).find((p) => p.sku === "TEX-CY-30");
  if (!yarn) throw new Error("The demo seed has no product TEX-CY-30");
  const product = await owner().post("/products", {
    body: { sku: `BUY-${SUFFIX}`, name: `Buying test yarn ${SUFFIX}`, unit: yarn.unit, hs_code: yarn.hs_code, hs_country: yarn.hs_country, origin_country: yarn.origin_country, category: yarn.category ?? "textiles", is_dg: false },
  });
  // Its specification, in force from a month ago: purity at least 98 %, moisture at most 0.5 %.
  const draft = await owner().post("/products/{product_id}/specs", {
    path: { product_id: product.id },
    body: {
      effective_from: inDays(-30),
      parameters: [
        { name: "Purity", method: "GC", unit: "%", min_value: "98.0", kind: "numeric", min_inclusive: true, max_inclusive: true, required: true },
        { name: "Moisture", method: "KF", unit: "%", max_value: "0.5", kind: "numeric", min_inclusive: true, max_inclusive: true, required: true },
      ],
    },
  });
  await owner().patch("/products/{product_id}/specs/{spec_id}", { path: { product_id: product.id, spec_id: draft.id }, body: { status: "active" }, ifMatch: etagFor(draft.version) });

  // A confirmed sales order whose one line names the supplier and the unit cost: what "Create purchase orders" needs.
  const created = await owner().post("/orders/sales-orders", {
    body: {
      customer_id: customer.id,
      currency: "USD",
      incoterm: "FOB",
      incoterm_place: "Nhava Sheva",
      payment_method: "advance",
      trade_direction: "export",
      trade_flow: "direct",
      insurance_cover_pct: "110",
      customer_po_number: uniq("PO"),
      lines: [{ product_id: product.id, description: product.name, quantity: QTY, unit: product.unit, unit_price: "12.00", unit_cost: COST, supplier_id: supplier.id, discount_pct: "0" }],
    },
  });
  const confirmed = await owner().raw<{ status: string }>("POST", `/orders/sales-orders/${created.id}/transitions`, { body: { to: "confirmed" } });
  if (confirmed.status !== 200 || confirmed.body.status !== "confirmed") throw new Error(`The arranged order did not confirm: ${confirmed.status} ${JSON.stringify(confirmed.body)}`);

  arranged = {
    product: { id: product.id, sku: product.sku, name: product.name },
    supplier: { id: supplier.id, name: supplier.display_name || supplier.legal_name },
    order: { id: created.id, ref: created.ref },
  };
});

test.afterAll(async () => {
  await restoreAi?.();
});

test("AC1 · purchasing raises a purchase order from the confirmed sales order; it is linked on the order and via the API", async ({ page }) => {
  await signIn(page, { workspace: WS, person: "purchasing" });
  await page.goto(`/sales/orders/${arranged.order.id}`);
  await expect(page.locator("[data-screen=SO-02]")).toBeVisible();
  await headerAction(page, "Create purchase orders");
  const dialog = page.getByRole("dialog", { name: `Create purchase orders for ${arranged.order.ref}` });
  await expect(dialog).toBeVisible();
  // One group for the line's supplier, priced at the line's unit cost.
  await expect(dialog.getByText(new RegExp(`${QTY} \\S+ × `)).first()).toBeVisible();
  await dialog.getByRole("button", { name: "Create 1 purchase order", exact: true }).click();
  await expectToast(page, "1 purchase order created");

  const list = await purchasing().get("/orders/purchase-orders", { query: { sales_order_id: arranged.order.id } });
  const rows = page_(list) as { id: string; ref: string; version: number; sales_order_id: string | null; supplier_id: string; status: string }[];
  expect(rows).toHaveLength(1);
  expect(rows[0].sales_order_id).toBe(arranged.order.id);
  expect(rows[0].supplier_id).toBe(arranged.supplier.id);
  expect(rows[0].status).toBe("draft");
  po = { id: rows[0].id, ref: rows[0].ref, version: rows[0].version };

  const d = await detail();
  expect(d.lines).toHaveLength(1);
  expect(d.lines[0].product_id).toBe(arranged.product.id);
  expect(Number(d.lines[0].quantity)).toBe(Number(QTY));
  expect(Number(d.lines[0].unit_price)).toBe(Number(COST));
  const order = await purchasing().get("/orders/sales-orders/{sales_order_id}", { path: { sales_order_id: arranged.order.id } });
  expect(order.purchase_orders.map((p) => p.id)).toContain(po.id);

  // The sales order's Purchasing tab lists it.
  await page.getByRole("tab", { name: /^Purchasing/ }).click();
  await expect(page.getByRole("link", { name: po.ref, exact: true })).toBeVisible();
});

// The purchase order's own page shows the linked sales order from `SALES_ORDERS` in lib/api/purchasing/fixtures.ts (a
// mock list), not from the order the API names, so for a real order the "Linked sales order" chip never renders.
// No ticket is filed yet for this (the orchestrator files one); the link itself is proved above through the API and the
// sales order's Purchasing tab.
test.fixme("AC1 · the purchase order's page links back to its sales order (waiting on a ticket to be filed: PO-02 linkedSo reads fixtures)", async ({ page }) => {
  await signIn(page, { workspace: WS, person: "purchasing" });
  await page.goto(`/purchasing/orders/${po.id}`);
  await expect(page.getByRole("link", { name: arranged.order.ref }).first()).toBeVisible();
});

test("AC2 · purchasing issues the order, then records the supplier's acknowledgement with a cargo-ready date", async ({ page }) => {
  await signIn(page, { workspace: WS, person: "purchasing" });
  await page.goto(`/purchasing/orders/${po.id}`);
  await expect(page.locator("[data-screen=PO-02]")).toBeVisible();
  await headerAction(page, "Issue to supplier");
  const issue = page.getByRole("dialog", { name: `Issue ${po.ref} to the supplier?` });
  await expect(issue).toBeVisible();
  // No cargo-ready date yet, so the dialog warns and the button says "Issue anyway".
  await issue.getByRole("button", { name: /^Issue (order|anyway)$/ }).click();
  await expectToast(page, "Moved to Issued");
  expect((await detail()).status).toBe("issued");

  const cargoReady = inDays(21);
  await headerAction(page, "Record acknowledgement");
  const ack = page.getByRole("dialog", { name: `Record acknowledgement for ${po.ref}` });
  await expect(ack).toBeVisible();
  const cargo = ack.getByRole("textbox", { name: /^Cargo ready/ });
  await cargo.fill(cargoReady);
  await cargo.press("Tab");
  await ack.getByRole("button", { name: "Record and move to Acknowledged", exact: true }).click();
  await expectToast(page, `${po.ref} acknowledged`);

  const d = await detail();
  expect(d.status).toBe("acknowledged");
  expect(d.cargo_ready_date).toBe(cargoReady);
  expect(d.acknowledged_on).toBeTruthy();
  po.version = d.version;
  await expect(page.getByText("Acknowledged").first()).toBeVisible();
});

test("AC3 · ops receives the goods into the warehouse; a lot with batch, manufacture and expiry dates is in stock", async ({ page }) => {
  const warehouses = await ops().get("/locations", { query: { kind: "warehouse", q: "WH-SEED-01" } });
  const warehouse = (page_(warehouses) as { id: string; code: string }[]).find((w) => w.code === "WH-SEED-01");
  if (!warehouse) throw new Error("The demo seed has no warehouse WH-SEED-01");
  const made = inDays(-60);
  const expires = inDays(400);

  await signIn(page, { workspace: WS, person: "ops" });
  await page.goto(`/purchasing/orders/${po.id}?tab=receipts`);
  await expect(page.locator("[data-screen=PO-02]")).toBeVisible();
  await page.getByRole("button", { name: "Receive goods", exact: true }).filter({ visible: true }).first().click();
  const dialog = page.getByRole("dialog", { name: "Receive goods" });
  await expect(dialog).toBeVisible();
  await dialog.getByRole("combobox", { name: /Warehouse/ }).click();
  await page.getByRole("option", { name: /Main warehouse \(synthetic\)/ }).first().click();
  await dialog.getByRole("textbox", { name: /^Batch no\./ }).fill(BATCH);
  const mfg = dialog.getByRole("textbox", { name: /^Made on/ });
  await mfg.fill(made);
  await mfg.press("Tab");
  const exp = dialog.getByRole("textbox", { name: /^Expires on/ });
  await exp.fill(expires);
  await exp.press("Tab");
  await dialog.getByRole("button", { name: /^Post receipt/ }).click();
  await expectToast(page, /^GRN-\S+ posted$/);
  await expectToast(page, "1 lot is in stock.");

  const receipts = await ops().get("/goods-receipts", { query: { purchase_order_id: po.id } });
  const rows = page_(receipts) as { id: string; status: string; location_id: string | null }[];
  expect(rows).toHaveLength(1);
  expect(rows[0].status).toBe("posted");
  expect(rows[0].location_id).toBe(warehouse.id);

  const lots = await ops().get("/lots", { query: { goods_receipt_id: rows[0].id } });
  const lotRows = page_(lots) as { id: string; ref: string; batch_number: string | null; manufactured_on: string | null; expires_on: string | null; location_id: string | null; on_hand_qty: string; product_id: string }[];
  expect(lotRows).toHaveLength(1);
  expect(lotRows[0].batch_number).toBe(BATCH);
  expect(lotRows[0].manufactured_on).toBe(made);
  expect(lotRows[0].expires_on).toBe(expires);
  expect(lotRows[0].location_id).toBe(warehouse.id);
  expect(lotRows[0].product_id).toBe(arranged.product.id);
  expect(Number(lotRows[0].on_hand_qty)).toBe(Number(QTY));
  lot = { id: lotRows[0].id, ref: lotRows[0].ref };

  // The order's receiving progress follows.
  await expect(page.getByText(/GRN-\S+/).first()).toBeVisible();
});

test("AC3 · the lot is on the Stock screen and its record shows the batch", async ({ page }) => {
  await signIn(page, { workspace: WS, person: "ops" });
  await page.goto(`/stock?by=lot&q=${encodeURIComponent(lot.ref)}`);
  await expect(page.locator("[data-screen=STK-01]")).toBeVisible();
  await expect(page.getByText(lot.ref, { exact: true }).filter({ visible: true }).first()).toBeVisible();

  await page.goto(`/stock/lots/${lot.id}`);
  await expect(page.locator("[data-screen=STK-02]")).toBeVisible();
  await expect(page.getByText(`Batch ${BATCH}`).first()).toBeVisible();
});

/** Records an inspection on the lot through the dialog, with these results, and returns the new inspection's reference. */
async function recordInspection(page: import("@playwright/test").Page, results: Record<string, string>): Promise<string> {
  await page.goto(`/stock/lots/${lot.id}`);
  await expect(page.locator("[data-screen=STK-02]")).toBeVisible();
  const before = page_(await ops().get("/inspections", { query: { lot_id: lot.id } })).length;
  await headerAction(page, "Record inspection");
  const dialog = page.getByRole("dialog", { name: "Record inspection" });
  await expect(dialog).toBeVisible();
  await expect(dialog.getByText(`${lot.ref} · ${arranged.product.sku}`)).toBeVisible();
  for (const [name, value] of Object.entries(results)) await dialog.getByLabel(`Result for ${name}`, { exact: true }).fill(value);
  await dialog.getByRole("button", { name: "Save inspection", exact: true }).click();
  await expect(dialog).toBeHidden();
  const after = page_(await ops().get("/inspections", { query: { lot_id: lot.id } })) as { ref: string; created_at?: string }[];
  expect(after).toHaveLength(before + 1);
  return after.map((i) => i.ref).sort().at(-1)!;
}

async function openInspection(page: import("@playwright/test").Page, ref: string) {
  await page.getByRole("tab", { name: /^QC/ }).click();
  await page.getByRole("button", { name: `Open ${ref}`, exact: true }).filter({ visible: true }).first().click();
  const record = page.getByRole("dialog", { name: new RegExp(`^${ref} · `) });
  await expect(record).toBeVisible();
  return record;
}

test("AC4 · an inspection on the lot passes, with a result for each parameter", async ({ page }) => {
  await signIn(page, { workspace: WS, person: "ops" });
  const ref = await recordInspection(page, { Purity: "99.4", Moisture: "0.2" });
  const record = await openInspection(page, ref);
  await record.getByRole("button", { name: "Complete inspection", exact: true }).click();
  await expectToast(page, `${ref} completed`);

  const list = page_(await ops().get("/inspections", { query: { lot_id: lot.id } })) as { id: string; ref: string }[];
  const found = list.find((i) => i.ref === ref)!;
  const ins = await ops().get("/inspections/{inspection_id}", { path: { inspection_id: found.id } });
  expect(ins.lot_id).toBe(lot.id);
  expect(ins.status).toBe("completed");
  expect(ins.outcome).toBe("pass");
  expect(ins.results.map((r) => [r.parameter, r.result, r.outcome]).sort()).toEqual([
    ["Moisture", "0.2", "pass"],
    ["Purity", "99.4", "pass"],
  ]);
});

test("AC4 · a second inspection fails and is accepted under a concession with a reason", async ({ page }) => {
  await signIn(page, { workspace: WS, person: "ops" });
  const first = page_(await ops().get("/inspections", { query: { lot_id: lot.id } })) as { ref: string }[];
  const ref = await recordInspection(page, { Purity: "96.0", Moisture: "0.2" });
  expect(first.map((i) => i.ref)).not.toContain(ref);
  const record = await openInspection(page, ref);
  await expect(record.getByText("Out of specification")).toBeVisible();
  await record.getByRole("button", { name: "Complete inspection", exact: true }).click();
  await expect(record.getByRole("heading", { name: "Decision on the goods" })).toBeVisible();

  // The goods failed, so accepting them needs a reason: the button stays off until one is given.
  await record.getByRole("combobox", { name: "Decision on the goods" }).click();
  await page.getByRole("option", { name: "Accepted", exact: true }).click();
  await expect(record.getByRole("button", { name: "Save decision", exact: true })).toBeDisabled();
  const reason = uniq("Buyer agreed in writing");
  await record.getByLabel(/^Reason/).fill(reason);
  await record.getByRole("button", { name: "Save decision", exact: true }).click();
  await expectToast(page, "Decision saved");

  const list = page_(await ops().get("/inspections", { query: { lot_id: lot.id } })) as { id: string; ref: string }[];
  const ins = await ops().get("/inspections/{inspection_id}", { path: { inspection_id: list.find((i) => i.ref === ref)!.id } });
  expect(ins.outcome).toBe("fail");
  expect(ins.status).toBe("completed");
  expect(ins.disposition).toBe("accepted");
  expect(ins.disposition_reason).toBe(reason);
  expect(ins.results.find((r) => r.parameter === "Purity")?.outcome).toBe("fail");
});

test("AC5 · finance books the supplier's bill; the 5% price variance is shown and decided", async ({ page }) => {
  const billNumber = uniq("SUP-INV");
  const reason = uniq("Supplier price rise agreed by phone");
  await signIn(page, { workspace: WS, person: "finance" });
  await page.goto(`/purchasing/orders/${po.id}?tab=bills`);
  await expect(page.locator("[data-screen=PO-02]")).toBeVisible();
  await page.getByRole("link", { name: "Add bill", exact: true }).filter({ visible: true }).first().click();
  const dialog = page.getByRole("dialog", { name: "Add supplier bill" });
  await expect(dialog).toBeVisible();
  // The lines come from the order (100 at 8.00); the supplier billed 5% more per unit.
  const price = dialog.getByRole("textbox", { name: "Unit price", exact: true });
  await expect(price).toHaveValue(/^8(\.0+)?$/);
  await price.fill(BILLED_PRICE);
  await dialog.getByRole("textbox", { name: /^Supplier bill no\./ }).fill(billNumber);
  await dialog.getByRole("button", { name: "Add bill", exact: true }).click();

  // The bill opens with the match result: a price over the order is a mismatch, with what the order says.
  await expect(page.getByText("Billed above the order price").first()).toBeVisible();
  await expect(page.getByText(/^Order says/).first()).toBeVisible();
  await expect(page.getByText("Mismatch", { exact: true }).first()).toBeVisible();

  const bills = page_(await finance().get("/vendor-bills", { query: { purchase_order_id: po.id } })) as { id: string; supplier_bill_number: string }[];
  expect(bills).toHaveLength(1);
  const draft = await finance().get("/vendor-bills/{vendor_bill_id}", { path: { vendor_bill_id: bills[0].id } });
  expect(draft.supplier_bill_number).toBe(billNumber);
  expect(draft.status).toBe("draft");
  expect(draft.match_status).toBe("mismatch");
  expect(draft.lines).toHaveLength(1);
  expect(Number(draft.lines[0].line_amount)).toBeCloseTo(Number(QTY) * Number(BILLED_PRICE), 2);
  expect(Number(draft.lines[0].expected_amount)).toBeCloseTo(Number(QTY) * Number(COST), 2);
  expect(draft.lines[0].issues.map((i) => i.code)).toContain("price_over");
  expect(draft.issues.length + draft.lines[0].issues.length).toBeGreaterThan(0);

  // The decision: approve anyway, with the reason that stays on the bill.
  await page.getByRole("button", { name: "Approve anyway", exact: true }).filter({ visible: true }).first().click();
  const decide = page.getByRole("dialog", { name: new RegExp(`^Approve ${draft.ref} despite the mismatch`) });
  await expect(decide).toBeVisible();
  await decide.getByRole("button", { name: "Approve anyway", exact: true }).click();
  await expect(decide.getByText("Give a reason.")).toBeVisible();
  await decide.getByLabel(/^Reason/).fill(reason);
  await decide.getByRole("button", { name: "Approve anyway", exact: true }).click();
  await expectToast(page, "Bill approved");

  const done = await finance().get("/vendor-bills/{vendor_bill_id}", { path: { vendor_bill_id: bills[0].id } });
  expect(done.status).toBe("approved");
  expect(done.approval_note).toBe(reason);
  expect(done.match_status).toBe("mismatch");
  expect(Number(done.total_amount)).toBeCloseTo(Number(QTY) * Number(BILLED_PRICE), 2);

  // The order's Bills tab lists it as approved.
  await page.goto(`/purchasing/orders/${po.id}?tab=bills`);
  await expect(page.getByRole("link", { name: `Open bill ${draft.ref}` })).toBeVisible();
  await expect(page.getByText(billNumber, { exact: true })).toBeVisible();
});
