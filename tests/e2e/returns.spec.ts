import { expect, test, type Page } from "@playwright/test";

/**
 * RET-01 Returns, RET-02 Return record and its "Return goods" drawer on the shipment (mock mode, the same screens the real API
 * serves): open a return from a shipment, agree it, create the re-import shipment; the list and its filters; 390 px layout.
 */

const cardTables = (page: Page) => (page.viewportSize()?.width ?? 1440) < 900;

async function noHorizontalScroll(page: Page) {
  expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(1);
}

test.describe("Returns (RET-01, RET-02)", () => {
  test("a return is opened from the shipment, agreed, and its re-import shipment created", async ({ page }) => {
    test.skip(cardTables(page), "desktop flow");
    await page.goto("/shipments/EXP-0412");
    await page.getByRole("button", { name: "More actions" }).click();
    await page.getByRole("menuitem", { name: "Return goods" }).click();
    const drawer = page.getByRole("dialog", { name: /Return goods from EXP-0412/ });
    await expect(drawer.getByText(/Shipped 1000 KGM · returnable 600/)).toBeVisible();
    await drawer.getByRole("checkbox", { name: /Reactive Red 195/ }).check();
    await drawer.getByLabel(/^Quantity/).fill("20");
    await drawer.getByRole("combobox", { name: /^Reason/ }).click();
    await page.getByRole("option", { name: "Damage" }).click();
    await drawer.getByLabel(/^Note/).fill("Drums dented");
    await drawer.getByRole("combobox", { name: /^Resolution/ }).click();
    await page.getByRole("option", { name: "Replacement" }).click();
    await drawer.getByRole("switch", { name: /Goods come back/ }).click();
    await drawer.getByRole("button", { name: "Open return" }).click();

    await expect(page).toHaveURL(/\/returns\/[^/]+$/);
    await expect(page.getByText("RET-26-0004", { exact: true }).first()).toBeVisible();
    await expect(page.getByText("Open", { exact: true }).first()).toBeVisible();
    await page.getByRole("button", { name: "Agree", exact: true }).click();
    await expect(page.getByText("Agreed", { exact: true }).first()).toBeVisible();
    await expect(page.getByRole("link", { name: "Create a replacement order" })).toBeVisible();
    await page.getByRole("button", { name: "Create re-import shipment" }).click();
    await expect(page.getByRole("link", { name: /^IMP-\d+$/ })).toBeVisible();
    await expect(page.getByRole("button", { name: "Create re-import shipment" })).toHaveCount(0);
    await page.getByRole("button", { name: "Record in transit" }).click();
    await expect(page.getByText("In transit", { exact: true }).first()).toBeVisible();
  });

  test("cancelling a return asks for a reason", async ({ page }) => {
    test.skip(cardTables(page), "desktop flow");
    await page.goto("/returns");
    await page.getByText("RET-26-0002").first().click();
    await page.getByRole("button", { name: "Cancel return" }).click();
    const dialog = page.getByRole("dialog", { name: "Cancel this return?" });
    await dialog.getByRole("button", { name: "Cancel return" }).click();
    await expect(dialog.getByText("Say why you are cancelling this return.")).toBeVisible();
    await dialog.getByLabel(/Why is it cancelled/).fill("Buyer accepted a discount");
    await dialog.getByRole("button", { name: "Cancel return" }).click();
    await expect(page.getByText("Cancelled", { exact: true }).first()).toBeVisible();
  });

  test("the re-import shipment link on an in-transit return opens that shipment", async ({ page }) => {
    test.skip(cardTables(page), "desktop flow");
    await page.goto("/returns");
    await page.getByText("RET-26-0001").first().click();
    await page.getByRole("link", { name: "IMP-0052", exact: true }).click();
    await expect(page).toHaveURL(/\/shipments\/IMP-0052$/);
    await expect(page.getByText("IMP-0052", { exact: true }).first()).toBeVisible();
    await expect(page.getByText("This record doesn't exist")).toHaveCount(0);
  });

  test("the list shows the returns and filters by status", async ({ page }) => {
    test.skip(cardTables(page), "desktop flow");
    await page.goto("/returns");
    await expect(page.getByRole("row", { name: /RET-26-0003/ })).toContainText("EXP-0412");
    await expect(page.getByRole("row", { name: /RET-26-0001/ })).toContainText("In transit");
    await page.goto("/returns?f=status:in:agreed");
    await expect(page.getByRole("row", { name: /RET-26-0002/ })).toBeVisible();
    await expect(page.getByRole("row", { name: /RET-26-0003/ })).toHaveCount(0);
  });

  test("the nav has Returns in the Sell group", async ({ page }) => {
    test.skip(cardTables(page), "desktop flow");
    await page.goto("/sales/orders");
    await page.getByRole("link", { name: "Returns", exact: true }).first().click();
    await expect(page).toHaveURL(/\/returns$/);
  });

  test("the list and the record fit a 390 px screen", async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto("/returns");
    await expect(page.getByText("RET-26-0003").first()).toBeVisible();
    await noHorizontalScroll(page);
    await page.getByText("RET-26-0003").first().click();
    await expect(page.getByText("RET-26-0003", { exact: true }).first()).toBeVisible();
    await expect(page.getByRole("heading", { level: 1 })).toHaveText("Maison Lyonnaise Textiles SAS");
    await noHorizontalScroll(page);
  });
});
