import { expect, test, type Page } from "@playwright/test";

/**
 * SHP-17 split or merge, SHP-22 duplicate, in mock mode (the mock answers the same shapes and guard codes as the
 * backend). Desktop and phone (390 px). Mock state lives in the page: client-side navigation keeps it.
 */

/** A header action: a button when it fits, else in the record's "More actions" menu. */
async function headerAction(page: Page, name: string) {
  await expect(page.locator("main h1").first()).toBeAttached();
  await expect(page.getByRole("button", { name: "More actions" }).first()).toBeVisible();
  const button = page.getByRole("button", { name, exact: true }).filter({ visible: true }).first();
  if (await button.waitFor({ state: "visible", timeout: 3_000 }).then(() => true, () => false)) return button.click();
  await page.getByRole("button", { name: "More actions" }).first().click();
  await page.getByRole("menuitem", { name }).click();
}

async function dismissToasts(page: Page) {
  const dismiss = page.locator("[aria-live=polite]").getByRole("button", { name: "Dismiss" });
  for (let i = await dismiss.count(); i > 0; i--) await dismiss.first().click().catch(() => {});
}

async function openRecord(page: Page, ref: string) {
  await page.goto(`/shipments/${ref}`);
  await expect(page.getByRole("heading", { level: 1, name: ref })).toBeVisible({ timeout: 30_000 });
}

test.describe("Split, merge and duplicate", () => {
  test("splits part of a line and the toast opens the new shipment", async ({ page }) => {
    await openRecord(page, "EXP-0431");
    await headerAction(page, "Split shipment");
    const dialog = page.getByRole("dialog", { name: /Split EXP-0431/ });
    await expect(dialog).toBeVisible();
    await dialog.getByRole("checkbox", { name: /Move line 1/ }).click();
    // The field formats as you type: select what is there and type over it.
    const quantity = dialog.getByRole("textbox", { name: "Quantity to move" });
    await quantity.click();
    await quantity.press("ControlOrMeta+a");
    await quantity.pressSequentially("1000");
    await expect(quantity).toHaveValue("1,000");
    await dialog.getByRole("button", { name: "Split into a new shipment" }).click();
    const open = page.getByRole("button", { name: /^Open EXP-\d+/ });
    await expect(open).toBeVisible();
    await open.click();
    await expect(page).not.toHaveURL(/\/shipments\/EXP-0431/);
    await expect(page).toHaveURL(/\/shipments\/EXP-\d{4}/);
    await expect(page.getByRole("heading", { level: 1 })).toHaveText(/^EXP-\d{4}$/);
    await expect(page.getByRole("heading", { level: 1 })).not.toHaveText("EXP-0431");
  });

  test("duplicates a shipment and opens the copy", async ({ page }) => {
    await openRecord(page, "EXP-0418");
    await headerAction(page, "Duplicate shipment");
    await page.getByRole("dialog", { name: /Duplicate EXP-0418/ }).getByRole("button", { name: "Create the copy" }).click();
    await expect(page).not.toHaveURL(/\/shipments\/EXP-0418$/);
    await expect(page).toHaveURL(/\/shipments\/EXP-\d{4}/);
    await expect(page.getByRole("heading", { level: 1 })).toHaveText(/^EXP-\d{4}$/);
    await expect(page.getByRole("heading", { level: 1 })).not.toHaveText("EXP-0418");
  });

  test("merges a shipment into another and stays on the target", async ({ page }) => {
    await openRecord(page, "EXP-0431");
    // Two copies in a row are both in planning with the same customer, route and terms, so one folds into the other.
    const copyOpened = async (from: string) => {
      await dismissToasts(page);
      await headerAction(page, "Duplicate shipment");
      await page.getByRole("dialog", { name: new RegExp(`Duplicate ${from}`) }).getByRole("button", { name: "Create the copy" }).click();
      await expect(page.getByRole("heading", { level: 1 })).not.toHaveText(from, { timeout: 30_000 });
      await expect(page.getByRole("heading", { level: 1 })).toHaveText(/^EXP-\d{4}$/);
      return (await page.getByRole("heading", { level: 1 }).textContent())!.trim();
    };
    const first = await copyOpened("EXP-0431");
    const target = await copyOpened(first);
    await dismissToasts(page);
    await headerAction(page, "Merge shipments");
    const dialog = page.getByRole("dialog", { name: new RegExp(`Merge into ${target}`) });
    await expect(dialog).toBeVisible();
    await dialog.getByRole("checkbox", { name: `Merge ${first}` }).click();
    await dialog.getByLabel(/Why merge/).fill("Same sailing");
    await dialog.getByRole("button", { name: /Merge 1 shipment into/ }).click();
    await expect(page.getByText(/1 shipment merged into EXP-\d{4}/)).toBeVisible();
    await expect(page).toHaveURL(new RegExp(`/shipments/${target}`));
    await expect(page.getByRole("heading", { level: 1, name: target })).toBeVisible();
  });
});
