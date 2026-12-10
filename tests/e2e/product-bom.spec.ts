import { expect, test, type Page } from "@playwright/test";

/**
 * PRD-03 Bill of materials tab (#226), mock mode, desktop and phone: open a product without one, add two
 * components, save (revision 1), change a quantity, save (revision 2), and read the history.
 */

const IPA = "00000011-0000-7000-8000-000000000001";

const isPhone = (page: Page) => (page.viewportSize()?.width ?? 1440) < 768;

function base(): string {
  return process.env.E2E_BASE_URL ?? `http://localhost:${process.env.E2E_PORT ?? 3100}`;
}

async function as(page: Page, subject: string) {
  const { hostname } = new URL(base());
  await page.context().addCookies([{ name: "ef_demo_subject", value: subject, domain: hostname, path: "/" }]);
}

async function pick(page: Page, search: string, name: RegExp) {
  await page.getByRole("combobox", { name: "Component" }).click();
  await page.getByRole("combobox", { name: "Component" }).fill(search);
  await page.getByRole("option", { name }).first().click();
}

test.describe("PRD-03 bill of materials", () => {
  test("add two components, save revision 1, change a quantity, save revision 2, read the history", async ({ page }) => {
    await as(page, "demo_owner");
    await page.goto(`/products/${IPA}/bom`);
    await expect(page.getByText("No bill of materials yet")).toBeVisible();
    await page.getByRole("button", { name: "Add components" }).click();

    await pick(page, "acetic", /Glacial acetic acid/);
    await page.getByRole("textbox", { name: /^Quantity per 1 .*, line 1$/ }).fill("0.5");
    await page.getByRole("button", { name: "Add component" }).click();
    await pick(page, "Reactive", /Reactive Red 195/);
    await page.getByRole("textbox", { name: /^Quantity per 1 .*, line 2$/ }).fill("0.0025");
    await page.getByRole("textbox", { name: "Scrap %, line 2" }).fill("5");

    await page.getByRole("button", { name: "Save as revision 1" }).click();
    await expect(page.getByText("Bill of materials saved as revision 1")).toBeVisible();
    await expect(page.getByText("Revision 1").first()).toBeVisible();
    await expect(page.getByTestId("bom-row-1")).toContainText("CHM-AA-GL");
    await expect(page.getByTestId("bom-row-2")).toContainText("0.0025");
    await expect(page.getByTestId("bom-row-2")).toContainText("0.002625");
    if (isPhone(page)) expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(1);

    await page.getByRole("button", { name: "Edit components" }).click();
    await expect(page.getByRole("button", { name: "Save as revision 2" })).toBeDisabled();
    if (isPhone(page)) {
      await expect(page.getByTestId("bom-editor")).toBeVisible();
      expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(1);
    }
    await page.getByRole("textbox", { name: /^Quantity per 1 .*, line 1$/ }).fill("0.75");
    await page.getByRole("button", { name: "Save as revision 2" }).click();
    await expect(page.getByText("Bill of materials saved as revision 2")).toBeVisible();

    await page.getByRole("button", { name: "Revision history" }).click();
    const history = page.getByTestId("bom-history");
    await expect(history.getByTestId("bom-revision-2")).toContainText("Active");
    await expect(history.getByTestId("bom-revision-1")).toContainText("Superseded");
    if (isPhone(page)) expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(1);
  });

  test("a viewer reads the bill of materials but has no edit or retire", async ({ page }) => {
    await as(page, "demo_viewer");
    await page.goto(`/products/00000011-0000-7000-8000-000000000008/bom`);
    await expect(page.getByTestId("bom-row-1")).toBeVisible();
    await expect(page.getByRole("button", { name: "Edit components" })).toHaveCount(0);
    await expect(page.getByRole("button", { name: "Retire bill of materials" })).toHaveCount(0);
  });
});
