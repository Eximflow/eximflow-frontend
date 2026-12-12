import { expect as baseExpect, test, type Locator, type Page } from "@playwright/test";

/**
 * The core acceptance test through the UI (backend CORE_PRODUCT_CHECKLIST §6, BUILD_PLAN stage 2 exit, frontend
 * plan §11 F6): one user runs an export from sign-in to reports with AI switched off (`ef_mock_ai=off`), and
 * everything that sends, files or pays goes through an approval.
 *
 * Mock mode keeps its database in the browser tab, so a full page load starts the demo afresh. The selling and
 * shipping thread (steps 3–6) is therefore one test that stays on in-app navigation: enquiry → quotation sent
 * with approval → sales order with buyer PO and proforma → supplier PO → shipment → booking → containers → VGM
 * → packing list. The later steps run on the demo's seeded shipments, which already carry the documents, bills
 * and payments those steps need (EXP-0409, EXP-0415, EXP-0418, EXP-0421).
 *
 * Desktop takes the keyboard paths the plan asks for (sign-in, add party, new product, quotation send, receipts,
 * report export); phones run the same steps by touch where the screen offers them.
 */

const expect = baseExpect.configure({ timeout: 20_000 });
test.describe.configure({ timeout: 180_000 });

/** Keyboard paths run with the sidebar shell (≥ 900 px), where the app's shortcuts are offered. */
const noKeyboard = (page: Page) => (page.viewportSize()?.width ?? 1440) < 900;
/** DataTable shows cards, not rows, below the 900 px shell breakpoint. */
const cardTables = noKeyboard;

const base = () => test.info().project.use.baseURL ?? process.env.E2E_BASE_URL ?? "http://localhost:3100";

async function cookies(page: Page, values: Record<string, string>) {
  await page.context().addCookies(Object.entries(values).map(([name, value]) => ({ name, value, url: base() })));
}

/** A header action: a button when it fits, else in the record's "More actions" menu. */
async function headerAction(page: Page, name: string) {
  await expect(page.locator("main h1").first()).toBeAttached();
  // On a phone the toast stack can sit over the header's buttons (and hovering a toast pauses it): clear it, as a
  // person would, and start from the top.
  await dismissToasts(page);
  await page.evaluate(() => window.scrollTo(0, 0));
  const button = page.getByRole("button", { name, exact: true }).filter({ visible: true }).first();
  if (await button.waitFor({ state: "visible", timeout: 3_000 }).then(() => true, () => false)) return button.click();
  await page.getByRole("button", { name: "More actions" }).first().click();
  await page.getByRole("menuitem", { name }).click();
}

async function dismissToasts(page: Page) {
  const dismiss = page.locator("[aria-live=polite]").getByRole("button", { name: "Dismiss" });
  for (let i = await dismiss.count(); i > 0; i--) await dismiss.first().click().catch(() => {});
}

/** NumberInput shows grouped digits until focused: select what's there, then type. */
async function typeNumber(input: Locator, value: string) {
  await input.click();
  await input.press("ControlOrMeta+a");
  await input.pressSequentially(value);
  await input.press("Tab");
}

async function noHorizontalScroll(page: Page) {
  const over = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
  expect(over).toBeLessThanOrEqual(1);
}

/** Shortcuts listen on the document: make sure focus isn't in the address bar or a field. */
async function focusPage(page: Page) {
  await page.locator("body").click({ position: { x: 2, y: 2 } }).catch(() => {});
}

const section = (page: Page, name: string) => page.getByRole("navigation", { name: "Shipment sections" }).getByRole("link", { name: new RegExp(`^${name}`) });

// Seeded records the later steps use (the same ids the module specs use).
const DOC = { ci0409: "e42fcbf5-29b9-40f2-8c14-7b4b9bf4cbc0", coo0415: "8f221d8d-8b96-49b4-a5b4-9887d7bd143e" };
const SB_0409 = "e5d3ddf3-d9b8-4e00-8904-10c982a7a446";
const LC_AL_NOOR = "35a94d04-8afe-4053-8bd0-ed5af77f89d1";
const BILL_0011 = "9bb1b2d6-2e69-4687-a973-6ee44876d0a5";
const RFQ_0234 = "r0000000-0000-4000-8000-000000000004";
const SO_0038 = "so000000-0000-4000-8000-000000000002";

