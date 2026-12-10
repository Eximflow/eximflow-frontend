import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page } from "@playwright/test";

/**
 * Legal entities (SET-18) and members' entity scope (SET-06) in mock mode (FE #166): the list with create, edit,
 * make default and remove (refused with the backend's reason while an entity has records); the detail drawer with
 * registrations and numbering; the Group and Inter-company tabs; and the Entities control on Users. Every flow
 * runs at desktop width and again at 390 px, where the table is cards and its actions live in a row menu.
 */

const DESKTOP = { width: 1440, height: 900 };
const PHONE = { width: 390, height: 844 };
/** DataTable shows cards, not rows, below the 900 px shell breakpoint. */
const cards = (page: Page) => (page.viewportSize()?.width ?? 1440) < 900;

async function as(page: Page, subject: string) {
  const { hostname } = new URL(page.url() === "about:blank" ? (process.env.E2E_BASE_URL ?? "http://localhost:3100") : page.url());
  await page.context().addCookies([{ name: "ef_demo_subject", value: subject, domain: hostname, path: "/" }]);
}

async function noHorizontalScroll(page: Page) {
  const over = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
  expect(over).toBeLessThanOrEqual(1);
}

async function axe(page: Page) {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.waitForTimeout(300);
  const r = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa", "wcag21aa"]).analyze();
  expect(r.violations.filter((v) => v.impact === "serious" || v.impact === "critical").map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(" ")).slice(0, 3).join(" | ")}`)).toEqual([]);
}

/** The row (table) or card (phone) of an entity code in the list. */
function entityRow(page: Page, code: string) {
  return cards(page) ? page.getByRole("list", { name: "Legal entities" }).getByRole("listitem").filter({ hasText: code }) : page.getByRole("row").filter({ hasText: code });
}

/** Open an entity's actions: the row's own menu button on desktop, the card's overflow menu on a phone. */
async function openActions(page: Page, code: string) {
  const button = cards(page) ? entityRow(page, code).getByRole("button", { name: "Row actions" }) : page.getByRole("button", { name: `Actions for ${code}` });
  await button.click();
}

const menuItem = (page: Page, name: string) => page.getByRole("menuitem", { name });
const toast = (page: Page, text: string | RegExp) => expect(page.getByText(text).first()).toBeVisible();

/** A combobox + listbox: open it and pick an option. */
async function pick(scope: ReturnType<Page["getByRole"]>, page: Page, label: string | RegExp, option: string | RegExp) {
  await scope.getByRole("combobox", { name: label }).click();
  await page.getByRole("option", { name: option }).first().click();
}

test.describe.configure({ timeout: 60_000 });

for (const [label, viewport] of [["desktop width", DESKTOP], ["phone width (390 px)", PHONE]] as const) {
  test.describe(`legal entities at ${label}`, () => {
    test.beforeEach(async ({ page }) => {
      await as(page, "demo_owner");
      await page.setViewportSize(viewport);
    });

    test("lists the group with the default marked, and archived ones on request", async ({ page }) => {
      await page.goto("/settings/entities");
      await expect(page.getByRole("heading", { level: 1, name: "Legal entities" })).toBeVisible();
      await expect(entityRow(page, "SYN-IN").getByText("Default")).toBeVisible();
      await expect(entityRow(page, "SYN-IN")).toContainText("Synthetic Exports Pvt Ltd");
      await expect(entityRow(page, "SYN-IN")).toContainText("INR");
      await expect(entityRow(page, "SYN-HK")).toContainText("HKD");
      await expect(entityRow(page, "SYN-HK").getByText("Default")).toHaveCount(0);
      await expect(page.getByText("SYN-OLD")).toHaveCount(0);
      await page.getByRole("checkbox", { name: "Show archived" }).check();
      await expect(page.getByText("SYN-OLD").first()).toBeVisible();
      if (viewport.width < 900) await noHorizontalScroll(page);
    });

    test("adds an entity with per-field validation, then edits it and makes it the default", async ({ page }) => {
      await page.goto("/settings/entities");
      await page.getByRole("button", { name: "Add legal entity" }).click();
      const form = page.getByRole("dialog", { name: "Add legal entity" });
      await form.getByRole("button", { name: "Add entity" }).click();
      await expect(form.getByText("Enter Legal name")).toBeVisible();
      await form.getByRole("textbox", { name: /Entity code/ }).fill("SYN-AE");
      await form.getByRole("textbox", { name: /Legal name/ }).fill("Synthetic Gulf FZE");
      await pick(form, page, /Country/, /United Arab Emirates/);
      await pick(form, page, /Base currency/, /AED/);
      await form.getByRole("button", { name: "Add entity" }).click();
      await expect(entityRow(page, "SYN-AE")).toBeVisible();
      await expect(entityRow(page, "SYN-AE")).toContainText("AED");

      await openActions(page, "SYN-AE");
      await menuItem(page, "Edit").click();
      const edit = page.getByRole("dialog", { name: "Edit SYN-AE" });
      await edit.getByRole("textbox", { name: /Legal name/ }).fill("Synthetic Gulf Trading FZE");
      await edit.getByRole("button", { name: "Save changes" }).click();
      await expect(entityRow(page, "SYN-AE")).toContainText("Synthetic Gulf Trading FZE");

      await openActions(page, "SYN-AE");
      await menuItem(page, "Make default").click();
      await toast(page, "SYN-AE is now the default entity");
      await expect(entityRow(page, "SYN-AE").getByText("Default")).toBeVisible();
      await expect(entityRow(page, "SYN-IN").getByText("Default")).toHaveCount(0);
    });

    test("refuses to remove an entity that has records, with the reason, and removes an empty one", async ({ page }) => {
      await page.goto("/settings/entities");
      await openActions(page, "SYN-HK");
      await menuItem(page, "Remove").click();
      const confirm = page.getByRole("dialog", { name: "Remove SYN-HK?" });
      await confirm.getByRole("button", { name: "Remove entity" }).click();
      await expect(confirm.getByText(/This entity has records/)).toBeVisible();
      await confirm.getByRole("button", { name: "Cancel" }).click();
      await expect(entityRow(page, "SYN-HK")).toBeVisible();

      await page.getByRole("button", { name: "Add legal entity" }).click();
      const form = page.getByRole("dialog", { name: "Add legal entity" });
      await form.getByRole("textbox", { name: /Entity code/ }).fill("SYN-TMP");
      await form.getByRole("textbox", { name: /Legal name/ }).fill("Synthetic Temporary Ltd");
      await pick(form, page, /Country/, /Singapore/);
      await pick(form, page, /Base currency/, /SGD/);
      await form.getByRole("button", { name: "Add entity" }).click();
      await expect(entityRow(page, "SYN-TMP")).toBeVisible();
      await openActions(page, "SYN-TMP");
      await menuItem(page, "Remove").click();
      await page.getByRole("dialog", { name: "Remove SYN-TMP?" }).getByRole("button", { name: "Remove entity" }).click();
      await toast(page, "SYN-TMP removed");
      await expect(page.getByText("SYN-TMP")).toHaveCount(0);
    });

    test("opens an entity: registrations, counts and its own numbering with a live preview", async ({ page }) => {
      await page.goto("/settings/entities");
      await entityRow(page, "SYN-HK").getByText("Synthetic Trading (HK) Ltd").click();
      const detail = page.getByRole("dialog", { name: "SYN-HK" });
      await expect(detail.getByText("Business registration number")).toBeVisible();
      await expect(detail.getByText("12345678-000")).toBeVisible();
      await expect(detail.getByText("bank account", { exact: false }).first()).toBeVisible();
      await detail.getByRole("tab", { name: "Numbering" }).click();
      await detail.getByRole("button", { name: "Edit Commercial invoices numbering" }).click();
      const template = detail.getByRole("textbox", { name: "Template" });
      await template.fill("HKX-{yyyy}-{seq:5}");
      await expect(detail.getByText(/HKX-\d{4}-\d{5}/).first()).toBeVisible();
      await template.fill("HKX");
      await expect(detail.getByRole("button", { name: "Save series" })).toBeDisabled();
      await template.fill("HKX-{yyyy}-{seq:5}");
      await detail.getByRole("button", { name: "Save series" }).click();
      await expect(detail.getByText("HKX-{yyyy}-{seq:5}")).toBeVisible();
    });

    test("shows the group summary and the inter-company trades", async ({ page }) => {
      await page.goto("/settings/entities");
      await page.getByRole("tab", { name: "Group" }).click();
      await expect(page).toHaveURL(/tab=group/);
      await expect(page.getByRole("heading", { name: "Consolidated" })).toBeVisible();
      await expect(page.getByText(/without inter-company trades, as of/)).toBeVisible();
      await expect(page.getByRole("list", { name: "Figures by entity" }).getByText("SYN-HK")).toBeVisible();
      if (viewport.width < 900) await noHorizontalScroll(page);

      await page.getByRole("tab", { name: "Inter-company trades" }).click();
      await expect(page).toHaveURL(/tab=intercompany/);
      await expect(page.getByRole("link", { name: "Open sales order SO-2026-0112" }).first()).toBeVisible();
      await expect(page.getByRole("link", { name: "Open purchase order PO-2026-0207" }).first()).toHaveAttribute("href", /\/purchasing\/orders\//);
      await page.getByRole("combobox", { name: "Show trades for" }).click();
      await page.getByRole("option", { name: "SYN-HK" }).click();
      await expect(page.getByRole("link", { name: /^Open sales order/ }).first()).toBeVisible();
      if (viewport.width < 900) await noHorizontalScroll(page);
    });

    test("an owner limits a member to chosen entities from Users, and owners have no control", async ({ page }) => {
      await page.goto("/settings/users");
      const person = (name: string) => (cards(page) ? page.getByRole("list", { name: "Users" }).getByRole("listitem").filter({ hasText: name }) : page.getByRole("row").filter({ hasText: name }));
      await expect(person("Kiran Shah")).toContainText("SYN-HK");
      await expect(person("Asha Mehta")).toContainText("All entities");
      await expect(person("Priya Nair")).toContainText("All entities");
      const actions = (name: string) => (cards(page) ? person(name).getByRole("button", { name: "Row actions" }) : page.getByRole("button", { name: `Actions for ${name}` }));
      await actions("Asha Mehta").click();
      await expect(menuItem(page, "Set entities")).toHaveCount(0);
      await page.keyboard.press("Escape");
      // Let the first menu finish closing before opening the next, or the new one is dismissed by the old one's focus return.
      await expect(page.getByRole("menu")).toHaveCount(0);
      await actions("Priya Nair").click();
      await menuItem(page, "Set entities").click();
      const d = page.getByRole("dialog", { name: "Entities for Priya Nair" });
      await d.getByRole("radio", { name: /Only the entities I choose/ }).click();
      await expect(d.getByRole("button", { name: "Save entities" })).toBeDisabled();
      await d.getByRole("checkbox", { name: /SYN-IN/ }).check();
      await d.getByRole("button", { name: "Save entities" }).click();
      await toast(page, "Priya Nair's entities saved");
      await expect(person("Priya Nair")).toContainText("SYN-IN");
    });
  });
}

test.describe("who sees what", () => {
  test("a viewer reads the list and the trades but sees no Group tab and no actions", async ({ page }) => {
    await as(page, "demo_viewer");
    await page.goto("/settings/entities");
    await expect(page.getByText("Owners and admins change legal entities.")).toBeVisible();
    await expect(page.getByRole("button", { name: "Add legal entity" })).toHaveCount(0);
    await expect(page.getByRole("tab", { name: "Group" })).toHaveCount(0);
    await expect(page.getByRole("tab", { name: "Inter-company trades" })).toBeVisible();
    await page.goto("/settings/entities?tab=group");
    await expect(page.getByRole("heading", { name: "Consolidated" })).toHaveCount(0);
  });

  test("finance reads the group summary", async ({ page }) => {
    await as(page, "demo_finance");
    await page.goto("/settings/entities?tab=group");
    await expect(page.getByRole("heading", { name: "Consolidated" })).toBeVisible();
  });
});

test.describe("layout", () => {
  test("fits the phone and passes the accessibility check", async ({ page }) => {
    await as(page, "demo_owner");
    await page.setViewportSize(PHONE);
    await page.goto("/settings/entities");
    await expect(entityRow(page, "SYN-IN")).toBeVisible();
    await noHorizontalScroll(page);
    await axe(page);
    await page.goto("/settings/entities?tab=intercompany");
    await expect(page.getByRole("link", { name: "Open sales order SO-2026-0112" }).first()).toBeVisible();
    await noHorizontalScroll(page);
    await axe(page);
  });

  test("appears in the settings index", async ({ page }) => {
    await as(page, "demo_owner");
    await page.goto("/settings");
    await expect(page.locator('[data-screen="SET-01"]').getByRole("link", { name: /Legal entities/ })).toBeVisible();
  });
});
