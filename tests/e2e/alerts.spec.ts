import { expect, test, type Locator, type Page } from "@playwright/test";

/**
 * HOM-04 Alerts (/alerts and the top-alerts card on /dashboards/owner), mock mode, desktop and phone: the card to the
 * page, a kind filter in the URL, snooze with Undo, assign, a viewer who may only open, and the 390 px layout (rows
 * as cards, filters in a sheet, no sideways scroll, targets of 44 px or more). Run through the cloud gate, never locally.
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

const rows = (page: Page) => page.locator("[data-alert-row]");

/** Snooze / Assign sit next to Open on a desktop and in the overflow menu on a phone. */
async function openAction(page: Page, row: Locator, action: "Snooze" | "Assign") {
  if (isPhone(page)) {
    await row.getByRole("button", { name: "More actions", exact: true }).click();
    if (action === "Assign") await page.getByRole("menuitem", { name: "Assign", exact: true }).click();
  } else {
    await row.getByRole("button", { name: action, exact: true }).click();
  }
}

/** On a phone the filters live in a sheet: open it, run `fn`, close it. */
async function withFilters(page: Page, fn: () => Promise<void>) {
  if (!isPhone(page)) return fn();
  await page.getByRole("button", { name: /^Filters/ }).click();
  const sheet = page.getByRole("dialog", { name: "Filter alerts", exact: true });
  await expect(sheet).toBeVisible();
  await fn();
  // The sheet stays mounted while the list reloads, so "Show alerts" closes it with every choice made in this visit.
  await sheet.getByRole("button", { name: "Show alerts", exact: true }).click();
  await expect(sheet).toBeHidden();
}

