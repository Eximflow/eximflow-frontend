import { test, type Page } from "@playwright/test";
import { etagFor } from "@/lib/api/core/etag";
import { aiOff, api, expect, expectToast, headerAction, signIn, uniq } from "./support";

/**
 * The selling flow written through the UI on the real backend (acceptance test steps 3-4, module by module):
 * enquiry, cost sheet and quotation, send (the sender's own approval), margin approval below the floor, revision with
 * a diff, conversion to a sales order with a buyer PO and the proforma, and the advance.
 *
 * Rules checked against the backend, not the mock:
 * - A person's send is the approval (`ApprovalService.record_person_send`, route `sent_by_person`); sales holds
 *   `approvals:decide`, so no pending item reaches /approvals for the owner. The owner's step is the margin approval.
 * - A margin below the workspace floor blocks `sent` (409) until an approver (not the requester) approves it
 *   (`POST /orders/quotations/{id}/margin-approval`, QUO-07).
 * AI is off for the whole file. The demo seed's margin floor is 10%.
 */

const WS = "meridian";
const PDF = Buffer.from(
  "%PDF-1.4\n1 0 obj<</Type/Catalog/Pages 2 0 R>>endobj\n2 0 obj<</Type/Pages/Kids[3 0 R]/Count 1>>endobj\n" +
    "3 0 obj<</Type/Page/Parent 2 0 R/MediaBox[0 0 200 200]>>endobj\ntrailer<</Root 1 0 R>>\n%%EOF\n",
);
const ADVANCE_TERMS = "30% advance, balance against copy of BL";

let restoreAi: () => Promise<void>;
test.beforeAll(async () => {
  restoreAi = await aiOff(WS);
});
test.afterAll(async () => {
  await restoreAi?.();
});

const sales = () => api(WS, "sales");
const owner = () => api(WS, "owner");

/** A date-only value `days` from now, in UTC (the backend's `today()` is UTC too). */
const inDays = (days: number) => new Date(Date.now() + days * 86_400_000).toISOString().slice(0, 10);

async function seeded() {
  const parties = await sales().get("/parties", { query: { q: "Al Noor" } });
  const party = ("items" in parties ? parties.items : []).find((p) => (p.display_name || p.legal_name).includes("Al Noor"));
  const products = await sales().get("/products", { query: { q: "TEX-CY-30" } });
  const product = ("items" in products ? products.items : []).find((p) => p.sku === "TEX-CY-30");
  if (!party || !product) throw new Error("The demo seed has no Al Noor Foodstuff or TEX-CY-30");
  return { party, product };
}

/** A draft quotation made through the API (1000 kg of yarn, FOB Nhava Sheva, USD), as sales. */
async function draftQuotation(opts: { price: string; cost: string; paymentTerms?: string }) {
  const { party, product } = await seeded();
  return sales().post("/orders/quotations", {
    body: {
      customer_id: party.id,
      currency: "USD",
      incoterm: "FOB",
      incoterm_place: "Nhava Sheva",
      trade_direction: "export",
      insurance_cover_pct: 110,
      valid_until: inDays(20),
      payment_terms: opts.paymentTerms ?? null,
      lines: [{ product_id: product.id, description: product.name, quantity: "1000", unit: "KGM", discount_pct: "0", unit_price: opts.price, unit_cost: opts.cost }],
    },
  });
}

async function sentQuotation(opts: { price: string; cost: string; paymentTerms?: string }) {
  const q = await draftQuotation(opts);
  return sales().post("/orders/quotations/{quotation_id}/transitions", { path: { quotation_id: q.id }, body: { to: "sent" }, ifMatch: etagFor(q.version) });
}

const quotationId = (page: Page) => /\/sales\/quotations\/([0-9a-f-]{36})/.exec(page.url())?.[1] ?? "";

