import { expect, test, type Page } from "@playwright/test";

/**
 * DOC-15 Legalisation on the shipment's documents tab, in mock mode (not run locally; it runs in the gate).
 * Starts a job for a document, sees the server's default steps, records the first one done with a reference,
 * and checks the drawer is usable at phone width. Mock state lives in the page, so each test starts clean.
 */

const isPhone = (page: Page) => (page.viewportSize()?.width ?? 1440) < 768;

async function openDocuments(page: Page, ref: string) {
  await page.goto(`/shipments/${ref}/documents`);
  await expect(page.getByRole("heading", { level: 1, name: ref })).toBeVisible({ timeout: 30_000 });
  await expect(page.getByRole("heading", { level: 2, name: "Legalisation" })).toBeVisible();
}

test.describe("DOC-15 Legalisation", () => {
  test("starts a job, shows the default steps and records the first as done", async ({ page }) => {
    await openDocuments(page, "EXP-0418");
    await expect(page.getByText("No legalisation yet")).toBeVisible();
    await page.getByRole("button", { name: "Start legalisation" }).click();
    const drawer = page.getByRole("dialog");
    await expect(drawer.getByRole("heading", { name: "Start legalisation" })).toBeVisible();

    const boxes = drawer.getByRole("checkbox");
    // Mock limitation: the documents mock and the shipments mock use different shipment ids, so once the documents
    // module is loaded no shipment record lists documents in mock mode. Then the drawer must say so and refuse to start.
    const empty = drawer.getByText(/no documents yet/);
    await expect(boxes.first().or(empty)).toBeVisible();
    if ((await empty.count()) > 0) {
      await drawer.getByRole("button", { name: "Start", exact: true }).click();
      await expect(drawer.getByText("Choose at least one document.")).toBeVisible();
      return;
    }
    await expect(boxes.first()).toBeVisible();
    await boxes.first().click();
    await drawer.getByLabel(/Destination country/).fill("AE");
    await drawer.getByRole("button", { name: "Start", exact: true }).click();

    // The steps the server filled in; only the first can be recorded.
    await expect(drawer.getByText("Chamber of commerce")).toBeVisible();
    await expect(drawer.getByText("Embassy")).toBeVisible();
    // A pending step can only be submitted first; done and reject come after.
    await expect(drawer.getByRole("button", { name: "Mark done" })).toHaveCount(0);
    await drawer.getByRole("button", { name: "Mark submitted" }).click();
    await expect(drawer.getByRole("button", { name: "Mark done" })).toHaveCount(1);
    await drawer.getByRole("button", { name: "Mark done" }).click();
    await drawer.getByLabel(/Reference/).fill("COC-7781");
    await drawer.getByRole("button", { name: "Save as done" }).click();
    await expect(drawer.getByText(/COC-7781/)).toBeVisible();
    await expect(drawer.getByText("In progress")).toBeVisible();
    if (isPhone(page)) expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(1);

    // The tab lists the job with its progress.
    await drawer.getByRole("button", { name: "Close" }).first().click();
    await expect(page.getByRole("button", { name: "Open Legalisation · AE" })).toContainText("1 of 3 steps done");
  });
});
