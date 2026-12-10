import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page } from "@playwright/test";

/**
 * SET-21 business days and holidays and the SET-03 e-invoicing section (#35), mock mode: the year's holidays, an
 * override with a reason, the calculator, the e-invoicing answer for an Indian entity, and the 390 px phone layout.
 */

async function as(page: Page, subject: string) {
  const { hostname } = new URL(page.url() === "about:blank" ? (process.env.E2E_BASE_URL ?? "http://localhost:3100") : page.url());
  await page.context().addCookies([{ name: "ef_demo_subject", value: subject, domain: hostname, path: "/" }]);
}

async function noHorizontalScroll(page: Page) {
  const over = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
  expect(over).toBeLessThanOrEqual(1);
}

test.describe.configure({ timeout: 60_000 });

test.beforeEach(async ({ page }) => {
  await as(page, "demo_owner");
});

test.describe("Business days and holidays (SET-21)", () => {
  test("lists the year's holidays, adds one with a reason and calculates business days", async ({ page }) => {
    await page.goto("/settings/holidays");
    await expect(page.getByRole("heading", { level: 1, name: "Business days and holidays" })).toBeVisible();
    const list = page.getByRole("list", { name: "Holidays" });
    await expect(list.getByText("Republic Day")).toBeVisible();
    await page.getByRole("button", { name: "Add a holiday" }).click();
    const dialog = page.getByRole("dialog", { name: "Add a holiday" });
    await dialog.getByRole("button", { name: "Add holiday" }).click();
    await expect(dialog.getByText("Enter a reason: it is kept in the audit log.")).toBeVisible();
    // The year the page shows, not the runner's clock.
    const year = (await page.getByRole("combobox", { name: "Year" }).innerText()).trim();
    await dialog.getByRole("textbox", { name: /Date/ }).fill(`10 Mar ${year}`);
    await dialog.getByRole("textbox", { name: /Name and reason/ }).fill("Eid al-Fitr (announced)");
    await dialog.getByRole("button", { name: "Add holiday" }).click();
    const row = list.getByRole("listitem").filter({ hasText: "Eid al-Fitr (announced)" });
    await expect(row).toContainText("Your workspace");
    await page.getByRole("button", { name: "Calculate" }).click();
    await expect(page.getByTestId("business-days-result")).toContainText("5 business days after");
    const r = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa", "wcag21aa"]).analyze();
    expect(r.violations.filter((v) => v.impact === "serious" || v.impact === "critical").map((v) => v.id)).toEqual([]);
  });

  test("a viewer reads the holidays and cannot change them", async ({ page }) => {
    await as(page, "demo_viewer");
    await page.goto("/settings/holidays");
    await expect(page.getByRole("list", { name: "Holidays" }).getByText("Republic Day")).toBeVisible();
    await expect(page.getByRole("button", { name: "Add a holiday" })).toHaveCount(0);
  });

  test("fits a 390 px phone", async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto("/settings/holidays");
    await expect(page.getByRole("list", { name: "Holidays" }).getByText("Republic Day")).toBeVisible();
    await noHorizontalScroll(page);
    await page.goto("/settings/registrations");
    await expect(page.getByRole("heading", { name: "India GST e-invoice (IRN)" })).toBeVisible();
    await noHorizontalScroll(page);
  });
});

test.describe("E-invoicing scope (SET-03)", () => {
  test("answers in scope since a date for the Indian entity", async ({ page }) => {
    await page.goto("/settings/registrations");
    const card = page.locator('[data-scheme="IN-IRN"]');
    await expect(card).toContainText("Not answered");
    await card.getByRole("radio", { name: "In scope", exact: true }).click();
    await card.getByRole("textbox", { name: /In scope since/ }).fill("1 Aug 2023");
    await card.getByRole("textbox", { name: /Basis/ }).click();
    await card.getByRole("button", { name: "Save" }).click();
    await expect(page.locator('[data-scheme="IN-IRN"]')).toContainText("In scope since 1 Aug 2023");
  });
});
