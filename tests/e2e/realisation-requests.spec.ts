import { expect, test, type Page } from "@playwright/test";

/**
 * #98: RLS-05 realisation requests. Mock mode: the synthetic workspace answers with the same shapes as the real API
 * (the real calls, If-Match and the bank's decision are covered by vitest).
 */

const cardTables = (page: Page) => (page.viewportSize()?.width ?? 1440) < 900;

async function noHorizontalScroll(page: Page) {
  expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(1);
}

test.describe("Realisation requests (RLS-05)", () => {
  test("an extension asked from the register's link is raised as a draft and listed", async ({ page }) => {
    test.skip(cardTables(page), "desktop flow");
    await page.goto("/payments/realisation/requests?new=1&kind=extension");
    const dialog = page.getByRole("dialog", { name: "Request extension or write-off" });
    await dialog.getByRole("combobox", { name: "Shipping bills" }).click();
    await page.getByRole("option").first().click();
    await page.keyboard.press("Escape");
    await dialog.getByLabel("New deadline asked for").fill("30 Dec 2031");
    await dialog.getByLabel("New deadline asked for").press("Tab");
    await dialog.getByLabel("Reason").fill("Buyer's bank holds the payment pending a compliance review.");
    await dialog.getByRole("button", { name: "Draft the letter" }).click();
    await expect(page.getByText(/drafted/).first()).toBeVisible();
    const row = page.getByRole("row", { name: /Draft/ }).first();
    await expect(row).toBeVisible();
    await page.getByRole("button", { name: /^Actions for RRQ/ }).first().click();
    await expect(page.getByRole("menuitem", { name: "Draft letter" })).toBeVisible();
    // The letter must exist before it can be sent.
    await expect(page.getByRole("menuitem", { name: "Send for approval" })).toHaveCount(0);
  });

  test("the list fits a phone with no sideways scroll", async ({ page }) => {
    await page.goto("/payments/realisation/requests");
    await expect(page.getByRole("heading", { name: "Extension or write-off" }).first()).toBeVisible();
    await noHorizontalScroll(page);
  });
});
