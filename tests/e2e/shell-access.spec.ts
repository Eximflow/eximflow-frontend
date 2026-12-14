import AxeBuilder from "@axe-core/playwright";
import { expect, test } from "@playwright/test";

test.use({ timezoneId: "Pacific/Auckland" });

test("profile hydrates across device zones and shell controls include visible labels", async ({ page }) => {
  const base = test.info().project.use.baseURL!;
  await page.context().addCookies([{ name: "ef_demo_subject", value: "demo_owner", url: base }]);
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  await page.goto("/settings/profile");
  await expect(page.locator("#tz option").nth(1)).toBeAttached();
  await expect(page.locator("table").first()).toBeVisible();
  const result = await new AxeBuilder({ page }).withRules(["label-content-name-mismatch"]).analyze();
  expect(result.violations).toEqual([]);
  expect(errors).toEqual([]);
});

test("shipment cards expose their visible labels and muted rows remain readable", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.context().addCookies([{ name: "ef_demo_subject", value: "demo_owner", url: test.info().project.use.baseURL! }]);
  await page.goto("/shipments");
  const card = page.locator('main li div[role="link"]').first();
  await expect(card).toBeVisible();
  await expect(card).toHaveAccessibleName(/(?:EXP|IMP)-\d+.+/);
  const result = await new AxeBuilder({ page }).include('main li div[role="link"]').withRules(["label-content-name-mismatch", "color-contrast"]).analyze();
  expect(result.violations).toEqual([]);
});

test.describe("localised approval counts", () => {
  test.use({ locale: "de-DE", viewport: { width: 1440, height: 900 } });

  test("the approval counter includes its visible number and label in order", async ({ page }) => {
    await page.context().addCookies([{ name: "ef_demo_subject", value: "demo_owner", url: test.info().project.use.baseURL! }]);
    await page.goto("/settings/profile");
    const counter = page.locator('a[href="/approvals"][aria-label]').filter({ hasText: "Wartet auf Sie" });
    await expect(counter).toHaveText(/\d+\s*Wartet auf Sie/);
    await expect(counter).toHaveAccessibleName(/^\d+ Wartet auf Sie/);
  });
});

for (const locale of ["de-DE", "ms-MY"]) {
  test.describe(`shipment toolbar in ${locale}`, () => {
    test.use({ locale, viewport: { width: 1440, height: 900 } });

    test("group and sort controls include their visible names", async ({ page }) => {
      await page.context().addCookies([{ name: "ef_demo_subject", value: "demo_owner", url: test.info().project.use.baseURL! }]);
      await page.goto("/shipments");
      await expect(page.locator('main [role="cell"]').first()).toBeVisible();
      const result = await new AxeBuilder({ page }).include("main").withRules(["label-content-name-mismatch"]).analyze();
      expect(result.violations).toEqual([]);
    });
  });
}
