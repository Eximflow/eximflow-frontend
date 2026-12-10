import { test, type Locator, type Page } from "@playwright/test";
import { aiOff, api, E2eApiError, expect, expectToast, headerAction, signIn, uniq, type E2eApi } from "./support";

/**
 * Money on the real backend (acceptance steps 10-11): finalise an invoice, record a receipt with bank charges and
 * a short payment, match it across two invoices, issue a credit note, see the buyer's ageing go to zero, map the
 * inward remittance, record the proof of proceeds and an incentive credit, then close the shipment.
 *
 * One fresh buyer, sales order and shipment per run, built with `api()`; the actions under test go through the UI.
 * Money is asserted as the decimal strings the API returns ("1234.5000"), never by float arithmetic. The proceeds steps
 * are the IN pack's (Meridian): remittance mapping, bank advice + e-BRC, RoDTEP credit. The tests run in order and share
 * that one shipment on purpose (serial mode): each step leaves the state the next one needs, as in the acceptance flow.
 * Only the "close is refused" test builds its own shipment. Finance does the money; closing a shipment needs
 * trade:write, so the owner closes it.
 */
test.describe.configure({ mode: "serial" });

type Method = "GET" | "POST" | "PATCH" | "PUT" | "DELETE";
interface Res<T> {
  body: T;
  etag: string | null;
}
/** Any call that must succeed: returns the body and the ETag (for If-Match). */
async function call<T>(who: E2eApi, method: Method, path: string, init: { query?: Record<string, unknown>; body?: unknown; ifMatch?: string } = {}): Promise<Res<T>> {
  const res = await who.raw<T>(method, path, init);
  if (!res.ok) throw new E2eApiError(method, path, res.status, res.body);
  return { body: res.body, etag: res.headers.get("etag") };
}
const etagOf = (version: number) => `W/"${version}"`;

interface Invoice {
  id: string;
  ref: string | null;
  kind: string;
  status: string;
  version: number;
  currency: string;
  total_amount: string;
  settled_amount: string;
  outstanding_amount: string;
  credited_amount: string;
  adjusted_total: string;
  finalized_at: string | null;
  allocations: { invoice_id: string; amount: string; invoice_amount: string; bank_charges: string }[];
  adjustments: { kind: string; amount: string; status: string }[];
}
interface Payment {
  id: string;
  amount: string;
  bank_charges: string | null;
  allocated_amount: string;
  unallocated_amount: string;
  status: string;
  version: number;
  allocations: { invoice_id: string; amount: string; invoice_amount: string; bank_charges: string }[];
}
interface Shipment {
  id: string;
  ref: string;
  status: string;
  version: number;
  tracks: { money: { state: string }; regulatory: { state: string }; ops: { state: string }; documents: { state: string } };
}
interface Realisation {
  id: string;
  invoice_id: string;
  status: string;
  current_stage: string;
  version: number;
}
interface Remittance {
  id: string;
  amount: string;
  allocated_amount: string;
  available_amount: string;
  status: string;
  allocations: { invoice_id: string | null; amount: string }[];
}
interface Incentive {
  id: string;
  status: string;
  claimed_amount: string | null;
  received_amount: string | null;
  version: number;
  blockers: { code: string }[];
}
interface AgeingGroups {
  groups: { key: string; label: string; currencies: { currency: string; total: string | null }[] }[];
}

/** NumberInput shows grouped digits until focused: select what's there, then type. */
async function typeNumber(input: Locator, value: string) {
  await input.click();
  await input.press("ControlOrMeta+a");
  await input.pressSequentially(value);
  await input.press("Tab");
}

const escapeRe = (s: string) => s.replace(/[.*+?^${}()|[\]\\/]/g, "\\$&");
const isoDay = (d: Date) => d.toISOString().slice(0, 10);

// ---------------------------------------------------------------- the one shipment these tests share

const finance = () => api("meridian", "finance");
const owner = () => api("meridian", "owner");

