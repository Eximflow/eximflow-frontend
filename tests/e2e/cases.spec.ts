import { expect, test } from "@playwright/test";

/**
 * Cases (CASE-01 list, CASE-02 record, "Open a case" in the inbox, response targets in Settings → Lists) in mock
 * mode: open a case from a conversation, a second conversation that already has one, Mine and Overdue filters,
 * link and unlink a record, resolving needs a note, response targets. Desktop and phone.
 * Run against a dev server: E2E_BASE_URL=http://localhost:3302 pnpm exec playwright test tests/e2e/cases.spec.ts
 */

const uid = (ns: string, n: number) =>
  `${[...ns.slice(0, 4).padEnd(4, "-")].map((c) => c.charCodeAt(0).toString(16).padStart(2, "0")).join("").slice(0, 8)}-0000-4000-8000-${n.toString(16).padStart(12, "0")}`;
const THREAD_PO = uid("thr", 1); // Rhein Chemie, no case yet
const THREAD_BL = uid("thr", 3); // Busan Textile, CASE-26-0001

test.describe("cases", () => {
  test("a conversation becomes a case in one click and the thread then shows the case", async ({ page }) => {
    await page.goto(`/inbox?thread=${THREAD_PO}`);
    await expect(page.getByRole("heading", { level: 2, name: /PO 4500-2231/ })).toBeVisible();
    await page.getByRole("button", { name: "Open a case" }).click();
    const dialog = page.getByRole("dialog", { name: "Open a case" });
    await expect(dialog.getByLabel("Subject")).toHaveValue(/PO 4500-2231/);
    await dialog.getByRole("button", { name: "Open case" }).click();
    const link = page.getByRole("link", { name: /Open case CASE-26-\d{4}/ });
    await expect(link).toBeVisible();
    await expect(page.getByRole("button", { name: "Open a case" })).toHaveCount(0);
    await link.click();
    await expect(page).toHaveURL(/\/cases\//);
    await expect(page.getByRole("heading", { level: 1, name: /PO 4500-2231/ })).toBeVisible();
  });

  test("a conversation that already has a case shows it instead of a second one", async ({ page }) => {
    await page.goto(`/inbox?thread=${THREAD_BL}`);
    await expect(page.getByRole("link", { name: "Open case CASE-26-0001" })).toBeVisible();
    await expect(page.getByRole("button", { name: "Open a case" })).toHaveCount(0);
  });

  test("the list shows overdue in the block tone and filters Mine and Overdue", async ({ page }) => {
    await page.goto("/cases");
    await expect(page.getByText("Moisture above spec on cumin seed")).toBeVisible();
    await expect(page.locator('[data-overdue="true"]').first()).toHaveAttribute("data-tone", "block");
    await page.goto("/cases?qf=overdue");
    await expect(page.getByText("Moisture above spec on cumin seed")).toBeVisible();
    await expect(page.getByText("Revised ETA for ethyl acetate drums")).toHaveCount(0);
    await page.goto("/cases?qf=mine");
    await expect(page.getByText("Moisture above spec on cumin seed")).toBeVisible();
    await expect(page.getByText("BL draft consignee wrong")).toHaveCount(0);
  });

  test("link and unlink a record, then resolve with a note", async ({ page }) => {
    await page.goto("/cases?q=Revised%20ETA");
    await page.getByText("Revised ETA for ethyl acetate drums").first().click();
    await expect(page.getByRole("heading", { level: 1, name: /Revised ETA/ })).toBeVisible();
    await page.getByRole("button", { name: "Link a record" }).click();
    await page.getByRole("dialog", { name: "Link a record" }).getByRole("button", { name: /EXP-0402/ }).click();
    const chips = page.getByRole("list", { name: "Linked records" });
    await expect(chips.getByText("EXP-0402")).toBeVisible();
    await chips.getByRole("button", { name: "Unlink EXP-0402" }).click();
    await expect(chips.getByText("EXP-0402")).toHaveCount(0);

    await page.getByRole("button", { name: "Resolve with note" }).click();
    const dialog = page.getByRole("dialog", { name: /Resolve CASE-26-0004/ });
    await dialog.getByRole("button", { name: "Resolve case" }).click();
    await expect(dialog.getByText("Say what was done before resolving")).toBeVisible();
    await dialog.getByLabel(/What was done/).fill("Corrected BL draft v2 sent");
    await dialog.getByRole("button", { name: "Resolve case" }).click();
    await expect(page.getByText("Corrected BL draft v2 sent")).toBeVisible();
  });

  test("response targets are edited under Settings, Lists", async ({ page }) => {
    await page.goto("/settings/lists?list=cases");
    const urgent = page.getByRole("textbox", { name: /Response target for Urgent cases/ });
    await expect(urgent).toHaveValue("4");
    await urgent.fill("2");
    await urgent.press("Tab");
    await page.getByRole("button", { name: "Save targets" }).click();
    await expect(page.getByText("Response targets saved")).toBeVisible();
  });
});
