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

/** The "Draft with AI" dialogs: the source step, then the review (both are named "Draft with AI"; only the open one counts). */
async function draftFromText(page: Page, open: () => Promise<void>) {
  await open();
  const source = page.getByRole("dialog", { name: "Draft with AI" }).filter({ hasText: "Choose what to draft from" });
  await expect(source).toBeVisible();
  await noHorizontalScroll(page);
  await source.getByRole("radio", { name: "Pasted text" }).click();
  await expect(source.getByRole("button", { name: "Draft", exact: true })).toBeDisabled();
  await source.getByLabel("Text to draft from").fill("Demo Harbor Imports Inc.\nLong Beach, CA 90802\nEIN 84-2219031\ndana@demo-harbor.example");
  await source.getByRole("button", { name: "Draft", exact: true }).click();
  const review = page.getByRole("dialog", { name: "Draft with AI" }).filter({ has: page.getByRole("button", { name: /^Use \d+ fields?$/ }) });
  await expect(review).toBeVisible();
  await noHorizontalScroll(page);
  return review;
}

test.describe("party drawer", () => {
  test("Fill from a document or email: review, use fields, values land in the form, nothing is saved", async ({ page }) => {
    await page.goto("/parties?new=1");
    const drawer = page.locator("[data-screen=PTY-02]");
    await expect(drawer).toBeVisible();
    const review = await draftFromText(page, () => page.getByRole("button", { name: "Fill from a document or email" }).click());
    await expect(review.getByText("Legal name")).toBeVisible();
    await expect(review.getByText(/\d+% confident/).first()).toBeVisible();
    await expect(review.getByText("Not stated")).toBeVisible();
    await review.getByRole("button", { name: /^Use \d+ fields?$/ }).click();
    await expect(page.getByText(/fields? filled by AI/)).toBeVisible();
    await expect(page.getByLabel(/Legal name/)).toHaveValue("Demo Harbor Imports Inc.");
    await expect(page.getByText(/Review the form, then save as usual/)).toBeVisible();
    // A toast that appears under the resting pointer pauses its timer (hover) and can cover the submit button: move away first.
    await page.mouse.move(2, 2);
    await expect(page.getByText(/Review the form, then save as usual/)).toBeHidden({ timeout: 15_000 });
    await page.getByRole("button", { name: "Add party" }).last().click();
    await expect(page.getByText(/Added Demo Harbor/)).toBeVisible();
    await noHorizontalScroll(page);
  });
});

test.describe("toast over a drawer (FE #221)", () => {
  test("with the pointer resting on a toast, the drawer's primary button is still clickable", async ({ page }) => {
    await page.goto("/parties?new=1");
    await expect(page.locator("[data-screen=PTY-02]")).toBeVisible();
    const review = await draftFromText(page, () => page.getByRole("button", { name: "Fill from a document or email" }).click());
    await review.getByRole("button", { name: /^Use \d+ fields?$/ }).click();
    const toast = page.getByRole("status").filter({ hasText: /Added Demo Harbor/ });
    // Rest the pointer where the toast will appear (bottom end), over the drawer's action bar.
    const first = page.getByRole("button", { name: "Add party" }).last();
    await first.hover();
    await first.click();
    await expect(toast).toBeVisible();
    // The record opens; keep the pointer on the toast (pausing it) and open a drawer by keyboard.
    const tb = (await toast.boundingBox())!;
    await page.mouse.move(tb.x + tb.width / 2, tb.y + tb.height / 2);
    await page.getByRole("button", { name: "Edit details" }).focus();
    await page.keyboard.press("Enter");
    await expect(page.locator("form[data-screen=PTY-03]")).toBeVisible();
    const save = page.getByRole("button", { name: "Save changes" });
    await expect(save).toBeVisible();
    await expect.poll(async () => {
      const t = await toast.boundingBox();
      const s = await save.boundingBox();
      return !!t && !!s && t.y + t.height <= s.y + 1;
    }, "the toast clears the action bar").toBe(true);
    const topmost = await save.evaluate((el) => {
      const r = el.getBoundingClientRect();
      const hit = document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2);
      return hit === el || el.contains(hit);
    });
    expect(topmost).toBe(true);
    await save.click({ timeout: 5000 });
  });
});

