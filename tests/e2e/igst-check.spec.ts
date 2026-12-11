import { expect, test, type Page } from "@playwright/test";

/**
 * INC-04 IGST refund check (mock mode, the same screen the real API serves): upload the month's GSTR-1 JSON, read the
 * match (two matched, one invoice-number mismatch with SB005, one missing, one not in our records), open the diff,
 * 390 px layout. The mock seeds the previous workspace month, which is the page's default month.
 */

const phone = (page: Page) => (page.viewportSize()?.width ?? 1440) < 900;
const gstr1 = (note: string) => ({ name: "gstr1.json", mimeType: "application/json", buffer: Buffer.from(JSON.stringify({ gstin: "24AAACE1234F1Z5", note })) });

test.describe("IGST refund check (INC-04)", () => {
  test("upload a GSTR-1 and see the match", async ({ page }) => {
    await page.goto("/payments/incentives/igst-check");
    await expect(page.getByRole("heading", { level: 1, name: "IGST refund check" })).toBeVisible();
    await expect(page.getByText("Version 1", { exact: false }).first()).toBeVisible();
    await expect(page.getByText("7801234").first()).toBeVisible();

    await page.locator('input[type="file"]').setInputFiles(gstr1("e2e"));
    await expect(page.getByText("Replaces version 1; the earlier version is kept.")).toBeVisible();
    await page.getByRole("button", { name: "Upload GSTR-1" }).click();
    await expect(page.getByText("GSTR-1 uploaded as version 2.")).toBeVisible();
    await expect(page.getByText("Earlier versions (1)")).toBeVisible();
    await expect(page.getByText("7801234").first()).toBeVisible();

    // the same file again is already the current version
    await page.locator('input[type="file"]').setInputFiles(gstr1("e2e"));
    await page.getByRole("button", { name: "Upload GSTR-1" }).click();
    await expect(page.getByText("This file is already the current version.")).toBeVisible();
  });

  test("a file that is not JSON is refused before upload", async ({ page }) => {
    await page.goto("/payments/incentives/igst-check");
    await page.locator('input[type="file"]').setInputFiles({ name: "gstr1.xlsx", mimeType: "application/vnd.ms-excel", buffer: Buffer.from("x") });
    await expect(page.getByRole("alert").filter({ hasText: "gstr1.xlsx" })).toBeVisible();
    await expect(page.getByRole("button", { name: "Upload GSTR-1" })).toBeDisabled();
  });

  test("filter to mismatches and open the diff", async ({ page }) => {
    await page.goto("/payments/incentives/igst-check");
    await page.getByRole("button", { name: /^Mismatch\b/ }).click();
    await expect(page.getByText("7801234").first()).toBeVisible();
    await expect(page.getByText("7801240")).toHaveCount(0);
    await page.getByText("7801234").first().click();
    const panel = page.getByRole("dialog", { name: "Shipping bill 7801234" });
    await expect(panel.getByText("EXP/26-27/14", { exact: true })).toBeVisible();
    await expect(panel.getByText("EXP/26-27/041", { exact: true })).toBeVisible();
    await expect(panel.getByText("SB005", { exact: true })).toBeVisible();
    await expect(panel.getByText(/Amend the invoice number in GSTR-1 Table 9A/)).toBeVisible();
    await expect(panel.getByRole("link", { name: "Open shipment" })).toBeVisible();
    await expect(panel.getByRole("link", { name: "Open claim" })).toBeVisible();
  });

  test("390 px layout", async ({ page }) => {
    test.skip(!phone(page), "phone layout");
    await page.goto("/payments/incentives/igst-check");
    await expect(page.getByText("7801234").first()).toBeVisible();
    // the table is cards: no table header row, and the page does not scroll sideways
    await expect(page.getByRole("columnheader")).toHaveCount(0);
    expect(await page.evaluate(() => document.documentElement.scrollWidth > document.documentElement.clientWidth)).toBe(false);
    await page.getByText("7801234").first().click();
    const panel = page.getByRole("dialog", { name: "Shipping bill 7801234" });
    await expect(panel.getByText("SB005", { exact: true })).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth > document.documentElement.clientWidth)).toBe(false);
  });
});
