import { test, type Locator, type Page } from "@playwright/test";
import { aiOff, api, dismissToasts, expect, expectToast, headerAction, signIn, uniq } from "./support";

/**
 * Write path of the shipment, through the UI on the real backend (acceptance step 6, SHP-01..SHP-20): a shipment from a
 * confirmed sales order, its booking with cut-offs, two containers, a packing list, a VGM per container, and milestones
 * that move the ops track. AI is off. Each step is asserted through the API (`GET /shipments/{id}` and the sub-resources).
 *
 * The order is arranged with the API (a fresh confirmed one, so no seeded order is consumed). Everything after it is the
 * UI as ops, one step per test, in order: the tests share the shipment the first one creates.
 *
 * Backend rules these tests rely on (app/services/shipments/tracks.py): ops moves to `booked` with a confirmed booking
 * and a cargo line, to `gated_in` on a GATE_IN or LOADED actual, and to `sailed` on a SAILED actual only once an export's
 * regulatory track is `cleared`.
 */

test.describe.configure({ mode: "serial" });

const ops = () => api("meridian", "ops");
const owner = () => api("meridian", "owner");

interface Arranged {
  order: { id: string; ref: string };
  lines: string[];
}
let arranged: Arranged;
let ship: { id: string; ref: string };
let restoreAi: () => Promise<void>;

/** ISO 6346 check digit of the first ten characters (owner code + category + serial). */
function checkDigit(first10: string): number {
  const letter: Record<string, number> = {};
  let n = 9;
  for (const c of "ABCDEFGHIJKLMNOPQRSTUVWXYZ") {
    n += 1;
    if (n % 11 === 0) n += 1;
    letter[c] = n;
  }
  const sum = [...first10].reduce((s, ch, i) => s + (/[A-Z]/.test(ch) ? letter[ch] : Number(ch)) * 2 ** i, 0);
  return sum % 11;
}

/** A valid container number that no earlier run used: `<owner>U` + six digits from the clock + the check digit. */
function containerNumber(owner3: string, offset: number): string {
  // Remainder 10 produces the ISO warning, not the clean success state under test.
  const start = Date.now() + offset;
  for (let i = 0; i < 10; i++) {
    const serial = String((start + i) % 1_000_000).padStart(6, "0");
    const first10 = `${owner3}U${serial}`;
    const digit = checkDigit(first10);
    if (digit !== 10) return `${first10}${digit}`;
  }
  throw new Error("Could not generate a clean container serial");
}

/** NumberInput shows grouped digits until focused: select what's there, then type. */
async function typeNumber(input: Locator, value: string) {
  await input.click();
  await input.press("ControlOrMeta+a");
  await input.pressSequentially(value);
  await input.press("Tab");
}

/** A date field typed the way a person does ("+3" is three days on), then Tab to commit it. */
async function typeDate(field: Locator, text: string) {
  await field.fill(text);
  await field.press("Tab");
}

async function asOps(page: Page, path: string) {
  await signIn(page, { workspace: "meridian", person: "ops" });
  await page.goto(path);
}

const detail = () => ops().get("/shipments/{shipment_id}", { path: { shipment_id: ship.id } });

test.beforeAll(async () => {
  restoreAi = await aiOff("meridian");
  const confirmed = await arrangeOrder("Savannah Auto Parts");
  if (confirmed.status !== 200 || confirmed.body.status !== "confirmed") throw new Error(`The arranged order did not confirm: ${confirmed.status} ${JSON.stringify(confirmed.body)}`);
  arranged = { order: { id: confirmed.body.id, ref: confirmed.body.ref }, lines: ["Combed cotton yarn Ne 30/1", "Cumin seeds Singapore quality 99%"] };
});

