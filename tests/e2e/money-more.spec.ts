import { expect, test, type Locator, type Page } from "@playwright/test";

/**
 * Money (group L) and proceeds and incentives (group M), part two: the P1 screens (forward contracts, vendor bills,
 * shipment margin, scrips, extension and write-off requests, licences, compliance calendar), the certificate and
 * settings dialogs, AI-off and role states, and the layouts that must fit tablets and laptops. Mock mode; every
 * page load starts from the same synthetic workspace.
 */

const isPhone = (page: Page) => (page.viewportSize()?.width ?? 1440) < 768;
/** DataTable shows cards, not rows, below the 900 px shell breakpoint (phones and iPad portrait). */
const cardTables = (page: Page) => (page.viewportSize()?.width ?? 1440) < 900;

async function as(page: Page, subject: string, extra: Record<string, string> = {}) {
  const base = test.info().project.use.baseURL ?? "http://localhost:3100";
  await page.context().addCookies([{ name: "ef_demo_subject", value: subject, url: base }, ...Object.entries(extra).map(([name, value]) => ({ name, value, url: base }))]);
}

/** MoneyInput formats on blur; select what's there and type over it. */
async function typeAmount(field: Locator, value: string) {
  await field.click();
  await field.press("ControlOrMeta+a");
  await field.pressSequentially(value);
}

/** Toasts sit over the bottom-right corner, where drawer footers keep their actions: wait for one to go. */
async function toastGone(page: Page, text: string) {
  const t = page.getByRole("status").filter({ hasText: text });
  await expect(t.first()).toBeVisible();
  await page.mouse.move(4, 4); // a hovered toast stays
  await expect(t).toHaveCount(0, { timeout: 15_000 });
}

async function noHorizontalScroll(page: Page) {
  const over = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
  expect(over).toBeLessThanOrEqual(1);
}

/** Tables and scroll regions inside the main panel that are wider than their box. */
async function clippedRegions(page: Page) {
  return page.evaluate(() =>
    [...document.querySelectorAll("main [role=region], main [role=grid], main [role=table]")]
      .filter((e) => (e as HTMLElement).offsetParent !== null && e.scrollWidth - e.clientWidth > 2)
      .map((e) => `${e.getAttribute("aria-label") ?? e.getAttribute("role")}: ${e.scrollWidth - e.clientWidth}px`),
  );
}

test.describe("forward contracts (FX-02)", () => {
  test("book → utilise with a gain or loss preview → roll over → cancel", async ({ page }) => {
    test.skip(isPhone(page), "desktop flow");
    await page.goto("/payments/forwards");
    await page.getByRole("button", { name: "Book contract" }).first().click();
    const book = page.getByRole("dialog", { name: "Book a forward contract" });
    await book.getByRole("button", { name: "Book contract" }).click();
    await expect(book.getByText("Required").first()).toBeVisible();
    await book.getByRole("textbox", { name: "Bank", exact: true }).fill("Emirates NBD");
    await typeAmount(book.getByRole("textbox", { name: "Booked", exact: true }), "30000");
    await book.getByRole("textbox", { name: "Forward rate" }).fill("84.9");
    await book.getByRole("textbox", { name: "Bank reference" }).fill("ENBD-FWD-E2E");
    await book.getByRole("textbox", { name: "Maturity" }).fill("15 Mar 2027");
    await book.getByRole("textbox", { name: "Maturity" }).press("Tab");
    await book.getByRole("button", { name: "Book contract" }).click();
    await expect(book).toBeHidden();
    // The new contract opens in the drawer.
    const booked = page.getByRole("dialog", { name: "FWD-2026-005" }); // EximFlow numbers the contract; ENBD-FWD-E2E is the bank's reference
    await expect(booked.getByText("30,000.00").first()).toBeVisible();
    await booked.getByRole("button", { name: "Close" }).click();
    await expect(page.getByText("FWD-2026-005").first()).toBeVisible();

    await page.getByText("FWD-2026-001").first().click();
    const drawer = page.getByRole("dialog", { name: "FWD-2026-001" });
    await drawer.getByRole("button", { name: "Utilise" }).click();
    const util = page.getByRole("dialog", { name: "Utilise FWD-2026-001" });
    await typeAmount(util.getByLabel("Amount to utilise"), "10000");
    await util.getByLabel("Spot rate").fill("84.1");
    await expect(util.getByText(/Gain or loss vs spot/)).toBeVisible();
    await util.getByRole("button", { name: "Utilise" }).click();
    await expect(util).toBeHidden();
    await expect(drawer.getByText("50,000.00").first()).toBeVisible();

    await drawer.getByRole("button", { name: "Roll over" }).click();
    const roll = page.getByRole("dialog", { name: "Roll over FWD-2026-001" });
    await roll.getByLabel("New maturity").fill("31 Mar 2027");
    await roll.getByLabel("New maturity").press("Tab");
    await roll.getByLabel("New forward rate").fill("85.1");
    await roll.getByRole("button", { name: "Roll over" }).click();
    await expect(roll).toBeHidden();
    await expect(drawer.getByText(/Rolled over to/).first()).toBeVisible();

    await drawer.getByRole("button", { name: "Cancel contract" }).click();
    const cancel = page.getByRole("dialog", { name: "Cancel FWD-2026-001" });
    await cancel.getByLabel("Why cancel?").fill("Buyer moved to an LC in INR");
    await cancel.getByLabel("Spot rate").fill("84.2");
    await cancel.getByRole("button", { name: "Cancel contract" }).click();
    await expect(cancel).toBeHidden();
    await expect(drawer.getByText("Cancelled").first()).toBeVisible();
  });
});

