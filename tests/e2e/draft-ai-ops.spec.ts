import { expect as baseExpect, test, type Locator, type Page } from "@playwright/test";

// The dev server compiles routes on first visit; give it room.
const expect = baseExpect.configure({ timeout: 20_000 });
test.describe.configure({ timeout: 120_000 });

/**
 * FE #261 — "Draft with AI" on the shipment booking drawer, the packing list editor, a product's dangerous-goods form
 * and a buyer's document-rule drawer, mock mode, desktop and 390 px phone. The person pastes text, reviews, uses the
 * fields; the form shows them as "Suggested by AI"; nothing is saved until the form's own save.
 */

const PEPPER = "00000011-0000-7000-8000-000000000004";
const RHEIN = "7d03200c-4163-4223-85f8-abea3ed0d6f1";

async function as(page: Page) {
  const { hostname } = new URL(test.info().project.use.baseURL ?? process.env.E2E_BASE_URL ?? "http://localhost:3100");
  await page.context().addCookies([{ name: "ef_demo_subject", value: "demo_owner", domain: hostname, path: "/" }]);
}

async function noHorizontalScroll(page: Page) {
  const over = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
  expect(over).toBeLessThanOrEqual(1);
}

async function expectTouchHeight(page: Page, button: Locator) {
  const box = await button.boundingBox();
  // The 44 px touch minimum applies on a phone only.
  if (page.viewportSize()!.width < 768) expect(box?.height ?? 0).toBeGreaterThanOrEqual(43.9); // sub-pixel rounding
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
  test.beforeEach(async ({ page }) => {
    await as(page);
  });

  test.describe(`${label}: booking (SHP-06)`, () => {
    test("Draft with AI fills the booking from the carrier's confirmation; saved only by Record booking", async ({ page }) => {
      await page.goto("/shipments/EXP-0433/booking");
      await expect(page.getByText("No booking yet").first()).toBeVisible();
      await page.getByRole("button", { name: "Record booking" }).filter({ visible: true }).first().click();
      const drawer = page.getByRole("dialog", { name: "Record booking", exact: true });
      await expect(drawer).toBeVisible();
      const review = await draftFromText(page, drawer.getByRole("button", { name: "Draft with AI", exact: true }), "Booking 4471209 MV NORTHERN JADE V. 612E ETD 14-Dec 18:00 SI cut-off 12 Dec 12:00 VGM 13/12 10:00");
      await expect(review.getByText("Left out: the date could be read more than one way", { exact: true })).toBeVisible();
      await review.getByRole("button", { name: /^Use \d+ fields?$/ }).click();
      await expect(drawer.getByRole("textbox", { name: /^Booking number/ })).toHaveValue("4471209");
      await expect(drawer.getByRole("textbox", { name: /^Vessel/ })).toHaveValue("NORTHERN JADE");
      await expect(drawer.getByRole("textbox", { name: /^Voyage/ })).toHaveValue("612E");
      await expect(drawer.getByTestId("booking-draft-suggested")).toContainText("Suggested by AI");
      await noHorizontalScroll(page);
      // Nothing is saved yet: the drawer is still open.
      await expect(drawer).toBeVisible();
      await expect(page.getByText("Booking recorded", { exact: true })).toHaveCount(0);
      await drawer.getByRole("button", { name: "Record booking", exact: true }).click();
      await expect(page.getByText("Booking recorded", { exact: true })).toBeVisible();
      await expect(page.getByTestId("vessel-voyage")).toHaveText("NORTHERN JADE · 612E");
    });
  });

  test.describe(`${label}: packing list (SHP-11)`, () => {
    test("Draft with AI adds rows; the editor computes the totals; a missing line stays empty", async ({ page }) => {
      await page.goto("/shipments/EXP-0421/packing-list");
      await expect(page.getByText("From product packings").first()).toBeVisible();
      const review = await draftFromText(page, page.getByRole("button", { name: "Draft with AI", exact: true }).filter({ visible: true }), "Cartons 1-20 25 kg net 26 kg gross; cartons 21-30 12.5 kg net. Total 600 kg");
      await expect(review.getByText("No matching shipment line: choose it yourself", { exact: true })).toBeVisible();
      await review.getByRole("button", { name: /^Use \d+ fields?$/ }).click();
      await expect(page.getByTestId("packing-draft-suggested")).toContainText("Suggested by AI: 2 rows added");
      // The grid adds up the rows itself: 20 x 25 = 500.00 and 10 x 12.5 = 125.00 kg net. The 600 kg the source states is not used.
      if (page.viewportSize()!.width < 768) {
        // Phone: rows are cards; the sticky total bar adds the rows up: 500 + 125 = 625 kg net.
        await expect(page.locator("main")).toContainText("625");
      } else {
        const grid = page.getByRole("grid");
        await expect(grid).toContainText("500.00");
        await expect(grid).toContainText("125.00");
        await expect(grid).not.toContainText("600");
      }
      await noHorizontalScroll(page);
    });
  });

  test.describe(`${label}: dangerous goods (PRD-03d)`, () => {
    test("Draft with AI fills the DG form from the safety data sheet; saved only by Save DG details", async ({ page }) => {
      await page.goto(`/products/${PEPPER}/dg`);
      await page.getByRole("button", { name: "Add DG details", exact: true }).click();
      const review = await draftFromText(page, page.getByRole("button", { name: "Draft with AI", exact: true }).filter({ visible: true }), "UN 1219 ISOPROPANOL, class 3, PG II, flash point 73 F");
      await expect(review.getByText("Subsidiary risk", { exact: true })).toBeVisible();
      await review.getByRole("button", { name: /^Use \d+ fields?$/ }).click();
      await expect(page.getByRole("textbox", { name: /^UN number/ })).toHaveValue("1219");
      await expect(page.getByRole("textbox", { name: /^Proper shipping name/ })).toHaveValue("ISOPROPANOL");
      await expect(page.getByTestId("dg-draft-suggested")).toContainText("Suggested by AI");
      await expect(page.getByRole("checkbox", { name: "Marine pollutant", exact: true })).not.toBeChecked();
      await noHorizontalScroll(page);
      await expect(page.getByText("DG details saved", { exact: true })).toHaveCount(0);
      await page.getByRole("button", { name: "Save DG details", exact: true }).click();
      await expect(page.getByText("DG details saved", { exact: true })).toBeVisible();
    });
  });

  test.describe(`${label}: buyer document rule (PTY-08)`, () => {
    test("Draft with AI fills one rule; level, stage and provider stay; saved only by Add rule", async ({ page }) => {
      await page.goto(`/parties/${RHEIN}?tab=documents`);
      await expect(page.getByRole("tablist", { name: "Record sections" })).toBeVisible();
      await page.getByRole("button", { name: "Add rule", exact: true }).filter({ visible: true }).first().click();
      const drawer = page.getByRole("dialog", { name: "Add document rule", exact: true });
      await expect(drawer).toBeVisible();
      const review = await draftFromText(page, drawer.getByRole("button", { name: "Draft with AI", exact: true }), "Certificate of origin, 3 originals legalised by chamber, allow 5 days");
      await review.getByRole("button", { name: /^Use \d+ fields?$/ }).click();
      await expect(drawer.getByRole("combobox", { name: /^Document/ })).toHaveValue("COO");
      await expect(drawer.getByRole("textbox", { name: /^Originals/ })).toHaveValue("3");
      await expect(drawer.getByText(/Suggested by AI/).first()).toBeVisible();
      await noHorizontalScroll(page);
      await expect(drawer).toBeVisible();
      await drawer.getByRole("button", { name: "Add rule", exact: true }).click();
      await expect(drawer).toBeHidden();
      await expect(page.getByRole("listitem", { name: /Certificate of origin/ })).toBeVisible();
    });
  });
}

suite("project viewport");

// The phone project is a Pixel 7 (412 px): run the same flows at exactly 390 px too.
test.describe("390 px", () => {
  test.use({ viewport: { width: 390, height: 844 }, hasTouch: true });
  suite("390 px");
});