test("ac1 sales logs an enquiry and builds a quotation from a cost sheet", async ({ page }) => {
  await signIn(page, { workspace: WS, person: "sales" });
  await page.goto("/sales/enquiries?new=1");
  const dialog = page.getByRole("dialog", { name: "New enquiry" });
  await expect(dialog).toBeVisible();
  await dialog.getByRole("combobox", { name: "Buyer" }).fill("Al Noor");
  await page.getByRole("option", { name: /Al Noor Foodstuff/ }).first().click();
  await dialog.getByRole("combobox", { name: "Line 1 product" }).fill("TEX-CY-30");
  await page.getByRole("option", { name: /TEX-CY-30/ }).first().click();
  await dialog.getByRole("textbox", { name: "Quantity" }).first().fill("1000");
  await dialog.getByRole("textbox", { name: "Named place" }).fill("Nhava Sheva");
  await dialog.getByRole("button", { name: "Create enquiry" }).click();
  await expect(page.locator("[data-screen=ENQ-03]")).toBeVisible();
  const enquiryId = /\/sales\/enquiries\/([0-9a-f-]{36})/.exec(page.url())?.[1] ?? "";
  expect(enquiryId).not.toBe("");

  // The enquiry became a draft quotation; its cost sheet prices it.
  await headerAction(page, "Draft quotation");
  await expect(page.locator("[data-screen=QUO-02]")).toBeVisible();
  const id = quotationId(page);
  expect(id).not.toBe("");
  await page.goto(`/sales/quotations/${id}?tab=costing`);
  await expect(page.getByTestId("cost-sheet")).toBeVisible();
  await page.getByRole("textbox", { name: /^Unit cost/ }).first().fill("2");
  await page.getByRole("textbox", { name: "Target margin" }).fill("20");
  await page.getByRole("button", { name: "Save and apply to quotation" }).click();
  await expectToast(page, /Prices applied to QT-/);

  const enquiry = await sales().get("/orders/requirements/{requirement_id}", { path: { requirement_id: enquiryId } });
  expect(enquiry.incoterm_place).toBe("Nhava Sheva");
  const quotation = await sales().get("/orders/quotations/{quotation_id}", { path: { quotation_id: id } });
  expect(quotation.requirement_id).toBe(enquiryId);
  expect(quotation.incoterm).toBe("FOB");
  expect(quotation.status).toBe("draft");
  expect(quotation.lines).toHaveLength(1);
  expect(Number(quotation.lines[0].unit_cost)).toBe(2);
  expect(Number(quotation.lines[0].unit_price)).toBeGreaterThan(2);
  expect(Number(quotation.margin_pct)).toBeCloseTo(20, 0);
});

test("ac2 sending records the sender's own approval and the quotation is sent", async ({ page }) => {
  const q = await draftQuotation({ price: "2.50", cost: "2.00" });
  await signIn(page, { workspace: WS, person: "sales" });
  await page.goto(`/sales/quotations/${q.id}`);
  await expect(page.locator("[data-screen=QUO-02]")).toBeVisible();
  await headerAction(page, "Approve & send");
  const send = page.getByRole("dialog", { name: new RegExp(`Send quotation ${q.ref}`) });
  await expect(send).toBeVisible();
  await send.getByRole("button", { name: "Approve & send" }).click();
  const confirm = page.getByRole("dialog", { name: "First message to this contact" });
  const queued = page.waitForResponse((r) => r.url().endsWith("/messages") && r.request().method() === "POST" && r.ok());
  await confirm.getByRole("button", { name: "Send anyway" }).click();
  await expectToast(page, new RegExp(`Sending ${q.ref} to`));
  await expect(page.getByText("Sent", { exact: true }).first()).toBeVisible();

  const sent = await sales().get("/orders/quotations/{quotation_id}", { path: { quotation_id: q.id } });
  expect(sent.status).toBe("sent");
  expect(sent.document?.status).toBe("issued");
  expect(sent.document?.doc_number).toBe(q.ref);
  const message = await (await queued).json();
  expect(message.attachments).toMatchObject([{ document_id: sent.document?.document_id }]);
  expect(message.contacts.length).toBeGreaterThan(0);
  // Nothing waits for the owner: the send is the approval, decided by the person who sent it.
  const me = await sales().get("/me");
  const approvals = await owner().get("/approvals", { query: { status: "all", limit: 200 } });
  const mine = approvals.items.filter((a) => a.subject_type === "quotation" && a.subject_id === q.id);
  expect(mine).toHaveLength(1);
  expect(mine[0].route).toBe("sent_by_person");
  expect(mine[0].status).toBe("approved");
  expect(mine[0].decided_by).toBe(me.user_id);
  expect(mine[0].outbox_item_id).toBeTruthy();
  expect(mine[0].outbox_item_id).toBe(message.outbox_item_id);
  const pending = await owner().get("/approvals", { query: { status: "pending", limit: 200 } });
  expect(pending.items.some((a) => a.subject_id === q.id)).toBe(false);
});

