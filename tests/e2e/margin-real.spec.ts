import { expect, test, type Page } from "@playwright/test";

/** MRG-01 on the generated margin shape (mock mode serves the same shape as the API): percentages with two decimals, provisional reasons, 390 px layout. */

const isPhone = (page: Page) => (page.viewportSize()?.width ?? 1440) < 768;

test.describe("margin screen (MRG-01)", () => {
  test("shows costed and actual margin with percentages to two decimals and no horizontal scroll", async ({ page }) => {
    await page.goto("/payments/margin");
    await expect(page.getByText("Costed margin")).toBeVisible();
    await expect(page.getByText("Actual margin")).toBeVisible();
    await expect(page.getByText(/^-?\d+\.\d{2}%$/).first()).toBeVisible();
    const over = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
    expect(over).toBeLessThanOrEqual(1);
    if (isPhone(page)) await expect(page.getByRole("list", { name: "Shipment margin" })).toBeVisible();
  });

  test("a provisional result lists its reasons in plain words", async ({ page }) => {
    // EXP-0413 is still open: unpaid invoices, uncredited incentives and unbilled costs.
    await page.goto("/payments/margin?shipment=00000000-0000-4000-8003-000000000003");
    const banner = page.getByTestId("margin-provisional");
    await expect(banner).toBeVisible();
    await expect(banner).toContainText("Payment or realisation still pending");
    await expect(banner).toContainText("Invoices still unpaid");
    await expect(banner).toContainText("Costs not billed yet");
  });
});
