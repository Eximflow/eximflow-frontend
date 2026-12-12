import { expect, test, type Page } from "@playwright/test";

/**
 * #247 DOC-10 "Reissue out-of-date documents" in mock mode: the seeded draft set "Documents for Demo Noor Trading"
 * (EXP-0415) has an out-of-date invoice and packing list. Desktop and phone (390 px). Run through the cloud gate,
 * never on a laptop.
 */

const SET_0415 = "2e6ac1ee-0c27-42d1-b477-6c58cbd74e2b";
const ACTION = "Reissue out-of-date documents";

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

test.describe("DOC-10 set: out-of-date items and reissue", () => {
  test("two items show Out of date in words; the action redrafts them and the set shows new drafts", async ({ page }) => {
    // AC5 asks for 390 px; the phone project is a Pixel 7 (412 px)
    if (test.info().project.name === "phone") await page.setViewportSize({ width: 390, height: 844 });
    await page.goto(`/document-sets/${SET_0415}`, { timeout: 120_000 });
    await expect(page.getByRole("heading", { level: 1, name: "Documents for Demo Noor Trading", exact: true })).toBeVisible({ timeout: 60_000 });
    const order = page.getByRole("list", { name: "Order in the merged PDF", exact: true });
    await expect(order).toContainText("Commercial invoice", { timeout: 30_000 });

    // the badge and the changed fields in words sit on the two flagged items only
    const flagged = order.getByTestId("set-item-out-of-date").filter({ visible: true });
    await expect(flagged).toHaveCount(2);
    await expect(order.getByTestId("out-of-date-badge").filter({ visible: true })).toHaveCount(2);
    await expect(flagged.first()).toContainText("Consignee");
    await expect(flagged.first()).toContainText("Payment terms");
    await noHorizontalScroll(page);

    // the action: full width and 44 px high on the phone
    const action = page.getByRole("button", { name: ACTION, exact: true }).filter({ visible: true });
    await expect(action).toBeVisible();
    if (test.info().project.name === "phone") {
      const box = (await action.boundingBox())!;
      const viewport = page.viewportSize()!;
      expect(box.height).toBeGreaterThanOrEqual(44);
      expect(box.width).toBeGreaterThanOrEqual(viewport.width - 48);
    }

    await action.click();
    const dialog = page.getByRole("dialog", { name: ACTION, exact: true });
    await expect(dialog).toBeVisible();
    await expect(dialog.getByText("2 documents will be redrafted from today's data. Your manual changes to them are not carried over. The set goes back to draft.", { exact: true })).toBeVisible();
    await expect(dialog.getByRole("list", { name: "Documents to redraft", exact: true }).getByRole("listitem")).toHaveCount(2);
    await noHorizontalScroll(page);
    await dialog.getByRole("button", { name: "Reissue documents", exact: true }).click();

    await expect(page.getByText("Redrafted 2 documents", { exact: true }).filter({ visible: true }).first()).toBeVisible({ timeout: 30_000 });
    await expect(page.getByText("New draft: finalise before merging", { exact: true }).filter({ visible: true })).toHaveCount(2);
    await expect(order.getByTestId("out-of-date-badge")).toHaveCount(0);
    await expect(page.getByRole("button", { name: ACTION, exact: true })).toHaveCount(0);
    // same positions: invoice, packing list, shipping instruction
    await expect(order.locator("[data-set-item]").nth(0)).toHaveAttribute("aria-label", /^Commercial invoice .*position 1\./);
    await expect(order.locator("[data-set-item]").nth(1)).toHaveAttribute("aria-label", /^Packing list .*position 2\./);
    await noHorizontalScroll(page);
  });

  test("a role that can't write sees the badges and no action", async ({ page }) => {
    await cookies(page, { ef_demo_subject: "demo_viewer" });
    await page.goto(`/document-sets/${SET_0415}`, { timeout: 120_000 });
    const order = page.getByRole("list", { name: "Order in the merged PDF", exact: true });
    await expect(order).toContainText("Commercial invoice", { timeout: 60_000 });
    await expect(order.getByTestId("out-of-date-badge").filter({ visible: true })).toHaveCount(2);
    await expect(page.getByRole("button", { name: ACTION, exact: true })).toHaveCount(0);
    await noHorizontalScroll(page);
  });
});