const buyerName = uniq("Buyer");
let customerId = "";
let shipment: Shipment;
let etd = new Date();
let invoiceA: Invoice; // 1000.00, a draft until AC1 finalises it
let invoiceB: Invoice; // 500.00, issued
let payment: Payment;
let remittanceRef = "";
let sbRef = "";
let restoreAi: () => Promise<void>;

const FIRST = "1000.00";
const SECOND = "500.00";

/** How much `buyerName` still owes in USD according to the ageing report (null: the buyer isn't listed at all). */
async function ageingTotal(): Promise<string | null> {
  const report = (await call<AgeingGroups>(finance(), "GET", "/payments/ageing", { query: { group_by: "buyer", limit: 200 } })).body;
  const group = report.groups.find((g) => g.key === customerId || g.label === buyerName);
  if (!group) return null;
  return group.currencies.find((c) => c.currency === "USD")?.total ?? "0.0000";
}

async function getInvoice(id: string): Promise<Invoice> {
  return (await call<Invoice>(finance(), "GET", `/invoices/${id}`)).body;
}
async function getShipment(): Promise<Shipment> {
  return (await call<Shipment>(owner(), "GET", `/shipments/${shipment.id}`)).body;
}

/**
 * The ageing screen for a base currency, once its table is there. The screen is grouped by buyer; the base currency picker
 * is sent to the API as the invoices' currency filter, so `?base=USD` lists the USD buyers (the default base is INR).
 */
async function openAgeing(page: Page, query: string) {
  await page.goto(`/payments/ageing${query}`);
  const table = page.getByRole("region", { name: "Receivables ageing" });
  const loaded = await table.waitFor({ state: "visible", timeout: 20_000 }).then(() => true, () => false);
  if (!loaded) throw new Error(`The ageing screen shows no table. It says: ${(await page.locator("main").innerText()).replace(/\s+/g, " ").slice(0, 500)}`);
  return table;
}

/** The change-status dialog of the shipment, on its Shipment tab. */
async function openShipmentStatus(page: Page, ref: string) {
  await page.goto(`/shipments/${ref}`);
  await headerAction(page, "Change status");
  const dialog = page.getByRole("dialog", { name: "Change status" });
  await expect(dialog).toBeVisible();
  await dialog.getByRole("tab", { name: "Shipment" }).click();
  return dialog;
}

