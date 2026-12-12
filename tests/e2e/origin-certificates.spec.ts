import { expect, test } from "@playwright/test";

/**
 * DOC-14 Certificate of origin on a shipment's documents tab (#129). Mock mode: every full navigation starts the
 * demo afresh. EXP-0418 has an issued non-preferential certificate and an applied preferential one.
 */
test.setTimeout(120_000);

test("lists the certificates, records the applied one as issued, and shows it read-only", async ({ page }) => {
  await page.goto("/shipments/EXP-0418/documents");
  const section = page.locator("#origin-certificates");
  await expect(section.getByText("No. COC-2026-1182")).toBeVisible();
  await expect(section.getByText("Ref APP-771")).toBeVisible();

  await section.getByRole("button", { name: "Record issued" }).click();
  const drawer = page.getByRole("dialog");
  await expect(drawer.getByText("Certificate of origin ·")).toBeVisible();
  await drawer.getByLabel(/Certificate number/).fill("EUR1-2026-44");
  await drawer.getByRole("button", { name: "Confirm" }).click();
  await expect(section.getByText("No. EUR1-2026-44")).toBeVisible();

  await section.getByRole("button", { name: "View" }).last().click();
  await expect(page.getByRole("dialog").getByTestId("origin-summary")).toContainText("EUR1-2026-44");
  await expect(page.getByRole("dialog").getByRole("button", { name: "Save certificate" })).toHaveCount(0);
});

test("adds a certificate from the pack's forms", async ({ page }) => {
  await page.goto("/shipments/EXP-0418/documents");
  const section = page.locator("#origin-certificates");
  await section.getByRole("button", { name: "Add certificate of origin" }).click();
  const drawer = page.getByRole("dialog");
  await drawer.getByRole("combobox", { name: "Form" }).click();
  await page.getByRole("option", { name: /Certificate of Origin \(chamber of commerce\)/ }).click();
  await drawer.getByRole("checkbox").first().check();
  await drawer.getByRole("button", { name: "Create certificate" }).click();
  await expect(section.getByText("Draft")).toBeVisible();
});

test("is usable on a phone", async ({ page }) => {
  await page.goto("/shipments/EXP-0418/documents");
  await page.locator("#origin-certificates").getByRole("button", { name: "Add certificate of origin" }).click();
  const drawer = page.getByRole("dialog");
  await expect(drawer).toBeVisible();
  const box = await drawer.boundingBox();
  expect(box!.width).toBeLessThanOrEqual(page.viewportSize()!.width);
});
