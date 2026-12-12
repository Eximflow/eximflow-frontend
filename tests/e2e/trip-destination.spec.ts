import { expect, test } from "@playwright/test";

/**
 * SHP-18 trip destination (mock mode): a new pre-carriage trip of an export shipment starts with the port's region
 * (IN-GJ for Mundra), the person types the PIN and distance, and the plan tab row shows them. Runs on the desktop and
 * phone projects; at 390 px the fields stack, the input boxes are 44 px tall and nothing scrolls sideways.
 */
test("EXP-0415: add a pre-carriage trip with PIN, state and distance", async ({ page }) => {
  const phone = (page.viewportSize()?.width ?? 1280) <= 430;
  await page.goto("/shipments/EXP-0415");
  await expect(page.getByRole("heading", { level: 1, name: "EXP-0415", exact: true })).toBeVisible({ timeout: 30_000 });
  const section = page.locator("section", { has: page.getByRole("heading", { name: "Inland transport", exact: true }) });
  await section.getByRole("button", { name: "Add trip", exact: true }).click();
  const dialog = page.getByRole("dialog", { name: "Add inland trip", exact: true });

  const region = dialog.getByRole("textbox", { name: /^Destination state/ }).filter({ visible: true });
  await expect(region).toHaveValue("IN-GJ");
  const pin = dialog.getByRole("textbox", { name: /^Destination PIN code/ }).filter({ visible: true });
  const km = dialog.getByRole("textbox", { name: /^Distance/ }).filter({ visible: true });
  await expect(pin).toHaveValue("");
  await expect(km).toHaveValue("");
  await expect(dialog.getByText("Needed for the E-way bill file", { exact: true })).toBeVisible();

  if (phone) {
    // Phone: one field per row, the input box (the touch target) is 44 px, no horizontal scroll.
    const [pb, rb, kb, box] = await Promise.all([pin.boundingBox(), region.boundingBox(), km.boundingBox(), pin.locator("..").boundingBox()]);
    expect(rb!.y).toBeGreaterThan(pb!.y + pb!.height - 1);
    expect(kb!.y).toBeGreaterThan(rb!.y + rb!.height - 1);
    expect(box!.height).toBeGreaterThanOrEqual(44);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
  }

  await dialog.getByRole("textbox", { name: "Transporter name", exact: true }).fill("Synthetic Roadways");
  await dialog.getByRole("textbox", { name: /^From/ }).fill("Synthetic warehouse");
  await dialog.getByRole("textbox", { name: /^To(?![A-Za-z])/ }).filter({ visible: true }).fill("Mundra port");
  await pin.fill("361008");
  await km.fill("312");
  await dialog.getByRole("button", { name: "Add trip", exact: true }).click();
  await expect(page.getByText("Trip added", { exact: true })).toBeVisible();
  const row = section.locator("li", { hasText: "Mundra port" });
  await expect(row).toContainText("to 361008, IN-GJ · 312 km");
  if (phone) expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
});
