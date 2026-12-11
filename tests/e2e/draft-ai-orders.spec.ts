import { expect as baseExpect, test, type Page } from "@playwright/test";

// The dev server compiles routes on first visit; give it room.
const expect = baseExpect.configure({ timeout: 20_000 });
test.describe.configure({ timeout: 120_000 });

/**
 * FE #259 — "Draft with AI" on the new purchase order form (PO-01) and the sales order's Attach buyer PO dialog
 * (SO-03), mock mode, desktop and 390 px phone. The person picks pasted text, reviews, uses the fields; the form
 * shows them as "Suggested by AI"; nothing is saved until the form's own save.
 */

const SO0046 = "so000000-0000-4000-8000-000000000005";

async function noHorizontalScroll(page: Page) {
  const over = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
  expect(over).toBeLessThanOrEqual(1);
}

async function draftFromText(page: Page, open: () => Promise<void>, text: string) {
  await open();
  const source = page.getByRole("dialog", { name: "Draft with AI" }).filter({ hasText: "Choose what to draft from" });
  await expect(source).toBeVisible();
  await noHorizontalScroll(page);
  await source.getByRole("radio", { name: "Pasted text" }).click();
  await source.getByLabel("Text to draft from").fill(text);
  await source.getByRole("button", { name: "Draft", exact: true }).click();
  const review = page.getByRole("dialog", { name: "Draft with AI" }).filter({ has: page.getByRole("button", { name: /^Use \d+ fields?$/ }) });
  await expect(review).toBeVisible();
  await noHorizontalScroll(page);
  return review;
}

test.describe("new purchase order (PO-01)", () => {
  test("Draft with AI from pasted text fills the header and a line; saved only by Create", async ({ page }) => {
    await page.goto("/purchasing/orders/new");
    await expect(page.locator("[data-screen=PO-01]")).toBeVisible();
    const button = page.getByRole("button", { name: "Draft with AI" });
    await expect(button).toBeVisible();
    const box = await button.boundingBox();
    expect(box?.height ?? 0).toBeGreaterThanOrEqual(page.viewportSize()!.width < 768 ? 44 : 38);
    const review = await draftFromText(page, () => button.click(), "Offer 11/26: Sorbitol 70% 18,000 KGM in 250 kg drums, ready in 30 days, FOB Kandla, 30 days.");
    await expect(review.getByText("Supplier", { exact: true })).toBeVisible();
    await expect(review.getByText("No supplier chosen yet")).toBeVisible();
    await review.getByRole("button", { name: /^Use \d+ fields?$/ }).click();
    await expect(page.getByText(/fields? filled by AI/)).toBeVisible();
    await expect(page.getByTestId("po-draft-suggested")).toContainText("Suggested by AI");
    await expect(page.getByTestId("po-draft-suggested")).toContainText("Incoterm");
    await noHorizontalScroll(page);
    // Nothing was saved: we are still on the form.
    await expect(page).toHaveURL(/\/purchasing\/orders\/new/);
  });
});

test.describe("Attach buyer PO (SO-03)", () => {
  test("Draft with AI puts the PO number and date in the dialog; attaching is the person's save", async ({ page }) => {
    await page.goto(`/sales/orders/${SO0046}`);
    await expect(page.locator("main h1").first()).toBeAttached();
    const attach = page.getByRole("button", { name: "Attach buyer PO", exact: true }).filter({ visible: true }).first();
    if (await attach.waitFor({ state: "visible", timeout: 3_000 }).then(() => true, () => false)) await attach.click();
    else {
      await page.getByRole("button", { name: "More actions" }).first().click();
      await page.getByRole("menuitem", { name: "Attach buyer PO" }).click();
    }
    const dialog = page.getByRole("dialog", { name: /Attach the buyer's PO/ });
    await expect(dialog).toBeVisible();
    const button = dialog.getByRole("button", { name: "Draft with AI" });
    await expect(button).toBeVisible();
    const box = await button.boundingBox();
    expect(box?.height ?? 0).toBeGreaterThanOrEqual(page.viewportSize()!.width < 768 ? 44 : 38);
    const review = await draftFromText(page, () => button.click(), "Purchase Order No. PO-4471-26 dated 5 days ago");
    await expect(review.getByText("Buyer PO number")).toBeVisible();
    await review.getByRole("button", { name: /^Use \d+ fields?$/ }).click();
    await expect(dialog.getByRole("textbox", { name: /Buyer PO/ })).toHaveValue("PO-4471-26");
    await expect(dialog.getByTestId("po-draft-suggested")).toContainText("Suggested by AI");
    await expect(dialog).toBeVisible();
    await noHorizontalScroll(page);
    await dialog.getByRole("button", { name: "Attach buyer PO", exact: true }).click();
    await expect(page.getByText(/PO-4471-26/).first()).toBeVisible();
  });
});
