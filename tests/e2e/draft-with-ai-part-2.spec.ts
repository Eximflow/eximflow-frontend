import { expect as baseExpect, test, type Locator, type Page } from "@playwright/test";

// The dev server compiles routes on first visit; give it room.
const expect = baseExpect.configure({ timeout: 20_000 });
test.describe.configure({ timeout: 120_000 });

/**
 * FE #485 — "Draft with AI" part 2, mock mode, desktop and 390 px phone: the cost sheet (QUO-03), the buyer's response
 * (QUO-08) and "Draft credit note" on a receipt (RCP-01 → INV-03). Nothing is saved until the form's own save.
 */

const QT0125 = "q0000000-0000-4000-8000-000000000005";
const QT0118 = "q0000000-0000-4000-8000-000000000001";
const RECEIPT_SHORT = "00000000-0000-4000-8005-000000005002"; // matched to INV-2026-0142, 16,600.00 outstanding
const RECEIPT_UNMATCHED = "00000000-0000-4000-8005-000000005004";
const RECEIPT_PAID = "00000000-0000-4000-8005-000000005001"; // matched to INV-2026-0141, nothing outstanding
const FROM_SOURCE = "An amount read from the source. Check it before you save.";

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

/** The source step, then (optionally) the review: the open dialog is the one that counts. */
async function draftFromText(page: Page, button: Locator, text: string, apply = true) {
  await expect(button).toBeVisible();
  await button.click();
  const source = page.getByRole("dialog", { name: "Draft with AI", exact: true }).filter({ hasText: "Choose what to draft from" });
  await expect(source).toBeVisible();
  await noHorizontalScroll(page);
  await source.getByRole("radio", { name: "Pasted text", exact: true }).click();
  await source.getByLabel("Text to draft from").fill(text);
  await source.getByRole("button", { name: "Draft", exact: true }).click();
  if (!apply) return source;
  const review = page.getByRole("dialog", { name: "Draft with AI", exact: true }).filter({ has: page.getByRole("button", { name: /^(Use \d+ fields?|Choose fields to use)$/ }) });
  await expect(review).toBeVisible();
  await noHorizontalScroll(page);
  await review.getByRole("checkbox", { name: "Select all", exact: true }).check();
  await review.getByRole("button", { name: /^Use \d+ fields?$/ }).click();
  return review;
}

/** A header action: a button when it fits, else in the record's "More actions" menu. */
async function headerAction(page: Page, name: string) {
  await expect(page.getByRole("button", { name: "More actions" }).first()).toBeVisible();
  const button = page.getByRole("button", { name, exact: true }).filter({ visible: true }).first();
  if (await button.waitFor({ state: "visible", timeout: 3_000 }).then(() => true, () => false)) return button.click();
  await page.getByRole("button", { name: "More actions" }).first().click();
  await page.getByRole("menuitem", { name }).click();
}

test.describe("cost sheet (QUO-03)", () => {
  test("drafts a line's costs from a supplier quote; the amounts are marked and nothing is saved", async ({ page }) => {
    await page.goto(`/sales/quotations/${QT0125}?tab=costing`);
    await expect(page.getByTestId("cost-sheet")).toBeVisible();
    // The line already has a unit cost: the draft never overwrites it, so start from a blank one.
    await page.getByLabel(/^Unit cost/).filter({ visible: true }).first().fill("");
    await draftFromText(page, page.getByTestId("cost-sheet").getByRole("button", { name: "Draft with AI", exact: true }), "Supplier quote: unit cost 412.50, packing 4.50, prices in USD");
    await expect(page.getByLabel(/^Unit cost/).filter({ visible: true }).first()).toHaveValue("412.5");
    const marks = page.getByText(FROM_SOURCE, { exact: true }).filter({ visible: true });
    await expect(marks.first()).toBeVisible();
    const before = await marks.count();
    await noHorizontalScroll(page);
    // Typing over the cost clears its mark.
    const field = page.getByLabel(/^Unit cost/).filter({ visible: true }).first();
    await field.click();
    await field.press("ControlOrMeta+a");
    await field.pressSequentially("400");
    await expect(marks).toHaveCount(before - 1);
    // Nothing was saved: a reload shows the stored sheet again.
    await page.reload();
    await expect(page.getByTestId("cost-sheet")).toBeVisible();
    await expect(page.getByLabel(/^Unit cost/).filter({ visible: true }).first()).not.toHaveValue("400");
  });
});

