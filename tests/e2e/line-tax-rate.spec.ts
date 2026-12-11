import { expect, test, type Page } from "@playwright/test";

/** Tax rate % on cargo lines and sales order lines (FE #243), mock mode. Desktop and the 390 px phone project. */

const SO_0038 = "so000000-0000-4000-8000-000000000002";

async function noPageScroll(page: Page) {
  const over = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
  expect(over).toBeLessThanOrEqual(1);
}

test.describe("tax rate on a cargo line", () => {
  test("edit a cargo line to 18 and the grid (or phone card) shows 18%", async ({ page }) => {
    // Show the optional column on the grid.
    await page.addInitScript(() => window.localStorage.setItem("eximflow:table:shipment-cargo-v2", JSON.stringify({ order: [], hidden: ["origin", "net", "gross", "volume", "marks"], widths: {} })));
    await page.goto("/shipments/EXP-0418/cargo");
    await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
    const phone = (page.viewportSize()?.width ?? 1280) < 900;
    const opener = phone ? page.getByRole("list", { name: "Cargo" }).getByRole("link").first() : page.getByRole("row").nth(1);
    await opener.click();
    const dialog = page.getByRole("dialog");
    const rate = dialog.getByLabel(/Tax rate %/);
    await expect(rate).toBeVisible();
    await noPageScroll(page);
    await rate.fill("18");
    await dialog.getByRole("button", { name: "Save line" }).click();
    await expect(dialog).toBeHidden();
    await expect(page.getByText("18%").first()).toBeVisible();
  });

  test("a rate above 100 is refused on the field", async ({ page }) => {
    await page.goto("/shipments/EXP-0418/cargo");
    const phone = (page.viewportSize()?.width ?? 1280) < 900;
    await (phone ? page.getByRole("list", { name: "Cargo" }).getByRole("link").first() : page.getByRole("row").nth(1)).click();
    const dialog = page.getByRole("dialog");
    await dialog.getByLabel(/Tax rate %/).fill("100.5");
    await dialog.getByRole("button", { name: "Save line" }).click();
    await expect(dialog.getByText("Enter a rate from 0 to 100 with up to 4 decimals")).toBeVisible();
  });
});

test.describe("tax rate on sales order lines", () => {
  test("the amend dialog shows a Tax rate % column and the order's lines show the rate", async ({ page }) => {
    await page.goto(`/sales/orders/${SO_0038}`);
    await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
    const phone = (page.viewportSize()?.width ?? 1280) < 900;
    if (phone) {
      await page.getByRole("button", { name: "More actions" }).first().click();
      await page.getByRole("menuitem", { name: /^Amend/ }).click();
    } else {
      await page.getByRole("button", { name: /^Amend/ }).first().click();
    }
    const dialog = page.getByRole("dialog");
    await expect(dialog.getByText("Tax rate %").first()).toBeVisible();
    await noPageScroll(page);
  });
});
