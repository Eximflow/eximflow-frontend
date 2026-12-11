import { expect, test, type Page } from "@playwright/test";

/**
 * Cloud drives (#151), mock mode: the SET-13 drive tiles (connect opens the consent page, choose the shipment folder,
 * disconnect), "Save to drive" on a shipment's documents tab (first save waits for approval) and the upload dialog's
 * "From drive" tab. Mock state lives in the page, so the flows move between screens by clicking links, not by reloading.
 * Run through the cloud gate, never locally.
 */

async function as(page: Page, subject: string) {
  const { hostname } = new URL(page.url() === "about:blank" ? (process.env.E2E_BASE_URL ?? "http://localhost:3100") : page.url());
  await page.context().addCookies([{ name: "ef_demo_subject", value: subject, domain: hostname, path: "/" }]);
}

async function noHorizontalScroll(page: Page) {
  const over = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
  expect(over).toBeLessThanOrEqual(1);
}

/** The consent page is another site: record the URL instead of opening a tab. */
async function stubWindowOpen(page: Page) {
  await page.addInitScript(() => {
    (window as unknown as { __opened: string[] }).__opened = [];
    window.open = ((url?: string | URL) => {
      (window as unknown as { __opened: string[] }).__opened.push(String(url));
      return null;
    }) as typeof window.open;
  });
}

const tile = (page: Page, name: string) => page.getByRole("heading", { level: 3, name }).locator("xpath=ancestor::article[1]");

test.describe.configure({ timeout: 90_000 });

test.beforeEach(async ({ page }) => {
  await as(page, "demo_owner");
  await stubWindowOpen(page);
});

async function connectGoogleAndChooseFolder(page: Page) {
  await page.goto("/integrations");
  const google = tile(page, "Google Drive");
  await expect(google).toBeVisible({ timeout: 60_000 });
  await expect(tile(page, "Dropbox")).toContainText("Not available yet");
  await google.getByRole("button", { name: "Connect Google Drive" }).click();
  await expect(google).toContainText("Connected", { timeout: 30_000 });
  expect(await page.evaluate(() => (window as unknown as { __opened: string[] }).__opened)).toEqual([expect.stringContaining("google_drive")]);
  await google.getByRole("button", { name: "Choose folder" }).click();
  const dialog = page.getByRole("dialog", { name: /Choose the Google Drive folder/ });
  await dialog.getByRole("button", { name: "EximFlow" }).click();
  await dialog.getByRole("button", { name: /Use "EximFlow"/ }).click();
  await expect(google).toContainText("Folder: EximFlow");
}

test.describe("Cloud drives", () => {
  test("connects a drive, chooses the shipment folder and disconnects after confirming", async ({ page }) => {
    await connectGoogleAndChooseFolder(page);
    await noHorizontalScroll(page);
    const google = tile(page, "Google Drive");
    await google.getByRole("button", { name: "Disconnect" }).click();
    const confirm = page.getByRole("dialog", { name: "Disconnect Google Drive?" });
    await expect(confirm).toBeVisible();
    await confirm.getByRole("button", { name: "Disconnect" }).click();
    await expect(google).toContainText("Not connected");
    await expect(google.getByRole("button", { name: "Connect Google Drive" })).toBeVisible();
  });

  test("a member without integrations:manage sees the tiles but no buttons", async ({ page }) => {
    await as(page, "demo_viewer");
    await page.goto("/integrations");
    await expect(tile(page, "Google Drive")).toBeVisible({ timeout: 60_000 });
    await expect(tile(page, "Google Drive").getByRole("button")).toHaveCount(0);
  });

  test("a shipment's documents tab offers Save to drive; the first save waits for approval", async ({ page }) => {
    await page.goto("/shipments/EXP-0418/documents");
    await expect(page.getByRole("heading", { level: 1, name: "EXP-0418" })).toBeVisible({ timeout: 60_000 });
    const section = page.getByRole("region", { name: "Cloud drive" });
    await expect(section).toContainText("No drive is connected yet.");
    await section.getByRole("link", { name: "Open integrations" }).click();
    await expect(page).toHaveURL(/\/integrations$/);
    await connectGoogleAndChooseFolder(page);

    await page.goBack();
    await expect(page).toHaveURL(/\/shipments\/EXP-0418\/documents/);
    const again = page.getByRole("region", { name: "Cloud drive" });
    await again.getByRole("button", { name: "Save to drive" }).click();
    const dialog = page.getByRole("dialog", { name: "Save documents to your drive" });
    await expect(dialog).toContainText("Only final documents are saved");
    await dialog.getByRole("switch", { name: /Keep in sync/ }).click();
    await dialog.getByRole("button", { name: "Save" }).click();
    await expect(again.getByText("Waiting for approval")).toBeVisible();
    await expect(again.getByRole("link", { name: "Open approvals" })).toHaveAttribute("href", "/approvals");
    await noHorizontalScroll(page);
  });

  test("the upload dialog has a From drive tab that points to integrations when nothing is connected", async ({ page }) => {
    await page.goto("/documents?upload=1");
    const dialog = page.getByRole("dialog", { name: "Upload document" });
    await expect(dialog).toBeVisible({ timeout: 60_000 });
    await dialog.getByRole("tab", { name: "From drive" }).click();
    await expect(dialog).toContainText("No drive is connected yet.");
    await expect(dialog.getByRole("link", { name: "Open integrations" })).toHaveAttribute("href", "/integrations");
    await dialog.getByRole("tab", { name: "Upload" }).click();
    await expect(dialog.locator('input[type="file"]')).toBeAttached();
  });
});