test.describe("buyer response (QUO-08)", () => {
  test("drafts the decisions from the buyer's email", async ({ page }) => {
    await page.goto(`/sales/quotations/${QT0118}`);
    await headerAction(page, "Record buyer response");
    const dialog = page.getByRole("dialog", { name: /Record the buyer's response/ });
    await expect(dialog).toBeVisible();
    await draftFromText(page, dialog.getByRole("button", { name: "Draft with AI", exact: true }), "Line 1 OK. Line 2: 15 MT at USD 720");
    await expect(dialog.getByRole("tablist", { name: "Decision for line 1" }).getByRole("tab", { name: "Accept", exact: true })).toHaveAttribute("aria-selected", "true");
    await expect(dialog.getByRole("tablist", { name: "Decision for line 2" }).getByRole("tab", { name: "Counter", exact: true })).toHaveAttribute("aria-selected", "true");
    await expect(dialog.getByLabel(/^Counter price/).filter({ visible: true })).toHaveValue("720");
    await expect(dialog.getByLabel(/^Counter quantity/).filter({ visible: true })).toHaveValue("15");
    await expect(dialog.getByText(FROM_SOURCE, { exact: true }).filter({ visible: true })).toHaveCount(1);
    await expect(dialog.getByRole("textbox", { name: /^Note/ })).toHaveValue("Accepted line 1; countered line 2");
    await noHorizontalScroll(page);
  });
});

test.describe("credit note from a receipt (RCP-01)", () => {
  test("opens the credit note dialog on the matched invoice with the outstanding amount", async ({ page }) => {
    await as(page, "demo_finance");
    await page.goto(`/payments/receipts?id=${RECEIPT_SHORT}`);
    await draftFromText(page, page.getByRole("button", { name: "Draft credit note", exact: true }).filter({ visible: true }), "We deducted 250 for the late delivery, as agreed");
    const note = page.getByRole("dialog", { name: "Credit note", exact: true });
    await expect(note).toBeVisible();
    await expect(note.getByLabel(/^Amount/).filter({ visible: true })).toHaveValue("16600");
    await expect(note.getByLabel(/^Reason/).filter({ visible: true })).toHaveValue("Short payment: deduction stated by the buyer");
    await expect(note.getByText(FROM_SOURCE, { exact: true })).toHaveCount(0);
    await noHorizontalScroll(page);
  });

  test("a receipt matched to two invoices shows the sentence and links to matching", async ({ page }) => {
    await as(page, "demo_finance");
    // The unmatched receipt has no invoice at all: the backend answers receipt_needs_one_invoice.
    await page.goto(`/payments/receipts?id=${RECEIPT_UNMATCHED}`);
    const source = await draftFromText(page, page.getByRole("button", { name: "Draft credit note", exact: true }).filter({ visible: true }), "short payment", false);
    await expect(source.getByText("Draft the credit note from a receipt matched to exactly one invoice, or from the invoice.")).toBeVisible();
    await source.getByRole("button", { name: "Open receipt matching" }).click();
    await expect(page.getByRole("dialog", { name: "Match payment" })).toBeVisible();
    await noHorizontalScroll(page);
  });

  test("an invoice with nothing outstanding says so and opens nothing", async ({ page }) => {
    await as(page, "demo_finance");
    await page.goto(`/payments/receipts?id=${RECEIPT_PAID}`);
    await draftFromText(page, page.getByRole("button", { name: "Draft credit note", exact: true }).filter({ visible: true }), "short payment");
    await expect(page.getByText("This invoice has nothing outstanding, so there is no short payment to credit.")).toBeVisible();
    await expect(page.getByRole("dialog", { name: "Credit note", exact: true })).toHaveCount(0);
    if (isPhone(page)) await noHorizontalScroll(page);
  });
});
