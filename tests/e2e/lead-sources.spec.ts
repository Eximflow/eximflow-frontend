import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page } from "@playwright/test";

/**
 * LEAD-01 lead sources (#150), mock mode: list and states, add a source (token mode warns, the intake URL and the
 * signing secret are shown once), preset fills the field mapping, rotate shows a new secret once, edit, archive,
 * a viewer blocked by the shell, and the 390 px phone layout.
 */

/** DataTable shows cards, not rows, below the 900 px shell breakpoint. */
const cardTables = (page: Page) => (page.viewportSize()?.width ?? 1440) < 900;

async function as(page: Page, subject: string) {
  const { hostname } = new URL(page.url() === "about:blank" ? (process.env.E2E_BASE_URL ?? "http://localhost:3100") : page.url());
  await page.context().addCookies([{ name: "ef_demo_subject", value: subject, domain: hostname, path: "/" }]);
}

async function noHorizontalScroll(page: Page) {
  const over = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
  expect(over).toBeLessThanOrEqual(1);
}

const screen = (page: Page) => page.locator('[data-screen="LEAD-01"]');
const dialog = (page: Page, name: string | RegExp) => page.getByRole("dialog", { name });
/** The source's row (desktop) or card (phones), found by a text it shows. */
function sourceRow(page: Page, text: string) {
  return cardTables(page) ? screen(page).getByRole("listitem").filter({ hasText: text }) : screen(page).getByRole("row").filter({ hasText: text });
}
async function openDetail(page: Page, name: string) {
  await sourceRow(page, name).first().getByText(name, { exact: true }).click();
  const drawer = dialog(page, name);
  await expect(drawer).toBeVisible();
  return drawer;
}

test.describe.configure({ timeout: 60_000 });

test.beforeEach(async ({ page, context }) => {
  await as(page, "demo_owner");
  await context.grantPermissions(["clipboard-read", "clipboard-write"]).catch(() => undefined);
});

