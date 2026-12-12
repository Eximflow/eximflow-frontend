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
    await row.getByRole("button", { name: /^Actions for RRQ/ }).click();
    await expect(page.getByRole("menuitem", { name: "Draft letter" })).toBeVisible();
    // The letter must exist before it can be sent.
    await expect(page.getByRole("menuitem", { name: "Send for approval" })).toHaveCount(0);
  });

  test("a drafted letter goes to the synthetic bank for approval (the Send dialog completes in demo mode)", async ({ page }) => {
    test.skip(cardTables(page), "desktop flow");
    await page.goto("/payments/realisation/requests?new=1&kind=extension");
    const raise = page.getByRole("dialog", { name: "Request extension or write-off" });
    await raise.getByRole("combobox", { name: "Shipping bills" }).click();
    await page.getByRole("option").first().click();
    await page.keyboard.press("Escape");
    await raise.getByLabel("New deadline asked for").fill("30 Dec 2031");
    await raise.getByLabel("New deadline asked for").press("Tab");
    await raise.getByLabel("Reason").fill("Buyer's bank holds the payment pending a compliance review.");
    await raise.getByRole("button", { name: "Draft the letter" }).click();
    const row = page.getByRole("row").filter({ has: page.getByText("Draft", { exact: true }) }).first();
    await expect(row).toBeVisible();
    // Drafting the letter opens it; come back to the list (client-side, so the demo data stays).
    await row.getByRole("button", { name: /^Actions for RRQ/ }).click();
    await page.getByRole("menuitem", { name: "Draft letter" }).click();
    await expect(page).toHaveURL(/\/documents\//, { timeout: 30_000 });
    await page.goBack();
    const drafted = page.getByRole("row").filter({ has: page.getByText("Draft", { exact: true }) }).first();
    await drafted.getByRole("button", { name: /^Actions for RRQ/ }).click();
    await page.getByRole("menuitem", { name: "Send for approval" }).click();
    const dialog = page.getByRole("dialog", { name: /^Send RRQ.* to the bank$/ });
    await dialog.getByRole("combobox", { name: "Bank", exact: true }).click();
    await page.getByRole("option", { name: /Sample Harbour Bank/ }).click();
    await dialog.getByRole("combobox", { name: "Send to", exact: true }).click();
    await page.getByRole("option", { name: /Sample Trade Finance Desk/ }).click();
    await page.keyboard.press("Escape");
    await dialog.getByRole("button", { name: "Send for approval", exact: true }).click();
    await expect(dialog).toBeHidden();
    await expect(page.getByText("Sent for approval", { exact: true }).first()).toBeVisible();
    await expect(page.getByRole("row", { name: /Waiting for approval/ }).first()).toBeVisible();
  });

  test("the request already sent to the bank can have the bank's answer recorded", async ({ page }) => {
    test.skip(cardTables(page), "desktop flow");
    await page.goto("/payments/realisation/requests");
    const row = page.getByRole("row", { name: /Sent to the bank/ }).first();
    await row.getByRole("button", { name: /^Actions for RRQ/ }).click();
    await page.getByRole("menuitem", { name: "Record approval" }).click();
    const dialog = page.getByRole("dialog", { name: "Record approval" });
    await dialog.getByLabel(/Bank's reference/).fill("SYN-AD-7781");
    await dialog.getByRole("button", { name: "Record approval" }).click();
    await expect(dialog).toBeHidden();
    await expect(page.getByRole("row", { name: /Approved by the bank/ }).first()).toBeVisible();
  });

  test("the list fits a phone with no sideways scroll", async ({ page }) => {
    await page.goto("/payments/realisation/requests");
    await expect(page.getByRole("heading", { name: "Extension or write-off" }).first()).toBeVisible();
    await noHorizontalScroll(page);
  });
});
