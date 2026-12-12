import { expect as baseExpect, test, type Locator, type Page } from "@playwright/test";

// The dev server compiles routes on first visit; give it room.
const expect = baseExpect.configure({ timeout: 20_000 });
test.describe.configure({ timeout: 120_000 });

/**
 * FE #365 — "Draft with AI" on the credit note dialog (INV-03) and the price list screens (PRL-01 header, PRL-02 lines),
 * mock mode, desktop and 390 px phone. The button follows the kinds list for the role (Finance drafts credit notes,
 * Sales drafts price lists, Sales has no credit note button). An amount read from the source is highlighted, never
 * pre-ticked, and nothing is saved until the form's own save.
 */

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

/** The source step, then the review: both dialogs are named "Draft with AI", only the open one counts. */
async function draftFromText(page: Page, button: Locator, text: string) {
  await expect(button).toBeVisible();
  await button.click();
  const source = page.getByRole("dialog", { name: "Draft with AI", exact: true }).filter({ hasText: "Choose what to draft from" });
  await expect(source).toBeVisible();
  await noHorizontalScroll(page);
  await source.getByRole("radio", { name: "Pasted text", exact: true }).click();
  await source.getByLabel("Text to draft from").fill(text);
  await source.getByRole("button", { name: "Draft", exact: true }).click();
  const review = page.getByRole("dialog", { name: "Draft with AI", exact: true }).filter({ has: page.getByRole("button", { name: /^(Use \d+ fields?|Choose fields to use)$/ }) });
  await expect(review).toBeVisible();
  await noHorizontalScroll(page);
  return review;
}

const FROM_SOURCE = "An amount read from the source. Check it before you save.";

test.describe("credit note dialog (INV-03)", () => {
  test("Finance drafts a credit note: amounts read from the source are marked and unticked; nothing is saved", async ({ page }) => {
    await as(page, "demo_finance");
    await page.goto("/payments/invoices?q=INV-2026-0149");
    await page.getByRole("link", { name: "INV-2026-0149" }).first().click();
    await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
    await page.getByRole("button", { name: "Credit note", exact: true }).first().click();
    const dialog = page.getByRole("dialog", { name: "Credit note", exact: true });
    await expect(dialog).toBeVisible();
    const review = await draftFromText(page, dialog.getByRole("button", { name: "Draft with AI", exact: true }), "Credit note: 1,240.50 incl. tax 198.00. 2 cartons not received.");
    const amount = review.getByRole("checkbox", { name: "Use the suggested Amount", exact: true });
    await expect(amount).not.toBeChecked();
    await expect(review.getByText(FROM_SOURCE, { exact: true }).first()).toBeVisible();
    await expect(review.getByRole("checkbox", { name: "Use the suggested Reason", exact: true })).toBeChecked();
    await amount.check();
    await review.getByRole("button", { name: /^Use \d+ fields?$/ }).click();
    await expect(page.getByText(/fields? filled by AI/)).toBeVisible();
    await expect(dialog.getByLabel(/^Amount/).filter({ visible: true })).toHaveValue(/1,?240\.50/);
    await expect(dialog.getByLabel(/^Reason/).filter({ visible: true })).toHaveValue("Short shipment: 2 cartons not received");
    await expect(dialog.getByText(FROM_SOURCE, { exact: true }).filter({ visible: true })).toBeVisible();
    await noHorizontalScroll(page);
    // Typing over the amount clears the mark.
    const field = dialog.getByLabel(/^Amount/).filter({ visible: true });
    await field.click();
    await field.press("ControlOrMeta+a");
    await field.pressSequentially("500");
    await expect(dialog.getByText(FROM_SOURCE, { exact: true }).filter({ visible: true })).toBeHidden();
  });

  test("Sales has no credit note button at all, so no Draft with AI there", async ({ page }) => {
    // Sales holds no finance permission: the invoice list is not theirs to open, and nothing offers a draft.
    await as(page, "demo_sales");
    await page.goto("/payments/invoices?q=INV-2026-0149");
    await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
    await expect(page.getByRole("button", { name: "Credit note", exact: true })).toHaveCount(0);
    await expect(page.getByRole("button", { name: "Draft with AI", exact: true })).toHaveCount(0);
  });
});

test.describe("price lists (PRL-01, PRL-02)", () => {
  test("Sales drafts the header on the New price list dialog", async ({ page }) => {
    await as(page, "demo_sales");
    await page.goto("/price-lists?new=1");
    const dialog = page.getByRole("dialog", { name: "New price list", exact: true });
    await expect(dialog).toBeVisible();
    const review = await draftFromText(page, dialog.getByRole("button", { name: "Draft with AI", exact: true }), "Spice price list Q1. All prices in USD, FOB Mundra. Black pepper 550 GL 6.20/kg.");
    // The lines belong to the editor's grid: the header review has no line rows.
    await expect(review.getByRole("checkbox", { name: "Use the suggested Unit price", exact: true })).toHaveCount(0);
    await review.getByRole("button", { name: /^Use \d+ fields?$/ }).click();
    await expect(dialog.getByRole("textbox", { name: "Name", exact: true })).toHaveValue("Spice price list Q1");
    await noHorizontalScroll(page);
  });

  test("Sales drafts lines on a new list's grid; the prices read from the source are marked", async ({ page }) => {
    test.skip(isPhone(page), "the spreadsheet grid is for keyboards; phones get cards");
    await as(page, "demo_sales");
    await page.goto("/price-lists?new=1");
    const dialog = page.getByRole("dialog", { name: "New price list", exact: true });
    await dialog.getByRole("textbox", { name: "Name", exact: true }).fill("Draft lines e2e");
    await dialog.getByRole("button", { name: "Create and add lines", exact: true }).click();
    await expect(page.getByRole("heading", { level: 1, name: "Draft lines e2e" })).toBeVisible();
    const review = await draftFromText(page, page.getByRole("button", { name: "Draft with AI", exact: true }), "Black pepper 550 GL 6.20/kg MOQ 500; Green cardamom 8 mm 24.80/kg");
    const prices = review.getByRole("checkbox", { name: "Use the suggested Unit price", exact: true });
    await expect(prices).toHaveCount(2);
    await expect(prices.first()).not.toBeChecked();
    await review.getByRole("checkbox", { name: "Select all", exact: true }).check();
    await review.getByRole("button", { name: /^Use \d+ fields?$/ }).click();
    await expect(page.getByTestId("price-list-from-source")).toHaveText(FROM_SOURCE);
    await expect(page.getByRole("grid", { name: "Price list lines" }).getByText(/Black pepper 550 GL/).first()).toBeVisible();
    // Drafting saves nothing: the grid is waiting for its own Save.
    await expect(page.getByText("Unsaved changes", { exact: true }).filter({ visible: true })).toBeVisible();
    await expect(page.getByRole("button", { name: "Discard", exact: true }).filter({ visible: true })).toBeEnabled();
  });
});
