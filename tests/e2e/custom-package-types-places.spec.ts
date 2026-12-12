import { expect, test, type Page } from "@playwright/test";

/**
 * Custom package types in pickers, place search in the place pickers, and the "in use" refusals on SET-10
 * (FE #486; BE #894, #895, #896), mock mode, desktop and phone. The mock keeps its state per page load, so every
 * test works with the seeded entries: package types EPL / JBG, places INZAK / KEZEM, unit DR200 (JBG, KEZEM and
 * DR200 answer "in use").
 */

const IPA = "00000011-0000-7000-8000-000000000001";
const isPhone = (page: Page) => (page.viewportSize()?.width ?? 1440) < 768;
const cardTables = (page: Page) => (page.viewportSize()?.width ?? 1440) < 900;

function base(): string {
  return process.env.E2E_BASE_URL ?? `http://localhost:${process.env.E2E_PORT ?? 3100}`;
}
async function as(page: Page, subject: string) {
  const { hostname } = new URL(base());
  await page.context().addCookies([{ name: "ef_demo_subject", value: subject, domain: hostname, path: "/" }]);
}
async function noHorizontalScroll(page: Page) {
  const over = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
  expect(over).toBeLessThanOrEqual(1);
}

test.describe("package types in pickers (BE #894)", () => {
  test("the packing dialog lists your package types, hints what the type fills in, and saves it", async ({ page }) => {
    await as(page, "demo_owner");
    await page.goto(`/products/${IPA}/packing`);
    await page.getByRole("button", { name: "Add packing", exact: true }).first().click();
    const dialog = page.getByRole("dialog", { name: "Add packing", exact: true });
    await dialog.getByRole("textbox", { name: "Name", exact: true }).fill("Pallet of bags");
    const picker = dialog.getByRole("combobox", { name: /^Package/ }).filter({ visible: true }).first();
    await picker.click();
    await expect(page.getByRole("option", { name: /Euro pallet, heat-treated/ })).toBeVisible();
    await expect(page.getByText("Your package types", { exact: true }).first()).toBeVisible();
    await expect(page.getByText("Standard", { exact: true }).first()).toBeVisible();
    if (isPhone(page)) await noHorizontalScroll(page);
    await page.getByRole("option", { name: /Euro pallet, heat-treated/ }).click();
    await dialog.getByRole("textbox", { name: /Quantity per package/ }).fill("1000");
    await dialog.getByRole("textbox", { name: /^Net/ }).fill("1000");
    await expect(dialog.getByText("Filled from Euro pallet, heat-treated (ISPM 15) when you save: tare 25 kg, 120 × 80 × 14.4 cm")).toBeVisible();
    await dialog.getByRole("button", { name: "Add packing", exact: true }).click();
    await expect(dialog).toBeHidden();
    await expect(page.getByText("Pallet of bags").first()).toBeVisible();
    // what the backend filled in shows on the row
    await expect(page.getByText("120 × 80 × 14.4").first()).toBeVisible();
    await noHorizontalScroll(page);
  });

  test("a package type code over 8 characters is refused on Code", async ({ page }) => {
    await as(page, "demo_owner");
    await page.goto("/settings/lists?list=packages");
    await page.getByRole("button", { name: "Add package type", exact: true }).first().click();
    const d = page.getByRole("dialog", { name: "Add package type", exact: true });
    await d.getByRole("textbox", { name: "Code", exact: true }).fill("crate-l09");
    await d.getByRole("textbox", { name: "Name", exact: true }).fill("Large crate");
    await d.getByRole("button", { name: "Add package type", exact: true }).click();
    await expect(d.getByText("A package type code can be at most 8 characters.").first()).toBeVisible();
    await d.getByRole("textbox", { name: "Code", exact: true }).fill("crt_l");
    await d.getByRole("button", { name: "Add package type", exact: true }).click();
    await expect(d).toBeHidden();
    await expect(page.getByText("CRT_L").first()).toBeVisible();
    await noHorizontalScroll(page);
  });
});

