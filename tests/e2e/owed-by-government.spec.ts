import { expect, test, type Page } from "@playwright/test";

/**
 * HOM-04 Owed by the government (card on /dashboards/owner and the view /money-at-risk?view=government), mock mode,
 * desktop and phone: card to view, group filter in the URL, switch back to all, a viewer, and the 390 px layout (tabs
 * scroll in their own row, no sideways page scroll, targets of 44 px or more). Run through the cloud gate, never locally.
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

const tab = (page: Page, group: string) => page.locator(`[data-group-tab="${group}"]`);
const rows = (page: Page) => page.locator("[data-gov-row]");

test.describe("owed by the government", () => {
  test("the dashboard card shows the total, count and oldest item; See all opens the view; filter a group; switch back to all", async ({ page }) => {
    await page.goto("/dashboards/owner");
    const card = page.locator('[data-block="owed-by-government"]');
    await expect(card.getByRole("heading", { name: "Owed by the government", exact: true })).toBeVisible();
    await expect(card.getByText("7 items", { exact: true })).toBeVisible();
    await expect(card.locator("[data-oldest]")).toContainText("Oldest: Unused duty-credit scrips · RODTEP-SCRIP-0042 · waiting 719 days");
    await card.getByRole("link", { name: "See all", exact: true }).filter({ visible: true }).click();
    await expect(page).toHaveURL(/\/money-at-risk\?view=government$/);
    await expect(page.getByRole("heading", { level: 1, name: "Owed by the government", exact: true })).toBeAttached();
    await expect(rows(page)).toHaveCount(7);
    await expect(page.locator("[data-group-tab]")).toHaveCount(5);

    // Filter a group: it lives in the URL and survives a reload.
    await tab(page, "DRAWBACK").click();
    await expect(page).toHaveURL(/view=government&group=DRAWBACK$/);
    await expect(rows(page)).toHaveCount(2);
    await expect(page.locator('[data-block="totals"]').getByText("Total for the selected groups", { exact: true })).toBeVisible();
    // The other chips keep their own counts and totals while one group is picked.
    await expect(tab(page, "IGST_REFUND")).toContainText("USD 2,000.00");
    await tab(page, "SCRIPS").click();
    await expect(page).toHaveURL(/group=DRAWBACK&group=SCRIPS$/);
    await expect(rows(page)).toHaveCount(3);
    await page.reload();
    await expect(rows(page)).toHaveCount(3);
    await expect(tab(page, "SCRIPS")).toHaveAttribute("aria-pressed", "true");
    await page.getByRole("button", { name: "All", exact: true }).click();
    await expect(page).toHaveURL(/\/money-at-risk\?view=government$/);
    await expect(rows(page)).toHaveCount(7);

    // The switch goes back to #237's list and returns.
    await page.getByRole("tab", { name: "All money at risk", exact: true }).click();
    await expect(page).toHaveURL(/\/money-at-risk$/);
    await expect(page.locator("[data-risk-row]")).toHaveCount(11);
    await page.getByRole("tab", { name: "Owed by the government", exact: true }).click();
    await expect(page).toHaveURL(/\/money-at-risk\?view=government$/);
    await expect(rows(page)).toHaveCount(7);
  });

  test("the view lists totals, the groups and every item oldest first, with days waiting, due text and next step", async ({ page }) => {
    await page.goto("/money-at-risk?view=government");
    const totals = page.locator('[data-block="totals"]');
    await expect(totals.getByText("Total owed", { exact: true })).toBeVisible();
    await expect(totals.getByText("Not converted: no rate for AED", { exact: true })).toBeVisible();
    await expect(rows(page)).toHaveCount(7);
    const first = rows(page).first();
    await expect(first).toContainText("RODTEP-SCRIP-0042");
    await expect(first.getByText("Waiting 719 days", { exact: true })).toBeVisible();
    await expect(first.getByText("In 9 days", { exact: true })).toBeVisible();
    await expect(first.getByText("Next step: Use or sell the scrip", { exact: true })).toBeVisible();
    await expect(page.locator("[data-gov-row]", { hasText: "ROSCTL-0009" }).getByText("Waiting since today", { exact: true })).toBeVisible();
    await expect(page.locator("[data-gov-row]", { hasText: "ROSCTL-0007" }).getByText("Not converted", { exact: true })).toBeVisible();
    // An unknown group is a quiet empty state with a way back.
    await page.goto("/money-at-risk?view=government&group=NOPE");
    await expect(page.getByText("Nothing in this group", { exact: true })).toBeVisible();
    await page.getByRole("button", { name: "Show all groups", exact: true }).click();
    await expect(rows(page)).toHaveCount(7);
  });

  test("a viewer is told they have no access, and the dashboard has no card", async ({ page }) => {
    await as(page, "demo_viewer");
    await page.goto("/money-at-risk?view=government");
    await expect(page.getByText("You don't have access to this", { exact: true })).toBeVisible();
    await page.goto("/dashboards/owner");
    await expect(page.getByRole("heading", { name: "Export turnover", exact: true })).toBeVisible();
    await expect(page.locator('[data-block="owed-by-government"]')).toHaveCount(0);
  });

  test("fits the screen: no sideways scroll, group tabs scroll in their own row on a phone, targets of 44 px or more", async ({ page }) => {
    await page.goto("/money-at-risk?view=government");
    await expect(rows(page)).toHaveCount(7);
    await noHorizontalScroll(page);
    if (isPhone(page)) {
      const tabs = page.locator("[data-group-tabs]");
      expect(await tabs.evaluate((n) => n.scrollWidth > n.clientWidth)).toBe(true);
      for (const group of ["RODTEP", "SCRIPS"]) {
        const box = await tab(page, group).boundingBox();
        expect(box!.height).toBeGreaterThanOrEqual(44);
      }
      const link = await rows(page).first().getByRole("link").first().boundingBox();
      expect(link!.height).toBeGreaterThanOrEqual(44);
    }
    await page.goto("/dashboards/owner");
    await expect(page.locator('[data-block="owed-by-government"]')).toBeVisible();
    await noHorizontalScroll(page);
    if (isPhone(page)) {
      const link = await page.locator('[data-block="owed-by-government"] [data-oldest]').getByRole("link").boundingBox();
      expect(link!.height).toBeGreaterThanOrEqual(44);
    }
  });
});
