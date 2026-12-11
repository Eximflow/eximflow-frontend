import { expect, test, type Page } from "@playwright/test";

/**
 * HOM-04 Owner dashboard (/dashboards/owner), mock mode, desktop and phone: open, switch the period, follow the
 * attention link; one column and no sideways scroll at 390 px; touch targets of 44 px or more on a phone.
 */

const isPhone = (page: Page) => (page.viewportSize()?.width ?? 1440) < 900;

async function noHorizontalScroll(page: Page) {
  const over = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
  expect(over).toBeLessThanOrEqual(1);
}

test.describe("owner dashboard", () => {
  test("opens with the month, blocks render and each money figure is per currency", async ({ page }) => {
    await page.goto("/dashboards/owner");
    await expect(page.getByRole("heading", { level: 1, name: "Owner dashboard", exact: true })).toBeAttached();
    await expect(page.getByRole("heading", { name: "Export turnover", exact: true })).toBeVisible();
    await expect(page.getByRole("tab", { name: "Month", exact: true })).toHaveAttribute("aria-selected", "true");
    const turnover = page.locator('[data-block="turnover"]');
    await expect(turnover.getByText("EUR 8,000.00", { exact: true })).toBeVisible();
    await expect(turnover.getByText("USD 24,000.00", { exact: true })).toBeVisible();
    await expect(turnover.getByText("≈ INR 27,84,000.00 at listed rates", { exact: true })).toBeVisible();
    await expect(page.locator('[data-block="top-buyers"]').getByRole("link", { name: "Northwind Trading GmbH", exact: true })).toBeVisible();
    await expect(page.locator('[data-block="pipeline"]').getByRole("link")).toHaveCount(5);
    await expect(page.locator('[data-block="rates"]').getByRole("heading", { name: "Rates used", exact: true })).toBeVisible();
    await noHorizontalScroll(page);
  });

  test("switching the period puts it in the URL and reloads the figures", async ({ page }) => {
    await page.goto("/dashboards/owner");
    await expect(page.getByRole("heading", { name: "Export turnover", exact: true })).toBeVisible();
    await page.getByRole("tab", { name: "Quarter", exact: true }).click();
    await expect(page).toHaveURL(/\/dashboards\/owner\?period=quarter$/);
    await expect(page.getByRole("tab", { name: "Quarter", exact: true })).toHaveAttribute("aria-selected", "true");
    await expect(page.locator('[data-block="turnover"]').getByText("USD 72,000.00", { exact: true })).toBeVisible();
    await page.getByRole("tab", { name: "Year", exact: true }).click();
    await expect(page).toHaveURL(/period=year/);
    await expect(page.locator('[data-block="turnover"]').getByText("USD 182,000.00", { exact: true }).first()).toBeVisible();
    // A reload keeps the period.
    await page.reload();
    await expect(page.getByRole("tab", { name: "Year", exact: true })).toHaveAttribute("aria-selected", "true");
  });

  test("the attention row links to the alerts page", async ({ page }) => {
    await page.goto("/dashboards/owner");
    const row = page.locator('[data-block="attention"]');
    await expect(row.getByText("2 critical", { exact: true })).toBeVisible();
    await expect(row.getByText("1 assigned to you", { exact: true })).toBeVisible();
    await row.getByRole("link", { name: "View alerts", exact: true }).click();
    await expect(page).toHaveURL(/\/alerts$/);
  });

  test("the nav lists Owner dashboard under Home", async ({ page }) => {
    test.skip(isPhone(page), "the sidebar is a drawer on a phone");
    await page.goto("/");
    await expect(page.getByRole("link", { name: "Owner dashboard", exact: true }).filter({ visible: true }).first()).toHaveAttribute("href", "/dashboards/owner");
  });

  test("on a phone the blocks stack in one column, links are 44 px tall and nothing scrolls sideways", async ({ page }) => {
    test.skip(!isPhone(page), "phone only");
    await page.goto("/dashboards/owner");
    await expect(page.getByRole("heading", { name: "Export turnover", exact: true })).toBeVisible();
    await noHorizontalScroll(page);
    // One column: every block starts at the same left edge.
    const lefts = await page.locator("[data-block]").evaluateAll((els) => els.map((e) => Math.round(e.getBoundingClientRect().left)));
    expect(new Set(lefts).size).toBe(1);
    // Touch targets inside the blocks.
    const small = await page.locator("[data-block] a").evaluateAll((els) =>
      els
        .filter((e) => (e as HTMLElement).offsetParent !== null)
        .map((e) => ({ text: (e.textContent ?? "").trim().slice(0, 30), h: Math.round(e.getBoundingClientRect().height) }))
        .filter((x) => x.h < 44),
    );
    expect(small).toEqual([]);
    // The period tabs use the design system's `hit` utility: the control stays small, its invisible ::after is 44 px.
    for (const name of ["Month", "Quarter", "Year"]) {
      const target = await page.getByRole("tab", { name, exact: true }).evaluate((el) => Math.max(el.getBoundingClientRect().height, Number.parseFloat(getComputedStyle(el, "::after").height) || 0));
      expect(target).toBeGreaterThanOrEqual(44);
    }
  });
});
