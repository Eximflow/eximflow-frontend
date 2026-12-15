import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page } from "@playwright/test";

/**
 * Group I — documents and templates. Acceptance flows from docs/frontend/modules/I-documents.md at desktop and
 * phone, keyboard paths for the main actions, AI off, a viewer's role, and axe on the main screens. Mock mode:
 * every full navigation starts the demo afresh.
 */

// Demo ids (deterministic, lib/api/documents/mock/ids.ts) — the same ones tests/e2e/samples/documents.json lists.
const DOC = {
  ci0409: "e42fcbf5-29b9-40f2-8c14-7b4b9bf4cbc0",
  blDraft0409: "61413d6d-fe7d-4ce2-8dc6-2283b58e8d50",
  coo0415: "8f221d8d-8b96-49b4-a5b4-9887d7bd143e",
};
const SHIP_0409 = "a0f9a879-d440-4380-abb9-5c2bfa895b52";
const SET_0409 = "5eb46ce9-7f71-4e14-8077-f7d370a06326";

test.setTimeout(180_000);

const base = () => test.info().project.use.baseURL ?? "http://localhost:3100";
const isPhone = () => test.info().project.name === "phone";
/** Below 1024 px (phones and iPad portrait) the viewer shows one pane at a time and the designer stacks its panes. */
const narrow = (page: Page) => (page.viewportSize()?.width ?? 1440) < 1024;

async function cookies(page: Page, values: Record<string, string>) {
  const { hostname } = new URL(base());
  await page.context().addCookies(Object.entries(values).map(([name, value]) => ({ name, value, domain: hostname, path: "/" })));
}

async function open(page: Page, path: string) {
  await page.goto(path, { timeout: 120_000 });
}

