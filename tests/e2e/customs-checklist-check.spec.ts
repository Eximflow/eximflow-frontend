import { expect as baseExpect, test, type Page } from "@playwright/test";

const expect = baseExpect.configure({ timeout: 15_000 });
test.describe.configure({ timeout: 90_000 });

/**
 * CUS-03 field-by-field checklist check (#228), mock mode: the findings with both values, the filters, deciding a
 * difference, Approve waiting while a blocking one is open, returning with the corrections asked of the broker,
 * and the round chips of a later version. Runs on desktop and at 390 px.
 */

const JOB_0412 = "sh000000-0000-4000-8000-000000000007";
const JOB_0418 = "sh000000-0000-4000-8000-000000000001";
const isPhone = (page: Page) => (page.viewportSize()?.width ?? 1440) < 768;
const REASON = "1 blocking difference still open: decide each one first";

async function openReview(page: Page, job: string, version: number) {
  await page.goto(`/customs/jobs/${job}`);
  await expect(page.getByRole("heading", { level: 1, name: "Customs broker" })).toBeVisible();
  await page.getByRole("button", { name: `Review checklist v${version}` }).click();
  const dlg = page.getByRole("dialog", { name: "Review the broker's checklist" });
  await expect(dlg).toBeVisible();
  return dlg;
}

test("decide a blocking difference, approve waits, then return with the correction", async ({ page }) => {
  const dlg = await openReview(page, JOB_0412, 1);
  await expect(dlg.getByRole("button", { name: /^Needs a decision\s*2$/ })).toBeVisible();
  await expect(dlg.getByText("Invoice value")).toBeVisible();
  await expect(dlg.getByText("45200.00")).toBeVisible();
  const approve = dlg.getByRole("button", { name: "Approve checklist" });
  await expect(approve).toBeDisabled();
  await expect(dlg.getByRole("status").filter({ hasText: REASON })).toBeVisible();
  await expect(dlg.getByRole("button", { name: "Return with 0 corrections" })).toBeDisabled();

  await dlg.getByRole("button", { name: /^Not read/ }).click();
  await expect(dlg.getByLabel("What the checklist says for AD code")).toBeVisible();
  await dlg.getByRole("button", { name: /^Blocking/ }).click();

  const decide = dlg.getByRole("button", { name: "Decide Invoice value" });
  if (isPhone(page)) {
    const box = await decide.boundingBox();
    expect(box?.height ?? 0).toBeGreaterThanOrEqual(44);
    const over = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
    expect(over).toBeLessThanOrEqual(1);
  }
  await decide.click();
  await page.getByRole("menuitem", { name: "Ask the broker to correct" }).click();
  const note = page.getByRole("dialog", { name: "Ask the broker to correct" });
  await note.getByRole("textbox").fill("The invoice says 47,000.00");
  await note.getByRole("button", { name: "Save decision" }).click();
  await expect(dlg.getByText("Asked of the broker")).toBeVisible();
  // asked of the broker is not closed: Approve still waits
  await expect(approve).toBeDisabled();
  await dlg.getByRole("button", { name: "Return with 1 correction" }).click();
  await expect(dlg).toBeHidden();
  await page.getByRole("tab", { name: /Checklist/ }).click();
  await expect(page.getByText("Returned").first()).toBeVisible();
});

test("the broker is right: Approve opens up", async ({ page }) => {
  const dlg = await openReview(page, JOB_0412, 1);
  await dlg.getByRole("button", { name: /^Blocking/ }).click();
  await dlg.getByRole("button", { name: "Decide Invoice value" }).click();
  await page.getByRole("menuitem", { name: "Broker is right" }).click();
  await page.getByRole("dialog", { name: "Broker is right" }).getByRole("button", { name: "Save decision" }).click();
  await expect(dlg.getByText("Broker is right").first()).toBeVisible();
  await expect(dlg.getByRole("button", { name: "Approve checklist" })).toBeEnabled();
});

test("a later version shows what changed since the last one", async ({ page }) => {
  await page.goto(`/customs/jobs/${JOB_0418}?tab=checklist`);
  await expect(page.getByText("Version 2").first()).toBeVisible();
  await page.locator('input[type="file"]').setInputFiles({ name: "EXP-0418 checklist v3.pdf", mimeType: "application/pdf", buffer: Buffer.from("%PDF-1.4 demo") });
  await page.getByRole("button", { name: "Add checklist version" }).click();
  await page.getByRole("button", { name: "Review checklist v3" }).click();
  const dlg = page.getByRole("dialog", { name: "Review the broker's checklist" });
  const strip = dlg.getByRole("group", { name: "Since version 2" });
  await expect(strip.getByText("Fixed · 1")).toBeVisible();
  await expect(strip.getByText("Asked for, still open · 1")).toBeVisible();
  await expect(strip.getByText("Changed without being asked · 1")).toBeVisible();
  await dlg.getByRole("button", { name: /^Changes since version 2/ }).click();
  await expect(dlg.getByText("Item 1: Quantity")).toBeVisible();
  await expect(dlg.getByText("950 KGS")).toBeVisible();
  await expect(dlg.getByText("1000 KGS")).toBeVisible();
  await expect(dlg.getByText("Port of loading")).toBeVisible();
  if (isPhone(page)) {
    const over = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
    expect(over).toBeLessThanOrEqual(1);
  }
});
