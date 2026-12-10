import { expect, test, type Page } from "@playwright/test";

/**
 * INC-03 duty-credit scrips (mock mode, the same screens the real API serves): register with the expiry left to the
 * pack, use against a bill of entry, transfer with its discount, reverse a movement with a reason, 390 px layout.
 */

const cardTables = (page: Page) => (page.viewportSize()?.width ?? 1440) < 900;

test.describe("scrips on the real-API screens (INC-03)", () => {
  test("register a scrip: the expiry stays empty with its hint", async ({ page }) => {
    test.skip(cardTables(page), "desktop flow");
    await page.goto("/payments/incentives/scrips?new=1");
    const dialog = page.getByRole("dialog", { name: "Add scrip" });
    await expect(dialog.getByText("Filled from the country pack")).toBeVisible();
    await dialog.getByLabel("Scrip number").fill("RODTEP-E2E-0001");
    await dialog.getByLabel("Face value").fill("125000");
    await dialog.getByRole("button", { name: "Add scrip" }).click();
    await expect(page.getByText("RODTEP-E2E-0001").first()).toBeVisible();
  });

  test("transfer shows the discount, and a movement is reversed with a reason", async ({ page }) => {
    test.skip(cardTables(page), "desktop flow");
    await page.goto("/payments/incentives/scrips");
    await page.getByRole("button", { name: "Actions for RODTEP-SCRIP-2026-000814" }).click();
    await page.getByRole("menuitem", { name: "Transfer" }).click();
    const transfer = page.getByRole("dialog", { name: /Transfer RODTEP-SCRIP-2026-000814/ });
    await transfer.getByLabel("Amount").fill("10000");
    await transfer.getByRole("textbox", { name: "Sold to" }).fill("Coastal Imports Pvt Ltd");
    await transfer.getByLabel("Price received").fill("9850");
    await transfer.getByRole("button", { name: "Transfer" }).click();
    await expect(page.getByText(/Scrip transferred · discount/).first()).toBeVisible();

    await page.getByRole("button", { name: "Actions for RODTEP-SCRIP-2026-000814" }).click();
    await page.getByRole("menuitem", { name: "History", exact: true }).click();
    const list = page.getByRole("dialog", { name: /uses and transfers/ });
    await list.getByRole("button", { name: "Reverse" }).first().click();
    const confirm = page.getByRole("dialog", { name: "Reverse this entry" });
    await expect(confirm.getByRole("button", { name: "Reverse" })).toBeDisabled();
    await confirm.getByLabel("Reason").fill("Wrong bill of entry");
    await confirm.getByRole("button", { name: "Reverse" }).click();
    await expect(page.getByText("Entry reversed").first()).toBeVisible();
  });

  test("phone layout has no horizontal overflow", async ({ page }) => {
    test.skip(!cardTables(page), "phone layout");
    await page.goto("/payments/incentives/scrips");
    await expect(page.getByText("RODTEP-SCRIP-2026-000814").first()).toBeVisible();
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth > document.documentElement.clientWidth);
    expect(overflow).toBe(false);
  });
});
