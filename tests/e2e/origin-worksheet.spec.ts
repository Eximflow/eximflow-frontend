import { expect, test, type Page } from "@playwright/test";

/**
 * ORG-01 origin worksheet (#43), mock mode: the product's Origin tab, the worksheet page with the bill of
 * materials, the live result, confirm and the new version. Mock state lives in the page, so every flow moves by
 * clicking (client navigation), never by a second page.goto.
 */

const IPA = "00000011-0000-7000-8000-000000000001";
const PEPPER = "00000011-0000-7000-8000-000000000004";

const isPhone = (page: Page) => (page.viewportSize()?.width ?? 1440) < 768;

function base(): string {
  return process.env.E2E_BASE_URL ?? `http://localhost:${process.env.E2E_PORT ?? 3100}`;
}

async function as(page: Page, subject: string) {
  const { hostname } = new URL(base());
  await page.context().addCookies([{ name: "ef_demo_subject", value: subject, domain: hostname, path: "/" }]);
}

async function noHorizontalScroll(page: Page) {
  const over = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
  expect(over).toBeLessThanOrEqual(1);
}

/** The tab, then the product's seeded worksheet. */
async function openSeeded(page: Page) {
  await as(page, "demo_owner");
  await page.goto(`/products/${IPA}?tab=origin`);
  await expect(page.getByRole("heading", { name: "Rules of origin" })).toBeVisible();
  await page.getByTestId("origin-worksheet-row").first().click();
  await expect(page.getByTestId("origin-result")).toBeVisible();
}

