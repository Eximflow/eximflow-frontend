import AxeBuilder from "@axe-core/playwright";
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

test("past invoice text on the mobile agenda has readable contrast", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.clock.setFixedTime(new Date("2026-12-14T10:00:00Z"));
  await page.goto("/calendar?view=agenda&month=2026-12");
  const section = 'section[aria-labelledby="ag-2026-12-11"]';
  await expect(page.locator(section)).toContainText("INV-26-0362");
  await page.locator(section).scrollIntoViewIfNeeded();
  const scan = await new AxeBuilder({ page }).include(section).withRules(["color-contrast"]).analyze();
  expect(scan.violations).toEqual([]);
  expect(scan.incomplete).toEqual([]);
  expect(scan.passes.flatMap((r) => r.nodes).length).toBeGreaterThanOrEqual(5);
});