test.describe("costs and margin (CST-01/02, MRG-01)", () => {
  test("a vendor bill must be split exactly; split evenly fixes it; record paid and dispute", async ({ page }) => {
    test.skip(isPhone(page), "desktop flow");
    await page.goto("/payments/costs?new=1");
    const dialog = page.getByRole("dialog", { name: "Add vendor bill" });
    await dialog.getByLabel("Vendor").click();
    await page.getByRole("option").first().click();
    await dialog.getByLabel("Bill no.").fill("E2E-BILL-77");
    await typeAmount(dialog.getByLabel("Amount").first(), "12000");
    await typeAmount(dialog.getByLabel("Tax").first(), "600");
    await expect(dialog.getByText(/12,600\.00/).first()).toBeVisible();
    await dialog.getByRole("button", { name: "Add shipment" }).click();
    await dialog.getByRole("button", { name: "Add shipment" }).click();
    const shipments = dialog.getByRole("combobox", { name: /Shipment/ });
    await shipments.nth(0).click();
    await page.getByRole("option").nth(0).click();
    await shipments.nth(1).click();
    await page.getByRole("option").nth(1).click();
    await dialog.getByRole("button", { name: "Split evenly" }).click();
    await expect(dialog.getByText("12,600.00 INR of 12,600.00 INR allocated")).toBeVisible();
    await dialog.getByRole("button", { name: "Add bill" }).click();
    await expect(dialog).toBeHidden();

    await page.getByText("E2E-BILL-77").first().click();
    const drawer = page.getByRole("dialog", { name: /E2E-BILL-77/ });
    await drawer.getByRole("button", { name: "Mark disputed" }).click();
    await toastGone(page, "Marked disputed");
    await drawer.getByRole("button", { name: "Clear dispute" }).click();
    await toastGone(page, "Dispute cleared");
    await drawer.getByRole("button", { name: "Record paid" }).click();
    await page.getByRole("dialog").last().getByRole("button", { name: "Save" }).click();
    await expect(page.getByText("Payment recorded").first()).toBeVisible();
  });

  test("shipment margin: costed vs actual, switching shipment keeps it in the URL", async ({ page }) => {
    await page.goto("/payments/margin");
    await expect(page.getByText("Costed margin")).toBeVisible();
    await expect(page.getByText("Actual margin")).toBeVisible();
    if (isPhone(page)) {
      await expect(page.getByRole("list", { name: "Shipment margin" })).toBeVisible();
      await noHorizontalScroll(page);
      return;
    }
    await expect(page.getByRole("region", { name: "Shipment margin" }).getByRole("rowheader", { name: "Margin" })).toBeVisible();
    await page.getByRole("combobox", { name: "Shipment" }).click();
    await page.getByRole("option").nth(1).click();
    await expect(page).toHaveURL(/shipment=/);
  });
});

