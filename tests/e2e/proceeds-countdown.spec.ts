import { expect, test, type Page } from "@playwright/test";

/**
 * #353: RLS-01 Countdown, the open shipping bills with their chain, days left and risk band. Mock mode: the synthetic
 * workspace answers with the same shapes as the real API (the real calls are covered by vitest).
 */

async function noHorizontalScroll(page: Page) {
  expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(1);
}

const bill = (page: Page, number: string) => page.getByText(number, { exact: true }).filter({ visible: true }).first();
const chips = (page: Page) => page.getByRole("group", { name: "Filter by risk band", exact: true });

test.describe("Export proceeds countdown (RLS-01)", () => {
  test("the Countdown tab lists the open bills and the band chips filter them", async ({ page }) => {
    await page.goto("/payments/realisation");
    await page.getByRole("link", { name: "Countdown", exact: true }).filter({ visible: true }).first().click();
    await expect(page).toHaveURL(/\/payments\/realisation\/countdown$/);
    await expect(bill(page, "4410275")).toBeVisible();
    await expect(page.getByText("276 days overdue", { exact: true }).filter({ visible: true }).first()).toBeVisible();

    await chips(page).getByRole("button", { name: /^Overdue 2 / }).click();
    await chips(page).getByRole("button", { name: /^Due soon 1 / }).click();
    await expect(page).toHaveURL(/band=overdue&band=due_soon/);
    await expect(bill(page, "4410275")).toBeVisible();
    await expect(bill(page, "4410560")).toBeVisible();
    await expect(page.getByText("4410981", { exact: true }).filter({ visible: true })).toHaveCount(0);
    await noHorizontalScroll(page);
  });

  test("open a bill, draft an extension and land on the new request", async ({ page }) => {
    await page.goto("/payments/realisation/countdown");
    await bill(page, "4410275").click();
    const drawer = page.getByRole("dialog").filter({ has: page.getByRole("region", { name: "Chain", exact: true }) });
    await expect(drawer.getByRole("region", { name: "Chain", exact: true })).toBeVisible();
    await drawer.getByRole("button", { name: "Draft extension", exact: true }).click();
    const dialog = page.getByRole("dialog", { name: "Request extension or write-off", exact: true });
    await expect(dialog.getByLabel(/^Reason/)).toHaveValue(/4410275/);
    await dialog.getByRole("button", { name: "Draft the letter", exact: true }).click();
    // The toast names the new request; the request page then shows exactly that one.
    const toast = page.getByRole("status").filter({ hasText: /^RRQ\S+ drafted/ }).first();
    await expect(toast).toBeVisible();
    const ref = (await toast.innerText()).match(/RRQ\S+/)![0];
    await expect(page).toHaveURL(/\/payments\/realisation\/requests\?id=/);
    await expect(page.getByText(ref, { exact: true }).filter({ visible: true }).first()).toBeVisible();
    await expect(page.getByText("Showing the request you opened.", { exact: true })).toBeVisible();
  });

  test("the layout fits a phone and the laptop with no sideways scroll", async ({ page }) => {
    await page.goto("/payments/realisation/countdown");
    await expect(bill(page, "4410275")).toBeVisible();
    await noHorizontalScroll(page);
    await page.setViewportSize({ width: 390, height: 800 });
    await expect(bill(page, "4410275")).toBeVisible();
    await noHorizontalScroll(page);
  });
});

test("mobile countdown links name both the bill and visible customer", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/payments/realisation/countdown");
  const card = page.locator('main li div[role="link"]').filter({ hasText: "4410981" });
  await expect(card).toHaveAccessibleName(/4410981.*Rhein Chemie Handels GmbH/);
  await card.focus();
  await page.keyboard.press("Enter");
  await expect(page.getByRole("dialog")).toBeVisible();
});
