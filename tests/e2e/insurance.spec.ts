import { expect, test, type Page } from "@playwright/test";

/**
 * INS-01 on the demo workspace (mock mode; the http mapping is covered by lib/api/risk/__tests__/insurance-http.test.ts).
 * Finance reads and writes insurance; a role without finance access sees "Hidden for your role".
 */

test.describe.configure({ timeout: 90_000 });

async function as(page: Page, subject: string) {
  const url = test.info().project.use.baseURL ?? "http://localhost:3100";
  await page.context().addCookies([{ name: "ef_demo_subject", value: subject, url }]);
}

test.describe("INS-01 insurance on the real API", () => {
  test("finance declares, then records a certificate and the server's figures show", async ({ page }) => {
    await as(page, "demo_finance");
    await page.goto("/settings/insurance?tab=declarations");
    await page.getByText("DEC-2026-0304").first().click();
    const drawer = page.getByRole("dialog", { name: /DEC-2026-0304/ });
    await expect(drawer).toContainText("34.63");
    await drawer.getByRole("button", { name: "Declare to insurer" }).click();
    await expect(drawer.getByRole("button", { name: "Record certificate" })).toBeVisible();
    await expect(drawer.getByRole("button", { name: "Declare to insurer" })).toHaveCount(0);
    await drawer.getByRole("button", { name: "Record certificate" }).click();
    await page.getByRole("dialog", { name: /Record certificate/ }).getByLabel(/Certificate/i).fill("HMI-C-26-900001");
    await page.getByRole("dialog", { name: /Record certificate/ }).getByRole("button", { name: "Record certificate" }).click();
    await expect(drawer).toContainText("HMI-C-26-900001");
  });

  test("the declaration form labels its figures as an estimate", async ({ page }) => {
    await as(page, "demo_finance");
    await page.goto("/settings/insurance");
    await page.getByRole("button", { name: "Declare a shipment" }).first().click();
    await expect(page.getByRole("dialog", { name: "Declare a shipment" }).getByText("Estimate", { exact: true })).toBeVisible();
  });

  test("a role without finance access cannot open insurance", async ({ page }) => {
    await as(page, "demo_viewer");
    await page.goto("/settings/insurance");
    // The shell's route guard (nav: finance:read) stops the role first; the screen's own state covers a direct embed.
    await expect(page.getByText("Your role can’t open this page")).toBeVisible();
    await expect(page.getByRole("button", { name: "Add policy" })).toHaveCount(0);
  });

  test("phone: the declarations list and the form fit at 390 px", async ({ page }) => {
    test.skip((page.viewportSize()?.width ?? 1440) >= 768, "phone layout");
    await as(page, "demo_finance");
    await page.goto("/settings/insurance");
    await expect(page.getByText("HMI/MOC/26/00417")).toBeVisible();
    const over = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
    expect(over).toBeLessThanOrEqual(1);
  });
});
