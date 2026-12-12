import { expect as baseExpect, test, type Page } from "@playwright/test";

const expect = baseExpect.configure({ timeout: 20_000 });
test.describe.configure({ timeout: 120_000 });

/**
 * IMX-05 onboarding import in mock mode: start a batch, drop files, watch them being read (the mock advances on each
 * 3 s poll; AI reading is off, like the deployment), open the spreadsheet in the wizard, finish. Desktop and 390 px.
 * Run through the cloud gate, not locally.
 */
async function asRole(page: Page, subject: string) {
  const url = test.info().project.use.baseURL ?? "http://localhost:3100";
  await page.context().addCookies([{ name: "ef_demo_subject", value: subject, url }]);
}

/** The Files (0) and Review (1) tabs: their names carry counts, so they are picked by position inside the exact tablist. */
const tab = (page: Page, i: 0 | 1) => page.getByRole("tablist", { name: "Import sections", exact: true }).getByRole("tab").nth(i);

const file = (name: string, mimeType: string, body: string) => ({ name, mimeType, buffer: Buffer.from(body) });

async function noSidewaysScroll(page: Page) {
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
  expect(overflow).toBeLessThanOrEqual(0);
}

test("start, upload, reading finishes, Map columns opens the wizard, finish", async ({ page }, info) => {
  const phone = info.project.name === "phone";
  await asRole(page, "demo_owner");
  await page.goto("/settings/data/onboarding-import");
  await expect(page.getByRole("heading", { name: "Your imports", exact: true })).toBeVisible();
  await expect(page.getByText("Old Expodite documents", { exact: true })).toBeVisible();

  await page.getByRole("button", { name: "Start an import", exact: true }).filter({ visible: true }).first().click();
  await expect(page).toHaveURL(/\/settings\/data\/onboarding-import\/[0-9a-f-]{36}$/);
  await expect(page.getByTestId("onboarding-import-ai-off")).toContainText("Reading PDFs and scans is off for now");
  await expect(page.getByText("No files yet", { exact: true })).toBeVisible();
  await expect(page.getByRole("button", { name: "Finish this import", exact: true })).toBeEnabled();

  await page.locator("input[type=file]").first().setInputFiles([
    file("INV-2025-118.pdf", "application/pdf", "%PDF-1.4 invoice"),
    file("buyers.xlsx", "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", "sheet"),
    file("notes.docx", "application/vnd.openxmlformats-officedocument.wordprocessingml.document", "doc"),
  ]);
  const rows = page.getByTestId("onboarding-file");
  await expect(rows).toHaveCount(3);
  await expect(rows.nth(0)).toContainText("INV-2025-118.pdf");
  await expect(rows.nth(1)).toContainText("buyers.xlsx");
  await expect(rows.nth(2)).toContainText("notes.docx");
  await expect(rows.nth(2)).toContainText("Can't read this kind of file");
  await expect(page.getByRole("button", { name: "Finish this import", exact: true })).toBeDisabled();

  // Polling: the mock finishes reading after two polls.
  await expect(rows.nth(1).getByRole("link", { name: "Map columns of buyers.xlsx", exact: true })).toBeVisible({ timeout: 30_000 });
  await expect(rows.nth(0)).toContainText("Add by hand");
  await expect(rows.nth(0)).toContainText("Reading PDFs is off — add these by hand");
  await expect(page.getByRole("button", { name: "Finish this import", exact: true })).toBeEnabled();

  if (phone) {
    await noSidewaysScroll(page);
    await expect(tab(page, 0)).toBeVisible();
    await expect(tab(page, 1)).toBeVisible();
    for (const target of [rows.nth(1).getByRole("link", { name: "Map columns of buyers.xlsx", exact: true }), rows.nth(0).getByRole("button", { name: "Open file INV-2025-118.pdf", exact: true })]) {
      const box = await target.boundingBox();
      expect(box!.height).toBeGreaterThanOrEqual(44);
    }
  }

  const here = new URL(page.url()).pathname;
  await rows.nth(1).getByRole("link", { name: "Map columns of buyers.xlsx", exact: true }).click();
  await expect(page).toHaveURL(/\/settings\/data\/import\?import=[0-9a-f-]{36}&return=/);
  expect(new URL(page.url()).searchParams.get("return")).toBe(here);
});

test("the review tab and finishing a batch", async ({ page }, info) => {
  await asRole(page, "demo_owner");
  await page.goto("/settings/data/onboarding-import");
  await page.getByRole("link").filter({ has: page.getByText("Old Expodite documents", { exact: true }) }).click();
  await expect(page.getByTestId("onboarding-file")).toHaveCount(5);
  await tab(page, 1).click();
  await expect(page.getByText("New records appear here as each file is read.", { exact: true })).toBeVisible();
  await tab(page, 0).click();
  await expect(page.getByTestId("onboarding-file").filter({ hasText: "tally-masters.xml" })).toContainText("Read · 12 records", { timeout: 30_000 });
  await tab(page, 1).click();
  await expect(page.getByText("Parties 8 to review", { exact: true })).toBeVisible();
  await expect(page.getByText("Products 4 to review", { exact: true })).toBeVisible();
  await tab(page, 0).click();
  await page.getByRole("button", { name: "Finish this import", exact: true }).click();
  await expect(page.getByText("This import is finished. Start a new one to add more files.", { exact: true })).toBeVisible();
  await expect(page.locator("input[type=file]")).toHaveCount(0);
  if (info.project.name === "phone") await noSidewaysScroll(page);
});

test("without master:write the imports show the no-access state", async ({ page }) => {
  await asRole(page, "demo_viewer");
  await page.goto("/settings/data/onboarding-import");
  await expect(page.getByText("Ask someone who can edit master data", { exact: true })).toBeVisible();
  await expect(page.getByRole("button", { name: "Start an import", exact: true })).toHaveCount(0);
});