test.describe("quotation editor", () => {
  test("Draft with AI fills empty terms and lines; the person saves", async ({ page }) => {
    await page.goto(`/sales/quotations/${QT0125}`);
    await expect(page.locator("[data-screen=QUO-02]")).toBeVisible();
    // Only empty fields are offered: clear the named place so the draft has something to fill.
    const place = page.getByLabel("Named place");
    await place.fill("");
    const review = await draftFromText(page, async () => {
      const direct = page.getByRole("button", { name: "Draft with AI", exact: true }).filter({ visible: true });
      if (await direct.count()) await direct.first().click();
      else {
        // Narrow screens keep one secondary action in the header; the rest is under "More".
        await page.getByRole("button", { name: /^More( actions)?$/ }).filter({ visible: true }).first().click();
        await page.getByRole("menuitem", { name: "Draft with AI" }).click();
      }
    });
    await expect(review.getByText(/\d+% confident/).first()).toBeVisible();
    await review.getByRole("button", { name: /^Use \d+ fields?$/ }).click();
    await expect(page.getByText(/fields? filled by AI/)).toBeVisible();
    await expect(place).toHaveValue("Hamburg");
    await noHorizontalScroll(page);
  });
});

/**
 * FE #209 — "Draft with AI" in the message composer (MSG-01), mock mode. The drafted subject and body go into the
 * composer for review; text the person already typed is kept; nothing is sent.
 */
const uid = (ns: string, n: number) =>
  `${[...ns.slice(0, 4).padEnd(4, "-")].map((c) => c.charCodeAt(0).toString(16).padStart(2, "0")).join("").slice(0, 8)}-0000-4000-8000-${n.toString(16).padStart(12, "0")}`;
const SHIPMENT_0418 = uid("shp", 418);

test.describe("message composer", () => {
  test("drafted text is shown for review; typed text is kept; nothing is sent", async ({ page }) => {
    await page.goto(`/inbox?compose=shipment:${SHIPMENT_0418}`);
    const drawer = page.getByRole("dialog", { name: "New message" });
    await expect(drawer).toBeVisible();
    await drawer.getByRole("textbox", { name: "Subject" }).fill("My own subject");
    await drawer.getByRole("button", { name: "Draft with AI" }).click();
    const source = page.getByRole("dialog", { name: "Draft with AI" }).filter({ hasText: "Choose what to draft from" });
    await source.getByRole("radio", { name: "Pasted text" }).click();
    await source.getByLabel("Text to draft from").fill("Please send the shipping documents for SH-26-0412.");
    await source.getByRole("button", { name: "Draft", exact: true }).click();
    const review = page.getByRole("dialog", { name: "Draft with AI" }).filter({ has: page.getByRole("button", { name: /^Use \d+ fields?$/ }) });
    await expect(review).toBeVisible();
    // The subject was typed, so only the message body is offered.
    await expect(review.getByText("Subject", { exact: true })).toHaveCount(0);
    await review.getByRole("button", { name: /^Use \d+ fields?$/ }).click();
    await expect(drawer.getByRole("textbox", { name: "Subject" })).toHaveValue("My own subject");
    await expect(drawer.getByRole("textbox", { name: "Message" })).toHaveValue(/Please find the shipping documents/);
    // Nothing is sent: after a real pause the composer is still open (a send closes it) and no send toast appeared.
    await page.waitForTimeout(1500);
    await expect(drawer).toBeVisible();
    await expect(page.getByText("Sending in 30 seconds")).toHaveCount(0);
    await noHorizontalScroll(page);
  });
});
