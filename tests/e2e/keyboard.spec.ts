import { expect as baseExpect, test, type Page } from "@playwright/test";

/**
 * Keyboard paths for the main daily flows (WCAG 2.1.1 / 2.4.3 / 2.4.7): approvals queue, quotation builder,
 * document review, create flows, record tabs. One test per flow; every step is a key press. Desktop only
 * (phones have no hardware keyboard flow). Mock mode: every full navigation starts the demo afresh.
 */
const expect = baseExpect.configure({ timeout: 30_000 });
test.describe.configure({ timeout: 180_000 });
test.beforeEach(({ page }) => test.skip((page.viewportSize()?.width ?? 1440) < 900, "keyboard flows are desktop"));

const QT_0125 = "q0000000-0000-4000-8000-000000000005";
const COO_0415 = "8f221d8d-8b96-49b4-a5b4-9887d7bd143e";

const rowsOf = (page: Page) => page.getByTestId("approval-queue").locator("[data-approval-row]");

test("approvals: Tab into the queue, ↑/↓ move between items, Enter opens, R rejects, A approves, typing is ignored", async ({ page }) => {
  await page.goto("/approvals");
  const rows = rowsOf(page);
  await expect(rows.first()).toBeVisible({ timeout: 60_000 });
  const first = await rows.nth(0).getAttribute("data-approval-row");
  const second = await rows.nth(1).getAttribute("data-approval-row");
  await rows.first().focus();
  await page.keyboard.press("ArrowDown");
  await expect(rows.nth(1)).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(rows.nth(1)).toHaveAttribute("aria-current", "true");
  await page.keyboard.press("ArrowUp");
  await expect(rows.nth(0)).toBeFocused();
  // A key typed into the search field never decides anything or moves the selection.
  const search = page.getByRole("searchbox").first();
  await expect(search).toBeVisible();
  const total = await rows.count();
  await search.focus();
  await page.keyboard.type("jkaer");
  await expect(search).toHaveValue(/jkaer/);
  await expect(page.getByRole("dialog")).toHaveCount(0);
  // The search field only filters: the queue is unchanged until the text is cleared.
  await search.fill("");
  await expect(rows).toHaveCount(total);
  // Tab from the search field reaches the queue (one tab stop) without the mouse.
  await search.focus();
  for (let i = 0; i < 20 && !(await page.evaluate(() => document.activeElement?.hasAttribute("data-approval-row"))); i++) await page.keyboard.press("Tab");
  await expect(page.locator("[data-approval-row]:focus")).toHaveCount(1);
  // R opens the reject dialog on the reason field, Esc closes it.
  await page.keyboard.press("r");
  await expect(page.locator("#reject-reason")).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(page.locator("#reject-reason")).toHaveCount(0);
  await rows.nth(1).focus();
  await page.keyboard.press("Enter");
  await page.keyboard.press("a");
  await expect(page.locator(`[data-approval-row="${second}"]`)).toHaveCount(0);
  await expect(page.locator(`[data-approval-row="${first}"]`)).toHaveCount(1);
  // Focus lands on a row again (not the page body), so the arrow keys keep working.
  await expect(page.locator("[data-approval-row]:focus")).toHaveCount(1);
  await page.keyboard.press("ArrowDown");
  await expect(page.locator("[data-approval-row]:focus")).toHaveCount(1);
});

test("quotation builder: pick a product, move across cells, save with Ctrl/⌘+S", async ({ page }) => {
  await page.goto(`/sales/quotations/${QT_0125}`);
  const grid = page.getByRole("grid", { name: "Lines" });
  await expect(grid).toBeVisible({ timeout: 60_000 });
  await grid.focus();
  await expect(grid).toBeFocused();
  // Product cell: Alt+↓ opens the combobox, ↓ moves, Enter picks.
  await page.keyboard.press("Alt+ArrowDown");
  const combo = page.getByRole("combobox", { name: "Product" });
  await expect(combo).toBeFocused();
  await expect(page.getByRole("option").first()).toBeVisible();
  await page.keyboard.press("ArrowDown");
  await page.keyboard.press("Enter");
  await expect(grid).toBeFocused();
  // Tab / Shift+Tab and arrows move across cells; typing edits the quantity.
  await page.keyboard.press("Tab");
  await page.keyboard.press("Tab");
  await page.keyboard.press("Shift+Tab");
  await page.keyboard.type("12");
  await expect(grid.getByRole("textbox", { name: /Quantity/ })).toHaveValue("12");
  await page.keyboard.press("Enter");
  // Autosave waits 1.2 s after the last change, so Ctrl/⌘+S must save well before it: dirty first, saved within 800 ms.
  await expect(page.getByText("Unsaved changes")).toBeVisible({ timeout: 1_000 });
  await page.keyboard.press("ControlOrMeta+s");
  await expect(page.getByText("All changes saved")).toBeVisible({ timeout: 800 });
});

test("document review: J/K move, keys are ignored while typing, Esc returns focus to the finding", async ({ page }) => {
  await page.goto(`/documents/${COO_0415}/review`);
  const fields = page.getByRole("group", { name: "Key fields" });
  await expect(fields).toBeVisible({ timeout: 60_000 });
  const active = fields.locator("[aria-current]");
  const before = await active.getAttribute("data-field");
  await page.keyboard.press("j");
  await expect(active).not.toHaveAttribute("data-field", before ?? "");
  await page.keyboard.press("e");
  const input = page.getByRole("textbox", { name: /^Value of/ });
  await expect(input).toBeFocused();
  const current = await active.getAttribute("data-field");
  await page.keyboard.type("jk");
  await expect(active).toHaveAttribute("data-field", current ?? "");
  await page.keyboard.press("Escape");
  await expect(input).toHaveCount(0);
  await expect(active.locator("button").first()).toBeFocused();
});

test("create flow: Enter opens the New drawer on its first field, Tab stays inside, Esc closes and focus returns", async ({ page }) => {
  await page.goto("/ui/patterns/create");
  const trigger = page.getByRole("button", { name: "New contact" });
  await expect(trigger).toBeVisible({ timeout: 60_000 });
  await trigger.focus();
  await page.keyboard.press("Enter");
  const drawer = page.getByRole("dialog");
  await expect(drawer.getByLabel("Name")).toBeFocused();
  // Focus stays inside the drawer however far Tab goes.
  for (let i = 0; i < 12; i++) {
    await page.keyboard.press("Tab");
    await expect(drawer.locator(":focus")).toHaveCount(1);
  }
  await page.keyboard.press("Escape");
  await expect(drawer).toHaveCount(0);
  await expect(trigger).toBeFocused();
});

test("record tabs: ←/→ move and select, Home/End jump", async ({ page }) => {
  await page.goto("/ui/patterns/record?id=ord_demo_0002");
  const tabs = page.getByRole("tab");
  await expect(tabs.first()).toBeVisible({ timeout: 60_000 });
  const n = await tabs.count();
  expect(n).toBeGreaterThan(2);
  await tabs.first().focus();
  await page.keyboard.press("ArrowRight");
  await expect(tabs.nth(1)).toBeFocused();
  await expect(tabs.nth(1)).toHaveAttribute("aria-selected", "true");
  await page.keyboard.press("End");
  await expect(tabs.nth(n - 1)).toBeFocused();
  await expect(tabs.nth(n - 1)).toHaveAttribute("aria-selected", "true");
  await page.keyboard.press("Home");
  await expect(tabs.first()).toBeFocused();
  await expect(tabs.first()).toHaveAttribute("aria-selected", "true");
});
