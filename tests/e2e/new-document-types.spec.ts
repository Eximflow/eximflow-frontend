import { expect, test, type Page } from "@playwright/test";

/**
 * The seven new shipment documents in the generate dialog (DOC-03): the India-only ones for an Indian company, the
 * purpose of a letter to the AD bank, and a refusal that says what to fix. Desktop and phone, mock mode: every full
 * navigation starts the demo afresh.
 */

const SHIP_0409 = "a0f9a879-d440-4380-abb9-5c2bfa895b52";
// The demo shipment ids are deterministic: DOCUMENTS_MOCK_IDS.shipment("EXP-0409" | "EXP-0430") in lib/api/documents/mock/ids.ts.
// EXP-0430 is not booked yet (no carrier, no forwarder), so the shipper's letter of instruction is refused for it.
const SHIP_0430 = "a1f76b75-cb39-4990-b4c0-ef9be98b7f26";

test.setTimeout(180_000);

const base = () => test.info().project.use.baseURL ?? "http://localhost:3100";
const isPhone = () => test.info().project.name === "phone";

test.beforeEach(async ({ page }) => {
  const { hostname } = new URL(base());
  await page.context().addCookies([{ name: "ef_demo_subject", value: "demo_owner", domain: hostname, path: "/" }]);
});

async function noHorizontalScroll(page: Page) {
  const over = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
  expect(over).toBeLessThanOrEqual(1);
}

async function openDialog(page: Page, shipment: string) {
  await page.goto(`/documents?generate=1&shipment=${shipment}`, { timeout: 120_000 });
  const dialog = page.getByRole("dialog", { name: "Generate document" });
  await expect(dialog).toBeVisible({ timeout: 60_000 });
  return dialog;
}

async function pick(page: Page, picker: ReturnType<Page["getByRole"]>, option: string | RegExp) {
  await picker.click();
  await page.getByRole("option", { name: option }).click();
}

test.describe("new document types in the generate dialog", () => {
  test("an Indian company drafts a letter to the AD bank for a purpose", async ({ page }) => {
    const dialog = await openDialog(page, SHIP_0409);
    const type = dialog.getByRole("combobox", { name: /^Document/ });

    // the seven are listed for a company in India
    await type.click();
    const listbox = page.getByRole("listbox");
    for (const name of ["Customs invoice", "Shipper's letter of instruction", "Non-hazardous cargo declaration", "Wood packaging declaration", "Export value declaration", "Letter of authority to the customs broker", "Letter to the AD bank"]) {
      await expect(listbox.getByRole("option", { name: new RegExp(`^${name}`) })).toHaveCount(1);
    }
    await listbox.getByRole("option", { name: /^Letter to the AD bank/ }).click();

    const purpose = dialog.getByRole("combobox", { name: /Purpose/ });
    await expect(purpose).toBeVisible();
    await expect(dialog.getByRole("button", { name: /^Draft Letter to the AD bank/ })).toBeDisabled();
    await pick(page, purpose, "Bill submission");
    await expect(dialog.getByRole("button", { name: /^Draft Letter to the AD bank/ })).toBeEnabled();

    // 390 px: nothing scrolls sideways, and the type and purpose fields are as wide as the form with 44 px targets
    await noHorizontalScroll(page);
    if (isPhone()) {
      for (const field of [type, purpose]) {
        const box = await field.boundingBox();
        const form = await dialog.locator("form").boundingBox();
        expect(box!.height).toBeGreaterThanOrEqual(44);
        expect(Math.abs(box!.width - form!.width)).toBeLessThanOrEqual(2);
      }
    }

    await dialog.getByRole("button", { name: /^Draft Letter to the AD bank/ }).click();
    await expect(page).toHaveURL(/\/documents\/[0-9a-f-]+\/edit/, { timeout: 30_000 });
  });

  test("a refusal says what to fix and links to it", async ({ page }) => {
    const dialog = await openDialog(page, SHIP_0430);
    await pick(page, dialog.getByRole("combobox", { name: /^Document/ }), /^Shipper's letter of instruction/);
    const alert = dialog.getByRole("alert");
    await expect(alert).toContainText("neither a forwarder nor a booked carrier", { timeout: 30_000 });
    const link = alert.getByRole("link", { name: "Open the shipment's parties" });
    await expect(link).toHaveAttribute("href", `/shipments/${SHIP_0430}/parties`);
    await noHorizontalScroll(page);
    await expect(dialog).toBeVisible();
  });
});