test.describe("ORG-01 origin worksheet", () => {
  test("ac1_the_tab_lists_the_worksheet_and_the_page_shows_the_rule_and_the_rvc", async ({ page }) => {
    await as(page, "demo_owner");
    await page.goto(`/products/${IPA}?tab=origin`);
    const row = page.getByTestId("origin-worksheet-row").first();
    await expect(row).toContainText("Qualifies");
    await expect(row).toContainText("Synthetic trade agreement");
    await row.click();
    await expect(page).toHaveURL(new RegExp(`/products/${IPA}/origin/`));
    const result = page.getByTestId("origin-result");
    await expect(result.getByText("Qualifies · CTH or RVC")).toBeVisible();
    await expect(result.getByText("85.0 %", { exact: true }).first()).toBeVisible();
    await expect(result.getByText("Originating", { exact: true })).toBeVisible();
    await expect(result.getByText("Tariff shift ok")).toBeVisible();
    if (isPhone(page)) await noHorizontalScroll(page);
  });

  test("ac2_an_input_that_keeps_the_heading_fails_after_the_save", async ({ page }) => {
    test.skip(isPhone(page), "the spreadsheet grid is for keyboards; phones get cards");
    await openSeeded(page);
    const grid = page.getByRole("grid", { name: "Bill of materials" });
    // Second input (the catalyst, grid row 3): same heading as the product, and most of the price. Cells are
    // targeted by row and column, and the HS picker is closed before the next cell is touched.
    const cell = (row: number, col: number) => grid.locator(`[role="row"][aria-rowindex="${row}"] [role="gridcell"][aria-colindex="${col}"]`);
    await cell(3, 2).click();
    await page.keyboard.type("29051100");
    await page.keyboard.press("Enter");
    await expect(page.getByRole("listbox")).toHaveCount(0);
    await cell(3, 4).click();
    await page.keyboard.type("700");
    await page.keyboard.press("Enter");
    const result = page.getByTestId("origin-result");
    await expect(result.getByText("Doesn't qualify · CTH or RVC")).toBeVisible({ timeout: 10_000 });
    await expect(result.getByText("Fails", { exact: true })).toBeVisible();
    await expect(page.getByRole("button", { name: "Confirm worksheet" })).toBeDisabled();
  });

  test("ac3_confirm_locks_and_editing_makes_a_new_version_the_list_shows_with_the_old_archived", async ({ page }) => {
    await openSeeded(page);
    await page.getByRole("button", { name: "Confirm worksheet" }).click();
    await page.getByRole("dialog").getByRole("button", { name: "Confirm" }).click();
    await expect(page.getByText("Worksheet confirmed").first()).toBeVisible();
    await expect(page.getByRole("button", { name: "Confirm worksheet" })).toHaveCount(0);
    await expect(page.getByRole("button", { name: "Edit (new version)" })).toBeVisible();
    await page.getByRole("button", { name: "Edit (new version)" }).click();
    const price = page.getByLabel("Price", { exact: true });
    await price.fill("1100");
    await price.blur();
    await expect(page.getByText("Version 2 created; the confirmed one is archived.").first()).toBeVisible({ timeout: 10_000 });
    await page.getByRole("button", { name: "Back to product" }).click();
    await expect(page.getByTestId("origin-worksheet-row")).toHaveCount(2);
    await expect(page.locator('[data-testid="origin-worksheet-row"][data-archived="true"]')).toHaveCount(1);
    await expect(page.getByText("Archived", { exact: true })).toBeVisible();
    if (isPhone(page)) await noHorizontalScroll(page);
  });

  test("ac4_a_mixed_currency_shows_the_server_error_inline", async ({ page }) => {
    await openSeeded(page);
    const currency = page.getByRole("combobox", { name: /^Price currency/ });
    await expect(currency).toBeEnabled();
    await currency.click();
    await expect(currency).toHaveAttribute("aria-expanded", "true");
    await expect(currency).toBeFocused();
    await currency.clear();
    await expect(currency).toHaveValue("");
    await currency.pressSequentially("EUR");
    await expect(currency).toHaveValue("EUR");
    const eur = page.getByRole("option", { name: /EUR/ }).first();
    await eur.waitFor({ state: "visible", timeout: 5_000 }).catch(async (e) => {
      const state = await page.evaluate(() => {
        const l = document.querySelector('[role="listbox"]');
        return { listbox: l ? l.outerHTML.slice(0, 600) : null, expanded: document.activeElement?.getAttribute("aria-expanded"), value: (document.activeElement as HTMLInputElement | null)?.value };
      });
      throw new Error(`EUR option missing: ${JSON.stringify(state)} / ${String(e)}`);
    });
    await eur.click();
    await expect(page.getByTestId("origin-error")).toContainText("another currency", { timeout: 10_000 });
  });

  test("ac5_an_empty_product_offers_a_new_worksheet", async ({ page }) => {
    await as(page, "demo_owner");
    await page.goto(`/products/${PEPPER}?tab=origin`);
    await expect(page.getByText("No origin worksheets yet")).toBeVisible();
    await page.getByRole("button", { name: "New worksheet" }).click();
    const dialog = page.getByRole("dialog", { name: "New origin worksheet" });
    await dialog.getByRole("button", { name: "Create worksheet" }).click();
    await expect(dialog.getByText("Choose an agreement.")).toBeVisible();
    await dialog.getByRole("combobox", { name: "Trade agreement" }).click();
    await page.getByRole("option", { name: /Synthetic heading-shift/ }).click();
    await dialog.getByLabel("Price", { exact: true }).fill("500");
    await dialog.getByRole("button", { name: "Create worksheet" }).click();
    await expect(page).toHaveURL(new RegExp(`/products/${PEPPER}/origin/`));
    await expect(page.getByTestId("origin-result")).toBeVisible();
    if (isPhone(page)) await noHorizontalScroll(page);
  });

  test("ac5_a_viewer_reads_the_worksheets_but_cannot_start_one", async ({ page }) => {
    await as(page, "demo_viewer");
    await page.goto(`/products/${IPA}?tab=origin`);
    await expect(page.getByTestId("origin-worksheet-row").first()).toBeVisible();
    await expect(page.getByRole("button", { name: "New worksheet" })).toHaveCount(0);
  });
});
