import { expect, test, type Locator, type Page } from "@playwright/test";

/**
 * Forward contracts (FX-02) on the generated operations (#87): utilise against a receipt with the gain shown,
 * the receipt's own detail listing it, undo with a reason, and the 390 px layout. Mock mode; the real-backend
 * shapes are covered by the vitest adapter tests (lib/api/payments/__tests__/forwards.test.ts).
 */

const isPhone = (page: Page) => (page.viewportSize()?.width ?? 1440) < 768;

/** MoneyInput formats on blur; select what's there and type over it. */
async function typeAmount(field: Locator, value: string) {
  await field.click();
  await field.press("ControlOrMeta+a");
  await field.pressSequentially(value);
}

test.describe("forward contracts on the real operations (FX-02)", () => {
  test("utilise against a receipt, see it on the receipt, undo it with a reason", async ({ page }) => {
    test.skip(isPhone(page), "desktop flow");
    await page.goto("/payments/forwards");
    await page.getByText("FWD-2026-001").first().click();
    const drawer = page.getByRole("dialog", { name: "FWD-2026-001" });
    await expect(drawer.getByRole("button", { name: "Undo" })).toHaveCount(1);

    await drawer.getByRole("button", { name: "Utilise" }).click();
    const util = page.getByRole("dialog", { name: "Utilise FWD-2026-001" });
    await typeAmount(util.getByLabel("Amount to utilise"), "500");
    await util.getByLabel("Spot rate").fill("84.1");
    await expect(util.getByText(/Gain or loss vs spot/)).toBeVisible();
    await expect(util.getByText("Gain").first()).toBeVisible();
    await util.getByRole("combobox", { name: /^Receipt(?! or)/ }).click();
    await page.getByRole("option").first().click();
    await util.getByRole("button", { name: "Utilise" }).click();
    await expect(util).toBeHidden();
    await expect(drawer.getByRole("button", { name: "Undo" })).toHaveCount(2);

    // The receipt it came from lists the cover.
    await drawer.getByRole("link", { name: "Receipt" }).click();
    await expect(page.getByText("Forward contract cover")).toBeVisible();
    await page.goBack();

    const again = page.getByRole("dialog", { name: "FWD-2026-001" });
    await again.getByRole("button", { name: "Undo" }).last().click();
    const confirm = page.getByRole("dialog", { name: /^Undo the / });
    await confirm.getByRole("button", { name: "Undo utilisation" }).click();
    await expect(confirm.getByText("Required")).toBeVisible();
    await confirm.getByLabel(/Why undo/).fill("Wrong receipt");
    await confirm.getByRole("button", { name: "Undo utilisation" }).click();
    await expect(confirm).toBeHidden();
    await expect(again.getByRole("button", { name: "Undo" })).toHaveCount(1);
  });

  test("the list and a contract fit a 390 px phone", async ({ page }) => {
    test.skip(!isPhone(page), "phone layout");
    await page.goto("/payments/forwards");
    await expect(page.getByText("FWD-2026-001").first()).toBeVisible();
    const over = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
    expect(over).toBeLessThanOrEqual(1);
    await page.getByText("FWD-2026-001").first().click();
    await expect(page.getByRole("dialog", { name: "FWD-2026-001" }).getByRole("button", { name: "Utilise" })).toBeVisible();
  });
});
