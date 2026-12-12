import { expect, test, type Page } from "@playwright/test";

/**
 * F0 ui: the component catalogue at /ui — every group renders, keyboard paths through the main primitives,
 * theme/density/direction switches, no horizontal page scroll. Runs at desktop and phone (playwright.config).
 * Screenshots for visual review land in $E2E_SHOTS when set.
 */

const SHOTS = process.env.E2E_SHOTS;

function base(): string {
  return process.env.E2E_BASE_URL ?? `http://localhost:${process.env.E2E_PORT ?? 3100}`;
}

async function open(page: Page, cookies: Record<string, string> = {}) {
  const { hostname } = new URL(base());
  await page.context().addCookies(Object.entries({ ef_demo_subject: "demo_owner", ...cookies }).map(([name, value]) => ({ name, value, domain: hostname, path: "/" })));
  await page.goto("/ui");
  await expect(page.getByRole("heading", { level: 1, name: "Component catalogue" })).toBeVisible();
  await expect(page.locator("#ai")).toBeAttached();
}

async function show(page: Page, id: string) {
  await page.locator(`#${id}`).scrollIntoViewIfNeeded();
}

test.describe("catalogue", () => {
  test("renders every group without horizontal scroll", async ({ page }) => {
    await open(page);
    for (const id of ["actions", "inputs", "pickers", "display", "overlays", "charts", "map", "documents", "ai"]) await expect(page.locator(`#${id}`)).toBeAttached();
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
    expect(overflow).toBeLessThanOrEqual(0);
    if (SHOTS) await page.screenshot({ path: `${SHOTS}/f0-ui-top-${test.info().project.name}.png` });
  });

  test("switches theme, density and direction", async ({ page, isMobile }) => {
    await open(page);
    await page.getByRole("tab", { name: "Dark" }).click();
    await expect(page.locator("html")).toHaveAttribute("data-theme", "dark");
    await page.getByRole("tab", { name: "Compact" }).click();
    await expect(page.locator("html")).toHaveAttribute("data-density", "compact");
    await page.getByRole("tab", { name: "RTL" }).click();
    await expect(page.locator("html")).toHaveAttribute("dir", "rtl");
    if (SHOTS) await page.screenshot({ path: `${SHOTS}/f0-ui-dark-rtl-${isMobile ? "phone" : "desktop"}.png` });
    await page.getByRole("tab", { name: "Light" }).click();
    await page.getByRole("tab", { name: "LTR" }).click();
  });
});

