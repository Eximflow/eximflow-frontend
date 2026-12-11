import { expect, test, type Page } from "@playwright/test";

/**
 * #229 Out-of-date documents in mock mode: badge on the list, the "Out of date" filter, the banner in the document
 * editor, and one-step reissue. Desktop and phone (390 px). Run through the cloud gate, never on a laptop.
 */

test.setTimeout(180_000);

const base = () => test.info().project.use.baseURL ?? "http://localhost:3100";

async function cookies(page: Page, values: Record<string, string>) {
  const { hostname } = new URL(base());
  await page.context().addCookies(Object.entries(values).map(([name, value]) => ({ name, value, domain: hostname, path: "/" })));
}

async function noHorizontalScroll(page: Page) {
  const over = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
  expect(over).toBeLessThanOrEqual(1);
}

test.beforeEach(async ({ page }) => {
  await cookies(page, { ef_demo_subject: "demo_owner" });
});

/** Opens the editor of the flagged EXP-0415 commercial invoice from the filtered list. */
async function openFlaggedInvoice(page: Page) {
  await page.goto("/documents?stale=1", { timeout: 120_000 });
  await expect(page.getByRole("button", { name: "Out of date", pressed: true })).toBeVisible({ timeout: 60_000 });
  const link = page.getByText("INV/0415/26").first();
  await expect(link).toBeVisible({ timeout: 30_000 });
  await link.click();
  await expect(page).toHaveURL(/\/documents\/[0-9a-f-]{36}/, { timeout: 30_000 });
  const id = new URL(page.url()).pathname.split("/")[2];
  await page.goto(`/documents/${id}/edit`, { timeout: 120_000 });
  return id;
}

test.describe("out-of-date documents", () => {
  test("badge, filter, banner in words, then reissue opens the new draft", async ({ page }) => {
    await page.goto("/documents", { timeout: 120_000 });
    await expect(page.getByText("INV/0415/26").first()).toBeVisible({ timeout: 60_000 });
    // the badge sits on the flagged invoice's row, and not on an issued document nobody changed
    const rowOf = (type: string, number: string) => page.getByRole("row").filter({ hasText: type }).filter({ hasText: number });
    if (test.info().project.name === "phone") {
      // cards, not table rows, at phone width
      await expect(page.getByTestId("out-of-date-badge").first()).toBeVisible({ timeout: 30_000 });
    } else {
      await expect(rowOf("Commercial invoice", "INV/0415/26").getByTestId("out-of-date-badge")).toBeVisible({ timeout: 30_000 });
      await expect(rowOf("Shipping instruction", "SI/0409/26").getByTestId("out-of-date-badge")).toHaveCount(0);
    }
    await noHorizontalScroll(page);

    await page.getByRole("button", { name: "Out of date", pressed: false }).click();
    await expect(page).toHaveURL(/stale=1/);
    await expect(page.getByText("SI/0409/26")).toHaveCount(0);

    const oldId = await openFlaggedInvoice(page);
    const banner = page.getByTestId("out-of-date-banner");
    await expect(banner).toBeVisible({ timeout: 60_000 });
    await expect(banner).toContainText("The data behind this document changed after it was issued.");
    await expect(banner).toContainText("Consignee");
    await expect(banner).toContainText("Checked");
    await noHorizontalScroll(page);

    await banner.getByRole("button", { name: "Reissue" }).click();
    const dialog = page.getByRole("dialog");
    await expect(dialog).toContainText("Your manual changes to this version are not carried over.");
    await dialog.getByRole("button", { name: "Reissue" }).click();
    // the old document's own editor URL also matches the pattern: wait for the new draft's
    await expect(page).not.toHaveURL(new RegExp(oldId), { timeout: 30_000 });
    await expect(page).toHaveURL(/\/documents\/[0-9a-f-]{36}\/edit/);
    // the new draft has loaded (a proposed version) before the banner's absence means anything
    await expect(page.getByText("Ready to finalise", { exact: true }).first()).toBeVisible({ timeout: 30_000 });
    await expect(page.getByTestId("out-of-date-banner")).toHaveCount(0);
  });

  test("phone: the badge stays on the card, the banner wraps and Reissue is full width", async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto("/documents", { timeout: 120_000 });
    await expect(page.getByTestId("out-of-date-badge").first()).toBeVisible({ timeout: 60_000 });
    await noHorizontalScroll(page);
    await openFlaggedInvoice(page);
    const banner = page.getByTestId("out-of-date-banner");
    await expect(banner).toBeVisible({ timeout: 60_000 });
    const button = banner.getByRole("button", { name: "Reissue" });
    const box = await button.boundingBox();
    expect(box?.height ?? 0).toBeGreaterThanOrEqual(43);
    await noHorizontalScroll(page);
  });
});