/** A buyer, a confirmed USD sales order and a delivered shipment, driven as the demo seed does (facts recorded, the status tracks follow). */
async function buildDeliveredShipment(buyer: string) {
  const o = owner();

  // A fresh buyer and a confirmed sales order for flanges (USD, FOB Mundra, open account).
  const customerId = (await call<{ id: string }>(o, "POST", "/parties", { body: { legal_name: buyer, roles: ["customer"], country: "US", default_currency: "USD", payment_terms_days: 30 } })).body.id;
  const product = (await call<{ items: { id: string; name: string }[] }>(o, "GET", "/products", { query: { q: "ENG-FLG-150" } })).body.items[0];
  expect(product, "the demo seed has the flange product ENG-FLG-150").toBeTruthy();
  const forwarder = (await call<{ items: { id: string }[] }>(o, "GET", "/parties", { query: { q: "BlueWave" } })).body.items[0];
  expect(forwarder, "the demo seed has the forwarder BlueWave").toBeTruthy();
  let order = (
    await call<{ id: string }>(o, "POST", "/orders/sales-orders", {
      body: {
        customer_id: customerId,
        currency: "USD",
        incoterm: "FOB",
        incoterm_place: "Mundra",
        payment_method: "open_account",
        customer_po_number: uniq("PO"),
        lines: [{ product_id: product.id, description: product.name, quantity: "100", unit: "NAR", packing: "wooden pallets", unit_price: "18.6000" }],
      },
    })
  ).body;
  order = (await call<{ id: string }>(o, "POST", `/orders/sales-orders/${order.id}/issue-proforma`)).body;
  await call(o, "POST", `/orders/sales-orders/${order.id}/transitions`, { body: { to: "confirmed" } });

  // The shipment, driven as the demo seed does: facts recorded, the status tracks follow.
  const etd = new Date(Date.now() - 30 * 86_400_000);
  const eta = new Date(etd.getTime() + 14 * 86_400_000);
  const at = (base: Date, hours: number) => new Date(base.getTime() + hours * 3_600_000).toISOString();
  let shipment = (await call<Shipment>(o, "POST", `/orders/sales-orders/${order.id}/shipments`, { body: { pol: "INMUN", pod: "USSAV", origin_country: "IN", etd: etd.toISOString(), eta: eta.toISOString() } })).body;
  const sid = shipment.id;
  await call(o, "POST", `/shipments/${sid}/bookings`, {
    body: { forwarder_id: forwarder.id, booking_number: `E2E${Date.now().toString(36).toUpperCase()}`, vessel_name: "SYN E2E EXPRESS", voyage_no: "101E", etd: etd.toISOString(), eta: eta.toISOString(), status: "confirmed" },
  });
  const move = (track: string, to: string) => call(o, "POST", `/shipments/${sid}/transitions`, { body: { track, to } });
  const milestone = (code: string, when: string) => call(o, "POST", `/shipments/${sid}/milestones`, { body: { code, actual_at: when } });
  const waive = async (all: boolean) => {
    const reqs = (await call<{ outstanding_for_customs: string[]; documents: { document_type_code: string; level: string; status: string }[] }>(o, "GET", `/shipments/${sid}/requirements`)).body;
    const codes = all ? reqs.documents.filter((d) => d.level === "mandatory" && !["approved", "waived"].includes(d.status)).map((d) => d.document_type_code) : reqs.outstanding_for_customs;
    for (const code of codes) await call(o, "POST", `/shipments/${sid}/requirements/${code}/waive`, { body: { reason: "Synthetic e2e: handled outside EximFlow" } });
  };
  await move("documents", "in_progress");
  await waive(false);
  await move("regulatory", "filed");
  await milestone("CUSTOMS_CLEARED", at(etd, -20));
  await milestone("SAILED", at(etd, 3));
  await milestone("ARRIVED", eta.toISOString());
  await waive(true);
  await milestone("DOCS_TO_BANK", at(etd, 96));
  await milestone("DELIVERED", at(eta, 72));
  shipment = (await call<Shipment>(o, "GET", `/shipments/${sid}`)).body;
  return { customerId, orderId: order.id, shipment, etd };

}

test.beforeAll(async () => {
  test.setTimeout(240_000);
  restoreAi = await aiOff("meridian");
  const built = await buildDeliveredShipment(buyerName);
  customerId = built.customerId;
  shipment = built.shipment;
  etd = built.etd;
  const sid = shipment.id;
  const order = { id: built.orderId };

  // Two invoices on the shipment: A stays a draft (AC1 finalises it through the UI), B is issued.
  const f = finance();
  const base = { sales_order_id: order.id, shipment_id: sid, kind: "commercial" };
  invoiceA = (await call<Invoice>(f, "POST", "/invoices", { body: { ...base, amount: FIRST, draft: true } })).body;
  invoiceB = (await call<Invoice>(f, "POST", "/invoices", { body: { ...base, amount: SECOND, draft: false } })).body;
  expect(invoiceA.status).toBe("draft");
  expect(invoiceA.ref).toBeNull();
  expect(invoiceB.status).toBe("open");
});

test.afterAll(async () => {
  await restoreAi?.();
});

// ---------------------------------------------------------------- AC1