async function arrangeOrder(buyer: string) {
  const customers = await owner().get("/parties", { query: { q: buyer } });
  const customer = ("items" in customers ? customers.items : []).find((p) => (p.display_name || p.legal_name) === buyer);
  if (!customer) throw new Error(`Missing seeded buyer: ${buyer}`);
  const product = async (q: string) => {
    const found = await owner().get("/products", { query: { q } });
    const row = ("items" in found ? found.items : []).find((p) => p.sku === q);
    if (!row) throw new Error(`The demo seed has no product ${q}`);
    return row.id;
  };
  const yarn = await product("TEX-CY-30");
  const cumin = await product("SPC-CUM-SQ");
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
      lines: [
        { product_id: yarn, description: "Combed cotton yarn Ne 30/1", quantity: "2000", unit: "KGM", unit_price: "2.45", discount_pct: "0", packing: "25 kg bales" },
        { product_id: cumin, description: "Cumin seeds Singapore quality 99%", quantity: "1000", unit: "KGM", unit_price: "3.2", discount_pct: "0", packing: "25 kg PP bags" },
      ],
    },
  });
  return owner().raw<{ id: string; ref: string; status: string; credit_hold?: { status: string } }>("POST", `/orders/sales-orders/${created.id}/transitions`, { body: { to: "confirmed" } });
}

test.afterAll(async () => {
  await restoreAi?.();
});

test("AC1 · ops creates a shipment from the confirmed order; it opens with its reference and the order's lines", async ({ page }) => {
  await asOps(page, `/sales/orders/${arranged.order.id}`);
  await expect(page.locator("[data-screen=SO-02]")).toBeVisible();
  await headerAction(page, "Create shipment");
  const dialog = page.getByRole("dialog", { name: `Create a shipment from ${arranged.order.ref}` });
  await expect(dialog).toBeVisible();
  // Every line defaults to what is still unallocated, so the one call copies them all.
  for (const description of arranged.lines) await expect(dialog.getByText(description)).toBeVisible();
  await dialog.getByRole("button", { name: "Create shipment" }).click();
  await expect(page.getByText(/Shipment EXP-\d+ created/).first()).toBeVisible();
  await page.getByRole("button", { name: "Open", exact: true }).last().click();
  const heading = page.getByRole("heading", { level: 1, name: /^EXP-\d+$/ });
  await expect(heading).toBeVisible();
  const ref = (await heading.textContent())!.trim();

  const hit = await ops().get("/lookup", { query: { ref } });
  const match = hit.matches.find((m) => m.subject_type === "shipment");
  expect(match, `lookup of ${ref}`).toBeTruthy();
  ship = { id: match!.subject_id, ref };

  const d = await detail();
  expect(d.sales_order_id).toBe(arranged.order.id);
  expect(d.lines.map((l) => l.description).sort()).toEqual([...arranged.lines].sort());
  expect(d.tracks.ops.state).toBe("planning");

  await page.goto(`/shipments/${ref}/cargo`);
  for (const description of arranged.lines) await expect(page.getByText(description).first()).toBeVisible();
});

