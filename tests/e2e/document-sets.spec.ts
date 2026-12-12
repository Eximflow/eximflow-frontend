import { expect, test, type Page } from "@playwright/test";

/**
 * DOC-10 document sets and DOC-11 courier dispatches on the real contract (mock mode: every full navigation starts
 * the demo afresh). Run through the cloud gate, never on a laptop.
 */

const SET_0409 = "5eb46ce9-7f71-4e14-8077-f7d370a06326";
const SHIP_0409 = "a0f9a879-d440-4380-abb9-5c2bfa895b52";

test.setTimeout(180_000);

const base = () => test.info().project.use.baseURL ?? "http://localhost:3100";

async function cookies(page: Page, values: Record<string, string>) {
  const { hostname } = new URL(base());
  await page.context().addCookies(Object.entries(values).map(([name, value]) => ({ name, value, domain: hostname, path: "/" })));
}

async function noHorizontalScroll(page: Page) {
  const over = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
  expect(over).toBeLessThanOrEqual(1);
}

test.beforeEach(async ({ page }) => {
  await cookies(page, { ef_demo_subject: "demo_owner" });
});

test.describe("DOC-10 document set", () => {
  test("a bank set with a draft invoice can't merge; Alt+Down reorders from the keyboard; no sideways scroll", async ({ page }) => {
    await page.goto(`/document-sets/${SET_0409}`, { timeout: 120_000 });
    await expect(page.getByRole("heading", { level: 1, name: "LC presentation — Demo Nordbank" })).toBeVisible({ timeout: 60_000 });
    await expect(page.getByRole("button", { name: "Merge into one PDF" })).toBeDisabled();
    await expect(page.getByRole("button", { name: /^Send set to/ })).toBeDisabled();
    const order = page.getByRole("list", { name: "Order in the merged PDF" });
    await expect(order).toContainText("Commercial invoice");
    const first = order.locator("[data-set-item]").first();
    const label = (await first.getAttribute("aria-label")) ?? "";
    await first.focus();
    await page.keyboard.press("Alt+ArrowDown");
    await expect(order.locator("[data-set-item]").nth(1)).toHaveAttribute("aria-label", label.replace("position 1", "position 2"));
    await expect(page.getByText("Unsaved changes")).toBeVisible();
    await noHorizontalScroll(page);
  });

  test("create, merge, change an item (merge again, Send disabled), merge, then send and see the backend's state", async ({ page }) => {
    await page.goto("/document-sets/new?shipment=EXP-0421", { timeout: 120_000 });
    await expect(page.getByRole("button", { name: "Create set" }).first()).toBeVisible({ timeout: 60_000 });
    const picker = page.getByRole("region", { name: "Shipment documents" });
    const boxes = picker.getByRole("checkbox");
    await expect(boxes.first()).toBeVisible({ timeout: 30_000 });
    for (let i = 0; i < 3; i += 1) await boxes.nth(i).check();
    await page.getByRole("button", { name: "Create set" }).first().click();
    await expect(page).toHaveURL(/\/document-sets\/[0-9a-f-]{36}/, { timeout: 30_000 });

    await page.getByRole("button", { name: "Merge into one PDF" }).click();
    await expect(page.getByText("Merged into one PDF").first()).toBeVisible({ timeout: 30_000 });
    await expect(page.getByRole("button", { name: /^Send set to/ })).toBeEnabled();

    await page.getByRole("button", { name: /^Remove / }).first().click();
    await expect(page.getByText("Changed since the last merge - merge again")).toBeVisible();
    await expect(page.getByRole("button", { name: /^Send set to/ })).toBeDisabled();
    await page.getByRole("button", { name: "Save set" }).first().click();
    await page.getByRole("button", { name: "Merge into one PDF" }).click();
    await expect(page.getByText("Changed since the last merge - merge again")).toHaveCount(0, { timeout: 30_000 });

    await page.getByRole("button", { name: /^Send set to/ }).click();
    const dialog = page.getByRole("dialog", { name: /^Send / });
    await expect(dialog).toBeVisible();
    await dialog.getByRole("combobox", { name: "Recipient" }).click();
    await dialog.getByRole("option").first().click();
    await expect(dialog.getByRole("checkbox").first()).toBeVisible({ timeout: 15_000 });
    await dialog.getByRole("button", { name: /^Send set to/ }).click();
    const result = page.getByRole("dialog", { name: "Send result" });
    await expect(result).toBeVisible({ timeout: 30_000 });
    await expect(result.getByText(/Nothing has left yet|Queued for|Sent to/)).toBeVisible();
    await expect(result.getByRole("link", { name: "Open Approvals" })).toBeVisible();
  });
});

test.describe("DOC-11 courier dispatch", () => {
  test("a mistyped waybill is refused; a dispatch needs at least one document", async ({ page }) => {
    await page.goto(`/documents?f=shipment:in:${SHIP_0409}&dispatch=new&shipment=${SHIP_0409}`, { timeout: 120_000 });
    const dialog = page.getByRole("dialog", { name: "Courier dispatch" });
    await expect(dialog).toBeVisible({ timeout: 60_000 });
    await dialog.getByLabel("Waybill number").fill("1234567890");
    await dialog.getByLabel("Waybill number").blur();
    await expect(dialog.getByText("The check digit is wrong. Check it against the waybill.")).toBeVisible();
    await dialog.getByLabel("Waybill number").fill("1234567891");
    await expect(dialog.getByText("The check digit is right.")).toBeVisible();
    await dialog.getByRole("combobox", { name: "Recipient" }).fill("Demo Nordbank");
    await page.getByRole("option", { name: /Demo Nordbank/ }).first().click();
    await dialog.getByRole("button", { name: "Record dispatch" }).click();
    await expect(dialog.getByText("Add at least one document or line to the dispatch.")).toBeVisible();
  });
});
