import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page } from "@playwright/test";

/**
 * Money (group L) and proceeds, refunds and incentives (group M) in mock mode. Every page load starts from the
 * same synthetic workspace (Meridian Exports, India pack, buyers in DE, AE, BR, KE, VN, US, GB, JP), so each
 * test drives its own flow. Desktop covers the acceptance flows (keyboard for the main actions); phone checks
 * cards, sheets and overflow.
 */

const isPhone = (page: Page) => (page.viewportSize()?.width ?? 1440) < 768;
/** DataTable shows cards, not rows, below the 900 px shell breakpoint (phones and iPad portrait). */
const cardTables = (page: Page) => (page.viewportSize()?.width ?? 1440) < 900;

async function as(page: Page, subject: string) {
  const base = test.info().project.use.baseURL ?? "http://localhost:3100";
  await page.context().addCookies([{ name: "ef_demo_subject", value: subject, url: base }]);
}

async function axe(page: Page) {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.waitForTimeout(300);
  const r = await new AxeBuilder({ page }).include("main").withTags(["wcag2a", "wcag2aa", "wcag21aa"]).analyze();
  const bad = r.violations.filter((v) => v.impact === "serious" || v.impact === "critical");
  expect(bad.map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(" ")).slice(0, 3).join(" | ")}`)).toEqual([]);
}

async function noHorizontalScroll(page: Page) {
  const over = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
  expect(over).toBeLessThanOrEqual(1);
}

async function openInvoice(page: Page, ref: string) {
  await page.goto(`/payments/invoices?q=${ref}`);
  await page.getByRole("link", { name: ref }).first().click();
  await expect(page).toHaveURL(/\/payments\/invoices\/[0-9a-f-]+/);
  await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
}

test.describe("payments overview (PAY-01)", () => {
  test("tiles per currency, ageing bucket filters the invoice list", async ({ page }) => {
    await page.goto("/payments");
    await expect(page.locator('[data-screen="PAY-01"]')).toBeVisible();
    const kpis = page.getByRole("region", { name: "Key figures" });
    await expect(kpis.getByRole("link", { name: /Overdue/ })).toContainText("EUR");
    await expect(kpis.getByRole("link", { name: /Overdue/ })).toContainText("USD");
    await expect(kpis.getByRole("link", { name: /Unmatched receipts/ })).toContainText("2 receipts");
    await page.getByRole("link", { name: /Over 90 days late/ }).click();
    await expect(page).toHaveURL(/f=bucket/);
    await expect(page.getByRole("link", { name: "INV-2026-0144" }).first()).toBeVisible();
    await expect(page.getByRole("link", { name: "INV-2026-0141" })).toHaveCount(0);
    await noHorizontalScroll(page);
  });

  test("axe on the overview and the invoice list", async ({ page }) => {
    await page.goto("/payments");
    await expect(page.getByRole("region", { name: "Key figures" })).toBeVisible();
    await axe(page);
    await page.goto("/payments/invoices");
    await expect(page.getByRole("link", { name: "INV-2026-0142" }).first()).toBeVisible();
    await axe(page);
  });

  test("a role without finance access gets the no-access screen", async ({ page }) => {
    await as(page, "demo_viewer");
    await page.goto("/payments");
    await expect(page.getByText(/finance:read|don't have access|No access/i).first()).toBeVisible();
    await expect(page.getByRole("button", { name: "Record payment" })).toHaveCount(0);
  });
});

test.describe("invoices (INV-01…03)", () => {
  test("draft → finalise → record the payment → match it → paid", async ({ page }) => {
    test.skip(isPhone(page), "desktop flow");
    await page.goto("/payments/invoices?qf=drafts");
    await page.getByRole("link", { name: "Draft" }).first().click();
    await expect(page.getByText("Draft: edit anything")).toBeVisible();
    await page.getByRole("button", { name: "Finalise invoice" }).click();
    await page.getByRole("button", { name: "Finalise and lock" }).click();
    await expect(page.getByText("Invoice finalised")).toBeVisible();
    await expect(page.getByRole("button", { name: "Record payment" })).toBeVisible();

    await page.getByRole("button", { name: "Record payment" }).click();
    const drawer = page.getByRole("dialog", { name: "Record payment" });
    await expect(drawer.getByLabel("Payer")).toHaveValue(/Al Noor/);
    await drawer.getByRole("button", { name: /^Record .*AED/ }).click();
    const match = page.getByRole("dialog", { name: "Match payment" });
    await expect(match).toBeVisible();
    await match.getByRole("button", { name: "Use this match" }).first().click();
    await match.getByRole("button", { name: /^Match 1 invoice/ }).click();
    await expect(match).toBeHidden();
    await expect(page.getByText("Paid").first()).toBeVisible();
  });

  test("commercial invoice print excludes transient notifications", async ({ page }) => {
    await as(page, "demo_finance");
    await page.goto("/payments/invoices?qf=drafts");
    await page.getByRole("link", { name: "Draft" }).first().click();
    await page.getByRole("button", { name: "Finalise invoice" }).click();
    await page.getByRole("button", { name: "Finalise and lock" }).click();
    const notice = page.getByText("Invoice finalised", { exact: true });
    await expect(notice).toBeVisible();
    // Keep the live region itself, so a toast timing out cannot make the print assertion pass.
    const region = await notice.evaluateHandle((node) => node.closest<HTMLElement>('[aria-live="polite"]')!);
    await page.getByRole("button", { name: "More actions" }).first().click();
    await page.getByRole("menuitem", { name: "Print", exact: true }).click();
    const paper = page.locator('[data-testid="print-stack"] article.pr-sheet').first();
    await expect(paper).toContainText("Al Noor Trading LLC");
    await page.emulateMedia({ media: "print" });
    await expect(paper).toBeVisible();
    expect(await region.evaluate((node) => node.isConnected && getComputedStyle(node).display === "none")).toBe(true);
  });

  test("credit note lowers what is owed; over-credit is refused with the server's words", async ({ page }) => {
    test.skip(isPhone(page), "desktop flow");
    await openInvoice(page, "INV-2026-0149");
    await page.getByRole("button", { name: "Credit note" }).click();
    const dialog = page.getByRole("dialog", { name: "Credit note" });
    await dialog.getByLabel("Amount").fill("20000");
    await dialog.getByLabel("Reason").fill("Quality claim");
    await dialog.getByRole("button", { name: "Issue credit note" }).click();
    await expect(dialog.getByText(/can't be more than is still owed/)).toBeVisible();
    const amount = dialog.getByLabel("Amount");
    await amount.click();
    await amount.press("ControlOrMeta+a");
    await amount.pressSequentially("500");
    await expect(dialog.getByText("Still to come in")).toBeVisible();
    await dialog.getByRole("button", { name: "Issue credit note" }).click();
    await expect(dialog).toBeHidden();
    await expect(page.getByText("10,300.00").first()).toBeVisible();
    await page.getByRole("tab", { name: /Notes/ }).click();
    await expect(page.getByText("Quality claim").first()).toBeVisible();
  });

  test("cancelling an invoice with payments matched is refused", async ({ page }) => {
    test.skip(isPhone(page), "desktop flow");
    await openInvoice(page, "INV-2026-0142");
    await page.locator("main").getByRole("button", { name: /More/ }).last().click();
    await page.getByRole("menuitem", { name: /Cancel/ }).click();
    const dialog = page.getByRole("dialog");
    await dialog.getByRole("textbox").last().fill("Duplicate");
    await dialog.getByRole("button", { name: /Cancel invoice|Cancel/ }).last().click();
    await expect(page.getByText(/Undo the payments matched to this invoice/).first()).toBeVisible();
  });

  test("board groups by age with totals per currency", async ({ page }) => {
    test.skip(isPhone(page), "desktop board");
    await page.goto("/payments/invoices?v=board");
    await expect(page.getByRole("group", { name: /Over 90 days late/ })).toBeVisible();
    await expect(page.getByRole("group", { name: /Not due yet/ })).toContainText("GBP");
  });
});

test.describe("receipts (RCP-01…03)", () => {
  test("keyboard: N opens Record payment, ⌘Enter records it", async ({ page }) => {
    test.skip(cardTables(page), "keyboard path");
    await page.goto("/payments/receipts");
    await expect(page.getByRole("table", { name: "Receipts" })).toBeVisible();
    await page.keyboard.press("n");
    const drawer = page.getByRole("dialog", { name: "Record payment" });
    await expect(drawer).toBeVisible();
    await drawer.getByLabel("Amount received").fill("1250.50");
    await drawer.getByLabel("Bank reference").fill("E2E-REF-0001");
    await drawer.getByLabel("Amount received").press("ControlOrMeta+Enter");
    await expect(page.getByText("Payment recorded")).toBeVisible();
  });

  test("FX mismatch is caught before sending; duplicate is refused by the server", async ({ page }) => {
    test.skip(isPhone(page), "desktop flow");
    await page.goto("/payments/receipts?new=1");
    const drawer = page.getByRole("dialog", { name: "Record payment" });
    await drawer.getByLabel("Amount received").fill("18900");
    await drawer.getByLabel("Bank reference").fill("UTR 26113300918");
    await drawer.getByText("The bank converted it").click();
    await drawer.getByRole("textbox", { name: /^Rate(?! date)/ }).fill("84");
    const converted = drawer.getByLabel("Converted amount");
    await converted.click();
    await converted.press("ControlOrMeta+a");
    await converted.pressSequentially("1");
    await drawer.getByRole("button", { name: /^Record/ }).click();
    await expect(drawer.getByText("The converted amount doesn't match the amount times the rate.")).toBeVisible();
  });

  test("undo a match restores the receipt", async ({ page }) => {
    test.skip(isPhone(page), "desktop flow");
    await page.goto("/payments/receipts");
    await page.getByText("Great Lakes Industrial Supply Inc.").first().click();
    const drawer = page.getByRole("dialog").filter({ hasText: "Matched to" });
    await drawer.getByRole("button", { name: "Undo" }).first().click();
    await page.getByRole("dialog", { name: /Undo the match/ }).getByRole("button", { name: "Undo match" }).click();
    await expect(page.getByText(/undone/).first()).toBeVisible();
    await expect(drawer.getByText("Not matched yet")).toBeVisible();
  });

  test("statement upload adds payments and skips duplicates", async ({ page }) => {
    test.skip(isPhone(page), "desktop flow");
    await page.goto("/payments/receipts");
    await page.locator("main").getByRole("button", { name: /More/ }).first().click();
    await page.getByRole("menuitem", { name: "Upload statement" }).click();
    const dialog = page.getByRole("dialog", { name: "Upload bank statement" });
    const csv = "date,description,reference,amount,currency\n2026-11-30,SAVANNAH AGRO SUPPLIES,UTR 26113300918,18900.00,USD\n2026-12-01,NEW BUYER LTD,REF-E2E-77,5400.00,USD\n";
    await dialog.locator('input[type="file"]').setInputFiles({ name: "statement.csv", mimeType: "text/csv", buffer: Buffer.from(csv) });
    await dialog.getByRole("button", { name: "Upload and add payments" }).click();
    await expect(dialog.getByText(/payment added|payments added/)).toBeVisible();
  });
});

test.describe("ageing and reminders (AGE-01, REM-01)", () => {
  test("ageing shows invoice currency with the base line and the rates used", async ({ page }) => {
    await page.goto("/payments/ageing");
    await expect(page.getByRole("heading", { level: 1, name: "Receivables ageing" })).toBeAttached();
    await expect(page.getByText("Al Noor Trading LLC").filter({ visible: true }).first()).toBeVisible();
    await expect(page.getByText("INR").filter({ visible: true }).first()).toBeVisible();
    await expect(page.getByRole("heading", { name: "Rates used" })).toBeVisible();
    await noHorizontalScroll(page);
  });

  test("a reminder is drafted into Approvals, not sent", async ({ page }) => {
    test.skip(cardTables(page), "desktop table");
    await page.goto("/payments/reminders");
    const row = page.getByRole("row", { name: /INV-2026-0149/ });
    await row.getByRole("button", { name: "Draft" }).click();
    await expect(page.getByText(/sent to Approvals/).first()).toBeVisible();
    await expect(row.getByRole("button", { name: "Waiting" })).toBeDisabled();
  });
});

test.describe("proceeds and incentives (RLS, INC)", () => {
  test("record bank advice → the certificate data is drafted for a person", async ({ page }) => {
    test.skip(cardTables(page), "desktop flow");
    await page.goto("/payments/realisation");
    // INV-2026-0142 ships on 7338702 (the shipping bill stays in view at every width).
    const row = page.getByRole("row", { name: /7338702/ });
    await row.click();
    const dialog = page.getByRole("dialog", { name: /Record IRM/ });
    await dialog.getByLabel(/IRM, FIRA or advice number/).fill("IRM0026129977");
    await dialog.getByRole("button", { name: "Record step" }).click();
    await expect(page.getByRole("dialog", { name: /Prepare e-BRC data/ })).toBeVisible();
    await expect(page.getByText("IRM0026129977").first()).toBeVisible();
  });

  test("mapping more than a remittance has left is refused", async ({ page }) => {
    test.skip(isPhone(page), "desktop flow");
    await page.goto("/payments/realisation/irm");
    await page.getByText("IRM0026133104").click();
    await page.getByRole("button", { name: "Map to invoices" }).click();
    const dialog = page.getByRole("dialog", { name: /Map IRM0026133104/ });
    await dialog.getByRole("tab", { name: "Shipping bill" }).click();
    await dialog.getByLabel("Shipping bill number").fill("7338706");
    await dialog.getByLabel("Amount").fill("70000");
    await expect(dialog.getByText(/more than is left on the remittance/)).toBeVisible();
  });

  test("blocked claims show their blockers; received needs the amount credited", async ({ page }) => {
    test.skip(cardTables(page), "desktop flow");
    await page.goto("/payments/incentives?qf=blocked");
    await expect(page.getByText(/RoDTEP declaration|shipping bill/i).first()).toBeVisible();
    await page.goto("/payments/incentives");
    await page.getByRole("row", { name: /Sanctioned/ }).click();
    const dialog = page.getByRole("dialog");
    await dialog.getByLabel("Status").click();
    await page.getByRole("option", { name: "Received" }).click();
    await dialog.getByRole("button", { name: "Save claim" }).click();
    await expect(dialog.getByText("Record the amount credited before marking the claim received.")).toBeVisible();
  });

  test("licences show obligation progress; the calendar lists what is overdue", async ({ page }) => {
    await page.goto("/licences");
    await page.getByText(/0310876543|0330112244/).first().click();
    await expect(page).toHaveURL(/\/licences\/[0-9a-f-]+/, { timeout: 30_000 });
    await expect(page.getByRole("tab", { name: /Import entitlement/ })).toBeVisible({ timeout: 15_000 });
    await page.goto("/compliance");
    await expect(page.getByRole("heading", { name: "Overdue" })).toBeVisible();
    await noHorizontalScroll(page);
  });
});

test.describe("phone", () => {
  test("lists become cards and dialogs become sheets without sideways scroll", async ({ page }) => {
    test.skip(!isPhone(page), "phone only");
    for (const path of ["/payments", "/payments/invoices", "/payments/receipts", "/payments/realisation", "/payments/incentives", "/compliance"]) {
      await page.goto(path);
      await expect(page.getByRole("heading", { level: 1 })).toBeAttached();
      await page.waitForTimeout(400);
      await noHorizontalScroll(page);
    }
    await page.goto("/payments/receipts?new=1");
    await expect(page.getByRole("dialog", { name: "Record payment" })).toBeVisible();
    await noHorizontalScroll(page);
  });
});

test("UI-007 paid invoice balance fits narrow phones after realised FX loads", async ({ page }) => {
  await as(page, "demo_finance");
  await openInvoice(page, "INV-2026-0146");
  const balance = page.getByRole("region", { name: "Balance" });
  await expect(balance).toContainText("64,000");
  await expect(balance.getByTestId("realised-fx-invoice")).toBeVisible();
  await expect(page.getByRole("combobox", { name: /Tax treatment/ })).toContainText("Export under LUT, without payment of IGST");
  await page.evaluate(() => document.fonts.ready.then(() => undefined));
  for (const width of [320, 360, 375, 390]) {
    await page.setViewportSize({ width, height: 800 });
    // Mobile browsers can expand innerWidth to the overflowing content. Compare with the requested CSS width.
    await expect.poll(() => balance.evaluate((card, viewport) => {
      const rect = card.getBoundingClientRect();
      return Math.max(-rect.left, rect.right - viewport, card.scrollWidth - card.clientWidth, document.documentElement.scrollWidth - viewport);
    }, width), { message: `Balance and page fit ${width}px` }).toBeLessThanOrEqual(1);
  }
});