test("ac3 a line below the margin floor needs the owner's margin approval before it can be sent", async ({ page }) => {
  const q = await draftQuotation({ price: "2.05", cost: "2.00" });
  const refused = await sales().raw("POST", "/orders/quotations/{quotation_id}/transitions", { path: { quotation_id: q.id }, body: { to: "sent" }, ifMatch: etagFor(q.version) });
  expect(refused.status).toBe(409);
  expect((refused.body as { details?: { code?: string } }).details?.code).toBe("below_margin_floor");

  await signIn(page, { workspace: WS, person: "sales" });
  await page.goto(`/sales/quotations/${q.id}`);
  await expect(page.locator("[data-screen=QUO-02]")).toBeVisible();
  // The reason is shown as written: the margin, against the workspace floor.
  await expect(page.getByText(/The margin is below the 10(\.0+)?% floor\. Request approval before sending\./).first()).toBeVisible();
  await headerAction(page, "Request margin approval");
  const request = page.getByRole("dialog", { name: `Request margin approval for ${q.ref}` });
  await request.getByRole("textbox", { name: "Note to the approver" }).fill("Opening order, buyer is strategic.");
  await request.getByRole("button", { name: "Request margin approval" }).click();
  await expectToast(page, `Approval requested for ${q.ref}`);
  const requested = await sales().get("/orders/quotations/{quotation_id}", { path: { quotation_id: q.id } });
  expect(requested.margin_approval?.status).toBe("requested");
  expect(requested.margin_approval?.required).toBe(true);
  expect(requested.status).toBe("draft");

  // The owner decides it in the quotation's margin approval.
  await signIn(page, { workspace: WS, person: "owner" });
  await page.goto(`/sales/quotations/${q.id}`);
  await expect(page.locator("[data-screen=QUO-02]")).toBeVisible();
  await headerAction(page, "Approve margin");
  const decide = page.getByRole("dialog", { name: `Margin approval for ${q.ref}` });
  await expect(decide.getByText("Requester's note: Opening order, buyer is strategic.")).toBeVisible();
  await decide.getByRole("button", { name: "Approve margin" }).click();
  await expectToast(page, `Margin approved on ${q.ref}`);
  const approved = await owner().get("/orders/quotations/{quotation_id}", { path: { quotation_id: q.id } });
  expect(approved.margin_approval?.status).toBe("approved");

  // Approved: it can now be sent and accepted.
  const fresh = await sales().get("/orders/quotations/{quotation_id}", { path: { quotation_id: q.id } });
  const sentQ = await sales().post("/orders/quotations/{quotation_id}/transitions", { path: { quotation_id: q.id }, body: { to: "sent" }, ifMatch: etagFor(fresh.version) });
  expect(sentQ.status).toBe("sent");
  const accepted = await sales().raw("POST", "/orders/quotations/{quotation_id}/accept", { path: { quotation_id: q.id }, body: { payment_method: "open_account" }, ifMatch: etagFor(sentQ.version) });
  expect(accepted.ok).toBe(true);
});

test("ac4 revising makes revision 2 and the versions panel shows the diff", async ({ page }) => {
  const q = await sentQuotation({ price: "2.50", cost: "2.00" });
  await signIn(page, { workspace: WS, person: "sales" });
  await page.goto(`/sales/quotations/${q.id}`);
  await expect(page.locator("[data-screen=QUO-02]")).toBeVisible();
  await headerAction(page, "Revise quotation");
  const revise = page.getByRole("dialog", { name: new RegExp(`Revise ${q.ref} .* revision 2`) });
  await revise.getByRole("textbox", { name: "Reason" }).fill("Buyer asked for a firmer price.");
  await revise.getByRole("button", { name: "Create revision 2" }).click();
  await expectToast(page, `${q.ref} revision 2 created`);
  // The old URL matches the pattern too, so wait until the page is on the new revision.
  await page.waitForURL((u) => /\/sales\/quotations\/[0-9a-f-]{36}$/.test(u.pathname) && !u.pathname.includes(q.id));
  const v2Id = quotationId(page);
  expect(v2Id).not.toBe(q.id);

  const versions = await sales().get("/orders/quotations/{quotation_id}/versions", { path: { quotation_id: q.id } });
  expect(versions.versions.map((v) => v.revision).sort()).toEqual([1, 2]);
  const v2 = await sales().get("/orders/quotations/{quotation_id}", { path: { quotation_id: v2Id } });
  expect(v2.revision).toBe(2);
  expect(v2.status).toBe("draft");
  // Revision 2 gets a new price (arranged), so there is something to show.
  await sales().patch("/orders/quotations/{quotation_id}", {
    path: { quotation_id: v2Id },
    ifMatch: etagFor(v2.version),
    body: { lines: v2.lines.map((l) => ({ product_id: l.product_id, description: l.description, quantity: l.quantity, unit: l.unit, discount_pct: l.discount_pct, unit_price: "2.60", unit_cost: l.unit_cost })) },
  });

  await page.goto(`/sales/quotations/${v2Id}`);
  await expect(page.locator("[data-screen=QUO-02]")).toBeVisible();
  await page.getByRole("tab", { name: /Versions/ }).click();
  await expect(page.getByText("Revision 1").first()).toBeVisible();
  await page.getByRole("button", { name: "Compare versions" }).click();
  const drawer = page.getByRole("dialog", { name: new RegExp(`Compare revisions of ${q.ref}`) });
  await expect(drawer).toBeVisible();
  const priceChange = drawer.getByText(/^Unit price:/);
  await expect(priceChange).toHaveCount(1);
  await expect(priceChange).toContainText(/2\.50*\b.*→.*2\.60*\b/);
});

