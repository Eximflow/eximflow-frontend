import { expect as baseExpect, test, type Page } from "@playwright/test";

const expect = baseExpect.configure({ timeout: 20_000 });
test.describe.configure({ timeout: 120_000 });

/**
 * CUS-02 Declarations tab (#253), mock mode: import the filed shipping bill. The file is read, EximFlow proposes the
 * declaration with its sources, what wasn't read, the pack's checks and the mismatches with the invoice, and the
 * person records it through the normal declaration form. Runs on desktop and at 390 px.
 */

/** EXP-0431 has no declaration yet (EXP-0418 already has a completed one). */
const JOB_0431 = "sh000000-0000-4000-8000-000000000002";
const JOB_0412 = "sh000000-0000-4000-8000-000000000007";
const isPhone = (page: Page) => (page.viewportSize()?.width ?? 1440) < 768;
const noSideScroll = async (page: Page) => expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(1);

async function importFile(page: Page, job: string) {
  await page.goto(`/customs/jobs/${job}?tab=declarations`);
  await page.getByRole("button", { name: "Import filed shipping bill" }).click();
  const dlg = page.getByRole("dialog", { name: "Import the filed shipping bill" });
  await dlg.locator('input[type="file"]').setInputFiles({ name: "SB 4821937.pdf", mimeType: "application/pdf", buffer: Buffer.from("%PDF-1.4 synthetic shipping bill") });
  return dlg;
}

test("create: read, proposal with mismatches, record through the form", async ({ page }) => {
  const dlg = await importFile(page, JOB_0431);
  await expect(dlg.getByText("Proposed values")).toBeVisible();
  await expect(dlg.getByText("Item 1: Quantity — Shipping bill 950 KGS · Invoice 1000 KGS · Blocking")).toBeVisible();
  await expect(dlg.getByText("Holds up the IGST refund")).toBeVisible();
  await expect(dlg.getByText(/^Not read: /)).toBeVisible();
  const record = dlg.getByRole("button", { name: "Check and record" });
  if (isPhone(page)) {
    const box = await record.boundingBox();
    expect(box?.height ?? 0).toBeGreaterThanOrEqual(44);
    await noSideScroll(page);
  }
  await record.click();
  const editor = page.getByRole("dialog", { name: /Record/ });
  await expect(editor.getByText("Values read from the shipping bill")).toBeVisible();
  await expect(editor.getByLabel(/Shipping bill number/)).toHaveValue("4821937");
  await editor.getByRole("button", { name: "Save declaration" }).click();
  await expect(page.getByText("Incentive claims update from the recorded shipping bill")).toBeVisible();
  await expect(page.getByRole("link", { name: "See incentive claims" })).toHaveAttribute("href", "/payments/incentives");
});

test("update: a draft already there gets the differing fields", async ({ page }) => {
  const dlg = await importFile(page, JOB_0412);
  await expect(dlg.getByText("Changes to the recorded Shipping bill")).toBeVisible();
  const record = dlg.getByRole("button", { name: "Check and record" });
  await expect(record).toBeEnabled();
  await record.click();
  const editor = page.getByRole("dialog", { name: /Shipping bill/ });
  await expect(editor.getByText(/^Changes from the shipping bill: \d+ fields$/)).toBeVisible();
  if (isPhone(page)) await noSideScroll(page);
  await editor.getByRole("button", { name: "Save declaration" }).click();
  await expect(page.getByText("Incentive claims update from the recorded shipping bill")).toBeVisible();
});
