import { expect, test, type Page } from "@playwright/test";

/**
 * HOM-04 shipment profit card on the owner dashboard (/dashboards/owner), mock mode, desktop and phone: the card shows
 * the period's margin, the period tabs refetch it, a best-shipment link opens that shipment's money tab, and at 390 px
 * the card stacks with no sideways scroll and 44 px links.
 */

const isPhone = (page: Page) => (page.viewportSize()?.width ?? 1440) < 900;

async function noHorizontalScroll(page: Page) {
  const over = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
  expect(over).toBeLessThanOrEqual(1);
}

const card = (page: Page) => page.locator('[data-block="profit"]');

test.describe("owner dashboard: shipment profit", () => {
  test("the card shows the month's totals, counts and the best and worst shipments", async ({ page }) => {
    await page.goto("/dashboards/owner");
    await expect(card(page).getByRole("heading", { name: "Shipment profit", exact: true })).toBeVisible();
    await expect(card(page).getByText("INR 9,68,400.00", { exact: true })).toBeVisible();
    await expect(card(page).getByText("INR 76,50,000.00", { exact: true })).toBeVisible();
    await expect(card(page).getByText("12.66%", { exact: true })).toBeVisible();
    await expect(card(page).getByText("3 shipments · 1 provisional", { exact: true })).toBeVisible();
    await expect(card(page).getByRole("heading", { name: "Best shipments", exact: true })).toBeVisible();
    await expect(card(page).getByRole("heading", { name: "Worst shipments", exact: true })).toBeVisible();
    await expect(card(page).getByText("−INR 45,600.00", { exact: true }).first()).toBeVisible();
    await noHorizontalScroll(page);
  });

  test("switching the period refetches the card", async ({ page }) => {
    await page.goto("/dashboards/owner");
    await expect(card(page).getByText("This month", { exact: true })).toBeVisible();
    await page.getByRole("tab", { name: "Quarter", exact: true }).click();
    await expect(page).toHaveURL(/period=quarter$/);
    await expect(card(page).getByText("This quarter", { exact: true })).toBeVisible();
    await expect(card(page).getByText("INR 29,05,200.00", { exact: true })).toBeVisible();
    await expect(card(page).getByText("9 shipments · 3 provisional", { exact: true })).toBeVisible();
  });

  test("a best-shipment link opens that shipment's money tab", async ({ page }) => {
    await page.goto("/dashboards/owner");
    const link = card(page).locator('[data-profit-list="best"]').getByRole("link", { name: /EXP-0418/ });
    await expect(link).toHaveAttribute("href", /^\/shipments\/[^/]+\/money$/);
    await link.click();
    await expect(page).toHaveURL(/\/shipments\/[^/]+\/money$/);
  });

  test("on a phone the card stacks, links are 44 px tall and nothing scrolls sideways", async ({ page }) => {
    test.skip(!isPhone(page), "phone only");
    await page.goto("/dashboards/owner");
    await expect(card(page).getByRole("heading", { name: "Shipment profit", exact: true })).toBeVisible();
    await noHorizontalScroll(page);
    // Totals, then best, then worst, top to bottom.
    const tops = await Promise.all(
      ["[data-profit-totals]", '[data-profit-list="best"]', '[data-profit-list="worst"]'].map((s) => card(page).locator(s).evaluate((e) => Math.round(e.getBoundingClientRect().top))),
    );
    expect(tops[0]).toBeLessThan(tops[1]);
    expect(tops[1]).toBeLessThan(tops[2]);
    const small = await card(page)
      .locator("a")
      .evaluateAll((els) => els.map((e) => ({ text: (e.textContent ?? "").trim().slice(0, 30), h: Math.round(e.getBoundingClientRect().height) })).filter((x) => x.h < 44));
    expect(small).toEqual([]);
  });
});
