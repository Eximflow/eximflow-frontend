import { expect as baseExpect, test, type Page } from "@playwright/test";

const expect = baseExpect.configure({ timeout: 15_000 });
test.describe.configure({ timeout: 90_000 });

/**
 * Quotation source approval (#255), mock mode: a Purser-drafted quotation shows "Drafted with Purser and approved in
 * Approvals" with a link to that approval on QUO-02, and a Purser mark on QUO-01. Runs on desktop and at 390 px.
 */

const QT0125 = "q0000000-0000-4000-8000-000000000005";
const APPROVAL = "appr0000-0000-4000-8000-000000000005";
const isPhone = (page: Page) => (page.viewportSize()?.width ?? 1440) < 768;

test("the detail banner links to the approval and wraps on a phone", async ({ page }) => {
  await page.goto(`/sales/quotations/${QT0125}`);
  await expect(page.getByText("Drafted with Purser and approved in Approvals")).toBeVisible();
  const link = page.getByRole("link", { name: "Open approval" });
  await expect(link).toHaveAttribute("href", `/approvals?id=${APPROVAL}`);
  const box = await link.boundingBox();
  expect(box?.height ?? 0).toBeGreaterThanOrEqual(44);
  if (isPhone(page)) {
    const over = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
    expect(over).toBeLessThanOrEqual(1);
  }
});

test("the list marks the drafted quotation and no other", async ({ page }) => {
  await page.goto("/sales/quotations");
  await expect(page.getByText("QT-26-0125").first()).toBeVisible();
  const marks = page.getByRole("img", { name: "Drafted with Purser" }).filter({ visible: true });
  await expect(marks).toHaveCount(1);
});
