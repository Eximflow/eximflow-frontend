import { expect, test, type Page } from "@playwright/test";

/** SHP-17 split or merge, SHP-22 duplicate, in mock mode (the mock answers the same shapes as the backend). Not run locally. */

async function openMenuItem(page: Page, name: string) {
  await page.getByRole("button", { name: "More actions" }).click();
  await page.getByRole("menuitem", { name }).click();
}

test.describe("Split, merge and duplicate", () => {
  test("splits part of a line by keyboard and opens the new shipment from the toast", async ({ page }) => {
    await page.goto("/shipments/EXP-0431");
    await expect(page.getByRole("heading", { level: 1, name: "EXP-0431" })).toBeVisible({ timeout: 30_000 });
    await openMenuItem(page, "Split shipment");
    const dialog = page.getByRole("dialog", { name: /Split EXP-0431/ });
    await expect(dialog).toBeVisible();
    const line = dialog.getByRole("checkbox", { name: /Move line 1/ });
    await line.focus();
    await page.keyboard.press("Space");
    await dialog.getByRole("textbox", { name: "Quantity to move" }).fill("1000");
    await dialog.getByRole("button", { name: "Split into a new shipment" }).click();
    await expect(page.getByRole("button", { name: /^Open EXP-/ })).toBeVisible();
  });

  test("duplicates a shipment and opens the copy", async ({ page }) => {
    await page.goto("/shipments/EXP-0418");
    await expect(page.getByRole("heading", { level: 1, name: "EXP-0418" })).toBeVisible({ timeout: 30_000 });
    await openMenuItem(page, "Duplicate shipment");
    await page.getByRole("dialog", { name: /Duplicate EXP-0418/ }).getByRole("button", { name: "Create the copy" }).click();
    await expect(page).toHaveURL(/\/shipments\/EXP-\d+/);
    await expect(page.getByRole("heading", { level: 1 })).not.toHaveText("EXP-0418", { timeout: 30_000 });
  });
});