test("AC1 · finalising an invoice locks it and gives it its number", async ({ page }) => {
  await signIn(page, { workspace: "meridian", person: "finance" });
  await page.goto(`/payments/invoices/${invoiceA.id}`);
  await expect(page.getByText("Draft: edit anything")).toBeVisible();
  await page.getByRole("button", { name: "Finalise invoice" }).click();
  await page.getByRole("button", { name: "Finalise and lock" }).click();
  await expectToast(page, "Invoice finalised");

  const issued = await getInvoice(invoiceA.id);
  expect(issued.status).toBe("open");
  expect(issued.ref).toMatch(/^INV/);
  expect(issued.finalized_at).not.toBeNull();
  expect(issued.total_amount).toBe("1000.0000");
  expect(issued.outstanding_amount).toBe("1000.0000");
  await expect(page.getByText(issued.ref!).first()).toBeVisible();
  invoiceA = issued;

  // Locked: the draft's fields can't change any more, the way to correct it is a note.
  const edit = await finance().raw("PATCH", `/invoices/${invoiceA.id}`, { body: { buyer_reference: "changed" }, ifMatch: etagOf(issued.version) });
  expect(edit.status).toBe(409);
  expect(JSON.stringify(edit.body)).toContain("invoice_locked");
  invoiceB = await getInvoice(invoiceB.id);
});

// BUG, BE #784 (found by this test, gate run 48441520557): the invoice's Print opens /print/commercial-invoice/<id>, which asks the
// backend for GET /print-data/<kind>/<id>. That endpoint doesn't exist on backend dev (lib/print/api.ts marks it MOCK), so
// the preview never renders a sheet ("print-stack" article.pr-sheet not found) and there is no PDF to save.
// Lives in: components/print/print-preview-screen.tsx + lib/print/api.ts (needs a backend print-data endpoint).
test.fixme("AC1 · the invoice's PDF is ready to save", async ({ page }) => {
  // The print preview calls window.print (the browser's "Save as PDF"): count the call instead of opening the dialog.
  await page.addInitScript(() => {
    const w = window as unknown as { __printed: number };
    w.__printed = 0;
    window.print = () => {
      w.__printed += 1;
    };
  });
  await signIn(page, { workspace: "meridian", person: "finance" });
  await page.goto(`/payments/invoices/${invoiceA.id}`);
  await expect(page.getByText(invoiceA.ref!).first()).toBeVisible();
  await page.getByRole("button", { name: "More actions" }).first().click();
  await page.getByRole("menuitem", { name: "Print" }).click();
  await expect(page).toHaveURL(new RegExp(`/print/commercial-invoice/${invoiceA.id}`));
  await expect(page.locator('[data-testid="print-stack"] article.pr-sheet').first()).toBeVisible();
  await page.getByRole("button", { name: /Print or save PDF/ }).first().click();
  expect(await page.evaluate(() => (window as unknown as { __printed: number }).__printed)).toBe(1);
});

// ---------------------------------------------------------------- AC2

