import { expect, test, type Page } from "@playwright/test";

/**
 * HOM-04 Money at risk (card on /dashboards/owner and the page /money-at-risk), mock mode, desktop and phone:
 * card to page, kind filter in the URL, Check again, a viewer, and the 390 px layout (tabs scroll in their own row,
 * no sideways page scroll, targets of 44 px or more). Run through the cloud gate, never locally.
 */

const isPhone = (page: Page) => (page.viewportSize()?.width ?? 1440) < 900;

async function as(page: Page, subject: string) {
  const { hostname } = new URL(page.url() === "about:blank" ? (process.env.E2E_BASE_URL ?? "http://localhost:3100") : page.url());
  await page.context().addCookies([{ name: "ef_demo_subject", value: subject, domain: hostname, path: "/" }]);
}

async function noHorizontalScroll(page: Page) {
  const over = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
  expect(over).toBeLessThanOrEqual(1);
}

const tab = (page: Page, kind: string) => page.locator(`[data-kind-tab="${kind}"]`);
const rows = (page: Page) => page.locator("[data-risk-row]");

test.describe("money at risk", () => {
  test("the dashboard card shows the totals and the top three, and See all opens the page", async ({ page }) => {
    await page.goto("/dashboards/owner");
    const card = page.locator('[data-block="money-at-risk"]');
    await expect(card.getByRole("heading", { name: "Money at risk", exact: true })).toBeVisible();
    await expect(card.getByText("9 items", { exact: true })).toBeVisible();
    await expect(card.getByText("Recovered this year", { exact: true })).toBeVisible();
    await expect(card.locator("[data-risk-top]")).toHaveCount(3);
    await card.getByRole("link", { name: "See all", exact: true }).filter({ visible: true }).click();
    await expect(page).toHaveURL(/\/money-at-risk$/);
    await expect(page.getByRole("heading", { level: 1, name: "Money at risk", exact: true })).toBeAttached();
    await expect(rows(page)).toHaveCount(11);
  });

  test("the page lists totals, the eleven kinds and every item; the kind filter lives in the URL", async ({ page }) => {
    await page.goto("/money-at-risk");
    const totals = page.locator('[data-block="totals"]');
    await expect(totals.getByText("Total at risk", { exact: true })).toBeVisible();
    await expect(totals.getByText(/^Recovered since 1 Apr \d{4}$/)).toBeVisible();
    await expect(totals.getByText("Not converted: no rate for AED", { exact: true })).toBeVisible();
    await expect(page.locator("[data-kind-tab]")).toHaveCount(11); // sync V: + scrip_sale_unpaid
    await expect(rows(page)).toHaveCount(11);
    await expect(page.locator("[data-risk-row][data-kind='proceeds_deadline']").getByText("9 days overdue", { exact: true })).toBeVisible();
    await expect(page.locator("[data-risk-row][data-kind='bank_overcharge']").getByText("Not converted", { exact: true })).toBeVisible();

    await tab(page, "scrip_expiring").click();
    await expect(page).toHaveURL(/\/money-at-risk\?kind=scrip_expiring$/);
    await expect(rows(page)).toHaveCount(1);
    await expect(totals.getByText("Total for the selected kinds", { exact: true })).toBeVisible();
    // The other chips keep their own counts and totals while one kind is picked.
    await expect(tab(page, "proceeds_deadline")).toContainText("USD 40,000.00");
    await tab(page, "refund_held").click();
    await expect(page).toHaveURL(/kind=scrip_expiring&kind=refund_held$/);
    await expect(rows(page)).toHaveCount(2);
    // A reload keeps the filter.
    await page.reload();
    await expect(rows(page)).toHaveCount(2);
    await expect(tab(page, "scrip_expiring")).toHaveAttribute("aria-pressed", "true");
    await page.getByRole("button", { name: "All", exact: true }).click();
    await expect(page).toHaveURL(/\/money-at-risk$/);
    await expect(rows(page)).toHaveCount(11);
  });

  test("the proceeds caution kind: its chip says already counted above, one line per currency, the action opens the countdown", async ({ page }) => {
    await page.goto("/money-at-risk");
    await expect(tab(page, "proceeds_caution_risk").getByText("Already counted above", { exact: true })).toBeVisible();
    await expect(tab(page, "proceeds_caution_risk")).toContainText("2");
    await expect(tab(page, "proceeds_caution_risk")).not.toContainText("USD");
    await expect(page.locator('[data-block="totals"]').getByText("9 items", { exact: true })).toBeVisible();
    await tab(page, "proceeds_caution_risk").click();
    await expect(page).toHaveURL(/\/money-at-risk\?kind=proceeds_caution_risk$/);
    await expect(rows(page)).toHaveCount(2);
    await expect(page.locator('[data-risk-row$=":USD"]')).toHaveCount(1);
    await expect(page.locator('[data-risk-row$=":EUR"]')).toHaveCount(1);
    const link = page.locator('[data-risk-row$=":USD"]').getByRole("link", { name: "Open the countdown", exact: true });
    await expect(link).toHaveAttribute("href", /\/payments\/realisation\/countdown\?declaration_id=00000000-0000-4000-8061-000000000003$/);
    await link.click();
    await expect(page).toHaveURL(/\/payments\/realisation\/countdown\?declaration_id=/);
    const drawer = page.getByRole("dialog").filter({ has: page.getByRole("region", { name: "Chain", exact: true }) });
    await expect(drawer).toBeVisible();
    await expect(drawer).toContainText("4410560");
  });

  test("Check again shows progress, then Checked again, and refreshes Last checked", async ({ page }) => {
    await page.goto("/money-at-risk");
    await expect(page.locator("[data-last-checked]")).toContainText("hr ago");
    await page.getByRole("button", { name: "Check again", exact: true }).filter({ visible: true }).click();
    await expect(page.getByText("Checked again", { exact: true })).toBeVisible();
    await expect(page.locator("[data-last-checked]")).toContainText(/now|sec|min/);
    await expect(rows(page)).toHaveCount(11);
  });

  test("a viewer is told they have no access, and the dashboard has no money-at-risk card", async ({ page }) => {
    await as(page, "demo_viewer");
    await page.goto("/money-at-risk");
    await expect(page.getByText("You don't have access to this", { exact: true })).toBeVisible();
    await expect(page.getByRole("button", { name: "Check again", exact: true })).toHaveCount(0);
    await page.goto("/dashboards/owner");
    await expect(page.getByRole("heading", { name: "Export turnover", exact: true })).toBeVisible();
    await expect(page.locator('[data-block="money-at-risk"]')).toHaveCount(0);
  });

  test("fits the screen: no sideways scroll, kind tabs scroll in their own row on a phone, targets of 44 px or more", async ({ page }) => {
    await page.goto("/money-at-risk");
    await expect(rows(page)).toHaveCount(11);
    await noHorizontalScroll(page);
    if (!isPhone(page)) return;
    const tabs = page.locator("[data-kind-tabs]");
    expect(await tabs.evaluate((n) => n.scrollWidth > n.clientWidth)).toBe(true);
    for (const kind of ["incentive_unclaimed", "bank_overcharge"]) {
      const box = await tab(page, kind).boundingBox();
      expect(box!.height).toBeGreaterThanOrEqual(44);
    }
    const link = await page.locator("[data-risk-row]").first().getByRole("link").first().boundingBox();
    expect(link!.height).toBeGreaterThanOrEqual(44);
    const countdown = await page.locator("[data-countdown-link]").first().boundingBox();
    expect(countdown!.height).toBeGreaterThanOrEqual(44);
    await page.goto("/dashboards/owner");
    await expect(page.locator('[data-block="money-at-risk"]')).toBeVisible();
    await noHorizontalScroll(page);
  });
});
