import { expect, test, type Page } from "@playwright/test";

/**
 * ORG-01 trading pair (#370), mock mode: the exporting and importing country in the new-worksheet dialog, the
 * "in force" lines, a refusal (the product's HS code changed after the agreement's edition) and the fix.
 */

const PEPPER = "00000011-0000-7000-8000-000000000004";
const TOWEL = "00000011-0000-7000-8000-000000000008";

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

async function openDialog(page: Page, productId: string) {
  await as(page, "demo_owner");
  await page.goto(`/products/${productId}?tab=origin`);
  await page.getByRole("button", { name: "New worksheet" }).filter({ visible: true }).first().click();
  const dialog = page.getByRole("dialog", { name: "New origin worksheet" });
  await expect(dialog).toBeVisible();
  return dialog;
}

async function chooseAgreement(page: Page, name: RegExp) {
  const dialog = page.getByRole("dialog", { name: "New origin worksheet" });
  await dialog.getByRole("combobox", { name: "Trade agreement" }).click();
  await page.getByRole("option", { name }).filter({ visible: true }).first().click();
}

async function chooseCountry(page: Page, label: string, country: string) {
  const dialog = page.getByRole("dialog", { name: "New origin worksheet" });
  await dialog.getByRole("combobox", { name: new RegExp(`^${label}`) }).filter({ visible: true }).click();
  await page.getByRole("option", { name: new RegExp(country) }).filter({ visible: true }).first().click();
}

test.describe("ORG-01 trading pair", () => {
  test("ac1_a_worksheet_is_created_for_a_pair_and_a_party_not_in_force_blocks_create", async ({ page }) => {
    const dialog = await openDialog(page, PEPPER);
    await chooseAgreement(page, /party dates/);
    await expect(dialog.getByRole("combobox", { name: /^Exporting country/ }).filter({ visible: true })).toHaveValue("India");
    await chooseCountry(page, "Importing country", "Myanmar");
    await expect(dialog.getByTestId("origin-not-in-force")).toContainText("isn't in force for Myanmar");
    await expect(dialog.getByRole("button", { name: "Create worksheet" })).toBeDisabled();
    await chooseCountry(page, "Importing country", "Philippines");
    await expect(dialog.getByTestId("origin-in-force").filter({ hasText: "In force from 2 Jun 2023" })).toBeVisible();
    await expect(dialog.getByTestId("origin-basis-hint").filter({ visible: true }).first()).toBeVisible();
    await dialog.getByLabel("Price", { exact: true }).fill("500");
    if (isPhone(page)) await noHorizontalScroll(page);
    await dialog.getByRole("button", { name: "Create worksheet" }).click();
    await expect(page).toHaveURL(new RegExp(`/products/${PEPPER}/origin/`));
    await expect(page.getByTestId("origin-result")).toBeVisible();
    await expect(page.getByRole("combobox", { name: /^Importing country/ }).filter({ visible: true })).toHaveValue("Philippines");
    if (isPhone(page)) await noHorizontalScroll(page);
  });

  test("ac7_a_changed_hs_code_is_refused_with_what_to_do_and_a_different_agreement_fixes_it", async ({ page }) => {
    const dialog = await openDialog(page, TOWEL);
    await chooseAgreement(page, /regional agreement/);
    await expect(dialog.getByTestId("origin-edition-note")).toContainText("HS 2007");
    await expect(dialog.getByTestId("origin-basis-hint").filter({ visible: true }).first()).toContainText("ex-works");
    await chooseCountry(page, "Exporting country", "Korea");
    await chooseCountry(page, "Importing country", "Germany");
    await dialog.getByLabel("Price", { exact: true }).fill("1000");
    await dialog.getByRole("button", { name: "Create worksheet" }).click();
    await expect(dialog.getByTestId("origin-error")).toContainText("changed after HS 2007");
    await expect(dialog.getByTestId("origin-error")).toContainText("customs broker");
    await expect(dialog.getByLabel("Price", { exact: true })).toHaveValue(/1,?000/);
    await chooseAgreement(page, /heading-shift/);
    await expect(dialog.getByTestId("origin-error")).toHaveCount(0);
    await dialog.getByRole("button", { name: "Create worksheet" }).click();
    await expect(page).toHaveURL(new RegExp(`/products/${TOWEL}/origin/`));
    await expect(page.getByTestId("origin-result")).toBeVisible();
    if (isPhone(page)) await noHorizontalScroll(page);
  });
});
