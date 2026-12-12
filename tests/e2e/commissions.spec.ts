import { expect as baseExpect, test, type Page } from "@playwright/test";

// The dev server compiles a route on its first visit: give screens time to arrive.
const expect = baseExpect.configure({ timeout: 15_000 });

/**
 * Commissions payable (#144, AGT-02) in mock mode at desktop and phone: the summary per representative, the accruals
 * with their selection rules, and settling two owed items into one drafted payment. The mock database lives in the
 * browser, so each test starts from the fixtures.
 */

const REP = "Gulf Trade Representatives Synthetic";

function base(): string {
  return process.env.E2E_BASE_URL ?? `http://localhost:${process.env.E2E_PORT ?? 3100}`;
}

async function setCookies(page: Page, values: Record<string, string>) {
  const { hostname } = new URL(base());
  await page.context().addCookies(Object.entries(values).map(([name, value]) => ({ name, value, domain: hostname, path: "/" })));
}

async function noHorizontalScroll(page: Page) {
  const over = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
  expect(over).toBeLessThanOrEqual(1);
}

/** A table row on desktop, a card on the phone: the list item that holds this order. */
const itemOf = (page: Page, order: string) => page.locator("[role=row], li").filter({ hasText: order }).filter({ visible: true }).first();

test.beforeEach(async ({ page }) => {
  await setCookies(page, { ef_demo_subject: "demo_owner" });
  await page.goto("/payments/commissions");
  await expect(page.getByRole("heading", { name: "Commissions payable", exact: true })).toBeVisible({ timeout: 30_000 });
});

test("the summary shows what each representative is owed per currency, and the accruals list below it", async ({ page }) => {
  const card = page.getByRole("listitem", { name: `${REP} · USD`, exact: true });
  await expect(card).toContainText("950.00");
  await expect(card).toContainText("1,425.00");
  await expect(itemOf(page, "SO-26-0042")).toContainText("INV-26-0101");
  await expect(itemOf(page, "SO-26-0045")).toContainText("Accrued");
  await noHorizontalScroll(page);
});

test("a credit-note reversal shows negative with its reason", async ({ page }) => {
  const link = page.getByRole("link", { name: "Reversed by credit note CN-26-0004", exact: true }).filter({ visible: true });
  await expect(link).toBeVisible();
  await expect(link).toHaveAttribute("href", /\/payments\/invoices\/[0-9a-f-]+\?tab=notes$/);
});

test("the credit-note link opens the invoice on its Notes tab with CN-26-0004 listed (#539)", async ({ page }) => {
  await page.getByRole("link", { name: "Reversed by credit note CN-26-0004", exact: true }).filter({ visible: true }).click();
  await expect(page).toHaveURL(/\/payments\/invoices\/[0-9a-f-]+\?tab=notes$/, { timeout: 30_000 });
  await expect(page.getByRole("tab", { name: /Notes/ }).filter({ visible: true }).first()).toHaveAttribute("aria-selected", "true");
  await expect(page.getByText("INV-26-0115", { exact: true }).filter({ visible: true }).first()).toBeVisible();
  await expect(page.getByText("CN-26-0004", { exact: true }).filter({ visible: true }).first()).toBeVisible();
});

test("Settle stays disabled for a mixed selection and settles two owed items of one representative and currency", async ({ page }) => {
  await itemOf(page, "SO-26-0042").getByRole("checkbox").check();
  await itemOf(page, "SO-26-0044").getByRole("checkbox").check();
  const settle = page.getByRole("button", { name: "Settle", exact: true });
  await expect(settle).toBeDisabled();
  await expect(settle).toHaveAttribute("title", "Select items in one currency at a time.");
  await itemOf(page, "SO-26-0044").getByRole("checkbox").uncheck();
  await itemOf(page, "SO-26-0043").getByRole("checkbox").check();
  await expect(settle).toBeEnabled();
  await settle.click();
  await expect(page.getByText(`Drafted payment to ${REP}: USD 950.00`, { exact: true })).toBeVisible();
  await expect(itemOf(page, "SO-26-0042")).toContainText("In settlement");
  await expect(itemOf(page, "SO-26-0043")).toContainText("In settlement");
});
