import { expect as baseExpect, test, type Locator, type Page } from "@playwright/test";

// The dev server compiles routes on first visit; give it room.
const expect = baseExpect.configure({ timeout: 20_000 });
test.describe.configure({ timeout: 120_000 });

/**
 * FE #260 — "Draft with AI" on the New product dialog, the company profile's edit drawers and the New registration
 * drawer, mock mode, desktop and 390 px phone. The person pastes text, reviews, uses the fields; the form shows them as
 * "Suggested by AI"; nothing is saved until the form's own save.
 */

async function noHorizontalScroll(page: Page) {
  const over = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
  expect(over).toBeLessThanOrEqual(1);
}

async function expectTouchHeight(page: Page, button: Locator) {
  // The entering drawer transforms its children. Check the layout and the settled hit area.
  const minimum = page.viewportSize()!.width < 768 ? 44 : 30;
  await expect.poll(() => button.evaluate((el) => parseFloat(getComputedStyle(el).height))).toBeGreaterThanOrEqual(minimum);
  await expect.poll(async () => (await button.boundingBox())?.height ?? 0).toBeGreaterThanOrEqual(minimum);
}

async function draftFromText(page: Page, button: Locator, text: string) {
  await expect(button).toBeVisible();
  await expectTouchHeight(page, button);
  await button.click();
  const source = page.getByRole("dialog", { name: "Draft with AI", exact: true }).filter({ hasText: "Choose what to draft from" });
  await expect(source).toBeVisible();
  await noHorizontalScroll(page);
  await source.getByRole("radio", { name: "Pasted text", exact: true }).click();
  await source.getByLabel("Text to draft from").fill(text);
  await source.getByRole("button", { name: "Draft", exact: true }).click();
  const review = page.getByRole("dialog", { name: "Draft with AI", exact: true }).filter({ has: page.getByRole("button", { name: /^Use \d+ fields?$/ }) });
  await expect(review).toBeVisible();
  await noHorizontalScroll(page);
  return review;
}

