import { expect, test, type Page } from "@playwright/test";

/**
 * INC-04 IGST refund check (mock mode, the same screen the real API serves): upload the month's GSTR-1 JSON, read the
 * match (two matched, one invoice-number mismatch with SB005, one missing, one with no return for its GSTIN, one not in
 * our records), open the diff, 390 px layout. The mock seeds the previous workspace month, which is the page's default.
 */

const phone = (page: Page) => (page.viewportSize()?.width ?? 1440) < 900;
/** A text rendered once per layout: exact, and only the copy that is on screen. */
const text = (page: Page, value: string) => page.getByText(value, { exact: true }).filter({ visible: true });
const fileInput = (page: Page) => page.locator('input[type="file"]');

/** The month the mock seeds: the workspace's previous calendar month, as MMYYYY for a GSTR-1's `fp`. */
async function seededFp(page: Page): Promise<string> {
  const label = await page.getByRole("heading", { level: 2, name: /^GSTR-1 for / }).textContent();
  const d = new Date(`1 ${label!.replace("GSTR-1 for ", "")} UTC`);
  return `${String(d.getUTCMonth() + 1).padStart(2, "0")}${d.getUTCFullYear()}`;
}
const gstr1 = (fp: string, note: string) => ({ name: "gstr1.json", mimeType: "application/json", buffer: Buffer.from(JSON.stringify({ fp, gstin: "24AAACE1234F1Z5", note })) });

test.describe("IGST refund check (INC-04)", () => {
  test("upload a GSTR-1 and see the match", async ({ page }) => {
    await page.goto("/payments/incentives/igst-check");
    await expect(page.getByRole("heading", { level: 1, name: "IGST refund check", exact: true })).toBeVisible();
    await expect(text(page, "7801234")).toBeVisible();
    const fp = await seededFp(page);

    await fileInput(page).setInputFiles(gstr1(fp, "e2e"));
    await expect(text(page, "Replaces version 1; the earlier version is kept.")).toBeVisible();
    await page.getByRole("button", { name: "Upload GSTR-1", exact: true }).click();
    await expect(text(page, "GSTR-1 uploaded as version 2.")).toBeVisible();
    await expect(text(page, "Earlier versions (1)")).toBeVisible();
    await expect(text(page, "7801234")).toBeVisible();

    // the same file again is already the current version
    await fileInput(page).setInputFiles(gstr1(fp, "e2e"));
    await page.getByRole("button", { name: "Upload GSTR-1", exact: true }).click();
    await expect(text(page, "This file is already the current version.")).toBeVisible();
  });

  test("a file that is not JSON is refused before upload", async ({ page }) => {
    await page.goto("/payments/incentives/igst-check");
    await fileInput(page).setInputFiles({ name: "gstr1.xlsx", mimeType: "application/vnd.ms-excel", buffer: Buffer.from("x") });
    await expect(page.getByRole("alert").filter({ hasText: "gstr1.xlsx" }).filter({ visible: true })).toBeVisible();
    await expect(page.getByRole("button", { name: "Upload GSTR-1", exact: true })).toBeDisabled();
  });

  test("filter to mismatches and open the diff", async ({ page }) => {
    await page.goto("/payments/incentives/igst-check");
    await expect(page.getByRole("button", { name: /^No GSTR-1 uploaded\s*1$/ })).toBeVisible();
    await page.getByRole("button", { name: /^Mismatch\s*1$/ }).click();
    await expect(text(page, "7801234")).toBeVisible();
    await expect(text(page, "7801240")).toHaveCount(0);
    await text(page, "7801234").click();
    const panel = page.getByRole("dialog", { name: "Shipping bill 7801234", exact: true });
    await expect(panel.getByText("EXP/26-27/14", { exact: true })).toBeVisible();
    await expect(panel.getByText("EXP/26-27/041", { exact: true })).toBeVisible();
    await expect(panel.getByText("SB005", { exact: true })).toBeVisible();
    await expect(panel.getByText(/^Amend the invoice number in GSTR-1 Table 9A/)).toBeVisible();
    await expect(panel.getByRole("link", { name: "Open shipment", exact: true })).toBeVisible();
    await expect(panel.getByRole("link", { name: "Open claim", exact: true })).toBeVisible();
  });

  test("a shipping bill whose GSTIN has no return names the GSTIN", async ({ page }) => {
    await page.goto("/payments/incentives/igst-check");
    await text(page, "7801250").click();
    const panel = page.getByRole("dialog", { name: "Shipping bill 7801250", exact: true });
    await expect(panel.getByText("GSTIN 27AAACE9999F1Z2", { exact: true })).toBeVisible();
  });

  test("390 px layout", async ({ page }) => {
    test.skip(!phone(page), "phone layout");
    await page.goto("/payments/incentives/igst-check");
    await expect(text(page, "7801234")).toBeVisible();
    // the table is cards: no table header row, and the page does not scroll sideways
    await expect(page.getByRole("columnheader")).toHaveCount(0);
    expect(await page.evaluate(() => document.documentElement.scrollWidth > document.documentElement.clientWidth)).toBe(false);
    await text(page, "7801234").click();
    const panel = page.getByRole("dialog", { name: "Shipping bill 7801234", exact: true });
    await expect(panel.getByText("SB005", { exact: true })).toBeVisible();
    // the diff stacks: the header row is only for screen readers, and the cells sit one under another
    const head = await panel.locator("thead").boundingBox();
    expect(head!.width).toBeLessThanOrEqual(1);
    const cells = panel.locator("tbody tr").first().locator("th, td");
    const first = await cells.nth(0).boundingBox();
    const second = await cells.nth(1).boundingBox();
    expect(second!.y).toBeGreaterThan(first!.y);
    expect(Math.abs(second!.x - first!.x)).toBeLessThan(2);
    expect(await page.evaluate(() => document.documentElement.scrollWidth > document.documentElement.clientWidth)).toBe(false);
  });
});