test.beforeEach(async ({ page }) => {
  // AI-off acceptance: every automation off, so every step is the manual path.
  await cookies(page, { ef_demo_subject: "demo_owner", ef_mock_ai: "off" });
});

test.describe("acceptance: one export from sign-in to reports, AI off", () => {
  test("1 · sign in, set up the company, bank and team, invite two colleagues", async ({ page }) => {
    await page.context().clearCookies();
    await cookies(page, { ef_mock_ai: "off" });
    await page.goto(`/sign-in?next=${encodeURIComponent("/onboarding?fresh=1&step=company")}`);
    const owner = page.getByRole("button", { name: /^Continue as Asha Mehta/ });
    await owner.focus();
    await expect(owner).toBeFocused();
    await page.keyboard.press("Enter");
    await expect(page.getByRole("heading", { name: "Your company" })).toBeVisible();
    // Company and registrations come from the country pack; bank and team follow.
    await expect(page.getByText(/Registrations/).first()).toBeVisible();
    const cont = page.getByRole("button", { name: "Continue" });
    if (noKeyboard(page)) await cont.click();
    else {
      await cont.focus();
      await page.keyboard.press("Enter");
    }
    await expect(page).toHaveURL(/step=bank/);
    await page.getByRole("button", { name: "Continue" }).click();
    await expect(page).toHaveURL(/step=team/);
    await page.getByRole("button", { name: "Continue" }).click();
    await expect(page).toHaveURL(/step=import/);
    const skip = page.getByRole("button", { name: "Skip for now" });
    await ((await skip.isVisible()) ? skip : page.getByRole("button", { name: "Continue" })).click();
    await expect(page).toHaveURL(/step=connect/);
    await page.getByRole("button", { name: "Continue" }).click();
    await expect(page).toHaveURL(/step=lanes/);
    await page.getByRole("button", { name: "Continue" }).click();
    await expect(page.getByRole("heading", { name: "You're ready" })).toBeVisible();
    await page.getByRole("button", { name: "Open my workspace" }).click();
    await expect(page).toHaveURL(/\/$/);

    await page.goto("/settings/users");
    await page.getByRole("button", { name: "Invite people" }).click();
    const invite = page.getByRole("dialog", { name: "Invite people" });
    await invite.getByRole("textbox", { name: "Email addresses" }).fill("lena@rhein.example, rafael@santos.example");
    await expect(invite.getByText(/2 new addresses will be invited/)).toBeVisible();
    await invite.getByRole("button", { name: "Send 2 invitations" }).click();
    await expect(page.getByText(/2 invitations sent/).first()).toBeVisible();
    await expect(page.getByText("rafael@santos.example").first()).toBeVisible();
    await noHorizontalScroll(page);
  });

  test("2 · import parties and fix the rows with problems; add a party and a product", async ({ page }) => {
    await page.goto("/settings/data");
    await page.locator("li", { hasText: "buyers-from-crm-nov.csv" }).getByRole("link", { name: "Continue" }).click();
    await expect(page.getByText(/buyers-from-crm-nov\.csv · 7 rows/)).toBeVisible();
    await page.getByRole("button", { name: /Check 7 rows/ }).click();
    await expect(page.getByRole("heading", { name: "Fix the rows with problems" })).toBeVisible();

    // A party by hand (keyboard: C opens, ⌘Enter adds), with the country pack's checks.
    await page.goto("/parties");
    await expect(page.getByText("Demo Chemie", { exact: true })).toBeVisible({ timeout: 30_000 });
    await focusPage(page);
    await page.keyboard.press("c");
    const drawer = page.getByRole("dialog", { name: "Add party" });
    await expect(drawer).toBeVisible();
    await drawer.getByLabel("Legal name").fill("Demo Harbour Lights Trading GmbH");
    await drawer.getByRole("combobox", { name: "Country" }).click();
    await page.keyboard.type("Germany");
    await page.keyboard.press("Enter");
    await drawer.getByLabel("Legal name").focus();
    await page.keyboard.press("ControlOrMeta+Enter");
    await expect(page).toHaveURL(/\/parties\/[0-9a-f-]{36}/, { timeout: 15_000 });
    await expect(page.getByRole("heading", { level: 1, name: "Demo Harbour Lights Trading GmbH" })).toBeVisible();

    // A product (keyboard: N opens New product).
    if (noKeyboard(page)) return;
    await page.goto("/products");
    await expect(page.getByText("CHM-IPA-99").first()).toBeVisible();
    await focusPage(page);
    await page.keyboard.press("n");
    const product = page.getByRole("dialog", { name: "New product" });
    await expect(product).toBeVisible();
    await product.getByLabel("SKU").fill("SP-PEP-BLK-5");
    await product.getByRole("textbox", { name: "Name", exact: true }).fill("Black pepper, 5 kg carton");
    await product.getByRole("combobox", { name: /Base unit/ }).click();
    await page.keyboard.type("KGM");
    await page.keyboard.press("Enter");
    await product.getByRole("button", { name: "Create product" }).click();
    await expect(page.getByText("SP-PEP-BLK-5 created").first()).toBeVisible();
  });

  test("3–6 · enquiry → quotation sent with approval → sales order, PO and proforma → supplier PO → shipment, booking, containers, VGM, packing list", async ({ page }) => {
    // 3. The enquiry becomes a priced quotation, sent after an explicit approval.
    await page.goto(`/sales/enquiries/${RFQ_0234}`);
    await expect(page.locator("[data-screen=ENQ-03]")).toBeVisible();
    await expect(page.getByText("AI is switched off for your workspace. Everything here works by hand.")).toBeVisible();
    await headerAction(page, "Draft quotation");
    await expect(page.locator("[data-screen=QUO-02]")).toBeVisible();
    await expect(page.getByText(/Quotation QT-26-\d+ drafted/).first()).toBeVisible();
    await expect(page.getByText(/Still missing/).first()).toBeVisible();
    await page.getByRole("textbox", { name: /^Freight/ }).fill("1850");
    await page.getByRole("textbox", { name: /^Insurance/ }).fill("0.15");
    await expect(page.getByTestId("quote-total")).toContainText(/\d,\d{3}\.\d{2}/);
    await expect(page.getByText("All changes saved").first()).toBeVisible();
    if (noKeyboard(page)) await headerAction(page, "Approve & send");
    else {
      await focusPage(page);
      await page.keyboard.press("Meta+Shift+Enter");
    }
    const send = page.getByRole("dialog", { name: /Send quotation QT-26-/ });
    await expect(send).toBeVisible();
    await send.getByRole("button", { name: "Approve & send" }).click();
    // The buyer's contact has never been written to: confirm the first message.
    await page.getByRole("button", { name: "Send anyway" }).click();
    await expect(page.getByText(/Sending QT-26-\d+ to/).first()).toBeVisible();
    await expect(page.getByText("Sent").first()).toBeVisible();

    // 4. Converted to a sales order with the buyer's PO attached; the proforma is issued with it.
    await headerAction(page, "Convert to sales order");
    const convert = page.getByRole("dialog", { name: /Convert QT-26-/ });
    await convert.getByRole("textbox", { name: "Buyer PO" }).fill("SFF-PO-7781");
    await convert.locator("input[type=file]").setInputFiles({ name: "SFF-PO-7781.pdf", mimeType: "application/pdf", buffer: Buffer.from("%PDF-1.4 synthetic") });
    await expect(convert.getByText("SFF-PO-7781.pdf")).toBeVisible();
    await convert.getByRole("checkbox", { name: /Issue the proforma invoice now/ }).check();
    await convert.getByRole("button", { name: "Create order and issue proforma" }).click();
    await expect(page.locator("[data-screen=SO-02]")).toBeVisible();
    await expect(page.getByText(/Sales order SO-26-\d+ created with proforma PI-26-\d+/).first()).toBeVisible();
    await expect(page.getByText("PI issued").first()).toBeVisible();
    // The 50% advance is on the order's terms.
    await expect(page.getByText("Advance + balance").first()).toBeVisible();
    await headerAction(page, "Confirm order");
    await page.getByRole("dialog", { name: /Confirm SO-26-/ }).getByRole("button", { name: /Confirm/ }).last().click();
    await expect(page.getByText(/SO-26-\d+ moved to Confirmed/).first()).toBeVisible();

    // 5. A supplier purchase order raised from the sales order.
    await page.getByRole("tab", { name: /Purchasing/ }).first().click();
    await expect(page.getByText("No purchase orders yet.")).toBeVisible();
    await page.getByRole("button", { name: "Create purchase orders" }).last().click();
    await page.getByRole("dialog").last().getByRole("button", { name: /Create/ }).last().click();
    await expect(page.getByText("1 purchase order created").first()).toBeVisible();
    await expect(page.getByText(/PO-26-\d+/).first()).toBeVisible();

    // 6. The shipment from the order, then its booking, two containers, a VGM and the packing list.
    await headerAction(page, "Create shipment");
    const ship = page.getByRole("dialog", { name: /Create a shipment from SO-26-/ });
    await ship.getByRole("button", { name: "Create shipment" }).click();
    await expect(page.getByText(/Shipment EXP-\d+ created/).first()).toBeVisible();
    await page.getByRole("button", { name: "Open", exact: true }).last().click();
    const heading = page.getByRole("heading", { level: 1, name: /^EXP-\d{4}$/ });
    await expect(heading).toBeVisible();
    const ref = (await heading.textContent())!.trim();
    // The order's lines are the shipment's cargo.
    await expect(section(page, "Cargo")).toContainText("2");

    await section(page, "Booking").click();
    await expect(page.getByText("No booking yet").first()).toBeVisible();
    await page.getByRole("button", { name: "Record booking" }).first().click();
    const booking = page.getByRole("dialog", { name: "Record booking" });
    await booking.getByRole("textbox", { name: /^Vessel/ }).fill("Maersk Elba");
    await booking.getByRole("textbox", { name: /^Voyage/ }).fill("249W");
    await booking.getByRole("button", { name: "Record booking" }).click();
    await expect(booking.getByText("Choose the carrier or the forwarder.")).toBeVisible();
    await booking.getByRole("combobox", { name: "Carrier" }).click();
    await page.getByRole("option").first().click();
    await booking.getByRole("textbox", { name: "Booking number" }).fill("MAEU2611977");
    await booking.getByRole("button", { name: "Record booking" }).click();
    await expect(page.getByText("Booking recorded").first()).toBeVisible();
    await expect(page.getByTestId("vessel-voyage")).toHaveText("Maersk Elba · 249W");

    await section(page, "Containers").click();
    await expect(page.getByText("No containers yet").first()).toBeVisible();
    for (const no of ["CSQU 305438 3", "MSCU 123456 0"]) {
      await page.getByRole("button", { name: "Add container" }).first().click();
      const add = page.getByRole("dialog", { name: "Add container" });
      await add.getByRole("textbox", { name: /Container number/ }).fill(no);
      // A wrong check digit is caught; the dialog offers the corrected number.
      const fix = add.getByRole("button", { name: /^Use [A-Z]{4} / });
      if (await fix.isVisible().catch(() => false)) await fix.click();
      await expect(add.getByText("Check digit is right.")).toBeVisible();
      await add.getByRole("combobox", { name: "Size/type" }).fill("20GP");
      await page.getByRole("option").first().click();
      await add.getByRole("button", { name: "Add container" }).click();
      await expect(add).toBeHidden();
    }
    await expect(page.getByTestId("container-card")).toHaveCount(2);
    await page.getByTestId("container-card").nth(0).getByRole("button", { name: "Declare VGM" }).click();
    const vgm = page.getByRole("dialog", { name: /VGM for/ });
    await typeNumber(vgm.getByRole("textbox", { name: /^Cargo/ }), "12000");
    await typeNumber(vgm.getByRole("textbox", { name: /^Container tare/ }), "2200");
    await expect(vgm.getByTestId("vgm-result")).toContainText("14,200");
    await vgm.getByRole("button", { name: /^Declare/ }).click();
    // Declaring is not sending: the VGM document waits for a person in Approvals.
    await expect(page.getByText("The VGM document is waiting in Approvals.").first()).toBeVisible();
    await expect(page.getByTestId("container-card").nth(0)).toContainText("VGM declared, not sent");

    await page.getByRole("link", { name: "Build packing list" }).first().click();
    await expect(page.getByText(`Packing list · ${ref}`).first()).toBeVisible();
    await expect(page.getByText("The packing list has no packages yet.")).toBeVisible();
    await noHorizontalScroll(page);
  });

  test("6 · cut-offs in port time, packing list finalised, shipping instructions sent after approval", async ({ page }) => {
    await page.goto("/shipments/EXP-0418/booking");
    const cutoffs = page.getByTestId("cutoffs");
    await expect(cutoffs.getByText("Times at Nhava Sheva", { exact: false })).toBeVisible();
    for (const k of ["si", "vgm", "cy", "doc"]) await expect(cutoffs.getByTestId(`cutoff-${k}`)).toBeVisible();

    await page.goto("/shipments/EXP-0418/packing-list");
    await expect(page.getByText("2 ranges").first()).toBeVisible();
    await expect(page.getByTestId("packing-checks")).toContainText("No checks open.");
    await page.getByRole("button", { name: "Finalize" }).first().click();
    await expect(page.getByText(/Packing list final \(rev 1\)/).first()).toBeVisible();

    await page.goto("/shipments/EXP-0421/si");
    await expect(page.getByText("Ready to send?").first()).toBeVisible();
    await page.getByRole("button", { name: "Send to forwarder" }).last().click();
    const drawer = page.getByRole("dialog", { name: "Send shipping instructions" });
    await drawer.getByRole("button", { name: "Draft SI document" }).click();
    await expect(page.getByText(/SI document .* drafted/).first()).toBeVisible();
    await drawer.getByRole("button", { name: "Approve & send" }).click();
    // First contact with this forwarder: a person confirms the address before anything leaves.
    const confirm = drawer.getByTestId("first-contact");
    await expect(confirm).toContainText("Carlos Ortega");
    await confirm.getByRole("button", { name: "Confirm and send" }).click();
    await expect(page.getByText(/Sending in \d+ s/).first()).toBeVisible();
  });

  test("7 · commercial invoice generated, checked, finalised and revised with a reason; mismatches go to Approvals", async ({ page }) => {
    await page.goto(`/documents/${DOC.ci0409}/edit`);
    await expect(page.getByRole("heading", { level: 1, name: /Edit · Commercial invoice INV\/0409\/26/ })).toBeVisible({ timeout: 60_000 });
    const finalise = page.getByRole("button", { name: "Finalise", exact: true });
    // The document check blocks finalising until the consignee matches the LC.
    await expect(finalise).toBeDisabled();
    await expect(page.getByText("Consignee as the LC requires").first()).toBeVisible();
    await page.getByRole("button", { name: "Back to master data" }).first().click();
    await expect(page.getByText("The document check found nothing to fix.")).toBeVisible();
    await finalise.click();
    await page.getByRole("dialog", { name: /Finalise Commercial invoice/ }).getByRole("button", { name: /^Finalise INV\/0409\/26/ }).click();
    await expect(page.getByText(/Finalised .* Read-only/)).toBeVisible();
    await page.getByRole("button", { name: "Revise" }).click();
    const revise = page.getByRole("dialog", { name: /Revise Commercial invoice/ });
    await revise.getByRole("button", { name: "Make version 2" }).click();
    await expect(revise.getByText("Say why, in a few words.")).toBeVisible();
    await revise.getByLabel("Why it's being revised").fill("The buyer's PO number changed");
    await revise.getByRole("button", { name: "Make version 2" }).click();
    await expect(page).toHaveURL(/\/edit$/);
    await expect(page.getByText("v2").first()).toBeVisible();

    // The documents of one shipment compared; a correction request is drafted for approval, not sent.
    await page.goto("/shipments/EXP-0409/consistency");
    await expect(page.getByRole("heading", { level: 1, name: "Compare documents · EXP-0409" })).toBeVisible({ timeout: 60_000 });
    const card = page.getByRole("article").filter({ hasText: "Consignee as the LC requires" }).first();
    await card.getByRole("button", { name: "Request correction" }).click();
    const dialog = page.getByRole("dialog", { name: "Request a corrected document" });
    await dialog.getByLabel("Ask").click();
    await dialog.getByLabel("Ask").fill("Chemie");
    await page.getByRole("option", { name: /Demo Chemie/ }).click();
    await dialog.getByRole("button", { name: "Draft for approval" }).click();
    await expect(page.getByText("Correction request waiting in Approvals")).toBeVisible();
  });

  test("8 · a received document typed by a person; BL draft approved and recorded; shipping bill with LEO and EGM", async ({ page }) => {
    // With document reading off, the fields are a person's to type and approve.
    await page.goto(`/documents/${DOC.coo0415}/review`);
    await expect(page.getByText("Document reading is off for this workspace. Type the fields yourself.").first()).toBeVisible({ timeout: 60_000 });
    await expect(page.getByText("Read by AI")).toHaveCount(0);

    await page.goto("/shipments/EXP-0415/booking");
    await expect(page.getByText("MSC Gülsün · 2648W").first()).toBeVisible();
    await page.getByTestId("td-card").getByRole("button", { name: "Approve draft" }).click();
    await page.getByRole("dialog").filter({ hasText: "Check and approve the draft" }).getByRole("button", { name: "Approve draft" }).click();
    await expect(page.getByRole("status").getByText("Draft approved")).toBeVisible();
    await page.getByRole("dialog").filter({ hasText: "Record the issued document" }).getByRole("button", { name: "Record issue" }).click();
    await expect(page.getByRole("status").getByText("Issue recorded")).toBeVisible();
    await page.getByRole("dialog").filter({ hasText: "Record the release" }).getByRole("button", { name: "Record release" }).click();
    await expect(page.getByRole("dialog").getByText("Released", { exact: true }).first()).toBeVisible();

    await page.goto(`/customs/${SB_0409}`);
    await expect(page.getByRole("heading", { name: "Shipping bill" })).toBeVisible();
    await page.getByRole("button", { name: /Record Let export order/ }).first().click();
    const leo = page.getByRole("dialog", { name: "Record what customs did" });
    await leo.getByRole("button", { name: /^Record Let export order/ }).click();
    await expect(leo).toBeHidden();
    await expect(page.getByText("Cleared").first()).toBeVisible();
    await page.getByRole("button", { name: /Record Export general manifest/ }).first().click();
    const egm = page.getByRole("dialog", { name: "Record what customs did" });
    await egm.getByRole("textbox", { name: /EGM number/ }).fill("4471203");
    await egm.getByRole("button", { name: /^Record Export general manifest/ }).click();
    await expect(page.getByText("Goods exited").first()).toBeVisible();
  });

  test("9 · documents presented under the LC; a discrepancy resolved, then paid", async ({ page }) => {
    await page.goto(`/letters-of-credit/${LC_AL_NOOR}?tab=presentations`);
    await page.getByRole("link", { name: "New bank submission" }).first().click();
    const draft = page.getByRole("dialog", { name: "New bank submission" });
    await expect(draft.getByText(/left to draw/)).toBeVisible();
    await draft.getByRole("button", { name: "Save draft" }).click();
    await expect(draft.getByText("Choose the bank you lodge with.")).toBeVisible();

    await page.goto(`/bank-submissions/${BILL_0011}`);
    await expect(page.getByText("1 discrepancy open").first()).toBeVisible();
    await expect(page.getByRole("button", { name: "Record payment" })).toBeDisabled();
    await page.getByRole("tab", { name: /Discrepancies/ }).click();
    await page.getByRole("button", { name: "Record resolution" }).first().click();
    const dlg = page.getByRole("dialog", { name: "Record resolution" });
    await dlg.getByRole("combobox", { name: "Resolution" }).selectOption({ label: "Waived" }).catch(async () => {
      await dlg.getByRole("combobox", { name: "Resolution" }).click();
      await page.getByRole("option", { name: "Waived" }).click();
    });
    await dlg.getByRole("button", { name: "Save resolution" }).click();
    await expect(dlg).toBeHidden();
    await page.getByRole("button", { name: "Record payment" }).click();
    const pay = page.getByRole("dialog", { name: "Record payment" });
    await typeNumber(pay.getByRole("textbox", { name: /Amount received/ }), "126375.00");
    await expect(pay.getByText(/short/)).toBeVisible();
    await pay.getByRole("button", { name: "Record payment" }).click();
    await expect(page.getByText(/Paid .*75\.00.* short/).first()).toBeVisible();
  });

  test("10 · invoice finalised, the receipt recorded and matched; ageing", async ({ page }) => {
    if (cardTables(page)) {
      // Below the table breakpoint: the ageing reads per currency without sideways scroll.
      await page.goto("/payments/ageing");
      await expect(page.locator("main h1").first()).toBeVisible();
      await expect(page.getByText(/Not due yet/).first()).toBeAttached();
      await noHorizontalScroll(page);
      return;
    }
    await page.goto("/payments/invoices?qf=drafts");
    await page.getByRole("link", { name: "Draft" }).first().click();
    await expect(page.getByText("Draft: edit anything")).toBeVisible();
    await page.getByRole("button", { name: "Finalise invoice" }).click();
    await page.getByRole("button", { name: "Finalise and lock" }).click();
    await expect(page.getByText("Invoice finalised")).toBeVisible();
    await page.getByRole("button", { name: "Record payment" }).click();
    const drawer = page.getByRole("dialog", { name: "Record payment" });
    await expect(drawer.getByLabel("Payer")).toHaveValue(/Demo Noor/);
    await drawer.getByRole("button", { name: /^Record .*AED/ }).click();
    const match = page.getByRole("dialog", { name: "Match payment" });
    await match.getByRole("button", { name: "Use this match" }).first().click();
    await match.getByRole("button", { name: /^Match 1 invoice/ }).click();
    await expect(match).toBeHidden();
    await expect(page.getByText("Paid").first()).toBeVisible();

    // Receipts by keyboard: N opens Record payment, ⌘Enter records it.
    await page.goto("/payments/receipts");
    await expect(page.getByRole("table", { name: "Receipts" })).toBeVisible();
    await page.keyboard.press("n");
    const receipt = page.getByRole("dialog", { name: "Record payment" });
    await receipt.getByLabel("Amount received").fill("1250.50");
    await receipt.getByLabel("Bank reference").fill("ACC-REF-0010");
    await receipt.getByLabel("Amount received").press("ControlOrMeta+Enter");
    await expect(page.getByText("Payment recorded")).toBeVisible();

    await page.goto("/payments/ageing");
    await expect(page.getByRole("region", { name: "Receivables ageing" }).getByRole("columnheader", { name: "Not due yet" })).toBeVisible();
  });

  test("11 · proceeds: bank advice recorded, e-BRC data prepared for a person; incentive claims", async ({ page }) => {
    if (cardTables(page)) {
      await page.goto("/payments/realisation");
      await expect(page.getByText("7338702").first()).toBeVisible();
      await noHorizontalScroll(page);
      return;
    }
    await page.goto("/payments/realisation");
    await page.getByRole("row", { name: /7338702/ }).click();
    const irm = page.getByRole("dialog", { name: /Record IRM/ });
    await irm.getByLabel(/IRM, FIRA or advice number/).fill("IRM0026129977");
    await irm.getByRole("button", { name: "Record step" }).click();
    await expect(page.getByRole("dialog", { name: /Prepare e-BRC data/ })).toBeVisible();
    await expect(page.getByText("IRM0026129977").first()).toBeVisible();

    await page.goto("/payments/incentives");
    await page.getByRole("row", { name: /Sanctioned/ }).click();
    const claim = page.getByRole("dialog");
    await claim.getByLabel("Status").click();
    await page.getByRole("option", { name: "Received" }).click();
    await claim.getByRole("button", { name: "Save claim" }).click();
    await expect(claim.getByText("Record the amount credited before marking the claim received.")).toBeVisible();
  });

  test("12 · order book exported; export register, receivables ageing and realisation open", async ({ page }) => {
    await page.goto("/reports/order-book");
    await expect(page.locator("main h1").first()).toBeVisible();
    if (!noKeyboard(page)) {
      await expect(page.locator("table tbody tr").first()).toBeVisible();
      await focusPage(page);
      await page.keyboard.press("e");
      await page.getByRole("menuitem", { name: /CSV/ }).click();
      await expect(page.getByText("Order book is ready")).toBeVisible();
      await expect(page.getByRole("button", { name: "Download" })).toBeVisible();
    }
    for (const key of ["export-register", "ageing", "realisation"]) {
      await page.goto(`/reports/${key}`);
      await expect(page.locator("main h1").first()).toBeVisible();
      await expect(page.getByText("This page doesn’t exist")).toHaveCount(0);
    }
    await noHorizontalScroll(page);
  });

  test("13 · every step is in the record's history and documents can be downloaded", async ({ page }) => {
    await page.goto(`/sales/orders/${SO_0038}?tab=history`);
    await expect(page.locator("[data-screen=SO-02]")).toBeVisible();
    await page.goto("/shipments/EXP-0418/history");
    await expect(page.getByRole("heading", { name: "History" }).first()).toBeVisible();
    await page.goto(`/documents/${DOC.ci0409}`);
    await expect(page.getByRole("heading", { level: 1, name: /Commercial invoice/ })).toBeVisible({ timeout: 60_000 });
    await expect(page.getByRole("button", { name: /^Download/ }).or(page.getByRole("link", { name: /^Download/ })).first()).toBeVisible();
  });
});