test.describe("scrips, requests, certificates (INC-03, RLS-04, RLS-05)", () => {
  test("use a scrip against an import, then transfer the rest", async ({ page }) => {
    test.skip(cardTables(page), "desktop flow");
    await page.goto("/payments/incentives/scrips");
    await page.getByText("RODTEP-SCRIP-2026-000814").first().click();
    const use = page.getByRole("dialog", { name: "Use RODTEP-SCRIP-2026-000814" });
    await typeAmount(use.getByLabel("Amount"), "4850");
    await use.getByLabel("Bill of entry").fill("BE-7781234");
    await use.getByRole("button", { name: "Use against an import" }).click();
    await expect(page.getByText("Scrip used").first()).toBeVisible();

    await page.getByRole("button", { name: "Actions for RODTEP-SCRIP-2026-000814" }).click();
    await page.getByRole("menuitem", { name: "Transfer" }).click();
    const transfer = page.getByRole("dialog", { name: /Transfer RODTEP-SCRIP-2026-000814/ });
    await typeAmount(transfer.getByLabel("Amount"), "10000");
    await transfer.getByRole("textbox", { name: "Sold to" }).fill("Coastal Imports Pvt Ltd");
    await typeAmount(transfer.getByLabel("Price received"), "9700");
    await expect(transfer.getByText(/97(\.0)?%/)).toBeVisible();
    await transfer.getByRole("button", { name: "Transfer" }).click();
    await expect(page.getByText("Scrip transferred").first()).toBeVisible();
  });

  test("an extension request is drafted for Approvals, never sent from here", async ({ page }) => {
    test.skip(cardTables(page), "desktop flow");
    await page.goto("/payments/realisation/requests?new=1");
    const dialog = page.getByRole("dialog", { name: "Request extension or write-off" });
    await dialog.getByRole("button", { name: "Draft the letter" }).click();
    await expect(dialog.getByText(/at least one|Choose/i).first()).toBeVisible();
    await dialog.getByRole("combobox", { name: "Shipping bills" }).click();
    await page.getByRole("option").first().click();
    await page.keyboard.press("Escape");
    await dialog.getByLabel("New deadline asked for").fill("30 Dec 2027");
    await dialog.getByLabel("New deadline asked for").press("Tab");
    await dialog.getByLabel("Reason").fill("Buyer's bank in Kenya holds the payment pending a compliance review.");
    await dialog.getByRole("button", { name: "Draft the letter" }).click();
    await expect(page.getByText(/drafted/).first()).toBeVisible();
    await expect(page.getByRole("row", { name: /Draft/ }).first()).toBeVisible();
  });

  test("an unmatched certificate opens Enter number with its number filled in", async ({ page }) => {
    test.skip(isPhone(page), "desktop flow");
    await page.goto("/payments/realisation/certificates");
    // Newest first: the first row is this certificate, and its issue date carries into the dialog.
    const dateCell = page.getByRole("row").nth(1).getByRole("cell").filter({ hasText: /^\d{1,2} \w{3,4} \d{4}$/ });
    const issued = (await dateCell.count()) ? (await dateCell.first().innerText()).trim() : null;
    await page.getByText("EBRC26ICIC000977").first().click();
    const dialog = page.getByRole("dialog", { name: /Enter .* number/ });
    await expect(dialog.getByRole("textbox").first()).toHaveValue("EBRC26ICIC000977");
    if (issued) await expect(dialog.getByRole("textbox").nth(1)).toHaveValue(issued);
    await expect(dialog.getByRole("button", { name: "Record certificate" })).toBeDisabled();
    await dialog.getByRole("button", { name: "Cancel" }).click();
    await expect(page).not.toHaveURL(/number=/, { timeout: 15_000 });
  });
});

test.describe("licences and the compliance calendar (LIC-01…03, CMP-01)", () => {
  test("link an export line to a licence", async ({ page }) => {
    test.skip(isPhone(page), "desktop flow");
    await page.goto("/licences/00000000-0000-4000-8022-000000000001");
    await page.getByRole("button", { name: "Link an export" }).first().click();
    const dialog = page.getByRole("dialog", { name: "Link to licence" });
    await dialog.getByLabel("Shipping bill number").fill("7338799");
    await typeAmount(dialog.getByLabel("Value"), "250000");
    await dialog.getByRole("button", { name: "Link line" }).click();
    await expect(page.getByText("Linked to the licence").first()).toBeVisible();
    await page.getByRole("tab", { name: /Links/ }).click();
    await expect(page.getByText(/7338799/).first()).toBeVisible();
  });

  test("calendar view and kind filters", async ({ page }) => {
    test.skip(isPhone(page), "the month grid is desktop only");
    await page.goto("/compliance");
    await page.getByRole("tab", { name: "Calendar" }).click();
    await expect(page).toHaveURL(/view=calendar/);
    await expect(page.getByText(/December 2026|January 2027/).first()).toBeVisible();
    await page.getByRole("tab", { name: "Agenda" }).click();
    await expect(page).not.toHaveURL(/view=calendar/);
    await page.getByRole("button", { name: "Scrip expires" }).click();
    await expect(page.getByText(/RODTEP-SCRIP-2025-009120/).filter({ visible: true }).first()).toBeVisible();
    await expect(page.getByText("IEC annual update").filter({ visible: true })).toHaveCount(0);
    // The other kinds stay on offer while one is picked.
    await expect(page.getByRole("button", { name: "Registration renewal" })).toBeVisible();
  });
});

