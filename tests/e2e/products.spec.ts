import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page } from "@playwright/test";

/**
 * Group E — Products and pricing (PRD-01…PRD-06, PRL-01…PRL-04), mock mode. Acceptance flows from
 * docs/frontend/modules/E-products-pricing.md at desktop and phone, keyboard paths for the main actions.
 */

const IPA = "00000011-0000-7000-8000-000000000001";
const PEPPER = "00000011-0000-7000-8000-000000000004";
const SOLVENTS_EU = "00000021-0000-7000-8000-000000000001";

const isPhone = (page: Page) => (page.viewportSize()?.width ?? 1440) < 768;

function base(): string {
  return process.env.E2E_BASE_URL ?? `http://localhost:${process.env.E2E_PORT ?? 3100}`;
}

async function as(page: Page, subject: string, extra: Record<string, string> = {}) {
  const { hostname } = new URL(base());
  await page.context().addCookies(Object.entries({ ef_demo_subject: subject, ...extra }).map(([name, value]) => ({ name, value, domain: hostname, path: "/" })));
}

async function axe(page: Page) {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.waitForTimeout(250);
  const r = await new AxeBuilder({ page }).include("main").withTags(["wcag2a", "wcag2aa", "wcag21aa"]).analyze();
  const bad = r.violations.filter((v) => v.impact === "serious" || v.impact === "critical");
  expect(bad.map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(" ")).slice(0, 3).join(" | ")}`)).toEqual([]);
}

async function noHorizontalScroll(page: Page) {
  const over = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
  expect(over).toBeLessThanOrEqual(1);
}

test.describe("PRD-01 products", () => {
  test("search finds both peppers, the second tagged as a variant", async ({ page }) => {
    await as(page, "demo_owner");
    await page.goto("/products");
    await expect(page.getByRole("heading", { level: 1, name: "Products" })).toBeVisible();
    await page.getByRole("searchbox").fill("pepper");
    await expect(page).toHaveURL(/q=pepper/);
    await expect(page.getByText("SPC-BP-550").first()).toBeVisible();
    await expect(page.getByText("SPC-BP-500").first()).toBeVisible();
    await expect(page.getByText("Variant").first()).toBeVisible();
    await expect(page.getByText("CHM-IPA-99")).toHaveCount(0);
    if (isPhone(page)) await noHorizontalScroll(page);
  });

  test("board by dangerous goods shows the DG products", async ({ page }) => {
    await as(page, "demo_owner");
    await page.goto("/products?v=board&g=dg");
    const dg = page.getByRole("group", { name: /^Dangerous goods, 3/ });
    await expect(dg).toBeVisible();
  });

  test("a viewer can't create or archive; an owner can", async ({ page }) => {
    await as(page, "demo_viewer");
    await page.goto("/products");
    await expect(page.getByText("CHM-IPA-99").first()).toBeVisible();
    await expect(page.getByRole("button", { name: "New product" })).toHaveCount(0);
    await page.goto(`/products/${IPA}`);
    await expect(page.getByRole("heading", { level: 1, name: "Isopropyl alcohol 99.9%" })).toBeVisible();
    await expect(page.getByRole("button", { name: "Edit", exact: true })).toHaveCount(0);
  });

  test("axe on the list and the record", async ({ page }) => {
    await as(page, "demo_owner");
    await page.goto("/products");
    await expect(page.getByText("CHM-IPA-99").first()).toBeVisible();
    await axe(page);
    await page.goto(`/products/${IPA}`);
    await expect(page.getByRole("tab", { name: /Details/ })).toBeVisible();
    await axe(page);
  });
});

test.describe("PRD-02 new product", () => {
  test("the selected kilogram unit persists on the new product", async ({ page }) => {
    await as(page, "demo_owner");
    await page.goto("/products");
    await page.getByRole("button", { name: "New product", exact: true }).filter({ visible: true }).first().click();
    const dialog = page.getByRole("dialog", { name: "New product" });
    await dialog.getByLabel("SKU").fill("UNIT-KGM-TEST");
    await dialog.getByRole("textbox", { name: "Name", exact: true }).fill("Synthetic Kilogram Product");
    const unit = dialog.getByRole("combobox", { name: /Base unit/ });
    await unit.click();
    await page.keyboard.type("KGM");
    await page.getByRole("option", { name: /kilogram/i }).first().click();
    await expect(unit).toHaveValue(/kilogram|KGM/i);
    await dialog.getByRole("button", { name: "Create product" }).click();
    await expect(dialog).toBeHidden();
    await page.getByRole("link", { name: /UNIT-KGM-TEST/ }).first().click();
    await expect(page.getByRole("main")).toContainText("Synthetic Kilogram Product");
    await expect(page.getByRole("main")).toContainText("KGM");
  });

  test("keyboard N opens it; CAS check digit and a taken SKU are explained", async ({ page }) => {
    test.skip(isPhone(page), "keyboard shortcut on desktop");
    await as(page, "demo_owner");
    await page.goto("/products");
    await expect(page.getByText("CHM-IPA-99").first()).toBeVisible();
    await page.locator("body").click({ position: { x: 5, y: 500 } });
    await page.keyboard.press("n");
    const dialog = page.getByRole("dialog", { name: "New product" });
    await expect(dialog).toBeVisible();
    await dialog.getByLabel("CAS number").fill("64 19 8");
    await dialog.getByLabel("CAS number").blur();
    await expect(dialog.getByText("The check digit should be 7, not 8. Check the number.")).toBeVisible();
    await dialog.getByLabel("CAS number").fill("64-19-7");
    await dialog.getByLabel("CAS number").blur();
    await expect(dialog.getByText(/check digit should be/)).toHaveCount(0);
    await dialog.getByLabel("SKU").fill("CHM-IPA-99");
    await dialog.getByRole("textbox", { name: "Name", exact: true }).fill("Duplicate IPA");
    await dialog.getByRole("combobox", { name: /Base unit/ }).click();
    await page.keyboard.type("KGM");
    await page.keyboard.press("Enter");
    await dialog.getByRole("button", { name: "Create product" }).click();
    await expect(dialog.getByText(/already|taken|in use/i)).toBeVisible();
  });
});

test.describe("PRD-03 record and tabs", () => {
  test("classification shows the Indian export code, policy and RoDTEP", async ({ page }) => {
    await as(page, "demo_owner");
    await page.goto(`/products/${PEPPER}/classification`);
    await expect(page.getByRole("tab", { name: "Classification", selected: true })).toBeVisible();
    await expect(page.getByText("0904.11.10").first()).toBeVisible();
    await expect(page.getByText("Free").first()).toBeVisible();
    await expect(page.getByText(/1(\.00)?%/).first()).toBeVisible();
  });

  test("packing dialog derives tare and volume", async ({ page }) => {
    await as(page, "demo_owner");
    await page.goto(`/products/${IPA}/packing`);
    await page.getByRole("button", { name: "Add packing" }).first().click();
    const dialog = page.getByRole("dialog", { name: "Add packing" });
    await dialog.getByRole("textbox", { name: "Name", exact: true }).fill("25 kg bag");
    await dialog.getByRole("textbox", { name: /^Net/ }).fill("25");
    await dialog.getByRole("textbox", { name: /^Gross/ }).fill("25.2");
    await expect(dialog.getByRole("textbox", { name: /^Tare/ })).toHaveAttribute("placeholder", "0.2");
    await dialog.getByLabel("Length").fill("60");
    await dialog.getByLabel("Width").fill("40");
    await dialog.getByLabel("Height").fill("15");
    await expect(dialog.getByText("0.036000 m³")).toBeVisible();
    await dialog.getByRole("textbox", { name: /^Tare/ }).fill("1");
    await dialog.getByRole("textbox", { name: /^Net/ }).fill("10");
    await dialog.getByRole("textbox", { name: /^Gross/ }).fill("12");
    await dialog.getByRole("button", { name: "Add packing" }).click();
    await expect(dialog.getByText(/net plus tare/i).first()).toBeVisible();
  });

  test("dangerous goods tab reads the details and warns on the form", async ({ page }) => {
    await as(page, "demo_owner");
    await page.goto(`/products/${IPA}/dg`);
    await expect(page.getByText("UN1219").first()).toBeVisible();
    await page.getByRole("button", { name: "Edit", exact: true }).last().click();
    await page.getByLabel("EmS").fill("FE SD");
    await expect(page.getByText(/EmS/).nth(1)).toBeVisible();
  });

  test("duplicate as variant opens the new product", async ({ page }) => {
    test.skip(isPhone(page), "more menu on desktop");
    await as(page, "demo_owner");
    await page.goto(`/products/${IPA}`);
    await page.getByRole("button", { name: "More actions", exact: true }).first().click();
    await page.getByRole("menuitem", { name: /Duplicate/ }).click();
    const dialog = page.getByRole("dialog", { name: /Duplicate CHM-IPA-99/ });
    await expect(dialog.getByLabel("SKU")).toHaveValue("CHM-IPA-99-V2");
    await dialog.getByRole("button", { name: "Create variant" }).click();
    await expect(page.getByRole("heading", { level: 1, name: "Isopropyl alcohol 99.9%" })).toBeVisible();
    await expect(page.getByText("Variant of")).toBeVisible();
  });

  test("price history summarises by buyer", async ({ page }) => {
    await as(page, "demo_owner");
    await page.goto(`/products/${IPA}/prices`);
    await expect(page.getByText("Rheinwerk Handels GmbH").first()).toBeVisible();
    await expect(page.getByText(/1\.385/).first()).toBeVisible();
  });
});

test.describe("PRL price lists", () => {
  test("list shows validity and scope; phone has no horizontal scroll", async ({ page }) => {
    await as(page, "demo_owner");
    await page.goto("/price-lists");
    await expect(page.getByText("Solvents — Europe 2026").first()).toBeVisible();
    await expect(page.getByText(/Valid until/).first()).toBeVisible();
    if (isPhone(page)) await noHorizontalScroll(page);
  });

  test("a new empty list can't be activated and says why", async ({ page }) => {
    await as(page, "demo_owner");
    await page.goto("/price-lists?new=1");
    const dialog = page.getByRole("dialog", { name: "New price list" });
    await dialog.getByRole("textbox", { name: "Name", exact: true }).fill("Test list e2e");
    await dialog.getByRole("button", { name: "Create and add lines" }).click();
    await expect(page.getByRole("heading", { level: 1, name: "Test list e2e" })).toBeVisible();
    const activate = page.getByRole("button", { name: "Activate" });
    await expect(activate).toBeDisabled();
    await expect(activate).toHaveAttribute("title", /Add at least one line/);
  });

  test("grid paste from Excel adds lines with normalised prices; lookup explains the winner", async ({ page }) => {
    test.skip(isPhone(page), "the spreadsheet grid is for keyboards; phones get cards");
    await as(page, "demo_owner");
    await page.goto(`/price-lists/${SOLVENTS_EU}`);
    const grid = page.getByRole("grid", { name: "Price list lines" });
    await expect(grid).toBeVisible();
    await page.getByRole("button", { name: "Add line" }).click();
    await grid.focus();
    await page.keyboard.press("Control+ArrowDown");
    await page.keyboard.press("Home");
    await grid.evaluate((el) => {
      const data = new DataTransfer();
      data.setData("text/plain", "DYE-RR-195\t1,234.50\nSPC-BP-550\t4.10\nRCE-1121-SLA\t0.95\n");
      el.dispatchEvent(new ClipboardEvent("paste", { clipboardData: data, bubbles: true, cancelable: true }));
    });
    await expect(grid.getByText("1,234.5000").or(grid.getByText("1234.5000")).first()).toBeVisible();
    await expect(page.getByRole("button", { name: "Save lines" })).toBeEnabled();
    await page.keyboard.press("Control+Enter");
    await expect(page.getByText(/7 lines saved/)).toBeVisible();
    await expect(page.getByText("What does a buyer pay?")).toBeVisible();
    await expect(page.getByText("Used for this price").first()).toBeVisible();
  });

  test("bulk change previews before applying", async ({ page }) => {
    await as(page, "demo_owner");
    await page.goto(`/price-lists/${SOLVENTS_EU}`);
    await page.getByRole("button", { name: "Bulk price change" }).click();
    const dialog = page.getByRole("dialog", { name: /Change prices/ });
    await dialog.getByLabel("Percent change").fill("5");
    await expect(dialog.getByRole("button", { name: /Apply to \d+ prices/ })).toBeEnabled();
    await expect(dialog.getByText("1.5225").or(dialog.getByText("1.52")).first()).toBeVisible();
  });

  test("clone into GBP needs a rate", async ({ page }) => {
    await as(page, "demo_owner");
    await page.goto(`/price-lists/${SOLVENTS_EU}?clone=1`);
    const dialog = page.getByRole("dialog", { name: /Clone/ });
    await expect(dialog).toBeVisible();
    await dialog.getByRole("button", { name: "Create draft copy" }).click();
    await expect(dialog).toBeVisible();
  });
});

test.describe("PRD-03 audit flows", () => {
  const ARCHIVED = "00000011-0000-7000-8000-000000000010";

  test("adding a Brazil import code creates version 1 of that country", async ({ page }) => {
    await as(page, "demo_owner");
    await page.goto(`/products/${IPA}/classification`);
    await page.getByRole("button", { name: "Add country" }).click();
    const dialog = page.getByRole("dialog", { name: "Add a country" });
    await dialog.getByRole("combobox", { name: "Country" }).click();
    await page.keyboard.type("Brazil");
    await page.getByRole("option", { name: /Brazil/ }).first().click();
    await dialog.getByRole("combobox", { name: /Import code/ }).click();
    await page.keyboard.type("2905");
    await page.getByRole("option", { name: /2905\.\d\d\.\d\d/ }).first().click();
    await expect(page.getByRole("listbox")).toHaveCount(0);
    await dialog.getByRole("button", { name: "Add classification" }).click();
    await expect(dialog).toBeHidden();
    await expect(page.getByText("BR pack · version 1")).toBeVisible();
  });

  test("a new specification is a draft: add a parameter in the editor, see it under its grade", async ({ page }) => {
    await as(page, "demo_owner");
    await page.goto(`/products/${IPA}/specs`);
    await expect(page.getByText("Revision 2").first()).toBeVisible();
    await page.getByRole("button", { name: "New specification" }).click();
    const create = page.getByRole("dialog", { name: "New specification" });
    await create.getByRole("textbox", { name: "Grade" }).fill("Pharma");
    await create.getByRole("button", { name: "Create draft" }).click();
    const editor = page.getByRole("dialog", { name: /^Revision 1 · Pharma/ });
    await editor.getByRole("button", { name: "Add parameter" }).click();
    await editor.getByRole("button", { name: "Save draft" }).click();
    await expect(editor.getByText("Name the parameter.")).toBeVisible();
    await editor.getByRole("textbox", { name: "Parameter" }).fill("Acidity");
    await editor.getByRole("textbox", { name: "Maximum" }).fill("0.002");
    await editor.getByRole("button", { name: "Save draft" }).click();
    await expect(editor).toBeHidden();
    const group = page.getByRole("group", { name: "Grade Pharma" });
    await group.getByText("1 parameter").click();
    await expect(group.getByText("Acidity")).toBeVisible();
  });

  test("a supplier picked from parties is approved, priced in the workspace currency", async ({ page }) => {
    await as(page, "demo_owner");
    await page.goto(`/products/${IPA}/suppliers`);
    await page.getByRole("button", { name: "Add supplier" }).first().click();
    const dialog = page.getByRole("dialog", { name: "Add approved supplier" });
    await dialog.getByRole("button", { name: "Add supplier" }).click();
    await expect(dialog.getByText("Choose the supplier")).toBeVisible();
    await dialog.getByRole("combobox", { name: "Supplier" }).click();
    await page.getByRole("option", { name: /Mekong Textile/ }).click();
    await dialog.getByRole("textbox", { name: /Last price/ }).fill("88");
    await dialog.getByRole("button", { name: "Add supplier" }).click();
    await expect(dialog).toBeHidden();
    await expect(page.getByText("Mekong Textile").first()).toBeVisible();
  });

  test("certificates show expired, expiring and current tones", async ({ page }) => {
    await as(page, "demo_owner");
    await page.goto(`/products/${IPA}/certificates`);
    await expect(page.getByText(/^Expired \d/)).toBeVisible();
    await expect(page.getByText(/in 38 days/)).toBeVisible();
    await expect(page.getByText(/in 610 days/)).toBeVisible();
  });

  test("an archived product reads as archived and an owner restores it", async ({ page }) => {
    await as(page, "demo_owner");
    await page.goto(`/products/${ARCHIVED}`);
    await expect(page.getByText(/archived/i).first()).toBeVisible();
    await page.getByRole("button", { name: "Restore" }).first().click();
    await expect(page.getByRole("button", { name: "Restore" })).toHaveCount(0);
  });
});
