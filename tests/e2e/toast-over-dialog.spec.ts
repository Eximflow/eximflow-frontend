import { expect, test, type Page } from "@playwright/test";

/** A toast pushed while a modal dialog is open stays visible above the backdrop and clickable (FE #224). */

function base(): string {
  return process.env.E2E_BASE_URL ?? `http://localhost:${process.env.E2E_PORT ?? 3100}`;
}

async function open(page: Page) {
  const { hostname } = new URL(base());
  await page.context().addCookies([{ name: "ef_demo_subject", value: "demo_owner", domain: hostname, path: "/" }]);
  await page.goto("/ui");
  await expect(page.getByRole("heading", { level: 1, name: "Component catalogue" })).toBeVisible();
  await expect(page.locator("#overlays")).toBeAttached();
}

test("toast is above a modal dialog and clickable", async ({ page }) => {
  await open(page);
  await page.locator("#overlays").scrollIntoViewIfNeeded();
  await page.getByRole("button", { name: "Edit party" }).click();
  const dialog = page.getByRole("dialog", { name: "Edit party" });
  await expect(dialog).toBeVisible();

  await dialog.getByRole("button", { name: "Check VAT number" }).click();
  const toast = page.getByRole("status").filter({ hasText: "VAT number looks valid" });
  await expect(toast).toBeVisible();
  // One toast region, inside the dialog as a popover.
  await expect(page.locator('[aria-live="polite"]').filter({ has: page.getByRole("status") })).toHaveCount(1);
  await expect(dialog.locator('[aria-live="polite"][popover="manual"]')).toHaveCount(1);

  // The toast, not the backdrop or the dialog, is what is at its own centre.
  const box = (await toast.boundingBox())!;
  const hit = await toast.evaluate((el, p) => {
    const top = document.elementFromPoint(p.x, p.y);
    return !!top && el.contains(top);
  }, { x: box.x + box.width / 2, y: box.y + box.height / 2 });
  expect(hit).toBe(true);

  // AC5: the toast clears the dialog footer (it is lifted by useToastClear).
  const footer = (await dialog.getByRole("button", { name: "Save party" }).boundingBox())!;
  if (page.viewportSize()!.width < 900) expect(box.y + box.height).toBeLessThanOrEqual(footer.y);

  await toast.getByRole("button", { name: "Dismiss" }).click();
  await expect(toast).toHaveCount(0);
  await expect(dialog).toBeVisible();

  await dialog.getByRole("button", { name: "Save party" }).click();
  await expect(dialog).toBeHidden();
  const saved = page.getByRole("status").filter({ hasText: "Saved Rheinfeld" });
  await expect(saved).toBeVisible();
  expect(await saved.evaluate((el) => el.closest("dialog"))).toBeNull();
});