test.describe("settings, AI off, roles, missing records", () => {
  test("payment settings save and switching reminders off disables drafting", async ({ page }) => {
    test.skip(isPhone(page), "desktop flow");
    await page.goto("/payments/reminders");
    await page.locator("main").getByRole("button", { name: /More/ }).first().click();
    await page.getByRole("menuitem").first().click();
    const dialog = page.getByRole("dialog", { name: "Payment settings" });
    await dialog.getByRole("switch", { name: "Draft payment reminders" }).click();
    await dialog.getByRole("button", { name: "Save settings" }).click();
    await expect(dialog).toBeHidden();
    await expect(page.getByText(/Reminders are switched off/).first()).toBeVisible();
  });

  test("AI off: a bank advice link opens the manual form with a note", async ({ page }) => {
    await as(page, "demo_owner", { ef_mock_ai: "off" });
    await page.goto("/payments/receipts?advice=msg-1");
    const drawer = page.getByRole("dialog", { name: "Record payment" });
    await expect(drawer.getByText(/AI reading is off/)).toBeVisible();
    await expect(drawer.getByLabel("Amount received")).toHaveValue("");
  });

  test("an admin reads money but cannot change it", async ({ page }) => {
    await as(page, "demo_admin");
    await page.goto("/payments/invoices/00000000-0000-4000-8004-000000005002");
    await expect(page.getByText("Still owed").first()).toBeVisible();
    await expect(page.getByRole("button", { name: "Record payment" })).toHaveCount(0);
    await expect(page.getByRole("button", { name: "Credit note" })).toHaveCount(0);
  });

  test("a missing invoice says so and offers the way back", async ({ page }) => {
    await page.goto("/payments/invoices/00000000-0000-4000-8004-999999999999");
    await expect(page.getByText("This record doesn't exist")).toBeVisible();
    await page.getByRole("link", { name: "Invoices" }).last().click();
    await expect(page).toHaveURL(/\/payments\/invoices$/);
  });
});

test.describe("layout at tablet and laptop widths", () => {
  test("money tables fit their box at 768, 1024 and 1280", async ({ page }) => {
    test.skip(isPhone(page), "phones get cards");
    test.setTimeout(240_000);
    const paths = ["/payments/invoices", "/payments/receipts", "/payments/reminders", "/payments/forwards", "/payments/costs", "/payments/realisation", "/payments/realisation/irm", "/payments/realisation/certificates", "/payments/incentives", "/payments/incentives/scrips", "/licences", "/payments/ageing"];
    for (const width of [768, 1024, 1280]) {
      await page.setViewportSize({ width, height: 900 });
      for (const path of paths) {
        await page.goto(path);
        await expect(page.locator("[data-screen]").first()).toBeVisible();
        await page.waitForTimeout(500);
        expect(await clippedRegions(page), `${path} at ${width}`).toEqual([]);
        await noHorizontalScroll(page);
      }
    }
  });

  test("ageing: below the room for both, a switch picks days late or secured", async ({ page }) => {
    test.skip(isPhone(page), "desktop table");
    await page.setViewportSize({ width: 1280, height: 900 });
    await page.goto("/payments/ageing");
    const table = page.getByRole("region", { name: "Receivables ageing" });
    await expect(table.getByRole("columnheader", { name: "Over 90 days late" })).toBeVisible();
    await expect(table.getByRole("columnheader", { name: "Secured" })).toHaveCount(0);
    await page.getByRole("tab", { name: "Secured or not" }).click();
    await expect(page).toHaveURL(/cols=security/);
    await expect(table.getByRole("columnheader", { name: "Unsecured" })).toBeVisible();
    await page.setViewportSize({ width: 1920, height: 1080 });
    await expect(table.getByRole("columnheader", { name: "Over 90 days late" })).toBeVisible();
    await expect(table.getByRole("columnheader", { name: "Unsecured" })).toBeVisible();
  });
});
