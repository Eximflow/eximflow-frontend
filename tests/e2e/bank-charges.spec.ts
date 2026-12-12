import { expect, test, type Locator, type Page } from "@playwright/test";

/**
 * #364: agreed bank charges on a company account (SET-04) and the bank's answer to a charge dispute on a receipt (RCP-01).
 * Mock mode (desktop + 390 px). The real calls, If-Match, error codes and check order are covered by vitest.
 * The mock database resets on a page load, so each flow stays on one page.
 */

const isPhone = (page: Page) => (page.viewportSize()?.width ?? 1440) < 768;

async function noHorizontalScroll(page: Page) {
  expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(1);
}

async function as(page: Page, subject: string) {
  const { hostname } = new URL(page.url() === "about:blank" ? (process.env.E2E_BASE_URL ?? "http://localhost:3100") : page.url());
  await page.context().addCookies([{ name: "ef_demo_subject", value: subject, domain: hostname, path: "/" }]);
}

test.describe.configure({ timeout: 90_000 });

test.beforeEach(async ({ page }) => {
  await as(page, "demo_owner");
});

/** On a phone every action is a 44 px target (`max-md:min-h-11`), not the shared 32 px button. */
async function expectTall(page: Page, button: Locator) {
  if (!isPhone(page)) return;
  expect((await button.boundingBox())!.height).toBeGreaterThanOrEqual(43.9);
}

test("agreed bank charges: add and archive a tariff", async ({ page }) => {
  await page.goto("/settings/bank-accounts");
  const card = page.getByRole("article").filter({ hasText: "HDFC EEFC (USD)" }).filter({ visible: true });
  const open = card.getByRole("button", { name: "Agreed bank charges for HDFC EEFC (USD)", exact: true });
  await expectTall(page, open);
  await open.click();
  const sheet = page.getByRole("dialog", { name: "HDFC EEFC (USD): agreed bank charges", exact: true });
  await expect(sheet.getByText("15.00 USD flat", { exact: true }).filter({ visible: true })).toBeVisible();
  await expect(sheet.getByText("In effect", { exact: true }).filter({ visible: true })).toBeVisible();

  // Add a newer tariff: the worked example follows the numbers, a date that is not later is refused.
  await expectTall(page, sheet.getByRole("button", { name: "Add tariff", exact: true }));
  await sheet.getByRole("button", { name: "Add tariff", exact: true }).click();
  const form = sheet.getByRole("form", { name: "Add a tariff", exact: true });
  await form.getByLabel(/^Percent of the remitted sum/).fill("0.125");
  await form.getByLabel(/^Minimum/).fill("10");
  await form.getByLabel(/^Maximum/).fill("50");
  await form.getByLabel(/^Tax percent/).fill("18");
  await expect(form.getByText("On a 10,000.00 USD remittance the bank may keep 14.82 USD.", { exact: true }).filter({ visible: true })).toBeVisible();
  const date = form.getByLabel(/^Effective from/);
  await date.fill("2026-04-01");
  await date.press("Tab");
  await form.getByRole("button", { name: "Add tariff", exact: true }).click();
  await expect(form.getByText("Start after 1 Apr 2026, the latest tariff for USD.", { exact: true }).filter({ visible: true })).toBeVisible();
  await date.fill("2026-12-01");
  await date.press("Tab");
  await form.getByRole("button", { name: "Add tariff", exact: true }).click();
  await expect(form).toBeHidden();
  await expect(sheet.getByText("0.125% of the remitted sum, at least 10.00, at most 50.00, plus 18% tax", { exact: true }).filter({ visible: true })).toBeVisible();
  await expect(sheet.getByText("From 1 Dec 2026", { exact: true }).filter({ visible: true })).toBeVisible();
  await noHorizontalScroll(page);

  // Archive the newer one: the earlier tariff is in effect again.
  await expectTall(page, sheet.getByRole("button", { name: "Archive the USD tariff from 1 Dec 2026", exact: true }));
  await sheet.getByRole("button", { name: "Archive the USD tariff from 1 Dec 2026", exact: true }).click();
  const confirm = page.getByRole("dialog", { name: "Archive this tariff?", exact: true });
  await expect(confirm.getByText("Money at risk will use the one before it.", { exact: true }).filter({ visible: true })).toBeVisible();
  if (isPhone(page)) expect((await confirm.boundingBox())!.width).toBeGreaterThanOrEqual(page.viewportSize()!.width - 2); // full width; buttons carry the shared 44 px `hit` area
  await confirm.getByRole("button", { name: "Archive tariff", exact: true }).click();
  await expect(sheet.getByText("0.125% of the remitted sum, at least 10.00, at most 50.00, plus 18% tax", { exact: true })).toHaveCount(0);
  await expect(sheet.getByText("15.00 USD flat", { exact: true }).filter({ visible: true })).toBeVisible();
});