test("AC2 · a receipt with bank charges and a short payment matches across two invoices", async ({ page }) => {
  await signIn(page, { workspace: "meridian", person: "finance" });
  await page.goto("/payments/receipts?new=1");
  const drawer = page.getByRole("dialog", { name: "Record payment" });
  await expect(drawer).toBeVisible();
  await drawer.getByRole("combobox", { name: "Payer" }).click();
  await page.keyboard.type(buyerName);
  await page.getByRole("option", { name: new RegExp(escapeRe(buyerName)) }).first().click();
  await typeNumber(drawer.getByRole("textbox", { name: /Amount received/ }), "1480.00");
  await typeNumber(drawer.getByRole("textbox", { name: /Foreign bank charges/ }), "12.00");
  await drawer.getByLabel("Bank reference").fill(uniq("UTR"));
  await drawer.getByRole("button", { name: /^Record .*USD/ }).click();
  await expectToast(page, "Payment recorded");

  const listed = (await call<{ items: Payment[] }>(finance(), "GET", "/payments", { query: { payer_party_id: customerId } })).body.items;
  expect(listed).toHaveLength(1);
  payment = (await call<Payment>(finance(), "GET", `/payments/${listed[0].id}`)).body;
  expect(payment.amount).toBe("1480.0000");
  expect(payment.bank_charges).toBe("12.0000");
  expect(payment.allocations).toHaveLength(0);

  // Match it: 1000.00 owed on A is 995.50 received + 4.50 of bank charges; B owes 500.00, 484.50 + 7.50 charges
  // settle 492.00 of it, so 8.00 stays open.
  await page.goto(`/payments/receipts?id=${payment.id}`);
  await page.getByRole("button", { name: /^Match .*USD/ }).click();
  const dialog = page.getByRole("dialog", { name: "Match payment" });
  await expect(dialog).toBeVisible();
  const lines: [Invoice, string, string][] = [
    [invoiceA, "995.50", "4.50"],
    [invoiceB, "484.50", "7.50"],
  ];
  for (const [i, [inv, amount, charges]] of lines.entries()) {
    if (i > 0) await dialog.getByRole("button", { name: "Add invoice" }).click();
    await dialog.getByRole("combobox", { name: `Invoice ${i + 1}` }).click();
    await page.getByRole("option", { name: new RegExp(escapeRe(inv.ref!)) }).first().click();
    await typeNumber(dialog.getByRole("textbox", { name: "From this payment" }).nth(i), amount);
    await typeNumber(dialog.getByRole("textbox", { name: /^Bank charges/ }).nth(i), charges);
  }
  await dialog.getByRole("button", { name: "Match 2 invoices" }).click();
  await expect(dialog).toBeHidden();

  payment = (await call<Payment>(finance(), "GET", `/payments/${payment.id}`)).body;
  expect(payment.status).toBe("allocated");
  expect(payment.allocated_amount).toBe("1480.0000");
  expect(payment.unallocated_amount).toBe("0.0000");
  const byInvoice = new Map(payment.allocations.map((a) => [a.invoice_id, a]));
  expect(byInvoice.get(invoiceA.id)).toMatchObject({ amount: "995.5000", invoice_amount: "995.5000", bank_charges: "4.5000" });
  expect(byInvoice.get(invoiceB.id)).toMatchObject({ amount: "484.5000", invoice_amount: "484.5000", bank_charges: "7.5000" });

  invoiceA = await getInvoice(invoiceA.id);
  invoiceB = await getInvoice(invoiceB.id);
  expect(invoiceA).toMatchObject({ status: "paid", settled_amount: "1000.0000", outstanding_amount: "0.0000" });
  expect(invoiceB).toMatchObject({ status: "partially_paid", settled_amount: "492.0000", outstanding_amount: "8.0000" });
});

// ---------------------------------------------------------------- AC3

test("AC3 · the ageing screen lists the buyer's short 8.00 (USD)", async ({ page }) => {
  await signIn(page, { workspace: "meridian", person: "finance" });
  const table = await openAgeing(page, "?base=USD");
  const row = table.getByRole("row", { name: new RegExp(escapeRe(buyerName)) });
  await expect(row).toBeVisible();
  await expect(row).toContainText("8.00");
});

// BUG, confirmed by gate run 48456682871: at the default base currency (INR) the screen says "Nobody owes you anything"
// although the API lists this USD buyer's short 8.00. components/money/ageing/ageing-screen.tsx passes
// `currency: base ?? baseCurrency` to useAgeing, and the backend treats `currency` as an invoice-currency filter, so
// the base (reporting) currency hides every invoice in another currency. The ?base=USD tests above are the workaround.
test.fixme("AC3 · the ageing screen at the default base currency lists the buyer", async ({ page }) => {
  await signIn(page, { workspace: "meridian", person: "finance" });
  const table = await openAgeing(page, "");
  await expect(table.getByRole("row", { name: new RegExp(escapeRe(buyerName)) })).toBeVisible();
});

