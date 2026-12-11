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

const tile = (page: Page, name: string) => page.getByRole("heading", { level: 3, name }).locator("xpath=ancestor::article[1]");

test.describe.configure({ timeout: 90_000 });

test.beforeEach(async ({ page }) => {
  await as(page, "demo_owner");
});

async function connectGoogleAndChooseFolder(page: Page, { reload = true } = {}) {
  if (reload) await page.goto("/integrations");
  const google = tile(page, "Google Drive");
  await expect(google).toBeVisible({ timeout: 60_000 });
  await google.getByRole("button", { name: "Connect Google Drive" }).click();
  // The consent page is another site: the link is checked, not followed.
  const consent = google.getByRole("link", { name: "Continue to Google Drive" });
  await expect(consent).toHaveAttribute("href", /google_drive/);
  await expect(consent).toHaveAttribute("target", "_blank");
  await expect(google).toContainText("Connected", { timeout: 30_000 });
  await expect(consent).toHaveCount(0);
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

  test("a shipment's documents tab has no Cloud drive section until a drive is connected, then offers Save to drive; the first save waits for approval", async ({ page }) => {
    test.skip((page.viewportSize()?.width ?? 0) < 1280, "moves between screens through the desktop sidebar so the in-page mock state is kept; the phone layout is covered by the tile test");
    await page.goto("/shipments/EXP-0418/documents");
    await expect(page.getByRole("heading", { level: 1, name: "EXP-0418" })).toBeVisible({ timeout: 60_000 });
    await expect(page.getByRole("heading", { level: 2, name: "Legalisation" })).toBeVisible();
    await expect(page.getByRole("region", { name: "Cloud drive" })).toHaveCount(0);

    // Connect on the integrations page (reached through the app: the mock state lives in the page), then go back.
    await page.getByRole("button", { name: "Show all settings" }).click();
    await page.getByRole("navigation", { name: "Primary" }).getByRole("link", { name: "Integrations" }).click();
    await expect(page).toHaveURL(/\/integrations$/);
    await connectGoogleAndChooseFolder(page, { reload: false });
    await page.goBack();
    await expect(page).toHaveURL(/\/shipments\/EXP-0418\/documents/);
    const section = page.getByRole("region", { name: "Cloud drive" });
    await section.getByRole("button", { name: "Save to drive" }).click();
    const dialog = page.getByRole("dialog", { name: "Save documents to your drive" });
    await expect(dialog).toContainText("Only final documents are saved");
    await dialog.getByRole("switch", { name: /Keep in sync/ }).click();
    await dialog.getByRole("button", { name: "Save" }).click();
    await expect(section.getByText("Waiting for approval")).toBeVisible();
    await expect(section.getByRole("link", { name: "Open approvals" })).toHaveAttribute("href", "/approvals");
  });

  test("the upload dialog offers From drive only when a drive is connected", async ({ page }) => {
    await page.goto("/documents?upload=1");
    const dialog = page.getByRole("dialog", { name: "Upload document" });
    await expect(dialog).toBeVisible({ timeout: 60_000 });
    await expect(dialog.locator('input[type="file"]')).toBeAttached();
    await expect(dialog.getByRole("tab", { name: "From drive" })).toHaveCount(0);
  });
});
