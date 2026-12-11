import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page } from "@playwright/test";

/**
 * F0 shared patterns (W-01…W-14, grid editor, document surfaces, import) on the dev catalogue at /ui/patterns,
 * in mock mode. Desktop covers the acceptance flows with the keyboard; phone checks cards, sheets and overflow.
 */

const isPhone = (page: Page) => (page.viewportSize()?.width ?? 1440) < 768;
/** DataTable shows cards, not rows, below the 900 px shell breakpoint (phones and iPad portrait). */
const cardTables = (page: Page) => (page.viewportSize()?.width ?? 1440) < 900;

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

test.describe("list page (W-01)", () => {
  test("filters, search, views and saved state live in the URL", async ({ page }) => {
    await page.goto("/ui/patterns/list");
    await expect(page.getByRole("heading", { name: "Sales orders" })).toBeVisible();
    await page.getByRole("button", { name: "Ready to ship", exact: true }).click();
    await expect(page).toHaveURL(/qf=ready/);
    await page.getByRole("searchbox", { name: "Search orders" }).fill("Rhein");
    await expect(page).toHaveURL(/q=Rhein/);
    await page.reload();
    await expect(page.getByRole("searchbox", { name: "Search orders" })).toHaveValue("Rhein");
    await expect(page.getByRole("button", { name: "Ready to ship", exact: true })).toHaveAttribute("aria-pressed", "true");
    await page.getByRole("button", { name: "Clear all" }).click();
    await expect(page).not.toHaveURL(/qf=/);
    await page.getByRole("tab", { name: "Board" }).click();
    await expect(page).toHaveURL(/v=board/);
    await expect(page.getByRole("group", { name: /^Draft, \d+/ })).toBeVisible();
    await page.goBack();
    await expect(page).not.toHaveURL(/v=board/);
  });

  test("typed filter builder adds a chip that can be edited and removed", async ({ page }) => {
    await page.goto("/ui/patterns/list");
    await page.getByRole("button", { name: "Filter", exact: true }).click();
    // Scoped to the popover: the table's "Status" header buttons stay in the tree until Radix hides the page behind it.
    await page.getByRole("dialog", { name: "Filter" }).getByRole("button", { name: /^Status/ }).click();
    await page.getByRole("checkbox", { name: "Paid" }).check();
    await page.getByRole("button", { name: "Apply filter" }).click();
    await expect(page).toHaveURL(/f=status%3Ain%3Apaid|f=status:in:paid/);
    await expect(page.getByRole("button", { name: /Status is any of Paid/ })).toBeVisible();
    await page.getByRole("button", { name: "Remove filter on Status" }).click();
    await expect(page).not.toHaveURL(/f=status/);
  });

  test("selects rows into the bulk bar and exports as a job", async ({ page }) => {
    test.skip(cardTables(page), "desktop table");
    await page.goto("/ui/patterns/list");
    const rows = page.getByRole("table", { name: "Sales orders" }).getByRole("row");
    await rows.nth(1).getByRole("checkbox").check();
    await rows.nth(3).getByRole("checkbox").click({ modifiers: ["Shift"] });
    await expect(page.getByText("3 selected")).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(page.getByText("3 selected")).toBeHidden();
    await page.getByRole("button", { name: "More actions" }).click();
    await page.getByRole("menuitem", { name: "Export…" }).click();
    await page.getByRole("button", { name: "Export XLSX" }).click();
    await expect(page.getByText(/Preparing your orders export/)).toBeVisible();
    await expect(page.getByText(/Export ready/)).toBeVisible({ timeout: 10_000 });
  });

  test("keyboard: / searches, J/K move, Enter opens the record", async ({ page }) => {
    test.skip(cardTables(page), "keyboard rows on desktop");
    await page.goto("/ui/patterns/list");
    await expect(page.getByRole("table", { name: "Sales orders" }).getByRole("row").nth(1)).toBeVisible();
    await page.keyboard.press("/");
    await expect(page.getByRole("searchbox", { name: "Search orders" })).toBeFocused();
    await page.getByRole("table", { name: "Sales orders" }).getByRole("row").nth(1).focus();
    await page.keyboard.press("j");
    await page.keyboard.press("Enter");
    await expect(page).toHaveURL(/\/ui\/patterns\/record\?id=/);
    await expect(page.getByRole("tablist", { name: "Record sections" })).toBeVisible();
  });

  test("phone shows cards without horizontal scroll", async ({ page }) => {
    test.skip(!isPhone(page), "phone layout");
    await page.goto("/ui/patterns/list");
    await expect(page.getByRole("list", { name: "Sales orders" })).toBeVisible();
    await noHorizontalScroll(page);
  });

  test("empty, error and no-access states", async ({ page }) => {
    await page.goto("/ui/patterns/list?state=empty");
    await expect(page.getByText("No sales orders yet")).toBeVisible();
    await page.goto("/ui/patterns/list?state=forbidden");
    await expect(page.getByText("You don't have access to this")).toBeVisible();
  });

  test("is accessible", async ({ page }) => {
    await page.goto("/ui/patterns/list");
    await expect(page.getByRole("heading", { name: "Sales orders" })).toBeVisible();
    await axe(page);
  });
});

