import { expect, test, type Page } from "@playwright/test";

/**
 * #488: record what the bank shows for a shipping bill, see it differ from our records, filter, and open a bill from a link
 * (the caution-risk alert's `declaration_id`). Mock mode, desktop and 390 px phone (the phone project).
 */

async function noHorizontalScroll(page: Page) {
  expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(1);
}

const visible = (page: Page, text: string | RegExp, exact = true) => page.getByText(text, { exact: typeof text === "string" ? exact : undefined }).filter({ visible: true });
const BILL_ID = "00000000-0000-4000-8061-000000000001"; // 4410275

test.describe("Bank view on the export proceeds countdown (#488)", () => {
  test("record the bank's view, see it differ, filter by it", async ({ page }) => {
    await page.goto("/payments/realisation/countdown");
    await visible(page, "4410275").first().click();
    const drawer = page.getByRole("dialog").filter({ has: page.getByRole("region", { name: "Chain", exact: true }) });
    await expect(drawer.getByText("Not checked with the bank", { exact: true })).toBeVisible();
    await drawer.getByRole("button", { name: "Record the bank's view", exact: true }).click();

    const dialog = page.getByRole("dialog", { name: "Record the bank's view", exact: true });
    await expect(dialog).toBeVisible();
    await dialog.getByRole("tab", { name: "Bank shows closed", exact: true }).click();
    await dialog.getByLabel(/^Note/).fill("Bank statement shows the bill closed");
    await expect(dialog.getByText("To change it, record a new answer; earlier answers stay in the history.", { exact: true })).toBeVisible();
    const box = await dialog.boundingBox();
    const viewport = page.viewportSize()!;
    if (viewport.width <= 500) expect(box!.width).toBeGreaterThanOrEqual(viewport.width - 2);
    await noHorizontalScroll(page);
    await dialog.getByRole("button", { name: "Save the bank's view", exact: true }).click();
    await expect(dialog).toBeHidden();

    // We still show the bill open, the bank shows it closed: the row says so.
    await expect(visible(page, /^Bank shows closed, checked /).first()).toBeVisible();
    await expect(visible(page, "Differs from our records").first()).toBeVisible();
    await noHorizontalScroll(page);

    // The filter keeps only the bills where the bank's view differs.
    await page.getByRole("button", { name: "Differs from the bank", exact: true }).click();
    await expect(page).toHaveURL(/differs=1/);
    await expect(visible(page, "4410275").first()).toBeVisible();
    await expect(visible(page, "4410560")).toHaveCount(0);
    await noHorizontalScroll(page);
  });

  test("a link with declaration_id opens that bill's drawer, and closing removes it", async ({ page }) => {
    await page.goto(`/payments/realisation/countdown?declaration_id=${BILL_ID}`);
    const drawer = page.getByRole("dialog").filter({ has: page.getByRole("region", { name: "Chain", exact: true }) });
    await expect(drawer).toBeVisible();
    await expect(page.getByText("Shipping bill 4410275 details", { exact: true }).first()).toBeVisible();
    await drawer.getByRole("button", { name: "Close", exact: true }).first().click();
    await expect(drawer).toBeHidden();
    await expect(page).not.toHaveURL(/declaration_id=/);
    await noHorizontalScroll(page);
  });

  test("an unknown bill shows the unavailable sentence in the drawer", async ({ page }) => {
    await page.goto("/payments/realisation/countdown?declaration_id=00000000-0000-4000-8061-000000000099");
    await expect(page.getByText("This record is no longer available.", { exact: true })).toBeVisible();
  });
});
