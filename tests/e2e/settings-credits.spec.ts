import { expect, test, type Page } from "@playwright/test";

/**
 * SET-16 Usage & credits (#262), in mock mode: the balance, usage, rates and ledger on the real operations'
 * mock handlers, "Load more", a credit request, the viewer's no-access state and the phone layout (a card list,
 * no horizontal page scroll, touch targets of at least 44 px). Desktop and phone projects both run.
 */

async function as(page: Page, subject: string) {
  const { hostname } = new URL(page.url() === "about:blank" ? (process.env.E2E_BASE_URL ?? "http://localhost:3100") : page.url());
  await page.context().addCookies([{ name: "ef_demo_subject", value: subject, domain: hostname, path: "/" }]);
}
const isPhone = (page: Page) => (page.viewportSize()?.width ?? 1440) < 768;

async function noHorizontalScroll(page: Page) {
  const over = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
  expect(over).toBeLessThanOrEqual(1);
}

test.describe("Usage & credits (SET-16)", () => {
  test("shows balance, usage, rates and the first page of the ledger, and loads more", async ({ page }) => {
    await page.goto("/settings/billing");
    await expect(page.getByRole("heading", { level: 1, name: "Usage & credits" })).toBeVisible();
    await expect(page.getByText("1,240 credits left")).toBeVisible();
    await expect(page.getByText(/of 1,500 credits this month · resets/)).toBeVisible();
    await expect(page.getByText("Plenty left", { exact: true })).toBeVisible();
    await expect(page.getByRole("heading", { name: "Usage this month" })).toBeVisible();
    await expect(page.getByRole("table", { name: "By meter" })).toBeVisible();
    await page.getByText("How credits are counted", { exact: true }).click();
    await expect(page.getByText("1 credit per page")).toBeVisible();
    const ledger = page.getByRole("table", { name: "Credit history" });
    await expect(ledger.getByRole("row")).toHaveCount(51);
    await page.getByRole("button", { name: "Load more" }).click();
    await expect(ledger.getByRole("row")).toHaveCount(57);
    await expect(page.getByRole("button", { name: "Load more" })).toHaveCount(0);
    await noHorizontalScroll(page);
  });

  test("requests more credits and then shows the request waiting", async ({ page }) => {
    await page.goto("/settings/billing");
    await page.getByRole("button", { name: "Request more credits" }).click();
    const dialog = page.getByRole("dialog", { name: "Request more credits" });
    await dialog.getByRole("button", { name: "Send request" }).click();
    await expect(dialog.getByText("Tell us what you need the credits for.")).toBeVisible();
    await dialog.getByRole("textbox", { name: /What do you need the credits for/ }).fill("Onboarding a second team this month");
    await dialog.getByRole("button", { name: "Send request" }).click();
    await expect(page.getByText(/Request CR-[0-9A-F]{8} waiting for review/)).toBeVisible();
    await expect(page.getByRole("button", { name: "Request more credits" })).toHaveCount(0);
  });

  test("a viewer sees the no-access state", async ({ page }) => {
    await as(page, "demo_viewer");
    await page.goto("/settings/billing");
    await expect(page.getByRole("alert")).toBeVisible();
    await expect(page.getByText(/credits left/)).toHaveCount(0);
  });

  test("on a phone the ledger is a card list and nothing scrolls sideways", async ({ page }) => {
    test.skip(!isPhone(page), "phone layout");
    await page.goto("/settings/billing");
    await expect(page.getByText("1,240 credits left")).toBeVisible();
    await noHorizontalScroll(page);
    const ledger = page.getByRole("table", { name: "Credit history" });
    await expect(ledger.getByRole("row").nth(1)).toBeVisible();
    const row = ledger.locator("tbody tr").first();
    expect(await row.evaluate((el) => getComputedStyle(el).display)).toBe("grid");
    const request = page.getByRole("button", { name: "Request more credits" });
    expect((await request.boundingBox())!.height).toBeGreaterThanOrEqual(44);
    await page.getByRole("button", { name: "Load more" }).click();
    await noHorizontalScroll(page);
  });
});
