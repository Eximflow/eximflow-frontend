import { expect, test, type Page } from "@playwright/test";

/**
 * Tally buy side and read-back (TLY-01, mock mode): the "Purchases and payments" mapping group saves, and an
 * ambiguous ledger in "Matches to review" is linked to one of its candidates. Runs on desktop and at 390 px.
 */

const isPhone = (page: Page) => (page.viewportSize()?.width ?? 1440) < 768;

async function as(page: Page, subject: string) {
  const { hostname } = new URL(page.url() === "about:blank" ? (process.env.E2E_BASE_URL ?? "http://localhost:3100") : page.url());
  await page.context().addCookies([{ name: "ef_demo_subject", value: subject, domain: hostname, path: "/" }]);
}

async function noHorizontalScroll(page: Page) {
  const over = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
  expect(over).toBeLessThanOrEqual(1);
}

/** A button counts as a 44 px target when it is that tall or its touch hit area (the `hit` pseudo-element) is. */
async function touchHeight(button: ReturnType<Page["getByRole"]>) {
  return button.evaluate((el) => Math.max(el.getBoundingClientRect().height, Number.parseFloat(getComputedStyle(el, "::after").height) || 0));
}

test.describe.configure({ timeout: 60_000 });

test.beforeEach(async ({ page }) => {
  await as(page, "demo_owner");
});

test.describe("Tally purchases and payments mapping (TLY-01)", () => {
  test("fills the purchase mapping and saves it", async ({ page }) => {
    await page.goto("/integrations/tally");
    const form = page.getByRole("form", { name: "Mapping" });
    const group = form.getByRole("group", { name: "Purchases and payments" });
    await expect(group).toBeVisible();
    for (const label of ["Purchases ledger", "Expenses ledger (service bills)", "Input IGST ledger", "Input CGST ledger", "Input SGST ledger", "Supplier group", "Purchase voucher type", "Payment voucher type"]) {
      await expect(group.getByLabel(label, { exact: true })).toBeVisible();
    }
    await group.getByLabel("Purchases ledger", { exact: true }).click();
    await page.getByRole("option", { name: "Freight & Services", exact: true }).click();
    await form.getByRole("button", { name: "Save mapping" }).click();
    await expect(page.getByText("Mapping saved").first()).toBeVisible();
    if (isPhone(page)) await noHorizontalScroll(page);
  });
});

test.describe("Tally matches to review (TLY-01)", () => {
  test("links an ambiguous ledger to one of its candidates", async ({ page }) => {
    await page.goto("/integrations/tally");
    const panel = page.getByRole("region", { name: /Matches to review/ });
    await expect(panel.getByRole("heading", { name: "Matches to review (2)" })).toBeVisible();
    const row = panel.getByTestId("tally-review-row").filter({ hasText: "Patel Traders" });
    await expect(row.getByText("Several possible matches")).toBeVisible();
    if (isPhone(page)) {
      await noHorizontalScroll(page);
      for (const name of ["Link", "Ignore"]) expect(await touchHeight(row.getByRole("button", { name, exact: true }))).toBeGreaterThanOrEqual(44);
    }
    await row.getByRole("button", { name: "Link", exact: true }).click();
    const dialog = page.getByRole("dialog", { name: "Link “Patel Traders”" });
    await expect(dialog.getByRole("button", { name: "Link", exact: true })).toBeDisabled();
    await dialog.getByRole("radio", { name: "PATEL TRADERS", exact: true }).click();
    await dialog.getByRole("button", { name: "Link", exact: true }).click();
    await expect(page.getByText("Linked to PATEL TRADERS").first()).toBeVisible();
    await expect(panel.getByRole("heading", { name: "Matches to review (1)" })).toBeVisible();
    await expect(panel.getByTestId("tally-review-row").filter({ hasText: "Patel Traders" })).toHaveCount(0);
    await panel.getByRole("switch", { name: "Show resolved" }).click();
    await expect(panel.getByTestId("tally-review-row").filter({ hasText: "Gulf Star" })).toBeVisible();
    if (isPhone(page)) await noHorizontalScroll(page);
  });
});

test("sync log filters stay inside the panel on small phones", async ({ page }) => {
  await page.goto("/integrations/tally");
  const panel = page.locator("section[aria-labelledby=tally-log-h]");
  await expect(panel.getByRole("combobox").first()).toBeVisible();
  for (const width of [320, 360]) {
    await page.setViewportSize({ width, height: 820 });
    await noHorizontalScroll(page);
    expect(await panel.evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(true);
  }
});
