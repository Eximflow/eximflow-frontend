import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page } from "@playwright/test";

/**
 * OPS-05 platform console sign-ups (#266), mock mode: demo_owner is an operator. The approval switch (confirm first),
 * the Pending / Active / Declined lists (table on desktop, cards below 900 px), approve and decline, no horizontal
 * scroll at 390 px. Anyone else gets the not-found page (#263 gate).
 */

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

test.describe("Platform console sign-ups (OPS-05)", () => {
  test("an operator turns approval on, approves and declines", async ({ page }) => {
    await as(page, "demo_owner");
    await page.goto("/ops/signups");
    await expect(page.getByRole("heading", { level: 1, name: "Sign-ups" })).toBeVisible();
    const screen = page.locator('[data-screen="OPS-05"]');

    // pending list: table on desktop, cards on a phone
    const items = phone(page) ? page.getByRole("list", { name: "Sign-ups" }).getByRole("listitem") : page.getByRole("table", { name: "Sign-ups" }).getByRole("row");
    await expect(items).toHaveCount(phone(page) ? 2 : 3);
    await expect(screen).toContainText("Quick Trade Synthetic");
    await expect(screen).toContainText("founder@quicktrade.example");
    await expect(page.getByTestId("ops-signups-badge")).toContainText("2");
    await noHorizontalScroll(page);
    await noSeriousA11y(page);

    // the switch asks first
    const sw = page.getByRole("switch", { name: /Require approval for new sign-ups/ });
    await expect(sw).not.toBeChecked();
    await sw.click();
    const dialog = page.getByRole("dialog");
    await expect(dialog).toContainText("Workspaces that already exist are not affected.");
    await dialog.getByRole("button", { name: "Cancel" }).click();
    await expect(sw).not.toBeChecked();
    await sw.click();
    await page.getByRole("dialog").getByRole("button", { name: "Require approval" }).click();
    await expect(sw).toBeChecked();
    await expect(page.getByTestId("ops-signup-setting")).toContainText("Changed by");

    // approve one
    await page.locator('button[aria-label="Approve Quick Trade Synthetic"]:visible').click();
    await expect(page.getByRole("dialog")).toContainText("They get 1,500 AI credits and a welcome email.");
    await page.getByRole("dialog").getByRole("button", { name: "Approve", exact: true }).click();
    await expect(page.getByText("Quick Trade Synthetic approved.")).toBeVisible();
    await expect(page.getByTestId("ops-signups-badge")).toContainText("1");

    // decline needs a reason
    await page.locator('button[aria-label="Decline Harbour Lane Imports Synthetic"]:visible').click();
    const decline = page.getByRole("dialog");
    await decline.getByRole("button", { name: "Decline", exact: true }).click();
    await expect(decline.getByText("Enter a reason.")).toBeVisible();
    await decline.getByRole("textbox", { name: /Reason/ }).fill("Not a trading business");
    await decline.getByRole("button", { name: "Decline", exact: true }).click();
    await expect(page.getByText("Harbour Lane Imports Synthetic declined.")).toBeVisible();
    await expect(page.getByText("No sign-ups waiting.")).toBeVisible();
    await expect(page.getByTestId("ops-signups-badge")).toHaveCount(0);

    // they moved tabs
    await page.getByRole("tab", { name: /^Declined/ }).click();
    await expect(page.locator('[data-screen="OPS-05"] [data-signup]:visible').filter({ hasText: "Harbour Lane Imports Synthetic" })).toHaveCount(1);
    await noHorizontalScroll(page);
    await noSeriousA11y(page);
  });

  test("anyone else gets the not-found page", async ({ page }) => {
    await as(page, "demo_viewer");
    await page.goto("/ops/signups");
    await expect(page.getByTestId("ops-not-found")).toBeVisible();
    await expect(page.getByRole("heading", { name: "Sign-ups" })).toHaveCount(0);
  });
});
