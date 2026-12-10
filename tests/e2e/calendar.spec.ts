import { expect, test, type Page } from "@playwright/test";

/** CAL-01 in mock mode: the agenda renders deadlines from the calendar operation; no horizontal scroll at phone width. */

test.describe("deadlines calendar", () => {
  test("agenda renders events and does not scroll sideways", async ({ page }: { page: Page }) => {
    await page.goto("/calendar?view=agenda");
    await expect(page.getByRole("heading", { level: 1 })).toBeVisible({ timeout: 30_000 });
    await expect(page.getByText("SI cut-off").first()).toBeVisible({ timeout: 30_000 });
    const over = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
    expect(over).toBeLessThanOrEqual(1);
  });
});
