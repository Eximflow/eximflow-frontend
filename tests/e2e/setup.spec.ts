import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page } from "@playwright/test";

/**
 * Setup module (fe/setup): Settings (SET-01…17, TPL-01/02, MSG-02, FX-01, AI-08), rule packs, integrations,
 * Tally (TLY-01), data in and out (IMX-01…04) and onboarding (ONB-01…08), in mock mode. Desktop runs the
 * acceptance flows (with keyboard paths for the main actions); phone checks layout and overflow.
 */

const isPhone = (page: Page) => (page.viewportSize()?.width ?? 1440) < 768;
/** DataTable shows cards, not rows, below the 900 px shell breakpoint (phones and iPad portrait). */
const cardTables = (page: Page) => (page.viewportSize()?.width ?? 1440) < 900;

async function as(page: Page, subject: string) {
  const { hostname } = new URL(page.url() === "about:blank" ? (process.env.E2E_BASE_URL ?? "http://localhost:3100") : page.url());
  await page.context().addCookies([{ name: "ef_demo_subject", value: subject, domain: hostname, path: "/" }]);
}

async function axe(page: Page) {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.waitForTimeout(300);
  // The template preview is a sandboxed iframe (no scripts), which axe can't enter.
  const r = await new AxeBuilder({ page }).exclude("iframe").withTags(["wcag2a", "wcag2aa", "wcag21aa"]).analyze();
  const bad = r.violations.filter((v) => v.impact === "serious" || v.impact === "critical");
  expect(bad.map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(" ")).slice(0, 3).join(" | ")}`)).toEqual([]);
}

async function noHorizontalScroll(page: Page) {
  const over = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
  expect(over).toBeLessThanOrEqual(1);
}

const toast = (page: Page, text: string | RegExp) => expect(page.getByText(text).first()).toBeVisible();

/** The ui Select is a button + listbox: open it and pick an option. */
async function pick(scope: Page | ReturnType<Page["getByRole"]>, page: Page, label: string | RegExp, option: string | RegExp) {
  await scope.getByRole("combobox", { name: label }).click();
  await page.getByRole("option", { name: option }).first().click();
}

test.describe.configure({ timeout: 60_000 });

test.beforeEach(async ({ page }) => {
  await as(page, "demo_owner");
});

test.describe("settings home (SET-01)", () => {
  test("searches sections with the keyboard and opens one", async ({ page }) => {
    await page.goto("/settings");
    await expect(page.getByRole("heading", { level: 1, name: "Settings" })).toBeVisible();
    await page.keyboard.press("/");
    await expect(page.getByRole("textbox", { name: "Search settings" })).toBeFocused();
    await page.keyboard.type("gstin");
    const screen = page.locator('[data-screen="SET-01"]');
    await expect(screen.getByRole("link", { name: /Registrations/ })).toBeVisible();
    await expect(screen.getByRole("link", { name: /locations/i })).toBeVisible();
    await expect(screen.getByRole("link", { name: /Usage & credits/ })).toHaveCount(0);
    await screen.getByRole("link", { name: /Registrations/ }).focus();
    await page.keyboard.press("Enter");
    await expect(page).toHaveURL(/\/settings\/registrations/);
  });

  test("AI switches show the manual way and turn off", async ({ page }) => {
    test.skip(isPhone(page));
    await page.goto("/settings");
    const sw = page.getByRole("switch", { name: "AI for Document check" });
    await expect(sw).toBeChecked();
    await sw.click();
    await toast(page, /Document check is off/);
    await expect(sw).not.toBeChecked();
  });

  test("old tab links land on the new pages", async ({ page }) => {
    await page.goto("/settings?tab=team");
    await expect(page).toHaveURL(/\/settings\/users/);
  });

  test("a sales person doesn't see owner sections", async ({ page }) => {
    await as(page, "demo_sales");
    await page.goto("/settings");
    const screen = page.locator('[data-screen="SET-01"]');
    await expect(screen.getByRole("link", { name: /Registrations/ })).toBeVisible();
    await expect(screen.getByRole("link", { name: /Usage & credits/ })).toHaveCount(0);
    await expect(screen.getByRole("link", { name: /Audit log/ })).toHaveCount(0);
  });

  test("is accessible and fits the phone", async ({ page }) => {
    await page.goto("/settings");
    await expect(page.getByRole("link", { name: /Company/ }).first()).toBeVisible();
    await noHorizontalScroll(page);
    await axe(page);
  });
});

test.describe("company and registrations (SET-02, SET-03)", () => {
  test("edits identity in a drawer and refuses an empty legal name", async ({ page }) => {
    test.skip(isPhone(page));
    await page.goto("/settings/company");
    await page.getByRole("button", { name: "Edit identity" }).click();
    const legal = page.getByRole("textbox", { name: /Legal name/ });
    await legal.fill("");
    await page.getByRole("button", { name: /Save/ }).last().click();
    await expect(page.getByRole("alert").first()).toBeVisible();
    await legal.fill("Meridian Exports Private Limited");
    await page.getByRole("textbox", { name: /Trade name/ }).fill("Meridian Global");
    await page.keyboard.press("ControlOrMeta+Enter");
    await expect(page.getByText("Meridian Global").first()).toBeVisible();
  });

  test("checks registration numbers from the pack and fills in by pack", async ({ page }) => {
    test.skip(isPhone(page));
    await page.goto("/settings/registrations");
    await expect(page.getByText(/need attention/)).toBeVisible();
    await page.getByRole("button", { name: "Fill in from country pack" }).click();
    await expect(page.getByRole("dialog", { name: /India registrations/ })).toBeVisible();
    await expect(page.getByLabel(/Importer-Exporter Code/).first()).toBeVisible();
    await page.keyboard.press("Escape");
    await page.getByRole("button", { name: "Add registration" }).first().click();
    const dialog = page.getByRole("dialog", { name: "Add registration" });
    await pick(dialog, page, "Type", /Permanent Account Number/);
    await dialog.getByRole("textbox", { name: "Number" }).fill("ABC");
    await dialog.getByRole("button", { name: "Add registration" }).click();
    await expect(dialog.getByRole("alert").first()).toBeVisible();
  });
});

test.describe("bank accounts (SET-04)", () => {
  test("selects country and currency before adding a masked account", async ({ page }) => {
    await as(page, "demo_owner");
    await page.goto("/settings/bank-accounts");
    await page.getByRole("button", { name: "Add bank account" }).filter({ visible: true }).first().click();
    const d = page.getByRole("dialog", { name: "Add bank account" });
    const label = "Test USD account";
    await d.getByRole("textbox", { name: "Account name" }).fill(label);
    await d.getByRole("combobox", { name: "Bank's country" }).fill("United States");
    await page.getByRole("option", { name: /United States/ }).first().click();
    await d.getByRole("combobox", { name: "Currency" }).fill("USD");
    await page.getByRole("option", { name: /USD/ }).first().click();
    await d.getByRole("textbox", { name: "Bank", exact: true }).fill("Synthetic Bank");
    await d.getByRole("textbox", { name: "Account holder" }).fill("Test Exports");
    await d.getByRole("textbox", { name: "Account number" }).fill("123456789012");
    await d.getByRole("button", { name: "Add account" }).click();
    const card = page.getByRole("article").filter({ has: page.getByRole("heading", { name: label }) });
    await expect(card).toContainText("USD");
    await expect(card).toContainText(/•+\s*9012/);
    await expect(card).not.toContainText("123456789012");
  });

  test("switches the default and validates an IBAN", async ({ page }) => {
    test.skip(isPhone(page));
    await page.goto("/settings/bank-accounts");
    await page.getByRole("button", { name: "Actions for Citibank New York (USD)" }).click();
    await page.getByRole("menuitem", { name: "Make default for USD" }).click();
    await toast(page, /now the default USD account/);
    await page.getByRole("button", { name: "Add bank account" }).click();
    const d = page.getByRole("dialog", { name: "Add bank account" });
    await d.getByRole("textbox", { name: "Account name" }).fill("Emirates NBD AED");
    await d.getByRole("textbox", { name: "Bank", exact: true }).fill("Emirates NBD");
    await d.getByRole("textbox", { name: "Account holder" }).fill("Meridian Exports FZE");
    await d.getByRole("textbox", { name: "Account number" }).fill("12");
    await d.getByRole("button", { name: "Add account" }).click();
    await expect(d.getByRole("alert").first()).toBeVisible();
  });

  test("an admin sees masked numbers and no add button", async ({ page }) => {
    await as(page, "demo_admin");
    await page.goto("/settings/bank-accounts");
    await expect(page.getByText(/••••/).first()).toBeVisible();
    await expect(page.getByRole("button", { name: "Add bank account" })).toHaveCount(0);
    await noHorizontalScroll(page);
  });
});

test.describe("users and roles (SET-06, SET-07, SET-08)", () => {
  test("bulk invite splits valid, invalid and existing addresses", async ({ page }) => {
    await page.goto("/settings/users");
    await page.getByRole("button", { name: "Invite people" }).click();
    const d = page.getByRole("dialog", { name: "Invite people" });
    await d.getByRole("textbox", { name: "Email addresses" }).fill("lena@rhein.example, rafael@santos.example; asha@meridian-exports.example\nnot-an-email");
    await expect(d.getByText(/2 new addresses will be invited/)).toBeVisible();
    await expect(d.getByText(/Not email addresses: not-an-email/)).toBeVisible();
    await expect(d.getByText(/Already members: asha@meridian-exports.example/)).toBeVisible();
    await d.getByRole("button", { name: "Send 2 invitations" }).click();
    await toast(page, /2 invitations sent/);
    await expect(page).toHaveURL(/tab=invitations/);
    await expect(page.getByText("lena@rhein.example").first()).toBeVisible();
  });

  test("a role change explains what the person gains and loses", async ({ page }) => {
    test.skip(isPhone(page));
    await page.goto("/settings/users");
    await pick(page, page, "Role for Kiran Shah", "Finance");
    const d = page.getByRole("dialog", { name: /Make Kiran Shah Finance/ });
    await expect(d.getByText("Gains")).toBeVisible();
    await expect(d.getByText("Loses")).toBeVisible();
    await d.getByRole("button", { name: "Make Finance" }).click();
    await toast(page, /Kiran Shah is now Finance/);
  });

  test("the role matrix and the approval check", async ({ page }) => {
    await page.goto("/settings/roles");
    await expect(page.getByRole("table", { name: "What each role can do" })).toBeVisible();
    await page.goto("/settings/approval-limits");
    await page.getByLabel("Value (USD)").fill("200000");
    await expect(page.getByText(/needs approval/)).toBeVisible();
  });
});

test.describe("numbering, payment terms, FX (SET-09, SET-10, FX-01)", () => {
  test("numbering preview follows the template", async ({ page }) => {
    test.skip(cardTables(page));
    await page.goto("/settings/numbering");
    await page.getByRole("row", { name: /Commercial invoices/ }).click();
    const d = page.getByRole("dialog", { name: /Commercial invoices numbering/ });
    const tpl = d.getByRole("textbox", { name: "Template" });
    await tpl.fill("MX-INV-{yyyy}-{seq:5}");
    await expect(d.getByText(/MX-INV-\d{4}-\d{5}/).first()).toBeVisible();
    await tpl.fill("MX-INV");
    await expect(d.getByRole("button", { name: "Save series" })).toBeDisabled();
  });

  test("payment term parts must add up to 100%", async ({ page }) => {
    test.skip(isPhone(page));
    await page.goto("/settings/lists");
    await page.getByRole("button", { name: "New payment term" }).click();
    const d = page.getByRole("dialog", { name: "New payment term" });
    await d.getByRole("textbox", { name: "Name" }).fill("40% advance");
    await d.getByLabel("%").first().fill("40");
    await expect(d.getByText("60% left to allocate")).toBeVisible();
  });

  test("an exchange rate far from the last one asks to be checked", async ({ page }) => {
    test.skip(isPhone(page));
    await page.goto("/settings/fx-rates");
    await page.getByRole("button", { name: "Add rate" }).click();
    const d = page.getByRole("dialog", { name: "Add rate" });
    await d.getByLabel(/1 USD = \?/).fill("8.46");
    await expect(d.getByText("Check this number")).toBeVisible();
    await d.getByRole("button", { name: "Save rate" }).click();
    await expect(d.getByRole("button", { name: "Save anyway" })).toBeVisible();
  });
});

test.describe("rule packs and AI-08 (SET-12)", () => {
  test("accepts a suggestion into a draft, tests a lane and publishes", async ({ page }) => {
    test.skip(isPhone(page));
    await page.goto("/rule-packs");
    const card = page.locator("li", { hasText: "Phytosanitary certificate for wooden pallets to Vietnam" }).first();
    await card.getByRole("button", { name: "Add to draft" }).click();
    await toast(page, /Added to the .* draft/);
    await page.getByRole("button", { name: "Test on a lane" }).click();
    const drawer = page.getByRole("dialog", { name: "Test on a lane" });
    await expect(drawer.getByText(/documents needed/)).toBeVisible();
    await page.keyboard.press("Escape");
    await page.getByRole("button", { name: /Publish v\d/ }).click();
    const pub = page.getByRole("dialog", { name: /Publish version/ });
    await expect(pub.getByText("Added").first()).toBeVisible();
    await pub.getByRole("button", { name: /Publish v\d/ }).click();
    await toast(page, /published/);
  });

  test("document checks can be switched off", async ({ page }) => {
    await page.goto("/rule-packs?tab=checks");
    const first = page.getByRole("switch").first();
    await first.click();
    await expect(first).not.toBeChecked();
  });
});

test.describe("integrations and Tally (SET-13, TLY-01)", () => {
  test("connects Outlook and finishes", async ({ page }) => {
    await page.goto("/integrations");
    await page.getByRole("button", { name: "Connect Outlook" }).click();
    await page.getByRole("button", { name: "Finish connecting" }).click();
    await toast(page, /Outlook connected/);
  });

  test("retries a failed Tally voucher and saves the mapping", async ({ page }) => {
    test.skip(isPhone(page));
    await page.goto("/integrations/tally");
    const log = page.getByRole("region", { name: "Sync log" });
    await log.getByRole("button", { name: "Retry" }).first().click();
    await toast(page, /Queued again/);
    await expect(page.getByRole("button", { name: /Sync now/ })).toHaveCount(0);
    await page.getByLabel("Customer ledger name").fill("{display_name}");
    await page.getByRole("button", { name: "Save mapping" }).click();
    await toast(page, /Mapping saved/);
  });
});

test.describe("data in and out (IMX-01, IMX-04, IMX-02)", () => {
  test("history, full export and the import wizard", async ({ page }) => {
    await page.goto("/settings/data");
    await expect(page.getByRole("heading", { level: 1, name: "Import and export" })).toBeVisible();
    if (!isPhone(page)) {
      await page.getByRole("button", { name: "Export everything" }).click();
      await expect(page.getByRole("dialog", { name: "Export the whole workspace" })).toBeVisible();
      await page.keyboard.press("Escape");
    }
    await page.goto("/settings/data/import?kind=parties");
    await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
    await noHorizontalScroll(page);
  });
});

test.describe("resuming an import (IMX-01 → IMX-02)", () => {
  test("Continue reopens an upload at match columns, then fix rows", async ({ page }) => {
    await page.goto("/settings/data");
    const row = page.locator("li", { hasText: "buyers-from-crm-nov.csv" });
    await row.getByRole("link", { name: "Continue" }).click();
    await expect(page).toHaveURL(/import=/);
    await expect(page.getByText(/buyers-from-crm-nov\.csv · 7 rows/)).toBeVisible();
    if (!isPhone(page)) await expect(page.locator('[aria-current="step"]')).toHaveText(/Match columns/);
    await page.getByRole("button", { name: /Check 7 rows/ }).click();
    await expect(page.getByRole("heading", { name: "Fix the rows with problems" })).toBeVisible();
    await noHorizontalScroll(page);
  });
});

test.describe("onboarding (ONB-01…07)", () => {
  test("walks the steps with the keyboard and skips the optional ones", async ({ page }) => {
    await page.goto("/onboarding?fresh=1&step=company");
    await expect(page.getByRole("heading", { name: "Your company" })).toBeVisible();
    await expect(page.getByText(/Registrations/).first()).toBeVisible();
    const cont = page.getByRole("button", { name: "Continue" });
    await cont.focus();
    await page.keyboard.press("Enter");
    await expect(page).toHaveURL(/step=bank/, { timeout: 20_000 });
    await page.getByRole("button", { name: "Continue" }).click();
    await expect(page).toHaveURL(/step=team/, { timeout: 20_000 });
    await page.getByRole("button", { name: "Continue" }).click();
    await expect(page).toHaveURL(/step=import/, { timeout: 20_000 });
    // Optional steps offer Skip until their data exists (the demo already has a completed import).
    const skip = page.getByRole("button", { name: "Skip for now" });
    await (await skip.isVisible() ? skip : page.getByRole("button", { name: "Continue" })).click();
    await expect(page).toHaveURL(/step=connect/, { timeout: 20_000 });
    await page.getByRole("button", { name: "Continue" }).click();
    await expect(page).toHaveURL(/step=lanes/, { timeout: 20_000 });
    await expect(page.getByText("Documents this lane needs")).toBeVisible();
    await page.getByRole("button", { name: "Continue" }).click();
    await expect(page.getByRole("heading", { name: "You're ready" })).toBeVisible();
    await page.getByRole("button", { name: "Open my workspace" }).click();
    await expect(page).toHaveURL(/\/$/);
    if (isPhone(page)) await noHorizontalScroll(page);
  });

  test("is accessible", async ({ page }) => {
    await page.goto("/onboarding?step=lanes");
    await expect(page.getByText("Documents this lane needs")).toBeVisible();
    await noHorizontalScroll(page);
    await axe(page);
  });
});

test.describe("master lists (SET-10)", () => {
  test("adds a unit, refusing a standard code, and narrows the standard list", async ({ page }) => {
    await page.goto("/settings/lists");
    await page.getByRole("tab", { name: "Units" }).click();
    await expect(page).toHaveURL(/list=units/);
    await expect(page.getByText("Bag of 25 kg").first()).toBeVisible();
    await page.getByRole("button", { name: "Add unit" }).click();
    const d = page.getByRole("dialog", { name: "Add unit" });
    await d.getByRole("textbox", { name: "Code" }).fill("kgm");
    await d.getByRole("textbox", { name: "Name" }).fill("Bag of 50 kg");
    await d.getByLabel("How many of the base unit").fill("50");
    await d.getByRole("button", { name: "Add unit" }).click();
    await expect(d.getByText("That code is in the standard list already").first()).toBeVisible();
    await d.getByRole("textbox", { name: "Code" }).fill("BG50");
    await d.getByRole("button", { name: "Add unit" }).click();
    await expect(d).toBeHidden();
    await expect(page.getByText("Bag of 50 kg").first()).toBeVisible();
    const std = page.getByRole("region", { name: "Standard list" });
    await std.getByRole("textbox", { name: "Search units" }).fill("pound");
    await expect(std.getByText("LBR").first()).toBeVisible();
    await expect(std.getByText("1 match")).toBeVisible();
    await noHorizontalScroll(page);
  });

  test("a place in use can't be archived; the UN/LOCODE list searches", async ({ page }) => {
    test.skip(cardTables(page));
    await page.goto("/settings/lists?list=ports");
    const row = page.getByRole("row", { name: /Ankleshwar private siding/ });
    await row.getByRole("button", { name: /actions/i }).click();
    await page.getByRole("menuitem", { name: "Archive" }).click();
    const dlg = page.getByRole("alertdialog").or(page.getByRole("dialog", { name: /Archive INZAK/ }));
    await dlg.getByRole("button", { name: "Archive entry" }).click();
    await expect(dlg.getByText("Records still use this entry")).toBeVisible();
    // Choosing from the row menu must not also open the row's edit drawer.
    await expect(page.getByRole("dialog", { name: "Edit INZAK" })).toHaveCount(0);
    await expect(dlg.getByText("EXP-0412")).toBeVisible();
    await page.keyboard.press("Escape");
    const std = page.getByRole("region", { name: "UN/LOCODE" });
    await std.getByRole("textbox", { name: /Search ports/ }).fill("Mundra");
    await expect(std.getByText("INMUN")).toBeVisible();
  });

  test("package types show size, volume and empty weight", async ({ page }) => {
    await page.goto("/settings/lists?list=packages");
    await expect(page.getByText("Euro pallet, heat-treated (ISPM 15)").first()).toBeVisible();
    if (!isPhone(page)) await expect(page.getByText("0.138 m³")).toBeVisible();
    await expect(page.getByRole("button", { name: /Show \d+ more/ })).toBeVisible();
  });
});

test.describe("locations, packs, templates, messages (SET-05, SET-11, TPL-01/02, MSG-02)", () => {
  test("a site in use can't be archived", async ({ page }) => {
    await page.goto("/settings/locations");
    await page.getByRole("button", { name: "Actions for Ankleshwar plant" }).click();
    await page.getByRole("menuitem", { name: "Archive" }).click();
    await page.getByRole("button", { name: "Archive site" }).click();
    await expect(page.getByText("Open shipments")).toBeVisible();
  });

  test("a country pack opens with its dated rules", async ({ page }) => {
    await page.goto("/settings/country-packs");
    await page.getByRole("button", { name: /India/ }).first().click();
    const d = page.getByRole("dialog").first();
    await expect(d.getByText("Dated rules").first()).toBeVisible();
  });
});

test.describe("audit, security, billing (SET-14, SET-15, SET-16, SET-17)", () => {
  test("audit log filters to AI changes", async ({ page }) => {
    await page.goto("/settings/audit");
    await expect(page.getByRole("heading", { level: 1, name: "Audit log" })).toBeVisible();
    await page.getByRole("tablist", { name: "Who" }).getByRole("tab", { name: "AI" }).click();
    await expect(page.getByRole("button", { name: "Clear filters" })).toBeVisible();
    await page.getByRole("button", { name: "Clear filters" }).click();
    await expect(page.getByRole("tablist", { name: "Who" }).getByRole("tab", { name: "All" })).toHaveAttribute("aria-selected", "true");
  });

  test("deleting the workspace needs its exact name", async ({ page }) => {
    await page.goto("/settings/security");
    await page.getByRole("button", { name: "Delete this workspace" }).click();
    const d = page.getByRole("dialog", { name: "Delete this workspace" }).or(page.getByRole("alertdialog", { name: "Delete this workspace" }));
    const go = d.getByRole("button", { name: "Schedule deletion" });
    await d.getByRole("textbox", { name: /Type the workspace name/ }).fill("meridian exports");
    await expect(go).toBeDisabled();
    await d.getByRole("textbox", { name: /Type the workspace name/ }).fill("Meridian Exports");
    await expect(go).toBeEnabled();
    await page.keyboard.press("Escape");
  });

  test("requiring two-step sign-in asks first", async ({ page }) => {
    await page.goto("/settings/security");
    const sw = page.getByRole("switch", { name: /^Require two-step sign-in/ });
    await expect(sw).toHaveAttribute("aria-checked", "false");
    await expect(sw).toBeEnabled();
    await sw.click();
    const d = page.getByRole("dialog", { name: "Require two-step sign-in for everyone?" });
    await expect(d.getByText(/signed out on their next action/)).toBeVisible();
    await d.getByRole("button", { name: "Require it" }).click();
    await expect(d).toBeHidden();
    await expect(sw).toHaveAttribute("aria-checked", "true");
    await noHorizontalScroll(page);
  });

  test("usage and credits shows the balance (SET-16; the full flows are in settings-credits.spec.ts)", async ({ page }) => {
    await page.goto("/settings/billing");
    await expect(page.getByRole("heading", { level: 1, name: "Usage & credits" })).toBeVisible();
    await expect(page.getByText("1,240 credits left")).toBeVisible();
  });
});

test.describe("accessibility and layout across settings", () => {
  for (const path of ["/settings/company", "/settings/users", "/settings/registrations", "/settings/audit", "/settings/security", "/settings/billing", "/rule-packs", "/integrations", "/integrations/tally", "/settings/templates", "/settings/templates/pi", "/settings/message-templates", "/settings/country-packs", "/settings/locations", "/settings/lists?list=units", "/settings/lists?list=ports", "/settings/fx-rates", "/settings/numbering", "/settings/approval-limits", "/settings/roles", "/settings/bank-accounts", "/settings/data"]) {
    test(`${path} has one h1, no overflow and no serious axe issues`, async ({ page }) => {
      await page.goto(path);
      await expect(page.locator("h1")).toHaveCount(1);
      await page.waitForLoadState("networkidle");
      await noHorizontalScroll(page);
      await axe(page);
    });
  }
});