test.describe("keyboard paths", () => {
  test("combobox: type, arrow, Enter picks; create-new row appears", async ({ page }) => {
    await open(page);
    await show(page, "inputs");
    const buyer = page.locator("#inputs").getByRole("combobox", { name: "Buyer", exact: true });
    await buyer.click();
    await buyer.fill("vale");
    await page.keyboard.press("ArrowDown");
    await page.keyboard.press("ArrowUp");
    await page.keyboard.press("Enter");
    await expect(buyer).toHaveValue("Demo Vale Verde Alimentos");
    await buyer.fill("Fjord Paints");
    await expect(page.getByRole("option", { name: "+ Add “Fjord Paints” as a buyer" })).toBeVisible();
    await page.keyboard.press("Escape");
  });

  test("number input steps with arrows; money flags extra decimals", async ({ page }) => {
    await open(page);
    await show(page, "inputs");
    const bags = page.getByLabel("Bags per pallet");
    await bags.click();
    await page.keyboard.press("ArrowUp");
    await page.keyboard.press("Tab");
    await expect(bags).toHaveValue(/1,251/);
    const yen = page.getByLabel("Price in yen (no decimals)");
    await yen.fill("1250000.5");
    await expect(page.getByText(/JPY has no decimals/)).toBeVisible();
  });

  test("port picker searches the UN/LOCODE dataset", async ({ page }) => {
    await open(page);
    await show(page, "pickers");
    const pol = page.getByRole("combobox", { name: "Port of loading (India only)" });
    await pol.click();
    await pol.fill("mundra");
    await expect(page.getByRole("option")).toHaveCount(1);
    await expect(page.getByRole("option", { name: /Mundra/ })).toBeVisible();
    await page.keyboard.press("Enter");
    await expect(pol).toHaveValue("Mundra");
  });

  test("confirm dialog: archive with undo toast", async ({ page }) => {
    await open(page);
    await show(page, "overlays");
    await page.getByRole("button", { name: "Archive party" }).click();
    const dialog = page.getByRole("dialog", { name: "Archive Demo Rheinfeld Chemie?" });
    await expect(dialog).toBeVisible();
    await dialog.getByRole("button", { name: "Archive party" }).click();
    await expect(page.getByRole("status").filter({ hasText: "Archived Demo Rheinfeld Chemie" })).toBeVisible();
    await page.getByRole("status").filter({ hasText: "Archived Demo Rheinfeld Chemie" }).getByRole("button", { name: "Undo" }).click();
    await expect(page.getByText("Archived. Restore from the party’s History.")).toBeHidden();
  });

  test("drawer opens, traps focus and closes with Esc", async ({ page }) => {
    await open(page);
    await show(page, "overlays");
    const trigger = page.getByRole("button", { name: "Record (720)" });
    await trigger.click();
    const drawer = page.getByRole("dialog", { name: "EXP-0418 · Demo Rheinfeld Chemie" });
    await expect(drawer).toBeVisible();
    const box = await drawer.boundingBox();
    const vw = page.viewportSize()!.width;
    // TV widths scale the whole UI with body zoom (app/globals.css), so a 720 px drawer measures 720 × zoom.
    const zoom = await page.evaluate(() => Number(getComputedStyle(document.body).zoom) || 1);
    if (vw < 768) expect(Math.round(box!.width)).toBe(vw);
    else expect(Math.round(box!.width)).toBe(Math.round(720 * zoom));
    await page.keyboard.press("Escape");
    await expect(drawer).toBeHidden();
    await expect(trigger).toBeFocused();
  });

  test("suggestion field: Tab accepts the AI value", async ({ page }) => {
    await open(page);
    await show(page, "ai");
    const pod = page.locator("#ai").getByLabel("Port of discharge", { exact: true });
    await pod.click();
    await page.keyboard.press("Tab");
    await expect(pod).toHaveValue("DEHAM");
  });

  test("draft with AI fills the form after review", async ({ page }) => {
    await open(page);
    await show(page, "ai");
    await page.locator("#ai").getByRole("button", { name: "Draft with AI" }).click();
    const review = page.getByRole("dialog");
    await expect(review).toBeVisible({ timeout: 5000 });
    await review.getByRole("button", { name: /^Use \d+ fields$/ }).click();
    await expect(page.getByLabel("incoterm", { exact: true })).toHaveValue("CIF");
  });

  test("approval card: A approves, then undo countdown", async ({ page }) => {
    await open(page);
    await show(page, "ai");
    const card = page.getByRole("article", { name: "Send payment reminder for INV-26-0091" });
    await card.focus();
    await page.keyboard.press("a");
    await expect(card.getByText(/Sending in 0:\d\d/)).toBeVisible();
    await card.getByRole("button", { name: "Undo" }).click();
    await expect(card.getByRole("button", { name: "Approve & send" })).toBeVisible();
  });

  test("pdf viewer renders pages and follows the field list", async ({ page }) => {
    await open(page);
    await show(page, "documents");
    await expect(page.getByRole("img", { name: /Page 1 of 2/ })).toBeVisible({ timeout: 15000 });
    await page.getByText("Net quantity").click();
    await expect(page.getByRole("button", { name: "Quantity", pressed: true })).toBeVisible();
    if (SHOTS) await page.screenshot({ path: `${SHOTS}/f0-ui-documents-${test.info().project.name}.png` });
  });
});

test("catalogue route is internal: robots noindex", async ({ page }) => {
  await open(page);
  await expect(page.locator('meta[name="robots"]')).toHaveAttribute("content", /noindex/);
});
