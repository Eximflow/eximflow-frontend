import { expect, test, type Page } from "@playwright/test";

/** Tax treatment and e-invoice reference on a draft invoice (BM-132), mock mode (India pack exporter, buyer abroad). */

async function openDraft(page: Page) {
  await page.goto("/payments/invoices?q=ANT/PO/2644");
  await page.locator('a[href^="/payments/invoices/"]').first().click();
  await expect(page).toHaveURL(/\/payments\/invoices\/[0-9a-f-]+/);
  await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
}

test.describe("invoice tax treatment", () => {
  test("AC1/AC2 default treatment is preselected and can be changed", async ({ page }) => {
    await openDraft(page);
    const field = page.getByRole("combobox", { name: /Tax treatment/ });
    await expect(field).toContainText("Export under LUT");
    await expect(page.getByText(/SUPPLY MEANT FOR EXPORT UNDER LETTER OF UNDERTAKING/)).toBeVisible();
    await field.click();
    await expect(page.getByRole("option", { name: /Domestic supply/ })).toBeDisabled();
    await page.getByRole("option", { name: /Export with IGST paid/ }).click();
    await expect(field).toContainText("Export with IGST paid");
    await expect(page.getByText("Rule to verify")).toBeVisible();
  });

  test("AC3/AC4 issuing with an expired LUT explains why; the e-invoice reference is saved from the dialog", async ({ page }) => {
    // The demo seller's LUT is live by default; expire it for this test (lib/api/invoices/tax.ts mockFinalizeCheck).
    await page.addInitScript(() => {
      (window as unknown as { __efMockLutValidTo: string }).__efMockLutValidTo = "2026-03-31";
    });
    await openDraft(page);
    await page.getByRole("button", { name: /Finalise invoice/ }).first().click();
    await page.getByRole("dialog").getByRole("button", { name: "Finalise and lock" }).click();
    const alert = page.getByRole("alert").filter({ hasText: "Can't issue yet" });
    await expect(alert).toContainText("LUT registration expired on 31 Mar 2026");
    await expect(alert.getByRole("link", { name: "Update registrations" })).toHaveAttribute("href", "/settings/registrations");
    await page.getByRole("button", { name: "Add e-invoice reference" }).click();
    const dialog = page.getByRole("dialog");
    await dialog.getByLabel(/^Reference/).fill("nope");
    await dialog.getByRole("button", { name: "Save reference" }).click();
    await expect(dialog.getByText(/doesn't look like a IRN reference/)).toBeVisible();
    await dialog.getByLabel(/^Reference/).fill("a".repeat(64));
    await dialog.getByRole("button", { name: "Save reference" }).click();
    await expect(page.getByText("E-invoice reference saved.")).toBeVisible();
  });

  test("AC7 no horizontal scroll at the viewport", async ({ page }) => {
    await openDraft(page);
    await expect(page.getByRole("combobox", { name: /Tax treatment/ })).toBeVisible();
    const over = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
    expect(over).toBeLessThanOrEqual(1);
  });
});