test.describe("alerts", () => {
  test("alert links open the matching demo records", async ({ page }) => {
    test.setTimeout(90_000);
    await as(page, "demo_owner");
    await page.goto("/alerts");
    await expect(rows(page)).toHaveCount(15);
    const subjects = rows(page).locator('a[href]').filter({ hasNotText: /^Open$/ });
    const links = await subjects.evaluateAll((items) =>
      items.map((e) => ({ ref: e.textContent!.trim(), href: e.getAttribute("href")! })),
    );
    const details = links.filter(({ href }) => !href.startsWith("/payments/realisation/countdown"));
    expect(details).toHaveLength(10);
    expect(new Set(details.map(({ href }) => href)).size).toBe(details.length);
    for (const { ref, href } of details) {
      await test.step(ref, async () => {
        await page.goto(href);
        await expect(page.locator("main")).toContainText(ref);
      });
    }
  });

  test("the dashboard card shows the top five and View all opens the page with every alert", async ({ page }) => {
    await page.goto("/dashboards/owner");
    const card = page.locator('[data-block="top-alerts"]');
    await expect(card.getByRole("heading", { name: "Top alerts", exact: true })).toBeVisible();
    await expect(card.locator("[data-top-alert]")).toHaveCount(5);
    await expect(card.locator("[data-top-alert]").first().getByText("40 days overdue", { exact: true })).toBeVisible();
    await card.getByRole("link", { name: "View all 15", exact: true }).filter({ visible: true }).click();
    await expect(page).toHaveURL(/\/alerts$/);
    await expect(page.getByRole("heading", { level: 1, name: "Alerts", exact: true })).toBeAttached();
    await expect(rows(page)).toHaveCount(15);
    const chips = page.locator("[data-counts]");
    await expect(chips.getByText("3 critical", { exact: true })).toBeVisible();
    await expect(chips.getByText("8 warning", { exact: true })).toBeVisible();
    await expect(chips.getByText("4 info", { exact: true })).toBeVisible();
    await expect(chips.getByText("0 snoozed", { exact: true })).toBeVisible();
  });

  test("a kind filter lives in the URL and survives a reload; Clear filters brings every alert back", async ({ page }) => {
    await page.goto("/alerts");
    await expect(rows(page)).toHaveCount(15);
    await withFilters(page, async () => {
      await page.getByRole("combobox", { name: "Kind", exact: true }).filter({ visible: true }).click();
      await page.getByRole("option", { name: "Scrip expiring", exact: true }).click();
    });
    await expect(page).toHaveURL(/\/alerts\?kind=scrip_expiring$/);
    await expect(rows(page)).toHaveCount(1);
    await expect(rows(page).first().getByText("Scrip expiring", { exact: true })).toBeVisible();
    await page.reload();
    await expect(rows(page)).toHaveCount(1);
    await page.getByRole("button", { name: "Clear filters", exact: true }).filter({ visible: true }).click();
    await expect(page).toHaveURL(/\/alerts$/);
    await expect(rows(page)).toHaveCount(15);
  });

  test("two kinds picked in one visit both apply (the filter bar and the sheet stay mounted)", async ({ page }) => {
    await page.goto("/alerts");
    await expect(rows(page)).toHaveCount(15);
    await withFilters(page, async () => {
      await page.getByRole("combobox", { name: "Kind", exact: true }).filter({ visible: true }).click();
      await page.getByRole("option", { name: "Scrip expiring", exact: true }).click();
      await expect(rows(page)).toHaveCount(1);
      await page.getByRole("option", { name: "Forward cover maturing", exact: true }).click();
    });
    await expect(page).toHaveURL(/kind=forward_cover_maturing&kind=scrip_expiring|kind=scrip_expiring&kind=forward_cover_maturing/);
    await expect(rows(page)).toHaveCount(2);
  });

  test("a filter with no match says so and offers to clear it", async ({ page }) => {
    await page.goto("/alerts?severity=info&assignee=me");
    await expect(page.getByText("No alerts match these filters", { exact: true })).toBeVisible();
    await expect(rows(page)).toHaveCount(0);
    await page.getByRole("button", { name: "Clear filters", exact: true }).filter({ visible: true }).click();
    await expect(rows(page)).toHaveCount(15);
  });

  test("snoozing for 3 days removes the row; Undo brings it back", async ({ page }) => {
    await page.goto("/alerts");
    await expect(rows(page)).toHaveCount(15);
    const first = rows(page).first();
    const key = await first.getAttribute("data-alert-row");
    await openAction(page, first, "Snooze");
    await page.getByRole("menuitem", { name: "3 days", exact: true }).click();
    await expect(rows(page)).toHaveCount(14);
    await expect(page.locator(`[data-alert-row="${key}"]`)).toHaveCount(0);
    await expect(page.getByText(/^Snoozed until \d{1,2} \w{3} \d{4}$/)).toBeVisible();
    await expect(page.locator("[data-counts]").getByText("1 snoozed", { exact: true })).toBeVisible();
    await page.getByRole("button", { name: "Undo", exact: true }).click();
    await expect(rows(page)).toHaveCount(15);
    await expect(page.locator(`[data-alert-row="${key}"]`)).toHaveCount(1);
  });

  test("assigning a member shows their name on the row, and Unassign takes it off", async ({ page }) => {
    await page.goto("/alerts");
    await expect(rows(page)).toHaveCount(15);
    const key = await rows(page).first().getAttribute("data-alert-row");
    const row = () => page.locator(`[data-alert-row="${key}"]`);
    await openAction(page, row(), "Assign");
    const dialog = page.getByRole("dialog", { name: "Assign alert", exact: true });
    await dialog.getByRole("combobox", { name: "Member", exact: true }).click();
    await page.getByRole("option").first().click();
    await dialog.getByRole("button", { name: "Assign", exact: true }).click();
    await expect(dialog).toBeHidden();
    await expect(row().locator("[data-assignee]")).toContainText(/^Assigned to /);
    await openAction(page, row(), "Assign");
    await page.getByRole("dialog", { name: "Assign alert", exact: true }).getByRole("button", { name: "Unassign", exact: true }).click();
    await expect(row().locator("[data-assignee]")).toHaveText("Unassigned");
  });

  test("the proceeds caution alert shows as a warning and its link opens that bill's drawer on the countdown (#548)", async ({ page }) => {
    await page.goto("/alerts");
    const row = page.locator('[data-alert-row][data-kind="proceeds_caution_risk"]');
    await expect(row).toHaveCount(1);
    await expect(row.getByText("Unrealised proceeds near the regulator's limit", { exact: true })).toBeVisible();
    await expect(row.locator('[data-tone="warn"]:has([data-severity-label])')).toHaveCount(1);
    await expect(row.getByRole("button", { name: "Snooze", exact: true }).or(row.getByRole("button", { name: "More actions", exact: true })).filter({ visible: true })).toHaveCount(1);
    await row.getByRole("link", { name: "Open", exact: true }).click();
    await expect(page).toHaveURL(/\/payments\/realisation\/countdown\?declaration_id=00000000-0000-4000-8061-000000000003$/);
    await expect(page.getByRole("dialog").getByText("Shipping bill 4410560 details", { exact: true })).toBeVisible();
    await noHorizontalScroll(page);
  });

  test("a viewer can open an alert but has no Snooze or Assign", async ({ page }) => {
    await as(page, "demo_viewer");
    await page.goto("/alerts");
    await expect(rows(page)).toHaveCount(7);
    await expect(rows(page).first().getByRole("link", { name: "Open", exact: true })).toBeVisible();
    await expect(page.getByRole("button", { name: "Snooze", exact: true })).toHaveCount(0);
    await expect(page.getByRole("button", { name: "Assign", exact: true })).toHaveCount(0);
    await expect(page.getByRole("button", { name: "More actions", exact: true })).toHaveCount(0);
  });

  test("fits the screen: no sideways scroll, rows are cards with an overflow menu, targets of 44 px or more on a phone", async ({ page }) => {
    await page.goto("/alerts");
    await expect(rows(page)).toHaveCount(15);
    await noHorizontalScroll(page);
    if (!isPhone(page)) {
      await expect(page.getByRole("button", { name: "Filters", exact: true })).toHaveCount(0);
      return;
    }
    const first = rows(page).first();
    await expect(first.getByRole("button", { name: "Snooze", exact: true })).toHaveCount(0);
    for (const target of [first.getByRole("link", { name: "Open", exact: true }), first.getByRole("button", { name: "More actions", exact: true }), page.getByRole("button", { name: "Filters", exact: true })]) {
      const box = await target.boundingBox();
      expect(box!.height).toBeGreaterThanOrEqual(44);
      expect(box!.width).toBeGreaterThanOrEqual(44);
    }
    // "Show alerts" in the sheet and "Clear filters" beside the button.
    await page.goto("/alerts?severity=critical");
    await expect(rows(page)).toHaveCount(3);
    const clearBox = await page.getByRole("button", { name: "Clear filters", exact: true }).filter({ visible: true }).first().boundingBox();
    expect(clearBox!.height).toBeGreaterThanOrEqual(43.9);
    await page.getByRole("button", { name: /^Filters/ }).click();
    const sheet = page.getByRole("dialog", { name: "Filter alerts", exact: true });
    const show = sheet.getByRole("button", { name: "Show alerts", exact: true });
    await expect(show).toBeVisible();
    await page.waitForTimeout(400); // the sheet slides in
    const showBox = await show.boundingBox();
    expect(showBox!.height).toBeGreaterThanOrEqual(43.9);
    await sheet.getByRole("button", { name: "Show alerts", exact: true }).click();
    await page.goto("/dashboards/owner");
    await expect(page.locator('[data-block="top-alerts"]')).toBeVisible();
    await noHorizontalScroll(page);
  });
});