test("ac5 converting with a buyer PO creates the order and the proforma downloads", async ({ page }) => {
  const q = await sentQuotation({ price: "2.50", cost: "2.00", paymentTerms: ADVANCE_TERMS });
  const po = uniq("PO");
  await signIn(page, { workspace: WS, person: "sales" });
  await page.goto(`/sales/quotations/${q.id}`);
  await expect(page.locator("[data-screen=QUO-02]")).toBeVisible();
  await headerAction(page, "Convert to sales order");
  const dialog = page.getByRole("dialog", { name: new RegExp(`Convert ${q.ref}`) });
  await dialog.getByRole("textbox", { name: "Buyer PO" }).fill(po);
  await dialog.locator("input[type=file]").setInputFiles({ name: "buyer-po.pdf", mimeType: "application/pdf", buffer: PDF });
  await expect(dialog.getByText("buyer-po.pdf")).toBeVisible();
  await dialog.getByRole("checkbox", { name: /Issue the proforma invoice now/ }).check();
  await dialog.getByRole("button", { name: "Create order and issue proforma" }).click();
  // The toast first: it fades while the order page settles.
  await expectToast(page, /Sales order SO\/.* created with proforma PI\//);
  await expect(page.locator("[data-screen=SO-02]")).toBeVisible();
  await expect(page.getByText("PI issued").first()).toBeVisible();
  // The PO file was kept with the new order.
  await page.getByRole("tab", { name: /Files/ }).first().click();
  await expect(page.getByText("buyer-po.pdf").first()).toBeVisible();

  const accepted = await sales().get("/orders/quotations/{quotation_id}", { path: { quotation_id: q.id } });
  expect(accepted.status).toBe("accepted");
  const order = await sales().get("/orders/sales-orders/{sales_order_id}", { path: { sales_order_id: accepted.sales_order_id ?? "" } });
  expect(order.customer_po_number).toBe(po);
  expect(order.pi_number).toBeTruthy();
  const proforma = order.proforma_document;
  expect(proforma?.document_id).toBeTruthy();
  const download = await sales().raw("GET", "/documents/{document_id}/download", { path: { document_id: proforma?.document_id } });
  expect(download.status).toBe(200);
  await page.goto(`/sales/orders/${order.id}/proforma/preview`);
  const saved = page.waitForEvent("download");
  await page.getByRole("button", { name: "Download PDF" }).click();
  const file = test.info().outputPath("proforma.pdf");
  await (await saved).saveAs(file);
  const { readFile } = await import("node:fs/promises");
  expect((await readFile(file)).subarray(0, 5).toString()).toBe("%PDF-");
});

test("ac6 a 30% advance shows on the order and through the API", async ({ page }) => {
  const q = await sentQuotation({ price: "2.50", cost: "2.00", paymentTerms: ADVANCE_TERMS });
  await signIn(page, { workspace: WS, person: "sales" });
  await page.goto(`/sales/quotations/${q.id}`);
  await expect(page.locator("[data-screen=QUO-02]")).toBeVisible();
  await headerAction(page, "Convert to sales order");
  const dialog = page.getByRole("dialog", { name: new RegExp(`Convert ${q.ref}`) });
  // The quotation's terms prefill 30%; type it so the test states what it records.
  await dialog.getByRole("textbox", { name: "Advance" }).fill("30");
  await dialog.getByRole("button", { name: "Create sales order" }).click();
  await expect(page.locator("[data-screen=SO-02]")).toBeVisible();
  await expect(page.getByText("Advance + balance").first()).toBeVisible();

  const accepted = await sales().get("/orders/quotations/{quotation_id}", { path: { quotation_id: q.id } });
  const order = await sales().get("/orders/sales-orders/{sales_order_id}", { path: { sales_order_id: accepted.sales_order_id ?? "" } });
  expect(Number(order.advance_pct)).toBe(30);
  // 1000 kg at 2.50 is 2500.00; 30% of it is 750.00 (the backend's decimal strings, any number of zero decimals; no float math).
  expect(order.total_amount).toMatch(/^2500(\.0+)?$/);
  expect(order.advance_amount).toMatch(/^750(\.0+)?$/);
});

test("ac2 (API) the backend records a send as an approval decided by the sender, with nothing left pending", async () => {
  const q = await sentQuotation({ price: "2.50", cost: "2.00" });
  const { party } = await seeded();
  const contacts = (await sales().get("/parties/{party_id}/contacts", { path: { party_id: party.id } })) as unknown as { id: string; email: string | null }[];
  const contact = contacts.find((c) => c.email) ?? contacts[0];
  const message = await sales().post("/messages", {
    body: { subject_type: "quotation", subject_id: q.id, channel: "email", party_id: party.id, contact_ids: [contact.id], subject: `Quotation ${q.ref}`, body: "Please find our quotation attached.", confirm_first_contact: true },
  });
  expect(message.outbox_item_id).toBeTruthy();
  const me = await sales().get("/me");
  const approvals = await owner().get("/approvals", { query: { status: "all", limit: 200 } });
  const mine = approvals.items.filter((a) => a.subject_type === "quotation" && a.subject_id === q.id);
  expect(mine).toHaveLength(1);
  expect(mine[0].route).toBe("sent_by_person");
  expect(mine[0].status).toBe("approved");
  expect(mine[0].decided_by).toBe(me.user_id);
  expect(mine[0].outbox_item_id).toBe(message.outbox_item_id);
  const pending = await owner().get("/approvals", { query: { status: "pending", limit: 200 } });
  expect(pending.items.some((a) => a.subject_id === q.id)).toBe(false);
  expect((await sales().get("/orders/quotations/{quotation_id}", { path: { quotation_id: q.id } })).status).toBe("sent");
});

test("ac6 confirming an order for the over-limit customer shows the credit-hold message", async ({ page }) => {
  const { party, product } = await seeded();
  const draft = await sales().post("/orders/sales-orders", {
    body: {
      customer_id: party.id, currency: "USD", incoterm: "FOB", incoterm_place: "Nhava Sheva",
      payment_method: "advance", trade_direction: "export", trade_flow: "direct", insurance_cover_pct: "110",
      customer_po_number: uniq("PO"),
      lines: [{ product_id: product.id, description: "Combed cotton yarn", quantity: "5000", unit: "KGM", unit_price: "2.45", discount_pct: "0", packing: "25 kg bales" }],
    },
  });
  await signIn(page, { workspace: WS, person: "sales" });
  await page.goto(`/sales/orders/${draft.id}`);
  await headerAction(page, "Issue proforma");
  await expect(page.getByRole("button", { name: "Confirm order", exact: true }).first()).toBeVisible();
  await headerAction(page, "Confirm order");
  const dialog = page.getByRole("dialog", { name: `Confirm ${draft.ref}` });
  const response = page.waitForResponse((r) => r.url().endsWith(`/${draft.id}/transitions`) && r.request().method() === "POST");
  await dialog.getByRole("button", { name: "Confirm order" }).click();
  const result = await response;
  expect(result.status()).toBe(202);
  expect(await result.json()).toMatchObject({ status: "pi_issued", credit_hold: { status: "pending" } });
  await expect(dialog.getByText("Held for credit approval")).toBeVisible();
  const saved = await sales().get("/orders/sales-orders/{sales_order_id}", { path: { sales_order_id: draft.id } });
  expect(saved.status).toBe("pi_issued");
});