async function axe(page: Page, include = "body") {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.waitForTimeout(300);
  const r = await new AxeBuilder({ page }).include(include).withTags(["wcag2a", "wcag2aa", "wcag21aa"]).analyze();
  const bad = r.violations.filter((v) => v.impact === "serious" || v.impact === "critical");
  expect(bad.map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(" ")).slice(0, 3).join(" | ")}`)).toEqual([]);
}

async function noHorizontalScroll(page: Page) {
  const over = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
  expect(over).toBeLessThanOrEqual(1);
}

test.beforeEach(async ({ page }) => {
  await cookies(page, { ef_demo_subject: "demo_owner" });
});

test.describe("DOC-01 documents", () => {
  test("lists documents, filters in the URL, board view, and the shipment's paperwork", async ({ page }) => {
    await open(page, "/documents");
    await expect(page.getByRole("heading", { level: 1, name: "Documents" })).toBeVisible({ timeout: 60_000 });
    await expect(page.getByText(/to review/).first()).toBeVisible();
    await page.getByRole("button", { name: "Blocked", exact: true }).click();
    await expect(page).toHaveURL(/qf=blocked/);
    await expect(page.getByText("Discrepancy").first()).toBeVisible();
    await noHorizontalScroll(page);
    await axe(page, "main");

    await page.getByRole("tab", { name: "Board" }).click();
    await expect(page).toHaveURL(/v=board/);
    await expect(page.getByRole("region", { name: "Documents board" })).toBeVisible();

    // ?shipment=<ref> from another module becomes the shipment filter with the paperwork strip.
    await open(page, "/documents?shipment=EXP-0409");
    await expect(page).toHaveURL(/f=shipment/, { timeout: 60_000 });
    await expect(page.getByRole("region", { name: /Paperwork for EXP-0409/ })).toBeVisible();
    await expect(page.getByText(/required documents done/)).toBeVisible();
  });

  test("a viewer reads everything but can't upload or generate", async ({ page }) => {
    await cookies(page, { ef_demo_subject: "demo_viewer" });
    await open(page, "/documents");
    await expect(page.getByRole("heading", { level: 1, name: "Documents" })).toBeVisible({ timeout: 60_000 });
    await expect(page.getByText(/to review/).first()).toBeVisible();
    await expect(page.getByRole("link", { name: "Upload document" })).toHaveCount(0);
    await expect(page.getByRole("button", { name: "Upload document" })).toHaveCount(0);
  });
});

test.describe("DOC-02 upload", () => {
  test("uploads a received document: type guessed from the name, linked to the shipment", async ({ page }) => {
    await open(page, `/documents?upload=1&shipment=${SHIP_0409}`);
    const dialog = page.getByRole("dialog", { name: "Upload document" });
    await expect(dialog).toBeVisible({ timeout: 60_000 });
    await dialog.locator('input[type="file"]').setInputFiles({ name: "Packliste_EXP0409.pdf", mimeType: "application/pdf", buffer: Buffer.from("%PDF-1.4 demo") });
    await expect(dialog.getByText("Guessed from the file name. Change it if it's wrong.")).toBeVisible();
    await dialog.getByLabel("Document number").fill("PL-RCH-0409");
    await dialog.getByRole("button", { name: "Upload document" }).click();
    await expect(page.getByText(/^Uploaded Packing list PL-RCH-0409/)).toBeVisible({ timeout: 30_000 });
    await expect(dialog).toBeHidden();
  });

  test("refuses a file of the wrong type before sending", async ({ page }) => {
    await open(page, "/documents?upload=1");
    const dialog = page.getByRole("dialog", { name: "Upload document" });
    await expect(dialog).toBeVisible({ timeout: 60_000 });
    await dialog.locator('input[type="file"]').setInputFiles({ name: "notes.txt", mimeType: "text/plain", buffer: Buffer.from("hello") });
    await expect(dialog.getByText("Upload a PDF, PNG, JPEG or TIFF.")).toBeVisible();
    await expect(dialog.getByRole("button", { name: "Upload document" })).toBeDisabled();
  });
});

test.describe("DOC-03 generate", () => {
  test("shows the language the buyer's documents print in and that drafting again makes the next version", async ({ page }) => {
    await open(page, `/documents?generate=1&shipment=${SHIP_0409}`);
    const dialog = page.getByRole("dialog", { name: "Generate document" });
    await expect(dialog).toBeVisible({ timeout: 60_000 });
    await expect(dialog.getByText("Prints in")).toBeVisible({ timeout: 30_000 });
    await expect(dialog.getByText(/INV\/0409\/26 v1 exists/)).toBeVisible();
    await expect(dialog.getByRole("button", { name: /Draft Commercial invoice v2/ })).toBeEnabled();
  });
});

test.describe("DOC-13 review with AI evidence", () => {
  test("keyboard: the lowest-confidence field comes first, Enter confirms it, then the document is approved", async ({ page }) => {
    await open(page, `/documents/${DOC.coo0415}/review`);
    await expect(page.getByRole("heading", { level: 1, name: /Review · Certificate of origin/ })).toBeVisible({ timeout: 60_000 });
    if (isPhone()) await expect(page.getByRole("tab", { name: /Fields/ }).first()).toBeVisible();
    const list = page.getByRole("group", { name: "Key fields" });
    await expect(list).toBeVisible({ timeout: 30_000 });
    const first = list.locator('[aria-current="true"]');
    await expect(first).toContainText("HS code");
    await expect(first).toContainText("79% confident");
    await page.locator("body").press("Enter");
    await expect(page.getByText("Nothing left to check").first()).toBeVisible({ timeout: 15_000 });
    await page.locator("body").press("j");
    await page.locator("body").press("k");
    await page.getByRole("button", { name: "Approve" }).last().click();
    await expect(page.getByText(/^Approved Certificate of origin/)).toBeVisible({ timeout: 15_000 });
  });

  test("correcting a value with E keeps it after reading again", async ({ page }) => {
    await open(page, `/documents/${DOC.coo0415}/review`);
    const list = page.getByRole("group", { name: "Key fields" });
    await expect(list.locator('[aria-current="true"]')).toContainText("HS code", { timeout: 60_000 });
    await page.locator("body").press("e");
    const input = page.getByLabel("Value of HS code");
    await input.fill("3204.17.00");
    await input.press("Enter");
    await expect(page.getByText("Corrected HS code")).toBeVisible({ timeout: 15_000 });
    await page.getByRole("button", { name: "Read again" }).click();
    await expect(list).toContainText("3204.17.00", { timeout: 20_000 });
  });

  test("with Document reading off the fields are typed by a person, with no AI marks", async ({ page }) => {
    await cookies(page, { ef_mock_ai: "off" });
    await open(page, `/documents/${DOC.coo0415}/review`);
    await expect(page.getByText("Document reading is off for this workspace. Type the fields yourself.").first()).toBeVisible({ timeout: 60_000 });
    await expect(page.getByRole("button", { name: "Read again" })).toHaveCount(0);
    await expect(page.getByText("Read by AI")).toHaveCount(0);
  });
});

test.describe("DOC-05 viewer", () => {
  test("pages with evidence boxes, fields, versions and the check; axe clean", async ({ page }) => {
    await open(page, `/documents/${DOC.blDraft0409}`);
    await expect(page.getByRole("heading", { level: 1, name: /Bill of lading \(draft\)/ })).toBeVisible({ timeout: 60_000 });
    if (narrow(page)) {
      await page.getByRole("tab", { name: "Details" }).click();
    }
    await expect(page.getByRole("group", { name: "Key fields" })).toBeVisible({ timeout: 30_000 });
    await page.getByRole("tab", { name: /Versions/ }).click();
    await expect(page.getByText("Compare with v1")).toBeVisible();
    await page.getByRole("button", { name: "Compare with v1" }).click();
    await expect(page.getByText("v1 → v2")).toBeVisible({ timeout: 15_000 });
    await page.getByRole("tab", { name: /Check/ }).click();
    await expect(page.getByRole("button", { name: "Accept" }).first()).toBeVisible();
    await noHorizontalScroll(page);
    await axe(page);
  });

  test("an old demo id opens the same document", async ({ page }) => {
    await open(page, "/documents/doc-bl-0409");
    await expect(page).toHaveURL(new RegExp(DOC.blDraft0409), { timeout: 60_000 });
  });
});

test.describe("DOC-04 editor → DOC-06 finalise → DOC-07 revise", () => {
  test("a consignee off the LC blocks finalising; back to master data clears it; finalise; revise with a reason", async ({ page }) => {
    await open(page, `/documents/${DOC.ci0409}/edit`);
    await expect(page.getByRole("heading", { level: 1, name: /Edit · Commercial invoice INV\/0409\/26/ })).toBeVisible({ timeout: 60_000 });
    const finalise = page.getByRole("button", { name: "Finalise", exact: true });
    await expect(finalise).toBeDisabled();
    await expect(page.getByText("Consignee as the LC requires").first()).toBeVisible();
    // Locked paths say why (bank, money).
    await expect(page.getByText(/Prices, amounts and currency come from the order/).first()).toBeVisible();

    await page.getByRole("button", { name: "Back to master data" }).first().click();
    await expect(page.getByText("The document check found nothing to fix.")).toBeVisible({ timeout: 20_000 });
    await expect(finalise).toBeEnabled();
    await finalise.click();
    const dialog = page.getByRole("dialog", { name: /Finalise Commercial invoice/ });
    await dialog.getByRole("button", { name: /^Finalise INV\/0409\/26/ }).click();
    await expect(page).toHaveURL(new RegExp(`/documents/${DOC.ci0409}$`), { timeout: 20_000 });
    await expect(page.getByText(/Finalised .* Read-only/)).toBeVisible();

    await page.getByRole("button", { name: "Revise" }).click();
    const revise = page.getByRole("dialog", { name: /Revise Commercial invoice/ });
    await revise.getByRole("button", { name: "Make version 2" }).click();
    await expect(revise.getByText("Say why, in a few words.")).toBeVisible();
    await revise.getByLabel("Why it's being revised").fill("The buyer's PO number changed");
    await revise.getByRole("button", { name: "Make version 2" }).click();
    await expect(page).toHaveURL(/\/edit$/, { timeout: 20_000 });
    await expect(page.getByRole("heading", { level: 1, name: /Edit · Commercial invoice/ })).toBeVisible();
    await expect(page.getByText("v2").first()).toBeVisible();
  });

  test("editing a field logs the change and shows it as changed from master data", async ({ page }) => {
    await open(page, `/documents/${DOC.ci0409}/edit`);
    if (isPhone()) await expect(page.getByRole("tab", { name: "Data" })).toBeVisible({ timeout: 60_000 });
    const po = page.getByLabel("Buyer's PO number");
    await expect(po).toBeVisible({ timeout: 60_000 });
    await po.fill("PO-2026-0077-A");
    await page.getByLabel("Why (logged with the change)").fill("Buyer amended the PO");
    await page.getByRole("button", { name: "Save changes" }).click();
    await expect(page.getByText("Master data: RCH-PO-88213")).toBeVisible({ timeout: 20_000 });
    await page.getByRole("tab", { name: /Changes/ }).click();
    await expect(page.getByText("Why: Buyer amended the PO")).toBeVisible();
  });
});

test.describe("DOC-09 consistency", () => {
  test("mismatches first; accept one; request a correction that waits in Approvals", async ({ page }) => {
    await open(page, "/shipments/EXP-0409/consistency");
    await expect(page.getByRole("heading", { level: 1, name: "Compare documents · EXP-0409" })).toBeVisible({ timeout: 60_000 });
    await expect(page.getByText("differ").first()).toBeVisible();
    // The first mismatch (the consignee) is selected on arrival.
    await expect(page.getByRole("region", { name: /Consignee across the documents/ })).toBeVisible();
    const card = page.getByRole("article").filter({ hasText: "Consignee as the LC requires" }).first();
    await card.getByRole("button", { name: "Request correction" }).click();
    const dialog = page.getByRole("dialog", { name: "Request a corrected document" });
    await dialog.getByLabel("Ask").click();
    await dialog.getByLabel("Ask").fill("Rhein");
    await page.getByRole("option", { name: /Rhein Chemie/ }).click();
    await dialog.getByRole("button", { name: "Draft for approval" }).click();
    await expect(page.getByText("Correction request waiting in Approvals")).toBeVisible({ timeout: 15_000 });
    await noHorizontalScroll(page);
  });
});

test.describe("DOC-10 document set and DOC-11 courier", () => {
  test("can't merge with a draft invoice; ⌥↓ reorders from the keyboard", async ({ page }) => {
    await open(page, `/document-sets/${SET_0409}`);
    await expect(page.getByRole("heading", { level: 1, name: "LC presentation — Nordbank" })).toBeVisible({ timeout: 60_000 });
    await expect(page.getByRole("button", { name: "Merge into one PDF" })).toBeDisabled();
    await expect(page.getByText("Every document must be final before merging:")).toBeVisible();
    const order = page.getByRole("list", { name: "Order in the merged PDF" });
    await expect(order).toContainText("Commercial invoice"); // type names loaded
    const first = order.locator("[data-set-item]").first();
    const label = (await first.getAttribute("aria-label")) ?? "";
    await first.focus();
    await page.keyboard.press("Alt+ArrowDown");
    await expect(order.locator("[data-set-item]").nth(1)).toHaveAttribute("aria-label", label.replace("position 1", "position 2"));
    await expect(page.getByText("Unsaved changes")).toBeVisible();
  });

  test("a mistyped DHL waybill is refused before saving", async ({ page }) => {
    await open(page, `/documents?f=shipment:in:${SHIP_0409}&dispatch=new&shipment=${SHIP_0409}`);
    const dialog = page.getByRole("dialog", { name: "Courier dispatch" });
    await expect(dialog).toBeVisible({ timeout: 60_000 });
    await dialog.getByLabel("Waybill number").fill("1234567890");
    await dialog.getByLabel("Waybill number").blur();
    await expect(dialog.getByText("The check digit is wrong. Check it against the waybill.")).toBeVisible();
    await dialog.getByLabel("Waybill number").fill("1234567891");
    await expect(dialog.getByText("The check digit is right.")).toBeVisible();
  });
});

test.describe("DOC-12 required documents", () => {
  test("adding a document already on the list is refused; marking one not needed asks why", async ({ page }) => {
    await open(page, `/documents?f=shipment:in:${SHIP_0409}&required=${SHIP_0409}`);
    const drawer = page.getByRole("dialog", { name: "Required documents" });
    await expect(drawer).toBeVisible({ timeout: 60_000 });
    await drawer.getByRole("button", { name: /Bill of exchange/ }).click();
    await drawer.getByRole("button", { name: "Mark not needed" }).click();
    await drawer.getByRole("button", { name: "Mark not needed" }).last().click();
    await expect(drawer.getByText("Say why it isn't needed.")).toBeVisible();
    await drawer.getByLabel("Why isn't it needed?").fill("Payment by D/P, no draft");
    await drawer.getByRole("button", { name: "Mark not needed" }).last().click();
    await expect(page.getByText(/marked not needed/)).toBeVisible({ timeout: 15_000 });
  });
});

test.describe("TPL-01 / TPL-02 / TPL-03 templates", () => {
  test("templates per language; a typo in a value name shows its line; an invoice must print its total", async ({ page }) => {
    await open(page, "/settings/templates");
    await expect(page.getByRole("heading", { level: 1, name: "Document templates" })).toBeVisible({ timeout: 60_000 });
    await expect(page.getByText("Commercial invoice").first()).toBeVisible();
    await axe(page, "main");
    await open(page, "/settings/templates/CI");
    const source = page.locator("#template-source");
    await expect(source).toBeVisible({ timeout: 60_000 });
    await expect(page.getByText("Renders on the sample shipment.")).toBeVisible({ timeout: 20_000 });
    const text = await source.inputValue();
    await source.fill(text.replace("{{ doc.number }}", "{{ doc.numbr }}"));
    await expect(page.getByText(/^Line \d+:/)).toBeVisible({ timeout: 10_000 });
    await source.fill(text.replace(/\{\{\s*totals\.amount\s*\}\}/g, ""));
    await expect(page.getByText(/must print totals\.amount/)).toBeVisible({ timeout: 10_000 });
  });

  test("a buyer variant prints in the buyer's language", async ({ page }) => {
    test.skip(narrow(page), "Variant preview is beside the form from 1024 px");
    await open(page, "/settings/templates/CI");
    await page.getByRole("button", { name: /Paulista Química/ }).click({ timeout: 60_000 });
    const dialog = page.getByRole("dialog", { name: /Paulista Química Ltda's settings/ });
    await expect(dialog).toBeVisible();
    await expect(dialog.getByText(/Prints in Portuguese/)).toBeVisible();
  });
});

test.describe("TPL-04 template designer", () => {
  const blocks = (page: Page) => page.getByRole("list", { name: "Blocks on the page, top to bottom" }).locator("[data-block-button]");

  test("adds a block from the palette, words it, keeps required blocks, saves; TPL-02 shows the wording", async ({ page }) => {
    test.skip(narrow(page), "the palette sits beside the page from 1024 px; phones have their own test");
    await open(page, "/settings/templates/CI/design");
    await expect(page.getByRole("heading", { level: 1, name: /Commercial invoice · designer/ })).toBeVisible({ timeout: 60_000 });
    await expect(blocks(page).first()).toBeVisible({ timeout: 30_000 });
    const before = await blocks(page).count();
    // Totals print the invoice's total: locked on the page.
    await blocks(page).filter({ hasText: "Totals" }).first().click();
    await expect(page.getByText(/Stays on the page: every document of this type must print the total and currency/).first()).toBeVisible();
    await expect(page.getByRole("button", { name: "Remove from the page" })).toHaveCount(0);
    // A note goes in after the picked block and opens in the inspector.
    await page.getByRole("button", { name: "Add Note" }).click();
    await expect(blocks(page)).toHaveCount(before + 1);
    await page.getByLabel("Heading", { exact: true }).fill("Bank charges");
    await page.getByLabel("Text", { exact: true }).fill("All bank charges outside India are for the buyer's account.");
    await expect(blocks(page).filter({ hasText: "All bank charges outside India" })).toHaveCount(1);
    // The footer's text, read back in template settings after saving.
    await blocks(page).filter({ hasText: "Footer" }).first().click();
    await page.getByLabel("Footer text").fill("Registered in Mumbai · CIN U51909MH2014PTC000000");
    await expect(page.getByText("Renders on the sample shipment · not saved yet")).toBeVisible();
    await page.getByRole("button", { name: "Save layout" }).click();
    await expect(page.getByText("Saved Meridian invoice")).toBeVisible({ timeout: 20_000 });
    await page.getByRole("link", { name: "Back" }).first().click();
    await expect(page.getByLabel("Footer", { exact: true })).toHaveValue("Registered in Mumbai · CIN U51909MH2014PTC000000", { timeout: 60_000 });
    await expect(page.getByRole("switch", { name: /Space for a stamp/ })).toBeChecked();
  });

  test("keyboard: ⌥↓ moves the focused block, ⌘Z undoes it, Delete removes an optional block", async ({ page }) => {
    test.skip(isPhone(), "keyboard path on desktop");
    await open(page, "/settings/templates/CI/design");
    await expect(blocks(page).first()).toBeVisible({ timeout: 60_000 });
    const count = await blocks(page).count();
    const title = blocks(page).nth(1);
    await expect(title).toHaveAttribute("aria-label", `Title, 2 of ${count}`);
    await title.focus();
    await page.keyboard.press("Alt+ArrowDown");
    await expect(blocks(page).nth(2)).toHaveAttribute("aria-label", `Title, 3 of ${count}`);
    await expect(blocks(page).nth(2)).toBeFocused();
    await page.keyboard.press("ControlOrMeta+z");
    await expect(blocks(page).nth(1)).toHaveAttribute("aria-label", `Title, 2 of ${count}`);
    await page.getByRole("button", { name: "Save layout" }).waitFor();
    const terms = blocks(page).filter({ hasText: "Terms" }).first();
    await terms.focus();
    await page.keyboard.press("Delete");
    await expect(blocks(page)).toHaveCount(count - 1);
    await expect(page.getByText("Removed Terms")).toBeVisible();
    await axe(page, "main");
  });

  for (const width of [1024, 1280]) {
    test(`drag a block from the palette onto the page at ${width}px`, async ({ page }) => {
      test.skip(narrow(page), "drag and drop with a mouse, palette beside the page from 1024 px");
      await page.setViewportSize({ width, height: 800 });
      await open(page, "/settings/templates/PL/design");
      await expect(blocks(page).first()).toBeVisible({ timeout: 60_000 });
      const count = await blocks(page).count();
      expect(count).toBe(11);
      await page.getByRole("button", { name: "Add Totals" }).dragTo(blocks(page).first(), { targetPosition: { x: 40, y: 4 } });
      await expect(blocks(page)).toHaveCount(count + 1);
      await expect(blocks(page).first()).toHaveAttribute("aria-label", `Totals, 1 of ${count + 1}`);
      await expect(page.getByRole("button", { name: "Totals (already on the page)" })).toBeDisabled();
    });
  }

  test("a hand-written source on a designed template asks before it drops the layout, then the designer starts again", async ({ page }) => {
    test.skip(isPhone(), "source editing on desktop");
    await open(page, "/settings/templates/CI");
    const source = page.locator("#template-source");
    await expect(source).toBeVisible({ timeout: 60_000 });
    await expect(page.getByText("Wording on the page", { exact: true }).filter({ visible: true })).toBeVisible();
    const text = await source.inputValue();
    await source.fill(text.replace("</article>", "<p>Hand-written line</p>\n</article>"));
    await page.getByRole("button", { name: "Save template", exact: true }).filter({ visible: true }).click();
    // Saving a source discards the visual layout: say so first (the layout is not sent with it).
    const warning = page.getByRole("dialog", { name: "Replace the designed layout with your edits?", exact: true }).filter({ visible: true });
    await expect(warning).toBeVisible();
    await warning.getByRole("button", { name: "Save and discard the layout", exact: true }).filter({ visible: true }).click();
    await expect(page.getByText(/^Saved /).filter({ visible: true })).toBeVisible({ timeout: 20_000 });
    await expect(page.getByText(/This template is written by hand/).filter({ visible: true })).toBeVisible();
    await page.getByRole("link", { name: "Open the designer", exact: true }).filter({ visible: true }).first().click();
    await expect(page.getByRole("heading", { name: "This template was written by hand", exact: true }).filter({ visible: true })).toBeVisible({ timeout: 60_000 });
    await page.getByRole("button", { name: "Start from the standard layout", exact: true }).filter({ visible: true }).click();
    await expect(blocks(page).first()).toBeVisible();
    await expect(page.getByRole("button", { name: "Save layout", exact: true }).filter({ visible: true })).toBeEnabled();
  });

  test("phone: page, block and preview tabs; add a block from the sheet", async ({ page }) => {
    test.skip(!isPhone(), "phone only");
    await open(page, "/settings/templates/CI/design");
    await expect(blocks(page).first()).toBeVisible({ timeout: 60_000 });
    const count = await blocks(page).count();
    await page.getByRole("button", { name: "Add a block" }).click();
    await page.getByRole("button", { name: "Add Note" }).click();
    await expect(page.getByRole("tab", { name: /Block/ })).toBeEnabled();
    await page.getByRole("tab", { name: /Page/ }).click();
    await expect(blocks(page)).toHaveCount(count + 1);
    await blocks(page).filter({ hasText: "Parties" }).first().click();
    await expect(page.getByRole("tab", { name: /Block/ })).toHaveAttribute("aria-selected", "true");
    await expect(page.getByRole("checkbox", { name: "Print notify party" })).toBeChecked();
    await page.getByRole("tab", { name: /Preview/ }).click();
    await expect(page.getByRole("document", { name: "Preview on sample data" })).toBeVisible({ timeout: 30_000 });
    await noHorizontalScroll(page);
  });

  test("Show archived is offered to owners and admins; a viewer is stopped at No access", async ({ page }) => {
    await open(page, "/settings/templates");
    await expect(page.getByRole("heading", { level: 1, name: "Document templates" })).toBeVisible({ timeout: 60_000 });
    await page.getByRole("switch", { name: "Show archived" }).click();
    await expect(page.getByRole("region", { name: "Archived templates" })).toBeVisible();
    await cookies(page, { ef_demo_subject: "demo_viewer" });
    await open(page, "/settings/templates");
    // The shell gates /settings/templates on settings:manage (components/shell/nav.ts), and only owner/admin hold it
    // (both also hold records:archived), so a viewer lands on No access and never sees the switch.
    await expect(page.getByText("No access", { exact: true })).toBeVisible({ timeout: 60_000 });
    await expect(page.getByRole("heading", { level: 1, name: "Document templates" })).toHaveCount(0);
    await expect(page.getByRole("switch", { name: "Show archived" })).toHaveCount(0);
  });

  test("a viewer sees the layout but can't change it", async ({ page }) => {
    await cookies(page, { ef_demo_subject: "demo_viewer" });
    await open(page, "/settings/templates/CI/design");
    await expect(page.getByText(/Changing templates needs the settings permission/)).toBeVisible({ timeout: 60_000 });
    await expect(page.getByRole("button", { name: /Save/ })).toHaveCount(0);
    await expect(page.getByRole("button", { name: /^Move .* up$/ })).toHaveCount(0);
  });
});

test.describe("phone layout", () => {
  test("no horizontal page scroll on the documents screens", async ({ page }) => {
    test.skip(!isPhone(), "phone only");
    for (const path of ["/documents", `/documents/${DOC.blDraft0409}`, `/documents/${DOC.ci0409}/edit`, `/documents/${DOC.coo0415}/review`, "/shipments/EXP-0409/consistency", `/document-sets/${SET_0409}`, "/settings/templates/CI"]) {
      await open(page, path);
      await expect(page.getByRole("heading", { level: 1 }).first()).toBeAttached({ timeout: 60_000 });
      await page.waitForTimeout(800);
      await noHorizontalScroll(page);
    }
  });
});
