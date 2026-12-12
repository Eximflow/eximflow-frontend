import { expect as baseExpect, test, type Page } from "@playwright/test";

// The dev server compiles a route on its first visit: give screens time to arrive.
const expect = baseExpect.configure({ timeout: 15_000 });

/**
 * Sales representatives (#143, AGT-01): commission agreements on the representative's party record and the
 * representative on a sales order, in mock mode at desktop and phone. The mock database lives in the browser, so each
 * test starts from the fixtures.
 */

const SO_0042 = "so000000-0000-4000-8000-000000000001"; // Demo Noor Trading LLC (UAE): two agreements cover it
const SO_0038 = "so000000-0000-4000-8000-000000000002"; // Demo Great Lakes Industrial Supply (US): none does

function base(): string {
  return process.env.E2E_BASE_URL ?? `http://localhost:${process.env.E2E_PORT ?? 3100}`;
}

async function setCookies(page: Page, values: Record<string, string>) {
  const { hostname } = new URL(base());
  await page.context().addCookies(Object.entries(values).map(([name, value]) => ({ name, value, domain: hostname, path: "/" })));
}

async function noHorizontalScroll(page: Page) {
  const over = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
  expect(over).toBeLessThanOrEqual(1);
}

test.beforeEach(async ({ page }) => {
  await setCookies(page, { ef_demo_subject: "demo_owner" });
});

// Mock party ids are deterministic (uid("party:<key>")), as in parties.spec.
const PARTY = { representative: "1fbbca9f-5977-4a86-9240-f49def2a3394", alNoor: "e273f370-ca3f-4155-a3a4-7c862835b7ab" };

async function openParty(page: Page, id: string) {
  await page.goto(`/parties/${id}`);
  await expect(page.getByRole("tablist", { name: "Record sections" })).toBeVisible({ timeout: 30_000 });
}

const openRepresentative = (page: Page) => openParty(page, PARTY.representative);

test.describe("commission agreements on the party record", () => {
  test("a representative has a Commission tab listing its agreements; other parties don't", async ({ page }) => {
    await openRepresentative(page);
    await page.getByRole("tab", { name: /Commission/ }).click();
    const gcc = page.getByRole("listitem").filter({ hasText: "GCC cover" });
    await expect(gcc).toContainText("2.5% of FOB value");
    await expect(gcc).toContainText("When the buyer pays");
    await expect(gcc).toContainText("Active");
    await expect(page.getByRole("listitem").filter({ hasText: "Per-order retainer" })).toContainText("Suspended");
    await noHorizontalScroll(page);

    await openParty(page, PARTY.alNoor);
    await expect(page.getByRole("tab", { name: /^Terms/ })).toBeVisible();
    await expect(page.getByRole("tab", { name: /Commission/ })).toHaveCount(0);
  });

  test("adding an agreement switches the fields by basis and lists the new one", async ({ page }) => {
    await openRepresentative(page);
    await page.getByRole("tab", { name: /Commission/ }).click();
    await page.getByRole("button", { name: "Add agreement" }).click();
    const drawer = page.locator("[data-screen=AGT-01]");
    await expect(drawer).toBeVisible();
    await expect(drawer.getByLabel(/^Rate/)).toBeVisible();
    await drawer.getByLabel(/^Commission basis/).selectOption("fixed_per_order");
    await expect(drawer.getByLabel(/^Rate/)).toHaveCount(0);
    await expect(drawer.getByLabel(/^Amount/)).toBeVisible();
    await drawer.getByLabel(/^Commission basis/).selectOption("fob_value");
    await drawer.getByLabel(/^Agreement name/).fill("Spring promotion");
    await drawer.getByLabel(/^Rate/).fill("1.5");
    await noHorizontalScroll(page);
    await page.getByRole("button", { name: "Save agreement" }).click();
    await expect(drawer).toHaveCount(0);
    await expect(page.getByRole("listitem").filter({ hasText: "Spring promotion" })).toContainText("1.5% of FOB value");
  });
});

test.describe("representative on a sales order", () => {
  test("two matching agreements open a chooser; the pick is shown on the order", async ({ page }) => {
    await page.goto(`/sales/orders/${SO_0042}`);
    await expect(page.locator("[data-screen=SO-02]")).toBeVisible();
    await page.getByRole("combobox", { name: /Sales representative of/ }).click();
    await page.getByRole("option", { name: /Gulf Trade Representatives Synthetic/ }).click();
    const dialog = page.getByRole("dialog");
    await expect(dialog.getByRole("radio", { name: /GCC cover/ })).toBeVisible();
    await dialog.getByRole("radio", { name: /Dubai key account/ }).click();
    await dialog.getByRole("button", { name: "Use this agreement" }).click();
    await expect(page.getByText("Agreement: Dubai key account")).toBeVisible();
    await noHorizontalScroll(page);
  });

  test("no matching agreement says commission won't be calculated", async ({ page }) => {
    await page.goto(`/sales/orders/${SO_0038}`);
    await expect(page.locator("[data-screen=SO-02]")).toBeVisible();
    await page.getByRole("combobox", { name: /Sales representative of/ }).click();
    await page.getByRole("option", { name: /Gulf Trade Representatives Synthetic/ }).click();
    await expect(page.getByText("No active agreement matches this order; commission won't be calculated.")).toBeVisible();
    await noHorizontalScroll(page);
  });
});