function suite(label: string) {
  test.describe(`${label}: new product (PRD-02)`, () => {
    test("Draft with AI fills the dialog; the HS suggestion is the person's choice; saved only by Create product", async ({ page }) => {
      await page.goto("/products");
      await page.getByRole("button", { name: "New product", exact: true }).filter({ visible: true }).first().click();
      const dialog = page.getByRole("dialog", { name: "New product", exact: true });
      await expect(dialog).toBeVisible();
      const review = await draftFromText(page, dialog.getByRole("button", { name: "Draft with AI", exact: true }), "Sorbitol 70% Solution, technical grade, made in India");
      const hs = review.getByRole("checkbox", { name: "Use the suggested HS code", exact: true });
      await expect(hs).not.toBeChecked();
      await expect(review.getByText("2905.44.00 — D-glucitol (sorbitol)", { exact: true })).toBeVisible();
      await hs.check();
      await review.getByRole("button", { name: /^Use \d+ fields?$/ }).click();
      await expect(page.getByText(/fields? filled by AI/)).toBeVisible();
      await expect(dialog.getByRole("textbox", { name: /^Name/ })).toHaveValue("Sorbitol 70% Solution");
      await expect(dialog.getByRole("combobox", { name: "HS code", exact: true })).toHaveValue("29054400");
      await expect(dialog.getByTestId("product-draft-suggested")).toContainText("Suggested by AI");
      await noHorizontalScroll(page);
      // Nothing is saved yet: the dialog is still open and no product was created.
      await expect(dialog).toBeVisible();
      await expect(page.getByText(/Created|was created/)).toHaveCount(0);
      await dialog.getByRole("textbox", { name: /^SKU/ }).fill("SORB-70");
      await dialog.getByRole("combobox", { name: /^Base unit/ }).click();
      await page.getByRole("option").filter({ visible: true }).first().click();
      await dialog.getByRole("button", { name: "Create product", exact: true }).click();
      await expect(dialog).toBeHidden();
    });
  });

  test.describe(`${label}: company profile (SET-02)`, () => {
    test("Draft with AI in the identity drawer fills the names; saved only by the drawer's save", async ({ page }) => {
      await page.goto("/settings/company");
      await page.getByRole("button", { name: "Edit identity", exact: true }).filter({ visible: true }).click();
      const drawer = page.getByRole("dialog", { name: "Edit identity", exact: true });
      await expect(drawer).toBeVisible();
      await drawer.getByRole("textbox", { name: /^Legal name/ }).fill("");
      await drawer.getByRole("textbox", { name: /^Trade name/ }).fill("");
      const review = await draftFromText(page, drawer.getByRole("button", { name: "Draft with AI", exact: true }), "Harbour Spice Exports Private Limited, Plot 14, GIDC Estate, Vadodara 390010");
      await review.getByRole("button", { name: /^Use \d+ fields?$/ }).click();
      await expect(drawer.getByRole("textbox", { name: /^Legal name/ })).toHaveValue("Harbour Spice Exports Private Limited");
      await expect(drawer.getByRole("textbox", { name: /^Trade name/ })).toHaveValue("Harbour Spice");
      await expect(drawer.getByText(/Suggested by AI/).first()).toBeVisible();
      await noHorizontalScroll(page);
      await drawer.getByRole("button", { name: "Save Edit identity", exact: true }).click();
      await expect(drawer).toBeHidden();
      await expect(page.getByText("Harbour Spice Exports Private Limited").first()).toBeVisible();
    });

    test("Draft with AI in the address drawer fills the address parts", async ({ page }) => {
      await page.goto("/settings/company");
      await page.getByRole("button", { name: "Edit registered address", exact: true }).filter({ visible: true }).click();
      const drawer = page.getByRole("dialog", { name: "Edit registered address", exact: true });
      await expect(drawer).toBeVisible();
      await drawer.getByRole("textbox", { name: /^Street address/ }).fill("");
      await drawer.getByRole("textbox", { name: /^City/ }).fill("");
      // Leave the field first: its error banner appears on blur and would move the button between mouse down and up.
      await drawer.getByRole("textbox", { name: /^City/ }).blur();
      await expect(drawer.getByRole("alert").filter({ hasText: "need attention" })).toBeVisible();
      const review = await draftFromText(page, drawer.getByRole("button", { name: "Draft with AI", exact: true }), "Plot 14, GIDC Estate, Vadodara 390010");
      await review.getByRole("button", { name: /^Use \d+ fields?$/ }).click();
      await expect(drawer.getByRole("textbox", { name: /^Street address/ })).toHaveValue("Plot 14, GIDC Estate");
      await expect(drawer.getByRole("textbox", { name: /^City/ })).toHaveValue("Vadodara");
      await expect(drawer.getByText(/Suggested by AI/).first()).toBeVisible();
      await noHorizontalScroll(page);
    });
  });

  test.describe(`${label}: new registration (SET-03)`, () => {
    test("Draft with AI from pasted text fills the number and shows what is missing", async ({ page }) => {
      await page.goto("/settings/registrations");
      await page.getByRole("button", { name: "Add registration", exact: true }).filter({ visible: true }).first().click();
      const drawer = page.getByRole("dialog", { name: "Add registration", exact: true });
      await expect(drawer).toBeVisible();
      const review = await draftFromText(page, drawer.getByRole("button", { name: "Draft with AI", exact: true }), "Importer-Exporter Code: IEC 0512345678, issued by DGFT");
      await expect(review.getByText("Valid to", { exact: true })).toBeVisible();
      await review.getByRole("button", { name: /^Use \d+ fields?$/ }).click();
      await expect(drawer.getByRole("textbox", { name: /^Number/ })).toHaveValue("0512345678");
      await expect(drawer.getByText(/Suggested by AI/).first()).toBeVisible();
      await noHorizontalScroll(page);
      // Nothing is saved until "Add registration".
      await expect(drawer).toBeVisible();
    });
  });
}

suite("project viewport");

// The phone project is a Pixel 7 (412 px): run the same flows at exactly 390 px too.
test.describe("390 px", () => {
  test.use({ viewport: { width: 390, height: 844 }, hasTouch: true });
  suite("390 px");
});
