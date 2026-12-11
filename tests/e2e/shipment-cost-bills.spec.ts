import { expect, test, type Page } from "@playwright/test";

/**
 * #79: CST-01 "Shipment costs" segment, CST-02 the cost bill, SHP-03i the shipment Money tab's costs. Mock mode:
 * the synthetic workspace answers with the same shapes as the real API (the real calls are covered by vitest).
 */

const isPhone = (page: Page) => (page.viewportSize()?.width ?? 1440) < 768;
const cardTables = (page: Page) => (page.viewportSize()?.width ?? 1440) < 900;

async function noHorizontalScroll(page: Page) {
  expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(1);
}

test.describe("Shipment cost bills (CST-01, CST-02, SHP-03i)", () => {
  test("the Shipment costs segment lists the cost bills and opens one with its lines and charges", async ({ page }) => {
    await page.goto("/payments/costs");
    await expect(page.getByRole("tab", { name: "Shipment costs" })).toHaveAttribute("aria-selected", "true");
    await expect(page.getByText("BWF/26/1187").first()).toBeVisible();
    if (isPhone(page)) {
      await noHorizontalScroll(page);
      return;
    }
    await page.getByText("BWF/26/1187").first().click();
    const drawer = page.getByRole("dialog", { name: /BWF\/26\/1187/ });
    await expect(drawer.getByText("Ocean freight Nhava Sheva").first()).toBeVisible();
    await expect(drawer.getByText("Still to pay").first()).toBeVisible();
  });

  test("a bill is added with its charges split across two shipments, then shows in the list", async ({ page }) => {
    test.skip(cardTables(page), "desktop flow");
    await page.goto("/payments/costs?new=1");
    const dialog = page.getByRole("dialog", { name: "Add vendor bill" });
    await dialog.getByLabel("Vendor").click();
    await page.getByRole("option").first().click();
    await dialog.getByLabel("Bill no.").fill("E2E-COST-79");
    const amount = dialog.getByLabel("Amount").first();
    await amount.click();
    await amount.fill("1000");
    await dialog.getByRole("button", { name: "Add shipment" }).click();
    await dialog.getByRole("button", { name: "Add shipment" }).click();
    const shipments = dialog.getByRole("combobox", { name: /Shipment/ });
    await shipments.nth(0).click();
    await page.getByRole("option").nth(0).click();
    await shipments.nth(1).click();
    await page.getByRole("option").nth(1).click();
    await dialog.getByRole("button", { name: "Split evenly" }).click();
    await dialog.getByRole("button", { name: "Add bill" }).click();
    await expect(dialog).toBeHidden();
    await expect(page.getByText("E2E-COST-79").first()).toBeVisible();
  });

  test("the shipment Money tab shows costed vs actual per category with totals in the base currency", async ({ page }) => {
    await page.goto("/shipments/EXP-0418/money");
    await expect(page.getByRole("heading", { level: 1, name: "EXP-0418" })).toBeVisible({ timeout: 30_000 });
    const costs = page.getByRole("table", { name: "Costs" });
    await expect(costs).toBeVisible();
    await expect(costs.getByText(/^Freight/).first()).toBeVisible();
    await expect(costs.getByText(/^Port charges/).first()).toBeVisible();
    await expect(costs.getByTestId("cost-totals")).toContainText("INR");
    await noHorizontalScroll(page);
  });

  test("Hidden for your role: operations sees the tab without amounts", async ({ page }) => {
    const base = test.info().project.use.baseURL ?? "http://localhost:3100";
    await page.context().addCookies([{ name: "ef_demo_subject", value: "demo_ops", url: base }]);
    await page.goto("/shipments/EXP-0418/money");
    await expect(page.getByRole("heading", { level: 1, name: "EXP-0418" })).toBeVisible({ timeout: 30_000 });
    await expect(page.getByText("Hidden for your role").first()).toBeVisible();
  });
});