test.describe("record page (W-02, W-04, W-05, W-06)", () => {
  test("tabs in the URL, inline edit, and the conflict dialog", async ({ page }) => {
    await page.goto("/ui/patterns/record?id=ord_demo_0002");
    await expect(page.getByRole("tablist", { name: "Record sections" })).toBeVisible();
    await page.getByRole("tab", { name: /Files/ }).click();
    await expect(page).toHaveURL(/tab=files/);
    await expect(page.getByText("Buyer purchase order")).toBeVisible();
    await page.getByRole("tab", { name: "Overview" }).click();
    // A colleague saves in another tab, then this person edits: field-by-field choice.
    await page.getByRole("button", { name: "More actions" }).click();
    await page.getByRole("menuitem", { name: "Simulate a colleague's edit" }).click();
    await page.getByRole("button", { name: "Edit Incoterm" }).click();
    await page.getByRole("combobox", { name: "Incoterm" }).selectOption("DAP");
    await page.getByRole("button", { name: "Save", exact: true }).click();
    await expect(page.getByRole("dialog", { name: /Someone else changed this order/ })).toBeVisible();
    await page.getByRole("button", { name: "Save with my choices" }).click();
    await expect(page.getByText("Saved with your choices")).toBeVisible();
    await page.getByRole("tab", { name: "History" }).click();
    await expect(page.getByText(/changed 1 field/).first()).toBeVisible();
  });

  test("archive with a reason, then restore", async ({ page }) => {
    await page.goto("/ui/patterns/record?id=ord_demo_0005");
    await page.getByRole("button", { name: "More actions" }).click();
    await page.getByRole("menuitem", { name: "Archive…" }).click();
    const dialog = page.getByRole("dialog");
    await dialog.getByRole("button", { name: "Created twice" }).click();
    await dialog.getByRole("button", { name: /^Archive SO-/ }).click();
    const outcome = page.getByText(/This order is archived|is still in use/);
    await expect(outcome).toBeVisible();
    if (await page.getByText(/is still in use/).isVisible()) {
      // Shipped orders have open work: the dialog lists it with links.
      await expect(page.getByRole("link", { name: /^EXP-/ })).toBeVisible();
      return;
    }
    await page.getByRole("button", { name: "Restore" }).click();
    await expect(page.getByText("This order is archived")).toBeHidden();
  });

  test("viewer role: actions hidden, costs hidden", async ({ page }) => {
    await page.goto("/ui/patterns/record?id=ord_demo_0002&role=viewer");
    await expect(page.getByText(/You're viewing as a Viewer/)).toBeVisible();
    await expect(page.getByText("Hidden for your role").first()).toBeVisible();
    await expect(page.getByRole("button", { name: "Edit terms" })).toHaveCount(0);
  });

  test("phone keeps the next step at the bottom without horizontal scroll", async ({ page }) => {
    test.skip(!isPhone(page), "phone layout");
    await page.goto("/ui/patterns/record?id=ord_demo_0002");
    await expect(page.getByRole("button", { name: "History", exact: true })).toBeVisible();
    await noHorizontalScroll(page);
  });

  test("is accessible", async ({ page }) => {
    await page.goto("/ui/patterns/record?id=ord_demo_0002");
    await expect(page.getByRole("tablist", { name: "Record sections" })).toBeVisible();
    await axe(page);
  });
});

test.describe("grid editor (§5.6)", () => {
  test("keyboard entry, paste from Excel with mapping, exact totals", async ({ page }) => {
    test.skip(isPhone(page), "the spreadsheet grid is for keyboards; phones get cards");
    await page.goto("/ui/patterns/grid");
    const grid = page.getByRole("grid", { name: "Order lines" });
    await grid.focus();
    await page.keyboard.press("ArrowRight");
    await page.keyboard.press("ArrowRight");
    await page.keyboard.press("ArrowRight");
    await page.keyboard.type("20.5");
    await page.keyboard.press("Enter");
    await expect(page.getByText("29,725.00")).toBeVisible();
    // Paste a block with a header row → mapping dialog.
    await page.keyboard.press("Control+ArrowDown");
    await grid.evaluate((el) => {
      const data = new DataTransfer();
      data.setData("text/plain", "SKU\tDescription\tQty\tUOM\tPrice\nSLS-92\tSodium lauryl sulphate\t12.5\tMT\t1,310.00\nXYZ-1\tUnknown item\t3\tKG\t9,5\n");
      el.dispatchEvent(new ClipboardEvent("paste", { clipboardData: data, bubbles: true, cancelable: true }));
    });
    await expect(page.getByRole("dialog", { name: /Paste 2 rows/ })).toBeVisible();
    await page.getByRole("button", { name: /Paste 2 rows into/ }).click();
    await expect(page.getByText("Sodium lauryl sulphate", { exact: true })).toBeVisible();
    await expect(page.getByRole("button", { name: /attention/ })).toBeVisible();
    await page.keyboard.press("Meta+z");
  });
});

test.describe("create flows (W-03)", () => {
  test("drawer validates and creates; page form autosaves a draft", async ({ page }) => {
    await page.goto("/ui/patterns/create");
    await page.getByRole("button", { name: "New contact" }).click();
    const drawer = page.getByRole("dialog");
    await drawer.getByRole("button", { name: "Create contact" }).click();
    await expect(drawer.getByText("Enter Name")).toBeVisible();
    await drawer.getByLabel("Name").fill("Lena Vogel");
    await drawer.getByRole("button", { name: "Create and add another" }).click();
    await expect(page.getByText("Created contact Lena Vogel")).toBeVisible();
    await expect(drawer.getByLabel("Name")).toHaveValue("");
    await page.keyboard.press("Escape");
    await expect(drawer).toBeHidden();
    await page.getByLabel("Notes for the buyer").fill("Prices hold for 30 days");
    await expect(page.getByText(/Draft saved/)).toBeVisible();
    await page.reload();
    await page.getByRole("button", { name: "Restore draft" }).click();
    await expect(page.getByLabel("Notes for the buyer")).toHaveValue("Prices hold for 30 days");
  });
});

test.describe("import wizard (IMX-02)", () => {
  test("sample file → match → fix → create", async ({ page }) => {
    await page.goto("/ui/patterns/import");
    await page.getByRole("button", { name: "I have my file" }).click();
    await page.getByRole("button", { name: "Try a sample file" }).click();
    await expect(page.getByRole("heading", { name: "Match the columns" })).toBeVisible();
    await expect(page.getByText(/Suggested by AI/).first()).toBeVisible();
    await page.getByRole("button", { name: /Check 8 rows/ }).click();
    await expect(page.getByRole("heading", { name: "Fix the rows with problems" })).toBeVisible();
    await page.getByRole("button", { name: /Skip the rest|Continue/ }).click();
    await page.getByRole("button", { name: /Create \d+ parties/ }).click();
    await expect(page.getByRole("heading", { name: /Created \d+ parties/ })).toBeVisible();
  });
});

test.describe("document surfaces (§5.7)", () => {
  test("finalize, revise with a reason, versions; review a received field", async ({ page }) => {
    await page.goto("/ui/patterns/documents");
    if (isPhone(page)) await page.getByRole("radio", { name: "Preview" }).click();
    await expect(page.getByText("Preview up to date")).toBeVisible();
    await page.getByRole("button", { name: "Finalize PI-26-0142" }).click();
    await page.getByRole("dialog").getByRole("button", { name: "Finalize PI-26-0142" }).click();
    await expect(page.getByText(/is final/)).toBeVisible();
    await page.getByRole("button", { name: "Revise…" }).click();
    await page.getByLabel("Reason for the revision").fill("Buyer asked for 45 days");
    await page.getByRole("button", { name: "Create v2" }).click();
    await page.getByRole("tab", { name: "Versions" }).click();
    await expect(page.getByText("Why: Buyer asked for 45 days")).toBeVisible();
    await page.getByRole("tab", { name: "Received" }).click();
    await expect(page.getByText(/fields to review/)).toBeVisible();
    await page.getByRole("button", { name: "Confirm" }).first().click();
    await expect(page.getByText(/Confirmed /).first()).toBeVisible();
  });
});

test.describe("panels, PackForm and states", () => {
  test("comments with a mention, tasks, files", async ({ page }) => {
    await page.goto("/ui/patterns/panels");
    await page.getByRole("textbox", { name: "Write a comment" }).fill("Over to @Arj");
    await page.getByRole("listbox", { name: "People to mention" }).getByRole("option", { name: /Arjun Mehta/ }).click();
    await expect(page.getByRole("textbox", { name: "Write a comment" })).toHaveValue("Over to @Arjun Mehta ");
    await page.keyboard.type("for the LC");
    await expect(page.getByRole("textbox", { name: "Write a comment" })).toHaveValue("Over to @Arjun Mehta for the LC");
    await page.keyboard.press("Control+Enter");
    await expect(page.getByText(/for the LC/)).toBeVisible();
    await page.getByRole("textbox", { name: "Add a task" }).fill("Book survey");
    await page.getByRole("button", { name: "Add", exact: true }).click();
    await expect(page.getByText("Book survey")).toBeVisible();
    await expect(page.getByText("Buyer purchase order")).toBeVisible();
  });

  test("PackForm follows the country", async ({ page }) => {
    await page.goto("/ui/patterns/forms");
    await expect(page.getByLabel(/Importer-exporter code/)).toBeVisible();
    await page.getByLabel("Country").selectOption("US");
    await expect(page.getByLabel(/Employer identification number/)).toBeVisible();
  });

  test("system states render", async ({ page }) => {
    await page.goto("/ui/patterns/states");
    await expect(page.getByText("Nothing matches these filters")).toBeVisible();
    await page.getByRole("button", { name: "Rate-limit page" }).click();
    await expect(page.getByRole("heading", { name: "Slow down for a moment" })).toBeVisible();
  });
});
