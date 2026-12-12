import { expect, test, type Page } from "@playwright/test";

/**
 * Keep in sync on a shipment's documents tab (#484), mock mode: the switch changes only that setting (a PATCH with the
 * sync's version) and fits a 390 px phone. Mock state lives in the page, so the flow moves between
 * screens with the app's own router, not by reloading. Run through the cloud gate, never locally.
 */

async function as(page: Page, subject: string) {
  const { hostname } = new URL(page.url() === "about:blank" ? (process.env.E2E_BASE_URL ?? "http://localhost:3100") : page.url());
  await page.context().addCookies([{ name: "ef_demo_subject", value: subject, domain: hostname, path: "/" }]);
}

async function noHorizontalScroll(page: Page) {
  const over = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
  expect(over).toBeLessThanOrEqual(1);
}

/** Client-side navigation: keeps the in-page mock state (a reload would reset it). */
async function go(page: Page, path: string) {
  // next.router is a debugging hook of Next (allowed in this spec only): fail loudly if an upgrade removes it.
  await page.evaluate((p) => {
    const router = (window as unknown as { next?: { router?: { push: (to: string) => void } } }).next?.router;
    if (!router) throw new Error("window.next.router is missing: this Next version no longer exposes it; use the sidebar link plus goBack instead");
    router.push(p);
  }, path);
  await expect(page).toHaveURL((url) => url.pathname === path);
}

const tile = (page: Page, name: string) => page.getByRole("heading", { level: 3, name }).locator("xpath=ancestor::article[1]");

test.describe.configure({ timeout: 90_000 });

test.beforeEach(async ({ page }) => {
  await as(page, "demo_owner");
});

test.describe("Keep in sync switch", () => {
  test("flips only the setting: no approval is proposed, and the row is easy to hit on a phone", async ({ page }) => {
    await page.goto("/integrations");
    const google = tile(page, "Google Drive");
    await expect(google).toBeVisible({ timeout: 60_000 });
    await google.getByRole("button", { name: "Connect Google Drive" }).click();
    await expect(google).toContainText("Connected", { timeout: 30_000 });
    await google.getByRole("button", { name: "Choose folder" }).click();
    const folder = page.getByRole("dialog", { name: /Choose the Google Drive folder/ });
    await folder.getByRole("button", { name: "EximFlow" }).click();
    await folder.getByRole("button", { name: /Use "EximFlow"/ }).click();
    await expect(google).toContainText("Folder: EximFlow");

    await go(page, "/shipments/EXP-0418/documents");
    const section = page.getByRole("region", { name: "Cloud drive" });
    await expect(section).toBeVisible({ timeout: 60_000 });
    await section.getByRole("button", { name: "Save to drive" }).click();
    const dialog = page.getByRole("dialog", { name: "Save documents to your drive" });
    await dialog.getByRole("switch", { name: /Keep in sync/ }).click();
    await dialog.getByRole("button", { name: "Save", exact: true }).click();
    await expect(section.getByText("Waiting for approval", { exact: true })).toBeVisible();

    const keep = section.getByRole("switch", { name: /Keep in sync/ });
    await expect(keep).toHaveAttribute("aria-checked", "true");
    await keep.click();
    await expect(keep).toHaveAttribute("aria-checked", "false");
    await expect(page.getByText("Sync turned off", { exact: true })).toBeVisible();
    await keep.click();
    await expect(keep).toHaveAttribute("aria-checked", "true");
    await expect(page.getByText("Keeping in sync", { exact: true })).toBeVisible();

    await noHorizontalScroll(page);
    if ((page.viewportSize()?.width ?? 1440) < 768) {
      const row = keep.locator("xpath=ancestor::span[contains(@class,'inline-flex')][1]");
      expect((await row.boundingBox())!.height).toBeGreaterThanOrEqual(43.5);
    }
  });
});