test("receipt: record and withdraw the bank's answer", async ({ page }) => {
  await page.goto("/payments/receipts");
  await page.getByText("CHIPS 0336-7781", { exact: true }).filter({ visible: true }).first().click();
  const drawer = page.getByRole("dialog").filter({ has: page.getByRole("heading", { name: "Bank charge dispute", exact: true }) });
  await expect(drawer.getByText("No answer from the bank recorded.", { exact: true }).filter({ visible: true })).toBeVisible();

  await expectTall(page, drawer.getByRole("button", { name: "Record the bank's answer", exact: true }));
  await drawer.getByRole("button", { name: "Record the bank's answer", exact: true }).click();
  const dialog = page.getByRole("dialog", { name: "Record the bank's answer", exact: true });
  await expect(dialog.getByText("Up to 45.00 USD", { exact: true }).filter({ visible: true })).toBeVisible();
  if (isPhone(page)) {
    const box = (await dialog.boundingBox())!;
    expect(box.width).toBeGreaterThanOrEqual(page.viewportSize()!.width - 2);
  }
  await dialog.getByLabel(/^Refunded amount/).fill("45.01");
  const date = dialog.getByLabel(/^Answered on/);
  await date.fill("2026-12-05");
  await date.press("Tab");
  await expectTall(page, dialog.getByRole("button", { name: "Record answer", exact: true }));
  await expectTall(page, dialog.getByRole("button", { name: "Cancel", exact: true }));
  await dialog.getByRole("button", { name: "Record answer", exact: true }).click();
  await expect(dialog.getByText("The refund can't be more than the bank charges (45.00 USD).", { exact: true }).filter({ visible: true })).toBeVisible();
  await dialog.getByLabel(/^Refunded amount/).fill("21.35");
  await dialog.getByLabel(/^Bank reference/).fill("REF-88123");
  await dialog.getByRole("button", { name: "Record answer", exact: true }).click();
  await expect(dialog).toBeHidden();
  await expect(drawer.getByText("Refunded 21.35 USD on 5 Dec 2026", { exact: true }).filter({ visible: true })).toBeVisible();
  await expect(drawer.getByText("Bank reference REF-88123", { exact: true }).filter({ visible: true })).toBeVisible();
  await noHorizontalScroll(page);

  await expectTall(page, drawer.getByRole("button", { name: "Withdraw answer", exact: true }));
  await drawer.getByRole("button", { name: "Withdraw answer", exact: true }).click();
  const confirm = page.getByRole("dialog", { name: "Withdraw the bank's answer?", exact: true });
  await expect(confirm.getByText("The overcharge will be listed again if it still applies.", { exact: true }).filter({ visible: true })).toBeVisible();
  await confirm.getByRole("button", { name: "Withdraw answer", exact: true }).click();
  await expect(drawer.getByRole("button", { name: "Record the bank's answer", exact: true })).toBeVisible();
  await expect(drawer.getByText("Refunded 21.35 USD on 5 Dec 2026")).toHaveCount(0);

  // Record a declined answer: no amount field.
  await drawer.getByRole("button", { name: "Record the bank's answer", exact: true }).click();
  await dialog.getByRole("tab", { name: "Bank declined", exact: true }).click();
  await expect(dialog.getByLabel(/^Refunded amount/)).toHaveCount(0);
  await date.fill("2026-12-06");
  await date.press("Tab");
  await dialog.getByRole("button", { name: "Record answer", exact: true }).click();
  await expect(drawer.getByText("Declined on 6 Dec 2026", { exact: true }).filter({ visible: true })).toBeVisible();
});