test.describe("place pickers (BE #895)", () => {
  test("place of receipt on the shipment terms: search, your places first, the code is stored, free text works", async ({ page }) => {
    await as(page, "demo_owner");
    await page.goto("/shipments/EXP-0418/parties");
    await expect(page.getByRole("heading", { level: 1, name: "EXP-0418" })).toBeVisible({ timeout: 30_000 });
    await page.getByRole("button", { name: "Edit", exact: true }).first().click();
    const drawer = page.getByRole("dialog", { name: "Edit parties and terms" });
    const receipt = drawer.getByRole("combobox", { name: "Place of receipt", exact: true }).filter({ visible: true }).first();
    await receipt.click();
    await receipt.fill("ankle");
    const own = page.getByRole("option", { name: /Ankleshwar private siding/ });
    await expect(own).toBeVisible();
    await expect(page.getByText("Your places", { exact: true })).toBeVisible();
    if (isPhone(page)) await noHorizontalScroll(page);
    await own.click();
    await expect(receipt).toHaveValue("Ankleshwar private siding");
    const delivery = drawer.getByRole("combobox", { name: "Place of delivery", exact: true }).filter({ visible: true }).first();
    await delivery.click();
    await delivery.fill("Zzqx yard 7");
    await page.getByRole("option", { name: /Use "Zzqx yard 7"/ }).click();
    await expect(delivery).toHaveValue("Zzqx yard 7");
    await drawer.getByRole("button", { name: /^Save/ }).click();
    await expect(drawer).toBeHidden();
    // the parties tab shows "code · name", free text as typed, at desktop and phone
    await expect(page.getByText("INZAK", { exact: true }).filter({ visible: true }).first()).toBeVisible();
    await expect(page.getByText(/· Ankleshwar private siding/).filter({ visible: true }).first()).toBeVisible();
    await expect(page.getByText("Zzqx yard 7").filter({ visible: true }).first()).toBeVisible();
    // ports of loading and discharge read "code · name" too
    await expect(page.getByText(/^INNSA · /).filter({ visible: true }).first()).toBeVisible();
    await expect(page.getByText(/^DEHAM · Hamburg/).filter({ visible: true }).first()).toBeVisible();
    if (isPhone(page)) {
      await noHorizontalScroll(page);
      await page.setViewportSize({ width: 390, height: 844 });
      await noHorizontalScroll(page);
    }
    // a reopened picker reads the name, not the code
    await page.getByRole("button", { name: "Edit", exact: true }).filter({ visible: true }).first().click();
    const again = page.getByRole("dialog", { name: "Edit parties and terms" }).getByRole("combobox", { name: "Place of receipt", exact: true }).filter({ visible: true }).first();
    await expect(again).toHaveValue("Ankleshwar private siding");
  });

  test("a place search with no hit says so and keeps typing possible", async ({ page }) => {
    await as(page, "demo_owner");
    await page.goto("/shipments/EXP-0418/parties");
    await expect(page.getByRole("heading", { level: 1, name: "EXP-0418" })).toBeVisible({ timeout: 30_000 });
    await page.getByRole("button", { name: "Edit", exact: true }).first().click();
    const drawer = page.getByRole("dialog", { name: "Edit parties and terms" });
    const receipt = drawer.getByRole("combobox", { name: "Place of receipt", exact: true }).filter({ visible: true }).first();
    await receipt.click();
    await receipt.fill("qqqqzzzz");
    await expect(page.getByRole("option", { name: "No place found", exact: true })).toBeVisible();
    await expect(page.getByRole("option", { name: /Use "qqqqzzzz"/ })).toBeVisible();
    await noHorizontalScroll(page);
  });

  test("the shipping instruction has the same place pickers", async ({ page }) => {
    await as(page, "demo_owner");
    await page.goto("/shipments/EXP-0415/si");
    await expect(page.getByText("Ready to send?").first()).toBeVisible({ timeout: 20_000 });
    const receipt = page.getByRole("combobox", { name: /^Place of receipt/ }).filter({ visible: true }).first();
    await receipt.click();
    await receipt.fill("embak");
    await expect(page.getByRole("option", { name: /Embakasi CFS/ })).toBeVisible();
    await page.getByRole("option", { name: /Embakasi CFS/ }).click();
    await expect(receipt).toHaveValue("Embakasi CFS");
    await noHorizontalScroll(page);
  });
});

test.describe("in use on SET-10 (BE #896)", () => {
  test("archiving a package type that records use keeps the dialog open with the count", async ({ page }) => {
    test.skip(cardTables(page), "row menu is a desktop path; the phone card is covered by the edit test");
    await as(page, "demo_owner");
    await page.goto("/settings/lists?list=packages");
    const row = page.getByRole("row", { name: /Jumbo bag 1 t/ });
    await row.getByRole("button", { name: /actions/i }).click();
    await page.getByRole("menuitem", { name: "Archive", exact: true }).click();
    const dlg = page.getByRole("dialog", { name: /Archive JBG/ });
    await dlg.getByRole("button", { name: "Archive entry", exact: true }).click();
    await expect(dlg.getByText("2 open records use JBG. Finish or change them first, then archive it.")).toBeVisible();
    await expect(dlg.getByText("Archive it after those records are finished, or leave it in use and add a new entry.")).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(page.getByRole("row", { name: /Jumbo bag 1 t/ })).toBeVisible();
  });

  test("changing the conversion of a unit in use shows the banner and the field error; a name change saves", async ({ page }) => {
    await as(page, "demo_owner");
    await page.goto("/settings/lists?list=units");
    await page.getByText("Drum of 200 litres").first().click();
    const d = page.getByRole("dialog", { name: "Edit DR200" });
    await d.getByLabel("How many of the base unit").fill("0.5");
    await d.getByRole("button", { name: "Save changes", exact: true }).click();
    await expect(d.getByText("3 records use DR200, so its code and conversion can't change. Add a new entry instead.")).toBeVisible();
    await expect(d.getByLabel("How many of the base unit")).toHaveAttribute("aria-invalid", "true");
    await noHorizontalScroll(page);
    await d.getByLabel("How many of the base unit").fill("200");
    await d.getByRole("textbox", { name: "Name", exact: true }).fill("Drum of 200 litres, steel");
    await d.getByRole("button", { name: "Save changes", exact: true }).click();
    await expect(d).toBeHidden();
    await expect(page.getByText("Drum of 200 litres, steel").first()).toBeVisible();
  });
});
