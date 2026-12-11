import { expect as baseExpect, test, type Page } from "@playwright/test";

const expect = baseExpect.configure({ timeout: 15_000 });
test.describe.configure({ timeout: 90_000 });

/**
 * INC-01/02 (#254), mock mode: a claim whose amount was filled from the filed shipping bill says so, a status-only
 * save keeps that source, and typing a new amount warns first. Runs on desktop and at 390 px (no sideways scroll).
 */

const isPhone = (page: Page) => (page.viewportSize()?.width ?? 1440) < 768;

test("the claimed amount shows where it came from", async ({ page }) => {
  await page.goto("/payments/incentives");
  await expect(page.locator("[data-screen]").first()).toBeVisible();
  await expect(page.getByText(/^From shipping bill \d+/).first()).toBeVisible();
  await expect(page.getByText("Typed", { exact: true }).first()).toBeVisible();
  if (isPhone(page)) {
    const over = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
    expect(over).toBeLessThanOrEqual(1);
  }
});

test("a status-only update keeps the source; typing an amount shows the hint first", async ({ page }) => {
  await page.goto("/payments/incentives");
  await page.getByText(/^From shipping bill \d+/).first().click();
  const dlg = page.getByRole("dialog");
  await expect(dlg.getByText(/Typing an amount replaces/)).toHaveCount(0);
  await dlg.getByLabel(/^Claimed/).fill("100");
  await expect(dlg.getByText(/Typing an amount replaces the shipping bill's/)).toBeVisible();
  await dlg.getByRole("button", { name: "Cancel" }).click();
  await expect(dlg).toBeHidden();

  await page.getByText(/^From shipping bill \d+/).first().click();
  await page.getByRole("dialog").getByLabel(/^Notes/).fill("Chased the broker");
  await page.getByRole("dialog").getByRole("button", { name: "Save claim" }).click();
  await expect(page.getByRole("dialog")).toBeHidden();
  await expect(page.getByText(/^From shipping bill \d+/).first()).toBeVisible();
});