test.describe("Lead sources (LEAD-01)", () => {
  test("lists sources with their kind and state and shows archived ones on request", async ({ page }) => {
    await page.goto("/settings/lead-sources");
    await expect(page.getByRole("heading", { level: 1, name: "Lead sources" })).toBeVisible();
    await expect(sourceRow(page, "Website form")).toContainText("Active");
    await expect(sourceRow(page, "IndiaMART")).toContainText("Marketplace · indiamart");
    await expect(sourceRow(page, "Alibaba inquiries")).toContainText("Disabled");
    await expect(sourceRow(page, "Old landing page")).toHaveCount(0);
    await screen(page).getByRole("switch", { name: "Show archived" }).click();
    await expect(sourceRow(page, "Old landing page")).toContainText("Archived");
    const r = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa", "wcag21aa"]).analyze();
    expect(r.violations.filter((v) => v.impact === "serious" || v.impact === "critical").map((v) => v.id)).toEqual([]);
  });

  test("adds a source, warns about token mode, shows the intake URL and secret once, then they are gone", async ({ page }) => {
    await page.goto("/settings/lead-sources");
    await page.getByRole("button", { name: "Add lead source" }).first().click();
    const form = dialog(page, "Add a lead source");
    await form.getByRole("textbox", { name: /^Name/ }).fill("Trade show form");
    await form.getByRole("combobox", { name: /How leads are checked/ }).click();
    await page.getByRole("option", { name: "Token in the URL (weaker)" }).click();
    await expect(form.getByText(/Weaker security/)).toBeVisible();
    await form.getByRole("combobox", { name: /How leads are checked/ }).click();
    await page.getByRole("option", { name: "Signed (recommended)" }).click();
    await expect(form.getByText(/Weaker security/)).toHaveCount(0);
    await form.getByRole("button", { name: "Add source" }).click();

    const secret = dialog(page, "Lead source added");
    await expect(secret.getByText(/Copy the secret now/)).toBeVisible();
    await expect(secret.locator('[data-copy-value="lead-url"]')).toContainText("/lead-intake/lsk_");
    const value = (await secret.locator('[data-copy-value="lead-secret"]').textContent()) ?? "";
    expect(value).toMatch(/^lss_/);
    await secret.getByRole("button", { name: "Copy", exact: true }).click();
    await expect(page.getByText("Copied").first()).toBeVisible();
    await secret.getByRole("button", { name: "I've saved it" }).click();
    await expect(secret).toBeHidden();

    await expect(sourceRow(page, "Trade show form")).toBeVisible();
    expect(await page.content()).not.toContain(value);
    expect(page.url()).not.toContain(value);
    const stored = await page.evaluate(() => JSON.stringify({ ...window.localStorage }) + JSON.stringify({ ...window.sessionStorage }));
    expect(stored).not.toContain(value);
  });

  test("the IndiaMART preset fills the field mapping", async ({ page }) => {
    await page.goto("/settings/lead-sources");
    await page.getByRole("button", { name: "Add lead source" }).first().click();
    const form = dialog(page, "Add a lead source");
    await expect(form.getByRole("textbox", { name: "Their key: Contact name" })).toHaveValue("name");
    await form.getByRole("combobox", { name: /Start from/ }).click();
    await page.getByRole("option", { name: "IndiaMART" }).click();
    await expect(form.getByRole("textbox", { name: "Their key: Contact name" })).toHaveValue("RESPONSE.SENDER_NAME");
    await expect(form.getByRole("textbox", { name: "Their key: Reference" })).toHaveValue("RESPONSE.UNIQUE_QUERY_ID");
    await expect(form.getByText(/Weaker security/)).toBeVisible();
  });

  test("edits, rotates the secret, switches off and archives", async ({ page }) => {
    await page.goto("/settings/lead-sources");
    let drawer = await openDetail(page, "Website form");
    await expect(drawer.locator('[data-copy-value="lead-detail-url"]')).toContainText("/lead-intake/");
    await drawer.getByRole("button", { name: "Edit" }).click();
    const form = dialog(page, "Edit lead source");
    await form.getByRole("textbox", { name: /^Name/ }).fill("Main website form");
    await form.getByRole("button", { name: "Save" }).click();
    await expect(form).toBeHidden();

    drawer = await openDetail(page, "Main website form");
    await drawer.getByRole("button", { name: "Rotate secret" }).click();
    await dialog(page, "Rotate the signing secret?").getByRole("button", { name: "Rotate secret" }).click();
    const secret = dialog(page, "New signing secret");
    await expect(secret.locator('[data-copy-value="lead-secret"]')).toContainText("lss_");
    await secret.getByRole("button", { name: "I've saved it" }).click();
    await expect(secret).toBeHidden();

    drawer = await openDetail(page, "Main website form");
    await drawer.getByRole("button", { name: "Switch off" }).click();
    await expect(page.getByText("Lead source switched off").first()).toBeVisible();
    await drawer.getByRole("button", { name: "Archive" }).click();
    await dialog(page, "Archive this lead source?").getByRole("button", { name: "Archive" }).click();
    await expect(sourceRow(page, "Main website form")).toHaveCount(0);
  });

  test("a viewer (no settings:manage) cannot open the page: the shell says so and offers no way in", async ({ page }) => {
    await as(page, "demo_viewer");
    await page.goto("/settings/lead-sources");
    // The nav item needs settings:manage, so the shell blocks the route before the screen (its own no-access state,
    // for a role that reaches it some other way, is covered by the unit test).
    await expect(page.getByRole("heading", { level: 1, name: "Your role can’t open this page" })).toBeVisible();
    await expect(screen(page)).toHaveCount(0);
    await expect(page.getByRole("button", { name: "Add lead source" })).toHaveCount(0);
  });

  test("phone: no sideways scroll; the menu, form and drawer fit at 390 px", async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto("/settings/lead-sources");
    await expect(sourceRow(page, "Website form").first()).toBeVisible();
    await noHorizontalScroll(page);
    await sourceRow(page, "Website form").getByRole("button", { name: "Row actions" }).click();
    const menu = page.getByRole("menu");
    for (const name of ["Details", "Edit", "Switch off", "Rotate secret", "Archive"]) await expect(menu.getByRole("menuitem", { name })).toBeVisible();
    await menu.getByRole("menuitem", { name: "Edit" }).click();
    const form = dialog(page, "Edit lead source");
    await expect(form).toBeVisible();
    await noHorizontalScroll(page);
    await form.getByRole("button", { name: "Cancel" }).click();
    const drawer = await openDetail(page, "Website form");
    await expect(drawer.getByRole("table", { name: "Field mapping" })).toBeVisible();
    await noHorizontalScroll(page);
  });

  test("enquiries from leads show their source and duplicates (ENQ-01) and the not-verified panel (ENQ-03)", async ({ page }) => {
    await page.goto("/sales/enquiries");
    // Desktop rows and phone cards both carry the label and the pill.
    await expect(page.getByText("Duplicates: 2").first()).toBeVisible();
    await expect(page.getByText("Marketplace · IndiaMART").first()).toBeVisible();
    await noHorizontalScroll(page);

    await page.goto("/sales/enquiries/r0000000-0000-4000-8000-000000000015");
    const panel = page.locator("#lead-panel").first();
    await expect(page.getByRole("heading", { name: "From the lead (not verified)" })).toBeVisible();
    await expect(page.getByText("Synthetic Foods LLC").first()).toBeVisible();
    await expect(page.getByText(/2 repeat deliveries/)).toBeVisible();
    await noHorizontalScroll(page);
    await page.getByRole("button", { name: "Set buyer" }).first().click();
    const pick = dialog(page, "Set the buyer");
    await pick.getByRole("combobox", { name: /Buyer/ }).click();
    await page.getByRole("option", { name: /Rheinland/ }).click();
    await pick.getByRole("button", { name: "Set buyer" }).click();
    await expect(page.getByText(/^Buyer set to /).first()).toBeVisible();
    await expect(pick).toBeHidden();
    await expect(page.getByRole("heading", { name: "From the lead (not verified)" })).toHaveCount(0);
    expect(await panel.count()).toBe(0);
  });
});