test("AC2 · the booking saves with carrier, vessel and cut-offs; the deadlines appear on the shipment", async ({ page }) => {
  const bookingNumber = `HLCU${Date.now().toString().slice(-7)}`;
  await asOps(page, `/shipments/${ship.ref}/booking`);
  await expect(page.getByText("No booking yet").first()).toBeVisible();
  await page.getByRole("button", { name: "Record booking" }).first().click();
  const drawer = page.getByRole("dialog", { name: "Record booking" });
  await expect(drawer).toBeVisible();

  await drawer.getByRole("textbox", { name: /^Vessel/ }).fill("Hapag Express");
  await drawer.getByRole("textbox", { name: /^Voyage/ }).fill("249W");
  // Carrier or forwarder is required: saving without says so.
  await drawer.getByRole("button", { name: "Record booking" }).click();
  await expect(drawer.getByText("Choose the carrier or the forwarder.")).toBeVisible();
  await drawer.getByRole("combobox", { name: "Carrier" }).fill("Hapag");
  await page.getByRole("option", { name: /Hapag-Lloyd/ }).first().click();
  await drawer.getByRole("combobox", { name: "Forwarder" }).fill("BlueWave");
  await page.getByRole("option", { name: /BlueWave/ }).first().click();
  await drawer.getByRole("textbox", { name: /^Booking number/ }).fill(bookingNumber);
  await drawer.getByRole("radio", { name: /^Confirmed/ }).check();
  await drawer.locator("summary").filter({ hasText: "Cut-offs" }).click();
  await typeDate(drawer.getByRole("textbox", { name: /^SI cut-off/ }), "+3");
  await typeDate(drawer.getByRole("textbox", { name: /^VGM cut-off/ }), "+3");
  await typeDate(drawer.getByRole("textbox", { name: /^CY cut-off/ }), "+4");
  await typeDate(drawer.getByRole("textbox", { name: /^Documents cut-off/ }), "+4");
  await drawer.getByRole("button", { name: "Record booking" }).click();
  await expectToast(page, "Booking recorded");

  await expect(page.getByTestId("vessel-voyage")).toHaveText("Hapag Express · 249W");
  const cutoffs = page.getByTestId("cutoffs");
  for (const k of ["si", "vgm", "cy", "doc"]) await expect(cutoffs.getByTestId(`cutoff-${k}`)).toBeVisible();
  for (const k of ["si", "vgm", "cy", "doc"]) await expect(cutoffs.getByTestId(`cutoff-${k}`)).not.toContainText("Not set");

  const d = await detail();
  const booking = d.current_booking;
  expect(booking?.status).toBe("confirmed");
  expect(booking?.booking_number).toBe(bookingNumber);
  expect(booking?.vessel_name).toBe("Hapag Express");
  expect(booking?.voyage_no).toBe("249W");
  expect(booking?.carrier_id).toBeTruthy();
  expect(booking?.forwarder_id).toBeTruthy();
  for (const k of ["si_cutoff", "vgm_cutoff", "cy_cutoff", "doc_cutoff"] as const) expect(booking?.[k], k).toBeTruthy();
  // The deadlines are on the shipment record too, and a confirmed booking with cargo books the ops track.
  expect(d.cutoffs.map((c) => c.kind).sort()).toEqual(expect.arrayContaining(["cy", "doc", "si", "vgm"]));
  expect(d.tracks.ops.state).toBe("booked");
});

test("AC3 · two containers and a packing list with packages per container; the totals match the API", async ({ page }) => {
  const numbers = [containerNumber("CSQ", 0), containerNumber("TGH", 7)];
  await asOps(page, `/shipments/${ship.ref}/containers`);
  await expect(page.getByText("No containers yet").first()).toBeVisible();
  for (const number of numbers) {
    await dismissToasts(page);
    await page.getByRole("button", { name: "Add container" }).first().click();
    const add = page.getByRole("dialog", { name: "Add container" });
    await add.getByRole("textbox", { name: /Container number/ }).fill(number);
    await expect(add.getByText("Check digit is right.")).toBeVisible();
    await add.getByRole("combobox", { name: "Size/type" }).fill("20GP");
    await page.getByRole("option", { name: /20GP/ }).first().click();
    await add.getByRole("button", { name: "Add container" }).click();
    await expect(add).toBeHidden();
  }
  await expect(page.getByTestId("container-card")).toHaveCount(2);
  const boxes = await ops().get("/shipments/{shipment_id}/containers", { path: { shipment_id: ship.id } });
  expect(boxes.map((c) => c.container_number).sort()).toEqual([...numbers].sort());

  // The packing list: ten packages of the first line in each container, pasted into the grid as a spreadsheet would.
  const lines = (await detail()).lines.sort((a, b) => a.line_no - b.line_no);
  const byNumber = Object.fromEntries(boxes.map((c) => [c.container_number, c.id]));
  const row = (container: string, from: number, to: number) => [lines[0].id, container, from, to, "", "BG", "", "", "", "", "", "25", "25.5", "KGM"].join("\t");
  await page.goto(`/shipments/${ship.ref}/packing-list`);
  const grid = page.getByRole("grid", { name: "Package ranges" });
  await expect(grid).toBeVisible();
  await grid.focus();
  await grid.evaluate((el, text) => {
    const data = new DataTransfer();
    data.setData("text/plain", text);
    el.dispatchEvent(new ClipboardEvent("paste", { clipboardData: data, bubbles: true, cancelable: true }));
  }, [row(byNumber[numbers[0]], 1, 10), row(byNumber[numbers[1]], 11, 20)].join("\n"));
  await page.getByRole("button", { name: "Save", exact: true }).click();
  await expect(page.getByText(/Saved/).first()).toBeVisible();

  // The grid's own totals line, then the API.
  await expect(page.locator("main")).toContainText(/Packages\s*20/);
  await expect(page.locator("main")).toContainText(/500(\.0+)?\s*kg/);
  await expect(page.locator("main")).toContainText(/510(\.0+)?\s*kg/);
  const pl = await ops().get("/shipments/{shipment_id}/packing-list", { path: { shipment_id: ship.id } });
  expect(pl.exists).toBe(true);
  expect(pl.packages).toHaveLength(2);
  expect(pl.packages.map((p) => p.container_id).sort()).toEqual(Object.values(byNumber).sort());
  for (const p of pl.packages) expect(p.package_to - p.package_from + 1, `packages of ${p.container_id}`).toBe(10);
  expect(pl.computed.packages).toBe(20);
  expect(Number(pl.computed.net_weight_kg)).toBe(500);
  expect(Number(pl.computed.gross_weight_kg)).toBe(510);
});

