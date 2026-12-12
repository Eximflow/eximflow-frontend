import { expect, test, type Page } from "@playwright/test";

/**
 * SET-13 accounting books (#161), mock mode: the three cards with live status, the page for each provider, connect
 * and the return from the provider, one ledger at a time, the mapping saved with its waiting count, the sync log
 * with retry, the read-only member and the 390 px phone layout. Run through the cloud gate, never locally.
 */

async function as(page: Page, subject: string) {
  const { hostname } = new URL(page.url() === "about:blank" ? (process.env.E2E_BASE_URL ?? "http://localhost:3100") : page.url());
  await page.context().addCookies([{ name: "ef_demo_subject", value: subject, domain: hostname, path: "/" }]);
}

async function noHorizontalScroll(page: Page) {
  const over = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
  expect(over).toBeLessThanOrEqual(1);
}

const card = (page: Page, name: string) => page.getByRole("heading", { level: 3, name }).locator("xpath=ancestor::article[1]");

test.describe.configure({ timeout: 60_000 });

test.beforeEach(async ({ page }) => {
  await as(page, "demo_owner");
});

test.describe("Accounting books (SET-13)", () => {
  test("the cards show live status and link to the provider pages", async ({ page }) => {
    await page.goto("/integrations");
    const xero = card(page, "Xero");
    await expect(xero).toContainText("Connected");
    await expect(xero).toContainText("synced today");
    await expect(xero.getByRole("link", { name: /Open/ })).toHaveAttribute("href", "/integrations/accounting/xero");
    await expect(card(page, "QuickBooks Online")).toContainText("Not connected");
    await expect(card(page, "Zoho Books")).toContainText("Not connected");
    await card(page, "Xero").getByRole("link", { name: /Open/ }).click();
    await expect(page).toHaveURL(/\/integrations\/accounting\/xero$/);
    await expect(page.getByRole("heading", { level: 1, name: "Xero" })).toBeVisible();
  });

  test("the page shows the connection, the mapping and the sync log", async ({ page }) => {
    await page.goto("/integrations/accounting/xero");
    const status = page.getByRole("region", { name: "Connection" });
    await expect(status).toContainText("Demo Exports Ltd");
    await expect(page.getByRole("form", { name: "Mapping" })).toBeVisible();
    const log = page.getByRole("region", { name: "Sync log" });
    await expect(log.getByTestId("accounting-log-row")).toHaveCount(7);
    await expect(log).toContainText("Xero refused this: the contact name already exists.");
  });

  test("mapping the missing accounts saves and queues the waiting entry", async ({ page }) => {
    await page.goto("/integrations/accounting/xero");
    const form = page.getByRole("form", { name: "Mapping" });
    await expect(form).toContainText("1 entry is waiting for a mapping and starts sending when you save.");
    for (const [label, option] of [["Credit notes", "Sales returns"], ["Debit notes", "Debit adjustments"], ["Bank charges", "Bank fees"]] as const) {
      await form.getByLabel(label).click();
      await page.getByRole("option", { name: new RegExp(option) }).click();
    }
    await form.getByRole("button", { name: "Save and send 1 waiting entry" }).click();
    await expect(page.getByText("Mapping saved")).toBeVisible();
    await expect(form).not.toContainText("waiting for a mapping and starts sending");
  });

  test("retry sends a failed entry again; done entries can't be retried", async ({ page }) => {
    await page.goto("/integrations/accounting/xero");
    const rows = page.getByRole("region", { name: "Sync log" }).getByTestId("accounting-log-row");
    await expect(rows).toHaveCount(7);
    // Newest first: the queued receipt and the sent invoice come before the failed customer.
    await expect(rows.filter({ hasText: "INV/26-27/0212" }).getByRole("button", { name: /Retry/ })).toBeDisabled();
    const failed = rows.filter({ hasText: "Demo Hanseatic Chemie GmbH" });
    await expect(failed).toContainText("Failed");
    await failed.getByRole("button", { name: /Retry/ }).click();
    await expect(page.getByText(/Sending Demo Hanseatic Chemie GmbH again/)).toBeVisible();
    await expect(failed).toContainText("Queued");
  });

  test("one ledger at a time, then connect and return from the provider", async ({ page }) => {
    await page.goto("/integrations/accounting/quickbooks");
    await page.getByRole("button", { name: "Connect QuickBooks Online" }).click();
    await expect(page.getByText("Disconnect Xero first")).toBeVisible();
    await page.getByRole("link", { name: "Open Xero" }).click();
    await page.getByRole("button", { name: "Disconnect" }).click();
    await page.getByRole("dialog", { name: "Disconnect Xero?" }).getByRole("button", { name: "Disconnect" }).click();
    await expect(page.getByText("Xero disconnected")).toBeVisible();
    // Back to the QuickBooks page by history, not a reload: the demo's state lives in the page.
    await page.goBack();
    await page.getByRole("button", { name: "Connect QuickBooks Online" }).click();
    await expect(page).toHaveURL(/\/integrations\/accounting\/quickbooks/);
    await expect(page.getByText("QuickBooks Online connected")).toBeVisible();
    await expect(page.getByRole("form", { name: "Mapping" })).toBeVisible();
  });

  test("a failed return from the provider is readable", async ({ page }) => {
    await page.goto("/integrations/accounting/xero?error=oauth_state_invalid");
    await expect(page.getByText("The sign-in link expired or was already used. Connect again.")).toBeVisible();
  });

  test("a member without integrations:manage sees a read-only page", async ({ page }) => {
    await as(page, "demo_finance");
    await page.goto("/integrations/accounting/xero");
    await expect(page.getByText(/need permission to manage integrations/)).toBeVisible();
    await expect(page.getByRole("button", { name: "Disconnect" })).toHaveCount(0);
    await expect(page.getByRole("button", { name: /^Save/ })).toHaveCount(0);
    await expect(page.getByRole("button", { name: /Retry/ })).toHaveCount(0);
  });

  test("/integrations/accounting with no provider goes back to Integrations", async ({ page }) => {
    await page.goto("/integrations/accounting");
    await expect(page).toHaveURL(/\/integrations$/);
  });

  test("a viewer has no access; an unknown provider is a 404", async ({ page }) => {
    await as(page, "demo_viewer");
    await page.goto("/integrations/accounting/xero");
    await expect(page.getByText("You don't have access to this")).toBeVisible();
    const res = await page.goto("/integrations/accounting/sage");
    expect(res?.status()).toBe(404);
  });

  test("fits a 390 px phone", async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto("/integrations/accounting/xero");
    await expect(page.getByRole("form", { name: "Mapping" })).toBeVisible();
    await noHorizontalScroll(page);
    await page.goto("/integrations");
    await expect(card(page, "Xero")).toBeVisible();
    await noHorizontalScroll(page);
  });
});
