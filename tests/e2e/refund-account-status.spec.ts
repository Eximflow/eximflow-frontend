import { expect, test, type Locator, type Page } from "@playwright/test";

/**
 * Refund account status (#366, mock mode): SET-04 chip and dialog, the INC-04 banner that follows it, and the claim
 * blockers with their "Fix it" links. The mock India rule is the synthetic ICEGATE one; the INR account starts "not set up".
 * Pages are reached by links and history, never `goto` twice, so the mock's state carries from screen to screen.
 */

const phone = (page: Page) => (page.viewportSize()?.width ?? 1440) < 900;
const visible = (page: Page, value: string) => page.getByText(value, { exact: true }).filter({ visible: true });
const account = (page: Page, name: string) => page.locator("article").filter({ has: page.getByRole("heading", { name, exact: true }) });

/** The sheet has stopped sliding: the same box on two reads in a row. */
async function stable(locator: Locator) {
  let last = "";
  await expect
    .poll(async () => {
      const now = JSON.stringify(await locator.boundingBox());
      const same = now === last;
      last = now;
      return same;
    })
    .toBe(true);
}

async function setStatus(page: Page, status: "Registered" | "Validated" | "Not validated") {
  const card = account(page, "HDFC current (INR)");
  await card.getByRole("button", { name: "Set refund status for HDFC current (INR)", exact: true }).filter({ visible: true }).click();
  const dialog = page.getByRole("dialog", { name: "Refund status of HDFC current (INR)", exact: true });
  await expect(dialog).toBeVisible();
  await stable(dialog); // on a phone the sheet slides in
  await dialog.getByRole("tab", { name: status, exact: true }).click();
  await dialog.getByRole("button", { name: "Save status", exact: true }).click();
  await expect(dialog).toHaveCount(0);
  return card;
}

test.describe("Refund account status (SET-04, INC-04)", () => {
  test("the banner follows the account: warn, block, then gone once validated", async ({ page }) => {
    await page.goto("/payments/incentives/igst-check");
    await expect(page.getByRole("heading", { level: 1, name: "IGST refund check", exact: true })).toBeVisible();
    const warn = page.getByRole("note").filter({ hasText: "No bank account is validated for IGST refunds." }).filter({ visible: true });
    await expect(warn).toBeVisible();
    await warn.getByRole("link", { name: "Open bank accounts", exact: true }).click();
    await expect(page).toHaveURL(/\/settings\/bank-accounts$/);

    // only the INR account carries the chip; the USD one is outside the rule
    await expect(account(page, "HDFC current (INR)").getByTestId("refund-status")).toBeVisible();
    await expect(account(page, "HDFC EEFC (USD)").getByTestId("refund-status")).toHaveCount(0);

    let card = await setStatus(page, "Not validated");
    await expect(card.getByTestId("refund-status").getByText("Not validated", { exact: true })).toBeVisible();
    await expect(visible(page, "Refund status of HDFC current (INR) saved")).toBeVisible();
    await page.goBack();
    const block = page.getByRole("alert").filter({ hasText: "Your refund bank account is not validated" }).filter({ visible: true });
    await expect(block).toBeVisible();
    await expect(block).toContainText("ICEGATE: IEC-wise PFMS invalidated accounts report");

    await block.getByRole("link", { name: "Open bank accounts", exact: true }).click();
    card = await setStatus(page, "Validated");
    await expect(card.getByTestId("refund-status").getByText("Validated", { exact: true })).toBeVisible();
    await page.goBack();
    await expect(page.getByRole("heading", { level: 1, name: "IGST refund check", exact: true })).toBeVisible();
    await expect(page.getByRole("note").filter({ hasText: "No bank account is validated" })).toHaveCount(0);
    await expect(page.getByRole("alert").filter({ hasText: "refund bank account is not validated" })).toHaveCount(0);
  });

  test("the dialog fits the screen: sources as links, 44 px targets and no sideways scroll on a phone", async ({ page }) => {
    await page.goto("/settings/bank-accounts");
    const card = account(page, "HDFC current (INR)");
    await card.getByRole("button", { name: "Set refund status for HDFC current (INR)", exact: true }).filter({ visible: true }).click();
    const dialog = page.getByRole("dialog", { name: "Refund status of HDFC current (INR)", exact: true });
    await expect(dialog.getByRole("link")).toHaveCount(2);
    await expect(dialog.getByText("Not yet confirmed by an expert", { exact: true })).toBeVisible();
    if (phone(page)) {
      await stable(dialog); // the sheet slides in
      const width = page.viewportSize()!.width;
      const box = (await dialog.boundingBox())!;
      expect(box.width).toBeGreaterThanOrEqual(width - 24);
      const save = (await dialog.getByRole("button", { name: "Save status", exact: true }).boundingBox())!;
      expect(save.height).toBeGreaterThanOrEqual(43.9);
      const action = (await card.getByRole("button", { name: "Set refund status for HDFC current (INR)", exact: true }).boundingBox())!;
      expect(action.height).toBeGreaterThanOrEqual(43.9);
    }
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
  });

  test("claims held by the GSTR-1 check link to the month to fix", async ({ page }) => {
    test.skip(phone(page), "the phone's claim cards leave out the blockers column; the dialog's link is covered by vitest");
    await page.goto("/payments/incentives");
    await expect(page.getByRole("heading", { level: 1, name: "Incentives", exact: true })).toBeVisible();
    const fix = page.getByRole("link", { name: "Fix it", exact: true }).filter({ visible: true }).first();
    await expect(fix).toBeVisible();
    await expect(fix).toHaveAttribute("href", /\/payments\/incentives\/igst-check\?period=\d{4}-\d{2}$/);
    await fix.click();
    await expect(page).toHaveURL(/\/payments\/incentives\/igst-check\?period=\d{4}-\d{2}$/);
    await expect(page.getByRole("heading", { level: 1, name: "IGST refund check", exact: true })).toBeVisible();
  });
});
