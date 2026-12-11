import { expect as baseExpect, test, type Page } from "@playwright/test";

const expect = baseExpect.configure({ timeout: 15_000 });
test.describe.configure({ timeout: 90_000 });

/**
 * Quotation source approval (#255), mock mode: a Purser-drafted quotation shows "Drafted with Purser and approved in
 * Approvals" with a link that opens that approval on QUO-02, and a Purser mark on QUO-01. The default projects run it
 * on desktop; the "phone width" block pins 390 px.
 */

const QT0125 = "q0000000-0000-4000-8000-000000000005";
const APPROVAL = "a1000000-0000-4000-8000-000000000026";

const noHorizontalScroll = async (page: Page) => {
  const over = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
  expect(over).toBeLessThanOrEqual(1);
};

async function bannerAndLink(page: Page) {
  await page.goto(`/sales/quotations/${QT0125}`);
  await expect(page.getByText("Drafted with Purser and approved in Approvals")).toBeVisible();
  const link = page.getByRole("link", { name: "Open approval" });
  await expect(link).toHaveAttribute("href", `/approvals?id=${APPROVAL}`);
  const box = await link.boundingBox();
  expect(box?.height ?? 0).toBeGreaterThanOrEqual(44);
  return link;
}

test("the detail banner links to the approval, which opens", async ({ page }) => {
  const link = await bannerAndLink(page);
  await link.click();
  await expect(page).toHaveURL(new RegExp(`/approvals\\?id=${APPROVAL}`));
  await expect(page.getByText("Draft quotation QT-26-0125 from the buyer's enquiry").first()).toBeVisible();
});

test("the list marks the drafted quotation and no other", async ({ page }) => {
  await page.goto("/sales/quotations");
  await expect(page.getByText("QT-26-0125").first()).toBeVisible();
  await expect(page.getByRole("img", { name: "Drafted with Purser" }).filter({ visible: true })).toHaveCount(1);
});

test.describe("phone width", () => {
  test.use({ viewport: { width: 390, height: 844 } });

  test("the banner wraps without horizontal scroll and the link stays a 44 px target", async ({ page }) => {
    await bannerAndLink(page);
    await noHorizontalScroll(page);
  });

  test("the list keeps the mark visible on a phone", async ({ page }) => {
    await page.goto("/sales/quotations");
    await expect(page.getByRole("img", { name: "Drafted with Purser" }).filter({ visible: true })).toHaveCount(1);
    await noHorizontalScroll(page);
  });
});
