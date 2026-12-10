import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page } from "@playwright/test";

/**
 * SET-20 webhooks (#167), mock mode: list and states, add with the one-time signing secret (copied, then gone),
 * edit, send a test event, rotate, enable the auto-disabled one, archive, deliveries with payload and redeliver,
 * the viewer's no-access state, and the 390 px phone layout.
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

const ERP_URL = "https://hooks.example.com/eximflow";
const FIN_URL = "https://erp.example.com/webhooks/eximflow";
const screen = (page: Page) => page.locator('[data-screen="SET-20"]');
const dialog = (page: Page, name: string | RegExp) => page.getByRole("dialog", { name });
/** The subscription's row (desktop) or card (phones), found by a text it shows. */
function hookRow(page: Page, text: string) {
  return cardTables(page) ? screen(page).getByRole("listitem").filter({ hasText: text }) : screen(page).getByRole("row").filter({ hasText: text });
}

async function openDetail(page: Page, url: string, title: string) {
  await hookRow(page, url).first().getByText(url, { exact: true }).click();
  const drawer = dialog(page, title);
  await expect(drawer).toBeVisible();
  return drawer;
}

test.describe.configure({ timeout: 60_000 });

test.beforeEach(async ({ page, context }) => {
  await as(page, "demo_owner");
  await context.grantPermissions(["clipboard-read", "clipboard-write"]).catch(() => undefined);
});