test("AC4 · a VGM is declared per container with its method and weight, and shows on the container", async ({ page }) => {
  await asOps(page, `/shipments/${ship.ref}/containers`);
  await expect(page.getByTestId("container-card")).toHaveCount(2);
  const cargo = ["12000", "11000"];
  for (const [i, mass] of cargo.entries()) {
    await dismissToasts(page);
    // A declared container's button reads "Declare again", so the first still-missing one is always the first "Declare VGM".
    await page.getByRole("button", { name: "Declare VGM", exact: true }).first().click();
    const vgm = page.getByRole("dialog", { name: /VGM for/ });
    await expect(vgm).toBeVisible();
    await vgm.getByRole("tab", { name: /^Method 2/ }).click();
    await expect(vgm.getByRole("tab", { name: /^Method 2/ })).toHaveAttribute("aria-selected", "true");
    await typeNumber(vgm.getByRole("textbox", { name: /^Cargo/ }), mass);
    await typeNumber(vgm.getByRole("textbox", { name: /^Container tare/ }), "2200");
    await vgm.getByRole("textbox", { name: /^Signed by/ }).fill("Priya Kulkarni");
    await expect(vgm.getByTestId("vgm-result")).toContainText(i === 0 ? "14,200" : "13,200");
    await vgm.getByRole("button", { name: /^Declare/ }).last().click();
    // Declaring is not sending: the VGM document waits for a person in Approvals.
    await expectToast(page, "VGM declared");
    await expect(vgm).toBeHidden();
  }
  const weights = [/14,200/, /13,200/];
  for (const [i, w] of weights.entries()) {
    const card = page.getByTestId("container-card").nth(i);
    await expect(card).toContainText("VGM declared, not sent");
    await expect(card).toContainText(w);
  }

  const boxes = await ops().get("/shipments/{shipment_id}/containers", { path: { shipment_id: ship.id } });
  const masses = boxes.map((c) => {
    expect(c.vgm_declaration, c.container_number ?? "").toBeTruthy();
    expect(c.vgm_declaration?.method).toBe("method_2");
    expect(c.vgm_declaration?.signatory_name).toBe("Priya Kulkarni");
    expect(c.vgm_declaration?.submitted_at).toBeNull();
    return Number(c.vgm_declaration?.verified_gross_mass);
  });
  expect(masses.sort()).toEqual([13200, 14200]);
});

test("AC5 · the shipping instructions are drafted as a document from the Documents screen", async ({ page }) => {
  await asOps(page, `/documents?generate=1&type=SI&shipment=${ship.ref}`);
  const dialog = page.getByRole("dialog", { name: "Generate document" });
  await expect(dialog).toBeVisible();
  await dialog.getByRole("button", { name: /^Draft / }).click();
  await expect(page).toHaveURL(/\/documents\/[0-9a-f-]+\/edit/);
  // The draft exists on the backend for this shipment; drafting never sends it.
  const generated = await ops().get("/generated-documents", { query: { shipment_id: ship.id, type: "SI" } });
  const rows = "items" in generated ? generated.items : generated;
  expect(rows.length).toBeGreaterThan(0);
  expect(rows[0].shipment_id).toBe(ship.id);
  expect(rows[0].document_type_code).toBe("SI");
});

