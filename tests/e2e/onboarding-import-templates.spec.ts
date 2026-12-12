import { expect as baseExpect, test, type Page } from "@playwright/test";

const expect = baseExpect.configure({ timeout: 20_000 });
test.describe.configure({ timeout: 150_000 });

/**
 * IMX-05 suggested templates in mock mode: with reading on, two more PDFs make two invoices and two packing lists; the
 * batch screen then offers one template candidate per kind, and "Make a template from this" opens template from a sample
 * with the file already chosen. Without reading (the deployment default) the section is not there. Desktop and 390 px.
 * Run through the cloud gate (scripts/agents/cloud-gate.sh), not locally.
 */
async function asRole(page: Page, subject: string, reading: boolean) {
  const url = test.info().project.use.baseURL ?? "http://localhost:3100";
  const cookies = [{ name: "ef_demo_subject", value: subject, url }];
  if (reading) cookies.push({ name: "ef_mock_oi_ai", value: "on", url });
  await page.context().addCookies(cookies);
}

const pdf = (name: string) => ({ name, mimeType: "application/pdf", buffer: Buffer.from(`%PDF-1.4 ${name}`) });

async function noSidewaysScroll(page: Page) {
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
  expect(overflow).toBeLessThanOrEqual(0);
}

async function openBatch(page: Page) {
  await page.goto("/settings/data/onboarding-import");
  await page.getByRole("link").filter({ has: page.getByText("Old Expodite documents", { exact: true }) }).click();
  await expect(page.getByTestId("onboarding-file")).toHaveCount(5);
}

test("a read batch suggests templates; Make a template from this opens template from a sample with the file", async ({ page }, info) => {
  const phone = info.project.name === "phone";
  await asRole(page, "demo_owner", true);
  await openBatch(page);
  await expect(page.getByText("Suggestions appear when reading finishes.", { exact: true })).toBeVisible();
  await page.locator("input[type=file]").first().setInputFiles([pdf("INV-2025-119.pdf"), pdf("PL-2025-119.pdf")]);

  // The mock reads a file per poll (3 s); once reading stops the candidates are listed.
  const rows = page.getByTestId("template-candidate");
  await expect(rows).toHaveCount(2, { timeout: 60_000 });
  await expect(page.getByRole("heading", { name: "Your documents look like these templates", exact: true })).toBeVisible();
  await expect(rows.nth(0).getByText("Commercial invoice", { exact: true })).toBeVisible();
  await expect(rows.nth(0).getByText("2 files look like this", { exact: true })).toBeVisible();
  await expect(rows.nth(0).getByText("INV-2025-118.pdf", { exact: true })).toBeVisible();
  await expect(rows.nth(1).getByText("Packing list", { exact: true })).toBeVisible();
  // Equal proposals (2 each): the file read last is the sample, like the backend.
  await expect(rows.nth(1).getByText("PL-2025-119.pdf", { exact: true })).toBeVisible();

  const make = rows.nth(1).getByRole("button", { name: "Make a template from this: Packing list, PL-2025-119.pdf", exact: true });
  if (phone) {
    await noSidewaysScroll(page);
    const box = await make.boundingBox();
    expect(box!.height).toBeGreaterThanOrEqual(44);
  }
  await make.click();
  const dialog = page.getByRole("dialog", { name: "Create a template from a sample", exact: true });
  await expect(dialog).toBeVisible();
  await expect(dialog).toContainText("PL-2025-119.pdf");
  if (phone) await noSidewaysScroll(page);
});

test("without reading PDFs there is nothing to suggest and the section is not shown", async ({ page }) => {
  await asRole(page, "demo_owner", false);
  await openBatch(page);
  // Reading PDFs is off: not even the "suggestions appear" line shows while the batch is read.
  await expect(page.getByText("Suggestions appear when reading finishes.", { exact: true })).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Finish this import", exact: true })).toBeEnabled({ timeout: 40_000 });
  await expect(page.getByTestId("template-candidates")).toHaveCount(0);
});
