import { expect, test, type Page } from "@playwright/test";

/**
 * INS-01 in mock mode (the http mapping is covered by lib/api/risk/__tests__/insurance-http.test.ts; the declare,
 * limit and archive flows are in risk-portals.spec.ts). Finance opens the screen; a role without finance:read is stopped.
 */

test.describe.configure({ timeout: 90_000 });

const isPhone = (page: Page) => (page.viewportSize()?.width ?? 1440) < 768;

async function as(page: Page, subject: string) {
  const url = test.info().project.use.baseURL ?? "http://localhost:3100";
  await page.context().addCookies([{ name: "ef_demo_subject", value: subject, url }]);
}

test.describe("INS-01 insurance (demo workspace)", () => {
  test("the declaration form labels its figures as an estimate", async ({ page }) => {
    test.skip(isPhone(page), "desktop flow");
    await as(page, "demo_finance");
    await page.goto("/settings/insurance");
    await page.getByRole("button", { name: "Declare a shipment" }).first().click();
    await expect(page.getByRole("dialog", { name: "Declare a shipment" }).getByText("Estimate", { exact: true })).toBeVisible();
  });

  test("a role without finance access cannot open insurance", async ({ page }) => {
    test.skip(isPhone(page), "desktop flow");
    await as(page, "demo_viewer");
    await page.goto("/settings/insurance");
    // The shell's route guard (nav: finance:read) stops the role first; the screen's own state covers a direct embed.
    await expect(page.getByText("Your role can’t open this page")).toBeVisible();
    await expect(page.getByRole("button", { name: "Add policy" })).toHaveCount(0);
  });

  test("phone: policy cards fit at 390 px without sideways scroll", async ({ page }) => {
    test.skip(!isPhone(page), "phone layout");
    await as(page, "demo_finance");
    await page.goto("/settings/insurance");
    await expect(page.getByText("HMI/MOC/26/00417")).toBeVisible();
    const over = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
    expect(over).toBeLessThanOrEqual(1);
  });
});