test("AC5 · the SI is sent to the forwarder (the person's send is the approval)", async ({ page }) => {
  await asOps(page, `/shipments/${ship.ref}/si`);
  await expect(page.getByTestId("si-readiness")).toBeVisible();
  const form = page.getByRole("combobox", { name: /BL form/ });
  await form.click();
  await page.getByRole("option", { name: "Straight", exact: true }).click();
  await page.getByRole("button", { name: "Draft again", exact: true }).last().click();
  await expect(page.getByText("The SI document matches these instructions and is ready to send.")).toBeVisible();
  await expect(page.getByText("Ready to send?").first()).toBeVisible();
  await page.getByRole("button", { name: "Send to forwarder" }).last().click();
  const drawer = page.getByRole("dialog", { name: "Send shipping instructions" });
  await expect(drawer.getByRole("checkbox", { checked: true })).toHaveCount(2);
  await expect(drawer.getByRole("checkbox", { checked: true, name: /@bluewave-synth\.example$/ })).toHaveCount(2);
  const sends: number[] = [];
  page.on("response", (r) => {
    if (r.url().includes("send-shipping-instructions") && r.request().method() === "POST") sends.push(r.status());
  });
  await drawer.getByRole("button", { name: "Approve & send" }).click();
  await expect.poll(() => sends.length).toBeGreaterThan(0);
  if (sends[0] !== 201) await drawer.getByRole("button", { name: "Confirm and send" }).click();
  await expect.poll(() => sends.at(-1)).toBe(201);
  await expect(page.getByText(/Sending in \d+ s/).first()).toBeVisible();
  expect(sends.filter((status) => status === 201)).toHaveLength(1);
});

test("DG declaration · a dangerous-goods shipment finalises its declaration", async ({ page }) => {
  // Isolate the declaration from the yarn and cumin shipment and never edit a shared seed product.
  const client = owner();
  const product = await client.post("/products", {
    body: { sku: "QA-" + Date.now(), name: uniq("Ethyl acetate"), category: "chemicals", is_dg: true, unit: "LTR", origin_country: "IN" },
  });
  const goods = await client.raw("PUT", `/products/${product.id}/dangerous-goods`, {
    body: { un_number: "1173", proper_shipping_name: "ETHYL ACETATE", imdg_class: "3", packing_group: "II", flash_point_c: "-4" },
  });
  expect(goods.status).toBe(200);
  const buyer = await client.post("/parties", { body: { country: "US", roles: ["customer"], legal_name: uniq("DG Buyer") } });
  const order = await client.post("/orders/sales-orders", {
    body: {
      insurance_cover_pct: "110", trade_direction: "export", trade_flow: "direct",
      customer_id: buyer.id, currency: "USD", incoterm: "FOB", incoterm_place: "Mundra", payment_method: "advance",
      customer_po_number: uniq("PO"), lines: [{ product_id: product.id, description: product.name, unit: "LTR", quantity: "100", packing: "drums", unit_price: "10", discount_pct: "0" }],
    },
  });
  await client.post("/orders/sales-orders/{sales_order_id}/transitions", { path: { sales_order_id: order.id }, body: { to: "confirmed" } });
  const created = await client.raw<{ id: string; ref: string }>("POST", `/orders/sales-orders/${order.id}/shipments`, {
    body: { pol: "INMUN", pod: "USSAV", origin_country: "IN" },
  });
  expect(created.ok).toBe(true);
  const { id, ref } = created.body;
  const [line] = await client.get("/shipments/{shipment_id}/lines", { path: { shipment_id: id } });
  const container = await client.raw<{ id: string }>("POST", `/shipments/${id}/containers`, {
    body: { container_number: containerNumber("TGH", 5), is_reefer: false, size_type: "20GP" },
  });
  expect(container.ok).toBe(true);
  const content = await client.raw("POST", `/shipments/${id}/containers/${container.body.id}/contents`, {
    body: { shipment_line_id: line.id, packages_count: 1, weight_unit: "KGM" },
  });
  expect(content.status).toBe(201);
  await asOps(page, `/shipments/${ref}/dg-declaration`);
  await expect(page.getByTestId("dg-line").first()).toContainText("1173");
  const finalise = page.getByRole("button", { name: "Finalize & draft DGD" }).last();
  await expect(finalise).toBeDisabled();
  await page.getByLabel(/^Net quantity/).fill("100");
  await page.getByRole("combobox", { name: /^Unit/ }).click();
  await page.getByRole("option", { name: "LTR" }).click();
  for (const [label, value] of [["Emergency contact", "QA Test"], ["24-hour phone", "+12025550183"], ["Place of signing", "Mumbai"], ["Signed by", "QA Tester"]]) {
    await page.getByRole("textbox", { name: new RegExp("^" + label) }).fill(value);
  }
  await expect(finalise).toBeEnabled();
  await finalise.click();
  await expect(page.getByText(/^DGD .* drafted$/)).toBeVisible();
  await page.reload();
  await expect(page.getByRole("textbox", { name: /^Signed by/ })).toHaveValue("QA Tester");
});

