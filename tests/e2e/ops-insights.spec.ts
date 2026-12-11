import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page } from "@playwright/test";

/**
 * OPS-01/OPS-02 platform console (#263), mock mode: demo_owner passes the operator gate; anyone else sees the app's
 * not-found page. Insights list (table on desktop, cards below 900 px), workspace insights, no horizontal scroll at 390 px.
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
  // id + the offending elements, so a failure says where
  expect(r.violations.filter((v) => v.impact === "serious" || v.impact === "critical").map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(" ")).join(", ")}`)).toEqual([]);
}

test.describe.configure({ timeout: 60_000 });

test.describe("Platform console insights (OPS-01, OPS-02)", () => {
  test("an operator sees insights and opens a workspace", async ({ page }) => {
    await as(page, "demo_owner");
    await page.goto("/ops");
    await expect(page).toHaveURL(/\/ops\/insights$/);
    const screen = page.locator('[data-screen="OPS-01"]');
    await expect(page.getByText("EximFlow platform")).toBeVisible();
    await expect(page.getByRole("heading", { level: 1, name: "Insights" })).toBeVisible();
    await expect(screen.getByTestId("ops-totals")).toContainText("Workspaces");
    // no customer shell here
    await expect(page.locator("[data-console='ops']")).toBeVisible();

    if (phone(page)) {
      await expect(page.getByRole("table", { name: "Workspaces" })).toBeHidden();
      await expect(page.getByRole("list", { name: "Workspaces" }).getByRole("listitem")).toHaveCount(3);
    } else {
      await expect(page.getByRole("table", { name: "Workspaces" })).toBeVisible();
      await expect(page.getByRole("list", { name: "Workspaces" })).toBeHidden();
      await expect(page.getByRole("table", { name: "Workspaces" }).getByRole("row")).toHaveCount(4);
    }
    await noHorizontalScroll(page);
    await noSeriousA11y(page);

    // the alert filter
    const alerts = page.getByRole("group", { name: "Filter by alert" });
    await alerts.getByRole("button", { name: "Exhausted", exact: true }).click();
    await expect(page.locator('a[aria-label^="Open insights for"]:visible')).toHaveCount(1);
    await expect(page.locator('a[aria-label="Open insights for Gulf Line Trading Synthetic"]:visible')).toBeVisible();
    await alerts.getByRole("button", { name: "All", exact: true }).click();
    await expect(page.locator('a[aria-label^="Open insights for"]:visible')).toHaveCount(3);

    // open a workspace
    await page.locator('a[aria-label="Open insights for Meridian Exports Synthetic"]:visible').click();
    await expect(page).toHaveURL(/\/ops\/insights\/[0-9a-f-]+\?from=\d{4}-\d{2}-\d{2}&to=\d{4}-\d{2}-\d{2}$/);
    await expect(page.getByRole("heading", { level: 1, name: "Meridian Exports Synthetic" })).toBeVisible();
    await expect(page.getByTestId("ops-funnel").getByRole("listitem")).toHaveCount(6);
    await expect(page.getByTestId("ops-funnel")).toContainText("Not yet");
    await expect(page.getByTestId("ops-daily")).toContainText("Daily activity");
    await expect(page.getByTestId("ops-meters")).toContainText("Document pages read");
    await noHorizontalScroll(page);
    await noSeriousA11y(page);

    await page.getByRole("link", { name: "All workspaces" }).click();
    await expect(page.getByRole("heading", { level: 1, name: "Insights" })).toBeVisible();
  });

  test("anyone else gets the not-found page", async ({ page }) => {
    await as(page, "demo_viewer");
    await page.goto("/ops/insights");
    await expect(page.getByTestId("ops-not-found")).toBeVisible();
    await expect(page.getByRole("heading", { level: 1 })).toHaveText(/This page doesn.t exist/);
    await expect(page.getByText("EximFlow platform")).toHaveCount(0);
    await expect(page.getByRole("heading", { name: "Insights" })).toHaveCount(0);
    await noHorizontalScroll(page);
  });
});