test("AC3 · a credit note reduces the balance and the buyer's ageing goes to zero", async ({ page }) => {
  // Before the note the buyer still owes the short 8.00.
  expect(await ageingTotal()).toBe("8.0000");

  await signIn(page, { workspace: "meridian", person: "finance" });
  await page.goto(`/payments/invoices/${invoiceB.id}`);
  await page.getByRole("button", { name: "Credit note" }).first().click();
  const dialog = page.getByRole("dialog", { name: "Credit note" });
  await expect(dialog).toBeVisible();
  await typeNumber(dialog.getByLabel("Amount"), "8.00");
  await dialog.getByLabel("Reason").fill("Short payment accepted: bank charges");
  await dialog.getByRole("button", { name: "Issue credit note" }).click();
  await expect(dialog).toBeHidden();

  invoiceB = await getInvoice(invoiceB.id);
  expect(invoiceB).toMatchObject({ status: "paid", credited_amount: "8.0000", adjusted_total: "492.0000", settled_amount: "492.0000", outstanding_amount: "0.0000" });
  expect(invoiceB.adjustments).toHaveLength(1);
  expect(invoiceB.adjustments[0]).toMatchObject({ kind: "credit", amount: "8.0000", status: "issued" });

  // Ageing: the buyer owes nothing in the report.
  const owed = await ageingTotal();
  expect(owed === null || owed === "0.0000").toBe(true);

  // The shipment's money track follows: every invoice is paid.
  expect((await getShipment()).tracks.money.state).toBe("paid");
});

test("AC3 · the ageing screen no longer lists the buyer", async ({ page }) => {
  await signIn(page, { workspace: "meridian", person: "finance" });
  const table = await openAgeing(page, "?base=USD");
  await expect(table.getByRole("row", { name: new RegExp(escapeRe(buyerName)) })).toHaveCount(0);
});

// ---------------------------------------------------------------- AC5 (before)

test("AC5 · closing a shipment is refused while its money and proceeds are open", async ({ page }) => {
  test.setTimeout(120_000);
  // Its own delivered shipment with nothing invoiced or paid, so this doesn't depend on the other tests' state.
  const lone = (await buildDeliveredShipment(uniq("Buyer"))).shipment;
  const refused = await owner().raw<{ details?: { code?: string; missing?: string[] } }>("POST", `/shipments/${lone.id}/transitions`, { body: { track: "shipment", to: "closed" } });
  expect(refused.status).toBe(409);
  const text = JSON.stringify(refused.body);
  expect(text).toContain("guard_failed");
  expect(text).toContain("track:money:complete");
  const missing = (refused.body as { details?: { missing?: string[] } }).details?.missing ?? [];
  expect(missing.length).toBeGreaterThan(0);
  expect((await call<Shipment>(owner(), "GET", `/shipments/${lone.id}`)).body.status).toBe("open");

  // The screen shows the same: "Closed" can't be picked and says what is open.
  await signIn(page, { workspace: "meridian", person: "owner" });
  const dialog = await openShipmentStatus(page, lone.ref);
  await expect(dialog.getByRole("radio", { name: /^Closed/ })).toBeDisabled();
  await expect(dialog.getByText("Open before closing:")).toBeVisible();
});

// ---------------------------------------------------------------- AC4

let irmId = "";
let claimId = "";

/** The bank's inward remittance for the payment and the shipping bill's RoDTEP claim (arranged once). */
async function arrangeProceeds() {
  if (irmId) return;
  const f = finance();
  remittanceRef = `IRME2E${Date.now().toString(36).toUpperCase()}`;
  const irm = (
    await call<Remittance>(f, "POST", "/irms", {
      body: { reference: remittanceRef, remittance_date: isoDay(new Date()), currency: "USD", amount: "1480.00", purpose_code: "P0102", remitter_name: buyerName, remitter_country: "US", customer_id: customerId, payment_id: payment.id },
    })
  ).body;
  expect(irm.status).toBe("unallocated");
  irmId = irm.id;
  sbRef = `SB${Date.now().toString(36).toUpperCase()}`;
  const claim = (
    await call<Incentive>(f, "POST", "/incentives", {
      body: {
        shipment_id: shipment.id,
        invoice_id: invoiceA.id,
        programme_code: "RODTEP",
        declaration_ref: sbRef,
        declaration_date: isoDay(etd),
        declaration_data: { invoice_value: "1000.00", invoice_currency: "USD", rodtep_claimed: true },
        currency: "INR",
        expected_amount: "18400.00",
      },
    })
  ).body;
  expect(claim.status).toBe("eligible");
  expect(claim.blockers).toEqual([]);
  claimId = claim.id;
}

