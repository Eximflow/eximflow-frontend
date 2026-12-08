import { expect as baseExpect, test, type Page } from "@playwright/test";

// The dev server compiles a route on its first visit: give screens time to arrive.
const expect = baseExpect.configure({ timeout: 15_000 });

/** QUO-03 incentives from the country pack's dated rates (FE #78), in mock mode: QT-26-0125 has one line. */
const qt0125 = "q0000000-0000-4000-8000-000000000005";

const isPhone = (page: Page) => (page.viewportSize()?.width ?? 1440) < 768;

async function noHorizontalScroll(page: Page) {
  const over = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
  expect(over).toBeLessThanOrEqual(1);
}

async function openPanel(page: Page) {
  await page.goto(`/sales/quotations/${qt0125}?tab=costing`);
  await expect(page.getByTestId("cost-sheet")).toBeVisible();
  await page.getByRole("tab", { name: "Rate from your country pack" }).click();
  await expect(page.getByTestId("pack-rates-RODTEP")).toBeVisible();
}

test.describe("QUO-03 pack incentives", () => {
  test("walkthrough: pick the pack, confirm the unchecked rate, save", async ({ page }) => {
    test.skip(isPhone(page), "desktop walkthrough");
    await openPanel(page);
    const panel = page.getByTestId("pack-rates-RODTEP");
    await expect(panel.getByText("0.9%")).toBeVisible();
    await expect(panel.getByText("Not applied: the rate hasn't been checked against its source yet")).toBeVisible();
    await expect(panel.getByRole("link", { name: "www.dgft.gov.in" })).toBeVisible();
    await expect(panel.getByText(/Rates on 1 line\(s\)/)).toBeVisible();
    await panel.getByRole("button", { name: "Use the unchecked rates anyway" }).click();
    await expect(panel.getByText("You confirmed this rate. It counts when you save the cost sheet.")).toBeVisible();
    await page.getByRole("textbox", { name: "Target margin" }).fill("20");
    await page.getByRole("button", { name: "Save cost sheet" }).click();
    await expect(page.getByText("Cost sheet saved").first()).toBeVisible();
    await expect(page.getByTestId("pack-rates-RODTEP").getByText("Applied: you confirmed this rate")).toBeVisible();
    await expect(page.getByTestId("ladder")).toBeVisible();
  });

  test("phone: no horizontal scroll", async ({ page }) => {
    test.skip(!isPhone(page), "phone layout");
    await openPanel(page);
    await noHorizontalScroll(page);
  });
});
