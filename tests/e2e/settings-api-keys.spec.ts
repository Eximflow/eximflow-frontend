import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page } from "@playwright/test";

/**
 * SET-19 API keys (#165), mock mode: list and states, create with the one-time token (copied, then gone),
 * rotate, revoke, edit, the request log, read-only roles, and the 390 px phone layout with the row overflow menu.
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

const screen = (page: Page) => page.locator('[data-screen="SET-19"]');
const dialog = (page: Page, name: string | RegExp) => page.getByRole("dialog", { name });
/** The key's row (desktop) or card (phones), found by a text it shows. */
function keyRow(page: Page, text: string) {
  return cardTables(page) ? screen(page).getByRole("listitem").filter({ hasText: text }) : screen(page).getByRole("row").filter({ hasText: text });
}

async function openDetail(page: Page, name: string) {
  await keyRow(page, name).first().getByText(name, { exact: true }).click();
  const drawer = dialog(page, name);
  await expect(drawer).toBeVisible();
  return drawer;
}

test.describe.configure({ timeout: 60_000 });

test.beforeEach(async ({ page, context }) => {
  await as(page, "demo_owner");
  await context.grantPermissions(["clipboard-read", "clipboard-write"]).catch(() => undefined);
});

test.describe("API keys (SET-19)", () => {
  test("lists keys with their states and shows revoked keys on request", async ({ page }) => {
    await page.goto("/settings/api-keys");
    await expect(page.getByRole("heading", { level: 1, name: "API keys" })).toBeVisible();
    await expect(keyRow(page, "q7mx2kdl4ar9wb3t")).toContainText("ERP sync");
    await expect(keyRow(page, "q7mx2kdl4ar9wb3t")).toContainText("Active");
    await expect(keyRow(page, "h3vn6pc2tz7ks4ye")).toContainText("Rotating");
    await expect(keyRow(page, "BI dashboard")).toContainText("Expired");
    await expect(keyRow(page, "Old web shop")).toHaveCount(0);
    await screen(page).getByRole("switch", { name: "Show revoked" }).click();
    await expect(keyRow(page, "Old web shop")).toContainText("Revoked");
    const r = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa", "wcag21aa"]).analyze();
    expect(r.violations.filter((v) => v.impact === "serious" || v.impact === "critical").map((v) => v.id)).toEqual([]);
  });

  test("creates a key, shows the token once, then it is gone", async ({ page }) => {
    await page.goto("/settings/api-keys");
    await page.getByRole("button", { name: "Create key" }).first().click();
    const form = dialog(page, "Create API key");
    await form.getByRole("textbox", { name: /^Name/ }).fill("Customs broker");
    await form.getByRole("checkbox", { name: /Read shipments/ }).click();
    await form.getByRole("textbox", { name: /IP allow-list/ }).fill("203.0.113.0/24");
    await form.getByRole("button", { name: "Create key" }).click();

    const secret = dialog(page, "Copy your new key");
    await expect(secret.getByText("Copy this key now. It won't be shown again.")).toBeVisible();
    const token = (await secret.locator("[data-secret]").textContent()) ?? "";
    expect(token).toMatch(/^efk_[a-z2-7]{16}\./);
    await secret.getByRole("button", { name: "Copy" }).click();
    await expect(page.getByText("Key copied").first()).toBeVisible();
    await secret.getByRole("button", { name: "Done" }).click();
    await expect(secret).toBeHidden();

    await expect(keyRow(page, "Customs broker")).toBeVisible();
    expect(await page.content()).not.toContain(token);
    expect(page.url()).not.toContain(token);
    const stored = await page.evaluate(() => JSON.stringify({ ...window.localStorage }) + JSON.stringify({ ...window.sessionStorage }));
    expect(stored).not.toContain(token);
  });

  test("rotates with an overlap, then revokes after confirming", async ({ page }) => {
    await page.goto("/settings/api-keys");
    let drawer = await openDetail(page, "ERP sync");
    await drawer.getByRole("button", { name: "Rotate" }).click();
    const rotate = dialog(page, "Rotate ERP sync?");
    await rotate.getByRole("textbox", { name: /Overlap in hours/ }).fill("6");
    await rotate.getByRole("button", { name: "Rotate key" }).click();
    const secret = dialog(page, "Copy the new key for ERP sync");
    await expect(secret.getByText(/The old key keeps working until/)).toBeVisible();
    await secret.getByRole("button", { name: "Done" }).click();
    await expect(keyRow(page, "q7mx2kdl4ar9wb3t")).toContainText("Rotating");

    drawer = await openDetail(page, "Price list export");
    await drawer.getByRole("button", { name: "Revoke" }).click();
    const confirm = dialog(page, "Revoke Price list export?");
    await confirm.getByRole("button", { name: "Revoke key" }).click();
    await expect(keyRow(page, "Price list export")).toHaveCount(0);
  });

  test("edits a key and shows the request log with every outcome", async ({ page }) => {
    await page.goto("/settings/api-keys");
    let drawer = await openDetail(page, "ERP sync");
    await drawer.getByRole("button", { name: "Edit" }).click();
    const form = dialog(page, "Edit ERP sync");
    await form.getByRole("textbox", { name: /^Name/ }).fill("ERP sync (main)");
    await form.getByRole("button", { name: "Save changes" }).click();
    await expect(form).toBeHidden();
    drawer = await openDetail(page, "ERP sync (main)");
    const log = drawer.getByRole("table");
    await expect(log.getByRole("row")).toHaveCount(51);
    await drawer.getByRole("button", { name: "Load more" }).click();
    for (const label of ["Allowed", "Not in the public API", "Missing scope", "IP not allowed", "Rate limited"]) await expect(log.getByText(label).first()).toBeVisible();
  });

  test("an admin (integrations:manage) gets the write actions", async ({ page }) => {
    await as(page, "demo_admin");
    await page.goto("/settings/api-keys");
    await expect(page.getByRole("button", { name: "Create key" }).first()).toBeVisible();
    const drawer = await openDetail(page, "ERP sync");
    for (const name of ["Edit", "Rotate", "Revoke"]) await expect(drawer.getByRole("button", { name, exact: true })).toBeVisible();
  });

  test("a viewer (no integrations:manage) gets the no-access state", async ({ page }) => {
    await as(page, "demo_viewer");
    await page.goto("/settings/api-keys");
    await expect(screen(page).getByText("You don't have access to this")).toBeVisible();
    await expect(screen(page).getByRole("table")).toHaveCount(0);
    await expect(page.getByRole("button", { name: "Create key" })).toHaveCount(0);
  });

  test("phone: no sideways scroll, overflow menu and dialogs fit at 390 px", async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto("/settings/api-keys");
    await expect(keyRow(page, "ERP sync").first()).toBeVisible();
    await noHorizontalScroll(page);
    await keyRow(page, "Price list export").getByRole("button", { name: "Row actions" }).click();
    const menu = page.getByRole("menu");
    for (const name of ["Details", "Edit", "Rotate", "Revoke"]) await expect(menu.getByRole("menuitem", { name })).toBeVisible();
    await menu.getByRole("menuitem", { name: "Rotate" }).click();
    const rotate = dialog(page, "Rotate Price list export?");
    await expect(rotate).toBeVisible();
    await noHorizontalScroll(page);
    await rotate.getByRole("button", { name: "Cancel" }).click();
    const drawer = await openDetail(page, "ERP sync");
    await expect(drawer.getByRole("table")).toBeVisible();
    await noHorizontalScroll(page);
  });
});
