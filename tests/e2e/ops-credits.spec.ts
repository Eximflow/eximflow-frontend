import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page } from "@playwright/test";

/**
 * OPS-03 / OPS-04 platform console credits (#265), mock mode: demo_owner is an operator. The top-up request queue
 * (table on desktop, cards below 900 px), grant and decline, a workspace's credits (add, deduct, the balance floor),
 * and the read-only rate card. No horizontal scroll at 390 px. Anyone else gets the not-found page (#263 gate).
 */

const MERIDIAN = "0190f0d4-7c1a-7000-a000-000000000001";
const phone = (page: Page) => (page.viewportSize()?.width ?? 1440) < 900;

async function as(page: Page, subject: string) {
  const { hostname } = new URL(page.url() === "about:blank" ? (process.env.E2E_BASE_URL ?? "http://localhost:3100") : page.url());
  await page.context().addCookies([{ name: "ef_demo_subject", value: subject, domain: hostname, path: "/" }]);
}

async function noHorizontalScroll(page: Page) {
  const over = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
  expect(over).toBeLessThanOrEqual(1);
}

async function noSeriousA11y(page: Page) {
  const r = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa", "wcag21aa"]).analyze();
  expect(r.violations.filter((v) => v.impact === "serious" || v.impact === "critical").map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(" ")).join(", ")}`)).toEqual([]);
}

test.describe.configure({ timeout: 60_000 });

test.describe("Platform console credits (OPS-03, OPS-04)", () => {
  test("an operator grants and declines top-up requests", async ({ page }) => {
    await as(page, "demo_owner");
    await page.goto("/ops/credits");
    await expect(page.getByRole("heading", { level: 1, name: "Credits", exact: true })).toBeVisible();
    const screen = page.locator('[data-screen="OPS-03"]');

    // open queue: table on desktop, cards on a phone
    const items = phone(page) ? page.getByRole("list", { name: "Credit requests", exact: true }).getByRole("listitem") : page.getByRole("table", { name: "Credit requests", exact: true }).getByRole("row");
    await expect(items).toHaveCount(phone(page) ? 2 : 3);
    await expect(screen).toContainText("Meridian Exports Synthetic");
    await expect(screen).toContainText("Importing last year's invoices this week");
    await expect(screen).toContainText("0 then / 0 now");
    await noHorizontalScroll(page);
    await noSeriousA11y(page);

    // grant 1,500 (the default) with a note
    await page.getByRole("button", { name: "Grant credits to Meridian Exports Synthetic", exact: true }).filter({ visible: true }).click();
    const grant = page.getByRole("dialog");
    await expect(grant.getByRole("textbox", { name: "Amount", exact: true })).toHaveValue("1500");
    await grant.getByRole("textbox", { name: "Note Optional", exact: true }).fill("Welcome");
    await grant.getByRole("button", { name: "Grant", exact: true }).click();
    await expect(page.getByText("1,500 credits added to Meridian Exports Synthetic.", { exact: true })).toBeVisible();

    // decline needs a note
    await page.getByRole("button", { name: "Decline the request from Nordhafen Handel Synthetic", exact: true }).filter({ visible: true }).click();
    const decline = page.getByRole("dialog");
    await decline.getByRole("button", { name: "Decline", exact: true }).click();
    await expect(decline.getByText("Enter a note.", { exact: true })).toBeVisible();
    await decline.getByRole("textbox", { name: "Note", exact: true }).fill("Use the monthly credits first");
    await decline.getByRole("button", { name: "Decline", exact: true }).click();
    await expect(page.getByText("Request CR-0193D4B7 from Nordhafen Handel Synthetic declined.", { exact: true })).toBeVisible();
    await expect(page.getByText("No requests waiting.", { exact: true })).toBeVisible();

    // they moved tabs
    await page.getByRole("tab", { name: /^Granted/ }).click();
    await expect(page.locator('[data-screen="OPS-03"] [data-request]').filter({ visible: true }).filter({ hasText: "Meridian Exports Synthetic" })).toHaveCount(2);
    await page.getByRole("tab", { name: /^Declined/ }).click();
    await expect(page.locator('[data-screen="OPS-03"] [data-request]').filter({ visible: true }).filter({ hasText: "Nordhafen Handel Synthetic" })).toHaveCount(2);
    await noHorizontalScroll(page);
    await noSeriousA11y(page);
  });

  test("an operator adds and deducts a workspace's credits", async ({ page }) => {
    await as(page, "demo_owner");
    await page.goto(`/ops/workspaces/${MERIDIAN}/credits`);
    await expect(page.getByRole("heading", { level: 1, name: "Meridian Exports Synthetic", exact: true })).toBeVisible();
    await expect(page.getByTestId("ops-credits-balance")).toHaveText("0");
    await expect(page.getByTestId("ops-credits-summary")).toContainText("Used up");
    await noHorizontalScroll(page);
    await noSeriousA11y(page);

    // add 50
    await page.getByRole("button", { name: "Add credits", exact: true }).click();
    let dialog = page.getByRole("dialog");
    await dialog.getByRole("textbox", { name: "Amount", exact: true }).fill("50");
    await dialog.getByRole("textbox", { name: "Reason", exact: true }).fill("Goodwill");
    await dialog.getByRole("button", { name: "Add credits", exact: true }).click();
    await expect(page.getByText("50 credits added to Meridian Exports Synthetic.", { exact: true })).toBeVisible();
    await expect(page.getByTestId("ops-credits-balance")).toHaveText("50");
    await expect(page.locator('[data-screen="OPS-04"] [data-entry]').filter({ visible: true }).filter({ hasText: "Goodwill" })).toHaveCount(1);

    // deduct more than the balance: inline, nothing changes
    await page.getByRole("button", { name: "Deduct credits", exact: true }).click();
    dialog = page.getByRole("dialog");
    await dialog.getByRole("textbox", { name: "Amount", exact: true }).fill("51");
    await dialog.getByRole("textbox", { name: "Reason", exact: true }).fill("Too much");
    await dialog.getByRole("button", { name: "Deduct credits", exact: true }).click();
    await expect(dialog.getByRole("alert")).toContainText("That would take the balance below 0.");
    await dialog.getByRole("textbox", { name: "Amount", exact: true }).fill("20");
    await dialog.getByRole("button", { name: "Deduct credits", exact: true }).click();
    await expect(page.getByText("20 credits deducted from Meridian Exports Synthetic.", { exact: true })).toBeVisible();
    await expect(page.getByTestId("ops-credits-balance")).toHaveText("30");
    await noHorizontalScroll(page);
  });

  test("the rate card lists the nine meters, read only", async ({ page }) => {
    await as(page, "demo_owner");
    await page.goto("/ops/credits/rates");
    await expect(page.getByRole("heading", { level: 1, name: "How credits are counted", exact: true })).toBeVisible();
    await expect(page.locator("[data-meter]").filter({ visible: true })).toHaveCount(9);
    await expect(page.locator('[data-meter="document_pages_read"]').filter({ visible: true })).toContainText("Document pages read");
    await expect(page.getByRole("textbox")).toHaveCount(0);
    await noHorizontalScroll(page);
    await noSeriousA11y(page);
  });

  test("anyone else gets the not-found page", async ({ page }) => {
    await as(page, "demo_viewer");
    await page.goto("/ops/credits");
    await expect(page.getByTestId("ops-not-found")).toBeVisible();
    await expect(page.getByRole("heading", { name: "Credits", exact: true })).toHaveCount(0);
  });
});