// BUG, FE #334 (found by this test, gate run 48451712869): "Map remittance" answers 428 "Send the If-Match header from your last
// read." The backend's POST /irms/{id}/allocations requires If-Match (parse_if_match), but paymentsHttp/proceedsHttp
// allocateRemittance (lib/api/proceeds/http.ts) and useAllocateRemittance (lib/api/proceeds/hooks.ts) never send the
// remittance's ETag. The same goes for undoRemittanceAllocation. The next test maps it through the API instead.
test.fixme("AC4 · the remittance maps to the two invoices", async ({ page }) => {
  await arrangeProceeds();
  await signIn(page, { workspace: "meridian", person: "finance" });
  // Map the remittance: 995.50 to invoice A, the rest (484.50) to invoice B.
  await page.goto("/payments/realisation/irm");
  await page.getByText(remittanceRef, { exact: true }).first().click();
  await page.getByRole("button", { name: "Map to invoices" }).click();
  const map = page.getByRole("dialog", { name: new RegExp(`Map ${remittanceRef}`) });
  await expect(map).toBeVisible();
  await map.getByRole("combobox", { name: "Invoice" }).first().click();
  await page.getByRole("option", { name: new RegExp(escapeRe(invoiceA.ref!)) }).first().click();
  await typeNumber(map.getByLabel("Amount", { exact: true }).first(), "995.50");
  await map.getByRole("button", { name: "Add line" }).click();
  await map.getByRole("combobox", { name: "Invoice" }).nth(1).click();
  await page.getByRole("option", { name: new RegExp(escapeRe(invoiceB.ref!)) }).first().click();
  await expect(map.getByLabel("Amount", { exact: true }).nth(1)).toHaveValue("484.50");
  await map.getByRole("button", { name: "Map remittance" }).click();
  // Say what the dialog shows when it stays open (the server's refusal), instead of a bare "visible".
  const closed = await map.waitFor({ state: "hidden", timeout: 15_000 }).then(() => true, () => false);
  if (!closed) throw new Error(`The mapping dialog stayed open. It says: ${(await map.innerText()).replace(/\s+/g, " ").slice(0, 600)}`);

  const mapped = (await call<Remittance>(finance(), "GET", `/irms/${irmId}`)).body;
  expect(mapped).toMatchObject({ status: "allocated", allocated_amount: "1480.0000", available_amount: "0.0000" });
  const share = new Map(mapped.allocations.map((a) => [a.invoice_id, a.amount]));
  expect(share.get(invoiceA.id)).toBe("995.5000");
  expect(share.get(invoiceB.id)).toBe("484.5000");
});

