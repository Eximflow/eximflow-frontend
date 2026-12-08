import { expect as baseExpect, test, type Page } from "@playwright/test";

// The dev server compiles routes on first visit; give it room.
const expect = baseExpect.configure({ timeout: 20_000 });
test.describe.configure({ timeout: 120_000 });

/**
 * FE #54 — "Draft with AI" on the party drawer (PTY-02) and the quotation editor (QUO-02), mock mode. The
 * person picks a source, reviews each field (confidence, evidence), puts the ticked ones in the form; nothing is
 * saved until the form's own save. Desktop and phone (the dialogs fit, no horizontal scroll).
 */

const QT0125 = "q0000000-0000-4000-8000-000000000005";

async function noHorizontalScroll(page: Page) {
  const over = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
  expect(over).toBeLessThanOrEqual(1);
}

async function draftFromText(page: Page, opener: string | RegExp) {
  await page.getByRole("button", { name: opener }).filter({ visible: true }).first().click();
  const source = page.getByRole("dialog").filter({ hasText: "Choose what to draft from" });
  await expect(source).toBeVisible();
  await noHorizontalScroll(page);
  await source.getByRole("radio", { name: "Pasted text" }).click();
  await expect(source.getByRole("button", { name: "Draft", exact: true })).toBeDisabled();
  await source.getByLabel("Text to draft from").fill("Harborline Imports Inc.\nLong Beach, CA 90802\nEIN 84-2219031\ndana@harborline.example");
  await source.getByRole("button", { name: "Draft", exact: true }).click();
  const review = page.getByRole("dialog").filter({ has: page.getByRole("button", { name: /^Use \d+ fields?$/ }) });
  await expect(review).toBeVisible();
  await noHorizontalScroll(page);
  return review;
}

test.describe("party drawer", () => {
  test("Fill from a document or email: review, use fields, values land in the form, nothing is saved", async ({ page }) => {
    await page.goto("/parties?new=1");
    const drawer = page.locator("[data-screen=PTY-02]");
    await expect(drawer).toBeVisible();
    const review = await draftFromText(page, "Fill from a document or email");
    await expect(review.getByText("Legal name")).toBeVisible();
    await expect(review.getByText(/\d+% confident/).first()).toBeVisible();
    await expect(review.getByText("Not stated")).toBeVisible();
    await review.getByRole("button", { name: /^Use \d+ fields?$/ }).click();
    await expect(page.getByText(/fields? filled by AI/)).toBeVisible();
    await expect(page.getByLabel(/Legal name/)).toHaveValue("Harborline Imports Inc.");
    await expect(page.getByText(/Review the form, then save as usual/)).toBeVisible();
    await page.getByRole("button", { name: "Add party" }).last().click();
    await expect(page.getByText(/Added Harborline/)).toBeVisible();
    await noHorizontalScroll(page);
  });
});

test.describe("quotation editor", () => {
  test("Draft with AI fills empty terms and lines; the person saves", async ({ page }) => {
    await page.goto(`/sales/quotations/${QT0125}`);
    await expect(page.locator("[data-screen=QUO-02]")).toBeVisible();
    const open = page.getByRole("button", { name: "Draft with AI" }).filter({ visible: true }).first();
    if (!(await open.isVisible().catch(() => false))) await page.getByRole("button", { name: /more/i }).first().click();
    const review = await draftFromText(page, "Draft with AI");
    await expect(review.getByText(/\d+% confident/).first()).toBeVisible();
    await review.getByRole("button", { name: /^Use \d+ fields?$/ }).click();
    await expect(page.getByText(/fields? filled by AI/)).toBeVisible();
    await expect(page.getByText(/saved/i).filter({ hasText: /filled/ })).toHaveCount(0);
    await noHorizontalScroll(page);
  });
});