test("AC6 · recording gate-in, loaded and departed moves the ops track; the API shows the track states", async ({ page }) => {
  await asOps(page, `/shipments/${ship.ref}/tracking`);
  const lanes = page.getByRole("group", { name: "Status tracks" }).first();
  await expect(lanes).toBeVisible();

  const record = async (option: RegExp, savedAs: string) => {
    await dismissToasts(page);
    await page.getByRole("button", { name: "Add milestone" }).first().click();
    const dialog = page.getByRole("dialog", { name: "Add milestone" });
    await expect(dialog).toBeVisible();
    await dialog.getByRole("combobox", { name: /^Milestone/ }).click();
    await page.getByRole("option", { name: option }).click();
    // Yesterday, so the actual is never ahead of the clock in the zone it is entered in.
    await typeDate(dialog.getByRole("textbox", { name: /^Actual/ }), "yesterday");
    await dialog.getByRole("button", { name: "Record milestone" }).click();
    await expectToast(page, `${savedAs} saved`);
    await expect(dialog).toBeHidden();
  };

  await record(/^Gated in at port/, "Gated in at port");
  let d = await detail();
  expect(d.milestones.find((m) => m.code === "GATE_IN")?.actual_at).toBeTruthy();
  expect(d.tracks.ops.state).toBe("gated_in");
  await expect(lanes).toContainText(d.tracks.ops.label);

  await record(/^Loaded on vessel/, "Loaded on vessel");
  d = await detail();
  expect(d.milestones.find((m) => m.code === "LOADED")?.actual_at).toBeTruthy();
  expect(d.tracks.ops.state).toBe("gated_in");

  // Departure is recorded, but an export only shows as sailed once customs has cleared it (the regulatory track):
  // the track holds at gated_in and says what it is waiting for.
  await record(/^Sailed/, "Sailed");
  d = await detail();
  expect(d.milestones.find((m) => m.code === "SAILED")?.actual_at).toBeTruthy();
  expect(d.tracks.regulatory.state).not.toBe("cleared");
  expect(d.tracks.ops.state).toBe("gated_in");
  await expect(lanes).toContainText(d.tracks.ops.label);
  const changes = await ops().get("/shipments/{shipment_id}/track-changes", { path: { shipment_id: ship.id }, query: { track: ["ops"] } });
  expect(changes.items.map((c) => c.to_state)).toEqual(expect.arrayContaining(["booked", "gated_in"]));
});

test("the over-limit Al Noor order stays in draft pending credit approval", async () => {
  const held = await arrangeOrder("Al Noor Foodstuff");
  expect(held.status).toBe(202);
  expect(held.body).toMatchObject({ status: "draft", credit_hold: { status: "pending" } });
});
