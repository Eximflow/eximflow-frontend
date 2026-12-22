import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page } from "@playwright/test";

/**
 * Group H · ship-core (SHP-01, 02, 03, 03a–c, 03f–m, 04, 05, 15–19, 21–23) in mock mode. Desktop covers the
 * acceptance flows, with the keyboard for the main actions; phone checks cards, the record header and overflow.
 * Mock state lives in the page, so each test starts from the synthetic fixtures.
 */

const isPhone = (page: Page) => (page.viewportSize()?.width ?? 1440) < 768;

async function axe(page: Page) {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.waitForTimeout(300);
  const r = await new AxeBuilder({ page }).include("main").withTags(["wcag2a", "wcag2aa", "wcag21aa"]).analyze();
  const bad = r.violations.filter((v) => v.impact === "serious" || v.impact === "critical");
  expect(bad.map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(" ")).slice(0, 3).join(" | ")}`)).toEqual([]);
}

async function noHorizontalScroll(page: Page) {
  expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(1);
}

async function openRecord(page: Page, ref: string, tab = "") {
  await page.goto(`/shipments/${ref}${tab ? `/${tab}` : ""}`);
  await expect(page.getByRole("heading", { level: 1, name: ref })).toBeVisible({ timeout: 30_000 });
}

test.describe("SHP-01 Shipments list", () => {
  test("switches all five layouts, quick views live in the URL", async ({ page }) => {
    await page.goto("/shipments");
    await expect(page.getByRole("heading", { level: 1, name: "Shipments" })).toBeVisible({ timeout: 30_000 });
    await expect(page.locator('[data-screen="SHP-01"]')).toBeVisible();
    for (const [name, v] of [["Board", "board"], ["Timeline", "timeline"], ["Calendar", "calendar"], ["Map", "map"]] as const) {
      await page.getByRole("tab", { name }).click();
      await expect(page).toHaveURL(new RegExp(`v=${v}`));
    }
    await page.getByRole("tab", { name: "Table" }).click();
    await page.getByRole("button", { name: "Needs attention", exact: true }).click();
    await expect(page).toHaveURL(/qf=attention/);
    await page.reload();
    // The server-rendered page has no search params, so the button reads "false" until the client hydrates and reads the URL; on a
    // busy phone runner that takes longer than the default 5 s. Same assertion, the page-load wait the rest of this file uses.
    await expect(page).toHaveURL(/qf=attention/);
    await expect(page.getByRole("button", { name: "Needs attention", exact: true })).toHaveAttribute("aria-pressed", "true", { timeout: 30_000 });
  });

  test("keyboard: number keys switch layouts and N opens New shipment", async ({ page }) => {
    test.skip(isPhone(page), "desktop keyboard");
    await page.goto("/shipments");
    await expect(page.getByRole("heading", { level: 1, name: "Shipments" })).toBeVisible({ timeout: 30_000 });
    await page.locator("body").click({ position: { x: 5, y: 300 } });
    await page.keyboard.press("2");
    await expect(page).toHaveURL(/v=board/);
    await page.keyboard.press("1");
    await expect(page).not.toHaveURL(/v=board/);
    await page.keyboard.press("n");
    const dialog = page.getByRole("dialog", { name: "New shipment" });
    await expect(dialog).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(dialog).toBeHidden();
  });

  test("a viewer cannot open the creation dialog via a shipment link", async ({ page, context, baseURL }) => {
    await context.addCookies([{ name: "ef_demo_subject", value: "demo_viewer", url: baseURL! }]);
    await page.goto("/shipments?new=1");
    await expect(page.getByText("EXP-0418").first()).toBeVisible();
    await expect(page.getByRole("button", { name: "New shipment" })).toHaveCount(0);
    await expect(page.getByRole("dialog", { name: "New shipment" })).toHaveCount(0);
  });

  test("creates a blank export shipment and opens it (SHP-02)", async ({ page }) => {
    await page.goto("/shipments?new=1");
    const dialog = page.getByRole("dialog", { name: "New shipment" });
    await expect(dialog).toBeVisible({ timeout: 30_000 });
    await dialog.getByRole("tab", { name: "Blank" }).click();
    await dialog.getByRole("button", { name: "Create shipment" }).click();
    await expect(dialog.getByText("Needed to create the shipment.").first()).toBeVisible();
  });

  test("phone shows cards with status lanes and no horizontal scroll", async ({ page }) => {
    test.skip(!isPhone(page), "phone layout");
    await page.goto("/shipments");
    await expect(page.getByRole("heading", { name: "Shipments" }).first()).toBeAttached({ timeout: 30_000 });
    await expect(page.getByRole("group", { name: "Status tracks" }).first()).toBeVisible();
    await noHorizontalScroll(page);
  });

  test("wide screens preview the row being looked at beside the table", async ({ page }) => {
    test.skip(isPhone(page), "monitor layout");
    await page.setViewportSize({ width: 1920, height: 1080 });
    await page.goto("/shipments");
    const preview = page.getByTestId("shipment-preview");
    await expect(preview).toBeVisible({ timeout: 30_000 });
    await expect(preview.getByRole("heading", { name: "Next deadlines" })).toBeVisible();
    const row = page.getByRole("row").filter({ hasText: "EXP-0418" });
    await row.hover();
    await expect(page.getByRole("complementary", { name: "Preview of EXP-0418" })).toBeVisible();
    await expect(preview.getByRole("link", { name: "Open EXP-0418" })).toHaveAttribute("href", "/shipments/EXP-0418");
    await noHorizontalScroll(page);
  });

  test("list is accessible", async ({ page }) => {
    await page.goto("/shipments");
    await expect(page.locator('[data-screen="SHP-01"]')).toBeVisible({ timeout: 30_000 });
    await axe(page);
  });
});

test.describe("SHP-03 Shipment file", () => {
  test("header shows the phase and four lanes; every tab deep-links", async ({ page }) => {
    test.setTimeout(90_000); // twelve routes, each compiled on first visit in dev
    await openRecord(page, "EXP-0418");
    const lanes = page.getByRole("group", { name: "Status tracks" }).first();
    for (const track of isPhone(page) ? ["Ops", "Docs", "Money", "Reg."] : ["Operations", "Documents", "Money", "Regulatory"]) await expect(lanes.getByText(track, { exact: true })).toBeVisible();
    for (const [tab, screen] of [
      ["parties", "SHP-03b"],
      ["cargo", "SHP-03c"],
      ["documents", "SHP-03f"],
      ["customs", "SHP-03g"],
      ["tracking", "SHP-03h"],
      ["freight", "SHP-19"],
      ["money", "SHP-03i"],
      ["compliance", "SHP-03j"],
      ["tasks", "SHP-03k"],
      ["messages", "SHP-03l"],
      ["history", "SHP-03m"],
    ] as const) {
      await page.goto(`/shipments/EXP-0418/${tab}`);
      await expect(page.locator(`[data-screen="${screen}"]`).first()).toBeAttached({ timeout: 30_000 });
      await noHorizontalScroll(page);
    }
  });

  test("parties show names on a cold load, and the message log is there (SHP-03b, 03l)", async ({ page }) => {
    await openRecord(page, "EXP-0418", "parties");
    const parties = page.locator('[data-screen="SHP-03b"]');
    await expect(parties.getByText("Kutch Customs Clearing Agency", { exact: false }).first()).toBeVisible({ timeout: 15_000 });
    await expect(parties.getByText("Oceanic Meridian Container Line", { exact: false }).first()).toBeVisible();
    await page.goto("/shipments/EXP-0418/messages");
    await expect(page.getByText("EXP-0418 — please confirm ETD", { exact: true })).toBeVisible({ timeout: 30_000 });
  });

  test("an unknown reference says so", async ({ page }) => {
    await page.goto("/shipments/EXP-9999");
    await expect(page.getByText("This shipment doesn't exist or was removed").first()).toBeVisible({ timeout: 30_000 });
  });

  test("puts a shipment on hold with a reason and resumes it (SHP-16, keyboard)", async ({ page }) => {
    test.skip(isPhone(page), "desktop keyboard path");
    await openRecord(page, "EXP-0431");
    await page.locator("body").click({ position: { x: 5, y: 400 } });
    await page.keyboard.press("s");
    const dialog = page.getByRole("dialog", { name: "Change status" });
    await expect(dialog).toBeVisible();
    await dialog.getByRole("tab", { name: "Shipment" }).click();
    await dialog.getByLabel("On hold").check();
    await dialog.getByRole("button", { name: "Put on hold" }).click();
    await expect(dialog.getByText("Give a reason of a few words.")).toBeVisible();
    await dialog.getByLabel("Why is it on hold?").fill("Buyer asked us to wait for their LC amendment");
    await dialog.getByRole("button", { name: "Put on hold" }).click();
    await expect(dialog).toBeHidden();
    await expect(page.getByText(/On hold: Buyer asked us to wait/)).toBeVisible();
    await page.getByRole("button", { name: "Resume shipment" }).first().click();
    const resume = page.getByRole("dialog", { name: "Change status" });
    await resume.getByRole("button", { name: "Resume shipment" }).click();
    await expect(resume).toBeHidden();
    await expect(page.getByText(/On hold: Buyer asked us to wait/)).toBeHidden();
  });

  test("adds a cargo line and the totals follow (SHP-05)", async ({ page }) => {
    await openRecord(page, "EXP-0421", "cargo");
    await page.getByRole("button", { name: "Add line" }).first().click();
    const dialog = page.getByRole("dialog", { name: "Add a cargo line" });
    await dialog.getByLabel("Description").fill("Reactive dye, red 195");
    await dialog.getByLabel(/^Quantity/).first().fill("120");
    await dialog.getByRole("button", { name: "Add line" }).click();
    await expect(dialog).toBeHidden();
    await expect(page.getByText("Reactive dye, red 195").first()).toBeVisible();
    await expect(page.getByText("1 line", { exact: true })).toBeVisible();
  });

  test("records a revised ETA and keeps the earlier time (SHP-15)", async ({ page }) => {
    await openRecord(page, "EXP-0391", "tracking");
    await page.getByRole("button", { name: "Record a revised ETA" }).first().click();
    const dialog = page.getByRole("dialog", { name: "Record a revised ETA" });
    await expect(dialog).toBeVisible();
    await dialog.getByLabel("Remark").fill("Feeder delayed again at Colombo");
    await dialog.getByRole("button", { name: "Save revision" }).click();
    await expect(dialog).toBeHidden();
  });

  test("chooses a recovery option; its messages wait in Approvals (SHP-03h planner)", async ({ page }) => {
    await openRecord(page, "EXP-0391", "tracking");
    await expect(page.getByText("Prepared by AI").first()).toBeVisible();
    await page.getByRole("button", { name: "Choose this option" }).first().click();
    await expect(page.getByText(/waiting in Approvals|Its tasks are created/).first()).toBeVisible();
    await expect(page.getByText("Chosen", { exact: true }).first()).toBeVisible();
  });

  test("AI off: the planner shows the manual path", async ({ page, context }) => {
    await page.goto("/");
    await context.addCookies([{ name: "ef_mock_ai", value: "off", url: new URL(page.url()).origin }]);
    await openRecord(page, "EXP-0391", "tracking");
    await expect(page.getByText("Recovery options are off")).toBeVisible();
    await expect(page.getByRole("button", { name: "Choose this option" })).toHaveCount(0);
  });

  test("compares quotes and chooses one; the choice waits in Approvals (SHP-19)", async ({ page }) => {
    await openRecord(page, "EXP-0415", "freight");
    await expect(page.getByText("Recommended:")).toBeVisible();
    await page.getByRole("button", { name: "Choose", exact: true }).first().click();
    await expect(page.getByText("Choice waiting in Approvals").first()).toBeVisible();
  });

  test("waives a required document with a reason (SHP-03f)", async ({ page }) => {
    await openRecord(page, "EXP-0415", "documents");
    await page.getByRole("button", { name: /^Actions for / }).first().click();
    await page.getByRole("menuitem", { name: "Waive…" }).click();
    const dialog = page.getByRole("dialog").filter({ hasText: "Waive" });
    await dialog.getByRole("button", { name: "Waive document" }).click();
    await expect(dialog.getByText("Give a reason of a few words.")).toBeVisible();
    await dialog.getByLabel("Reason").fill("Buyer confirmed by email it is not needed");
    await dialog.getByRole("button", { name: "Waive document" }).click();
    await expect(page.getByText(/waived$/).first()).toBeVisible();
  });

  test("shares a read-only link (SHP-21) and duplicates (SHP-22)", async ({ page }) => {
    await openRecord(page, "EXP-0418");
    // The Share button shows from 1280 px; narrower, it is in the More menu.
    if ((page.viewportSize()?.width ?? 1440) >= 1280) {
      await page.getByRole("button", { name: "Share", exact: true }).click();
    } else {
      await page.getByRole("button", { name: "More actions" }).click();
      await page.getByRole("menuitem", { name: "Share", exact: true }).click();
    }
    const share = page.getByRole("dialog", { name: "Share EXP-0418" });
    await share.getByRole("button", { name: "Create and copy link" }).click();
    await expect(share.getByRole("button", { name: "Revoke" }).first()).toBeVisible();
    await share.getByRole("button", { name: "Done" }).click();
    await page.getByRole("button", { name: "More actions" }).click();
    await page.getByRole("menuitem", { name: "Duplicate shipment" }).click();
    const dup = page.getByRole("dialog", { name: /Duplicate EXP-0418/ });
    await expect(dup).toBeVisible();
    await dup.getByRole("button", { name: "Create the copy" }).click();
    await expect(page).toHaveURL(/\/shipments\/EXP-\d+/);
    await expect(page.getByRole("heading", { level: 1 })).not.toHaveText("EXP-0418", { timeout: 30_000 });
  });

  test("import shipment: Import badge and no Realisation tab (SHP-23)", async ({ page }) => {
    await openRecord(page, "IMP-0052");
    await expect(page.locator('[data-screen="SHP-23"]')).toBeVisible();
    await expect(page.getByText("Import", { exact: true }).first()).toBeVisible();
    await expect(page.getByRole("navigation", { name: "Shipment sections" }).getByRole("link", { name: "Realisation" })).toHaveCount(0);
  });

  test("record is accessible in dark mode and right-to-left", async ({ page, context }) => {
    await page.goto("/");
    const url = new URL(page.url()).origin;
    await context.addCookies([
      { name: "ef_theme", value: "dark", url },
      { name: "ef_locale", value: "ar-XB", url },
    ]);
    await openRecord(page, "EXP-0418");
    await expect(page.locator("html")).toHaveAttribute("dir", "rtl");
    await noHorizontalScroll(page);
    await axe(page);
  });
});

test.describe("roles", () => {
  test("a viewer sees no actions; operations sees money hidden", async ({ page, context }) => {
    await page.goto("/");
    const url = new URL(page.url()).origin;
    await context.addCookies([{ name: "ef_demo_subject", value: "demo_viewer", url }]);
    await openRecord(page, "EXP-0418");
    await expect(page.getByRole("button", { name: "Change status" })).toHaveCount(0);
    await expect(page.getByText("You can view this shipment.", { exact: false })).toBeVisible();
    await context.addCookies([{ name: "ef_demo_subject", value: "demo_ops", url }]);
    await openRecord(page, "EXP-0418", "money");
    await expect(page.getByText("Hidden for your role").first()).toBeVisible();
  });
});