test.describe("Webhooks (SET-20)", () => {
  test("lists subscriptions with their states and shows archived ones on request", async ({ page }) => {
    await page.goto("/settings/webhooks");
    await expect(page.getByRole("heading", { level: 1, name: "Webhooks" })).toBeVisible();
    await expect(hookRow(page, ERP_URL)).toContainText("Active");
    await expect(hookRow(page, ERP_URL)).toContainText("Operations");
    await expect(hookRow(page, FIN_URL)).toContainText("Disabled — failing");
    await expect(hookRow(page, "https://old.example.com/hook")).toHaveCount(0);
    await screen(page).getByRole("switch", { name: "Show archived" }).click();
    await expect(hookRow(page, "https://old.example.com/hook")).toContainText("Archived");
    const r = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa", "wcag21aa"]).analyze();
    expect(r.violations.filter((v) => v.impact === "serious" || v.impact === "critical").map((v) => v.id)).toEqual([]);
  });

  test("adds a webhook, shows the signing secret once, then it is gone", async ({ page }) => {
    await page.goto("/settings/webhooks");
    await page.getByRole("button", { name: "Add webhook" }).first().click();
    const form = dialog(page, "Add webhook");
    await form.getByRole("textbox", { name: /Endpoint URL/ }).fill("https://hooks.example.com/new");
    await expect(form.getByRole("checkbox", { name: /An invoice was finalised/ })).toBeDisabled();
    await form.getByRole("checkbox", { name: /A shipment was created/ }).click();
    await form.getByText("Sample payload").first().click();
    await expect(form.getByLabel("Sample payload for shipment.created")).toContainText('"ref"');
    await form.getByRole("button", { name: "Add webhook" }).click();

    const secret = dialog(page, "Copy your signing secret");
    await expect(secret.getByText("Copy now, it won't be shown again.")).toBeVisible();
    const value = (await secret.locator("[data-secret]").textContent()) ?? "";
    expect(value).toMatch(/^whsec_/);
    await secret.getByRole("button", { name: "Copy" }).click();
    await expect(page.getByText("Secret copied").first()).toBeVisible();
    await secret.getByRole("button", { name: "Done" }).click();
    await expect(secret).toBeHidden();

    await expect(hookRow(page, "https://hooks.example.com/new")).toBeVisible();
    expect(await page.content()).not.toContain(value);
    expect(page.url()).not.toContain(value);
    const stored = await page.evaluate(() => JSON.stringify({ ...window.localStorage }) + JSON.stringify({ ...window.sessionStorage }));
    expect(stored).not.toContain(value);
  });

  test("edits, sends a test event, rotates the secret, enables the failing one and archives", async ({ page }) => {
    await page.goto("/settings/webhooks");
    let drawer = await openDetail(page, ERP_URL, "ERP shipment sync");
    await drawer.getByRole("button", { name: "Send test event" }).click();
    await expect(page.getByText("Test event queued").first()).toBeVisible();
    await drawer.getByRole("button", { name: "Edit" }).click();
    const form = dialog(page, "Edit webhook");
    await form.getByRole("textbox", { name: /Description/ }).fill("ERP feed");
    await form.getByRole("button", { name: "Save changes" }).click();
    await expect(form).toBeHidden();

    drawer = await openDetail(page, ERP_URL, "ERP feed");
    await drawer.getByRole("button", { name: "Rotate secret" }).click();
    const rotate = dialog(page, "Rotate the signing secret?");
    await rotate.getByRole("textbox", { name: /Overlap in hours/ }).fill("6");
    await rotate.getByRole("button", { name: "Rotate secret" }).click();
    const secret = dialog(page, "Copy the new signing secret");
    await expect(secret.getByText(/Old secret valid until/)).toBeVisible();
    await secret.getByRole("button", { name: "Done" }).click();
    await expect(secret).toBeHidden();

    drawer = await openDetail(page, FIN_URL, "Accounts receivable");
    await expect(drawer.getByText(/Disabled — failing since/)).toBeVisible();
    await drawer.getByRole("button", { name: "Enable" }).click();
    await expect(page.getByText("Webhook enabled").first()).toBeVisible();
    await drawer.getByRole("button", { name: "Archive" }).click();
    await dialog(page, "Archive this webhook?").getByRole("button", { name: "Archive webhook" }).click();
    await expect(hookRow(page, FIN_URL)).toHaveCount(0);
  });

  test("shows deliveries, a delivery's payload and attempts, and redelivers", async ({ page }) => {
    await page.goto("/settings/webhooks");
    const drawer = await openDetail(page, ERP_URL, "ERP shipment sync");
    const log = drawer.getByRole("table", { name: "Deliveries" });
    await expect(log.getByRole("row")).toHaveCount(51);
    await drawer.getByRole("button", { name: "Load more" }).click();
    await expect(log.getByRole("row")).toHaveCount(61);
    await drawer.getByRole("combobox", { name: /Status/ }).click();
    await page.getByRole("option", { name: "Failed" }).click();
    await expect(log.getByRole("row")).toHaveCount(2);
    await log.getByRole("button", { name: "Open delivery shipment.track_changed" }).click();
    await expect(drawer.locator("[data-payload]")).toContainText('"type": "shipment.track_changed"');
    await expect(drawer.getByRole("table", { name: "Attempts" }).getByRole("row")).toHaveCount(4);
    await drawer.getByRole("button", { name: "Redeliver" }).click();
    await expect(page.getByText("Redelivery queued").first()).toBeVisible();
  });

  test("a viewer (no integrations:manage) gets the no-access state", async ({ page }) => {
    await as(page, "demo_viewer");
    await page.goto("/settings/webhooks");
    await expect(screen(page).getByText("You don't have access to this")).toBeVisible();
    await expect(screen(page).getByRole("table")).toHaveCount(0);
    await expect(page.getByRole("button", { name: "Add webhook" })).toHaveCount(0);
  });

  test("phone: no sideways scroll, overflow menu and drawer fit at 390 px", async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto("/settings/webhooks");
    await expect(hookRow(page, ERP_URL).first()).toBeVisible();
    await noHorizontalScroll(page);
    await hookRow(page, ERP_URL).getByRole("button", { name: "Row actions" }).click();
    const menu = page.getByRole("menu");
    for (const name of ["Details", "Edit", "Disable", "Send test event", "Rotate secret", "Archive"]) await expect(menu.getByRole("menuitem", { name })).toBeVisible();
    await menu.getByRole("menuitem", { name: "Rotate secret" }).click();
    const rotate = dialog(page, "Rotate the signing secret?");
    await expect(rotate).toBeVisible();
    await noHorizontalScroll(page);
    await rotate.getByRole("button", { name: "Cancel" }).click();
    const drawer = await openDetail(page, ERP_URL, "ERP shipment sync");
    await expect(drawer.getByRole("table", { name: "Deliveries" })).toBeVisible();
    await noHorizontalScroll(page);
  });
});
