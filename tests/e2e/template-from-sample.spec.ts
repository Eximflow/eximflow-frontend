import { expect, test, type Page } from "@playwright/test";

/**
 * #238 Template from a sample (TPL-02, TPL-04), mock mode: upload a sample on the template page, land in the designer
 * on the drafted template with its unmapped values, map one, save, turn it on. Desktop shows the panel beside the page;
 * a 390 px phone has a "N values to map" button that opens it as a sheet.
 */
test.setTimeout(180_000);

const base = () => test.info().project.use.baseURL ?? "http://localhost:3100";
const narrow = (page: Page) => (page.viewportSize()?.width ?? 1440) < 1024;

test.beforeEach(async ({ page }) => {
  const { hostname } = new URL(base());
  await page.context().addCookies([{ name: "ef_demo_subject", value: "demo_owner", domain: hostname, path: "/" }]);
});

async function noHorizontalScroll(page: Page) {
  const over = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
  expect(over).toBeLessThanOrEqual(1);
}

test("upload a sample, review what could not be mapped, add one field, save, turn the template on", async ({ page }) => {
  await page.goto("/settings/templates/CI", { timeout: 120_000 });
  await page.getByRole("button", { name: "Create from a sample", exact: true }).filter({ visible: true }).first().click({ timeout: 60_000 });
  const dialog = page.getByRole("dialog", { name: "Create a template from a sample", exact: true });
  await expect(dialog).toBeVisible();
  if (narrow(page)) await noHorizontalScroll(page);
  await dialog.locator('input[type="file"]').setInputFiles({ name: "alnoor-invoice.pdf", mimeType: "application/pdf", buffer: Buffer.from("%PDF-1.4 sample") });
  await dialog.getByLabel("Name (optional)", { exact: true }).fill("Demo Noor Trading invoice format");
  await dialog.getByRole("button", { name: "Create template", exact: true }).click();

  // The designer opens on the drafted template, switched off, with the values to map.
  await expect(page).toHaveURL(/\/settings\/templates\/ci\/design\?template=[^&]+&sample_run=/, { timeout: 60_000 });
  await expect(page.getByText("Drafted from your sample · Off")).toBeVisible({ timeout: 60_000 });
  if (narrow(page)) {
    const trigger = page.getByRole("button", { name: "2 values to map", exact: true });
    await expect(trigger).toBeVisible();
    await trigger.click();
    const add = page.getByRole("button", { name: "Add as field", exact: true }).filter({ visible: true }).first();
    expect((await add.boundingBox())!.height).toBeGreaterThanOrEqual(43);
  }
  await expect(page.getByText("Container seal no. as per BL").filter({ visible: true }).first()).toBeVisible({ timeout: 30_000 });
  await page.getByRole("button", { name: "Add as field", exact: true }).filter({ visible: true }).first().click();
  await page.getByRole("combobox", { name: "Field", exact: true }).filter({ visible: true }).click();
  await page.getByRole("option").filter({ visible: true }).first().click();
  await page.getByRole("button", { name: "Add", exact: true }).filter({ visible: true }).click();
  await expect(page.getByText(/^Added to /).filter({ visible: true }).first()).toBeVisible();
  if (narrow(page)) {
    await page.getByRole("button", { name: "Close", exact: true }).filter({ visible: true }).first().click();
    await noHorizontalScroll(page);
  }

  // Not saved yet: turning it on waits for the save.
  await expect(page.getByRole("button", { name: "Turn on", exact: true })).toBeDisabled();
  await expect(page.getByText("Save your changes first")).toBeVisible();
  await page.getByRole("button", { name: /^Save( layout)?$/ }).filter({ visible: true }).first().click();
  await expect(page.getByText("Saved Demo Noor Trading invoice format")).toBeVisible({ timeout: 30_000 });
  await expect(page.getByRole("button", { name: "Turn on", exact: true })).toBeEnabled();
  await page.getByRole("button", { name: "Turn on", exact: true }).click();
  await expect(page.getByText("Demo Noor Trading invoice format is on")).toBeVisible({ timeout: 30_000 });
  await expect(page.getByText("Drafted from your sample · Off")).toHaveCount(0);
});