test("AC4 · the proof of proceeds and the incentive credit update the money track", async ({ page }) => {
  await arrangeProceeds();
  const f = finance();
  // Arranged through the API, always: the screen's mapping is the fixme test above (FE #334, the app sends no If-Match).
  const current = (await call<Remittance & { version: number }>(f, "GET", `/irms/${irmId}`)).body;
  await call(f, "POST", `/irms/${irmId}/allocations`, {
    ifMatch: etagOf(current.version),
    body: { lines: [{ invoice_id: invoiceA.id, amount: "995.50" }, { invoice_id: invoiceB.id, amount: "484.50" }] },
  });
  const claim = { id: claimId };
  await signIn(page, { workspace: "meridian", person: "finance" });

  // 1. Proof of proceeds: the bank advice for invoice A through the UI, the rest of the steps arranged.
  const records = (await call<{ items: Realisation[] }>(f, "GET", "/realisations", { query: { shipment_id: shipment.id } })).body.items;
  expect(records).toHaveLength(2);
  await page.goto(`/payments/realisation?invoice=${invoiceA.id}`);
  const adviceRef = `FIRA${Date.now().toString(36).toUpperCase()}`;
  await page.getByRole("row").filter({ hasText: invoiceA.ref! }).click();
  const advice = page.getByRole("dialog", { name: /Record IRM/ });
  await expect(advice).toBeVisible();
  await advice.getByLabel(/IRM, FIRA or advice number/).fill(adviceRef);
  await advice.getByRole("button", { name: "Record step" }).click();
  await expect(page.getByRole("dialog", { name: /Prepare e-BRC data/ })).toBeVisible();
  await expect(page.getByRole("dialog", { name: /Prepare e-BRC data/ }).getByText(adviceRef, { exact: true })).toBeVisible();
  await page.keyboard.press("Escape");

  for (const record of (await call<{ items: Realisation[] }>(f, "GET", "/realisations", { query: { shipment_id: shipment.id } })).body.items) {
    let current = record;
    const left = current.current_stage === "bank_advice" ? ["ebrc_filed", "ebrc_issued"] : ["bank_advice", "ebrc_filed", "ebrc_issued"];
    for (const stage of left) current = (await call<Realisation>(f, "POST", `/realisations/${current.id}/stages`, { body: { stage, reference: `${stage.toUpperCase()}-${sbRef}` }, ifMatch: etagOf(current.version) })).body;
    expect(current.status).toBe("complete");
  }
  const money = await getShipment();
  expect(money.tracks.money.state).toBe("realised");
  expect(money.tracks.regulatory.state).not.toBe("complete"); // the incentive claim is still open

  // 2. The incentive credit: claimed, then received with the amount credited.
  await page.goto("/payments/incentives");
  const row = () => page.getByRole("row", { name: new RegExp(sbRef) });
  await row().click();
  let claimDialog = page.getByRole("dialog").filter({ hasText: sbRef });
  await claimDialog.getByLabel("Status").click();
  await page.getByRole("option", { name: "Claimed" }).click();
  await typeNumber(claimDialog.getByRole("textbox", { name: /^Claimed/ }), "18400.00");
  await claimDialog.getByRole("button", { name: "Save claim" }).click();
  await expect(claimDialog).toBeHidden();

  await row().click();
  claimDialog = page.getByRole("dialog").filter({ hasText: sbRef });
  await claimDialog.getByLabel("Status").click();
  await page.getByRole("option", { name: "Received" }).click();
  await typeNumber(claimDialog.getByRole("textbox", { name: /^Received/ }), "18400.00");
  await claimDialog.getByRole("button", { name: "Save claim" }).click();
  await expect(claimDialog).toBeHidden();

  const credited = (await call<Incentive>(f, "GET", `/incentives/${claim.id}`)).body;
  expect(credited).toMatchObject({ status: "received", claimed_amount: "18400.0000", received_amount: "18400.0000" });

  // The shipment's tracks: money realised, regulatory complete, nothing left but closing it.
  const after = await getShipment();
  expect(after.tracks.money.state).toBe("realised");
  expect(after.tracks.regulatory.state).toBe("complete");
});

// ---------------------------------------------------------------- AC5 (after)

test("AC5 · the shipment closes once the proceeds and the incentive are recorded", async ({ page }) => {
  await signIn(page, { workspace: "meridian", person: "owner" });
  const dialog = await openShipmentStatus(page, shipment.ref);
  const closed = dialog.getByRole("radio", { name: /^Closed/ });
  await expect(closed).toBeEnabled();
  await closed.check();
  await dialog.getByRole("button", { name: "Close shipment" }).click();
  await expect(dialog).toBeHidden();

  const done = await getShipment();
  expect(done.status).toBe("closed");
  expect(done.tracks).toMatchObject({ ops: { state: "delivered" }, documents: { state: "released" }, money: { state: "realised" }, regulatory: { state: "complete" } });
  await expect(page.getByText(/Closed\. Everything here is read-only\./)).toBeVisible();
});
