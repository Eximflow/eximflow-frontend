import { expect, test, type Page } from "@playwright/test";

/**
 * #353: RLS-01 Countdown, the open shipping bills with their chain, days left and risk band. Mock mode: the synthetic
 * workspace answers with the same shapes as the real API (the real calls are covered by vitest).
 */

async function noHorizontalScroll(page: Page) {
  expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(1);
}

const bill = (page: Page, number: string) => page.getByText(number, { exact: true }).filter({ visible: true }).first();

test.describe("Export proceeds countdown (RLS-01)", () => {
  test("the Countdown tab lists the open bills and the band chips filter them", async ({ page }) => {
    await page.goto("/payments/realisation");
    await page.getByRole("link", { name: "Countdown", exact: true }).filter({ visible: true }).first().click();
    await expect(page).toHaveURL(/\/payments\/realisation\/countdown$/);
    await expect(bill(page, "4410275")).toBeVisible();
    await expect(page.getByText("276 days overdue", { exact: true }).filter({ visible: true }).first()).toBeVisible();

    const chips = page.getByRole("group", { name: "Filter by risk band" });
    await chips.getByRole("button", { name: /^Overdue/ }).click();
    await chips.getByRole("button", { name: /^Caution-list risk/ }).click();
    await expect(page).toHaveURL(/band=overdue&band=caution/);
    await expect(bill(page, "4410275")).toBeVisible();
    await expect(bill(page, "4408800")).toBeVisible();
    await expect(page.getByText("4410981", { exact: true }).filter({ visible: true })).toHaveCount(0);
    await noHorizontalScroll(page);
  });

  test("open a bill, draft an extension and land on the new request", async ({ page }) => {
    await page.goto("/payments/realisation/countdown");
    await bill(page, "4410275").click();
    const drawer = page.getByRole("dialog").filter({ hasText: "Chain" });
    await expect(drawer.getByRole("region", { name: "Chain" })).toBeVisible();
    await drawer.getByRole("button", { name: "Draft extension" }).click();
    const dialog = page.getByRole("dialog", { name: "Request extension or write-off" });
    await expect(dialog.getByLabel(/^Reason/)).toHaveValue(/4410275/);
    await dialog.getByRole("button", { name: "Draft the letter" }).click();
    await expect(page).toHaveURL(/\/payments\/realisation\/requests\?id=/);
    await expect(page.getByRole("row", { name: /Draft/ }).or(page.getByText(/RRQ-/).first()).first()).toBeVisible();
  });

  test("the layout fits a phone and the laptop with no sideways scroll", async ({ page }) => {
    await page.goto("/payments/realisation/countdown");
    await expect(bill(page, "4410275")).toBeVisible();
    await noHorizontalScroll(page);
    await page.setViewportSize({ width: 390, height: 800 });
    await expect(bill(page, "4410275")).toBeVisible();
    await noHorizontalScroll(page);
  });
});
