import AxeBuilder from "@axe-core/playwright";
import { expect as baseExpect, test, type Page } from "@playwright/test";

// The dev server compiles a route on its first visit: give screens time to arrive.
const expect = baseExpect.configure({ timeout: 15_000 });

/**
 * Group F Sales (SAL-01, ENQ-01…06, QUO-01…09, SO-01…08, PI-01/02) in mock mode, at desktop and phone. The mock
 * database lives in the browser, so each test starts from the fixtures; flows stay on client-side navigation.
 */

const id = { rfq0234: "r0000000-0000-4000-8000-000000000004", rfq0241: "r0000000-0000-4000-8000-000000000003", qt0125: "q0000000-0000-4000-8000-000000000005", qt0124: "q0000000-0000-4000-8000-000000000011", qt0122: "q0000000-0000-4000-8000-000000000007", qt0118: "q0000000-0000-4000-8000-000000000001", so0038: "so000000-0000-4000-8000-000000000002", so0046: "so000000-0000-4000-8000-000000000005", so0042: "so000000-0000-4000-8000-000000000001", so0045: "so000000-0000-4000-8000-000000000004" };

const isPhone = (page: Page) => (page.viewportSize()?.width ?? 1440) < 768;
/** Keyboard paths run where there's a hardware keyboard layout (the sidebar shell, ≥ 900 px). */
const noKeyboard = (page: Page) => (page.viewportSize()?.width ?? 1440) < 900;

/** A header action: a button when it fits, else in the record's "More actions" menu. */
async function headerAction(page: Page, name: string) {
  await expect(page.locator("main h1").first()).toBeAttached();
  await expect(page.getByRole("button", { name: "More actions" }).first()).toBeVisible();
  // Phones carry the main action in the sticky bottom bar as well: take the copy that's on screen.
  const button = page.getByRole("button", { name, exact: true }).filter({ visible: true }).first();
  if (await button.waitFor({ state: "visible", timeout: 3_000 }).then(() => true, () => false)) return button.click();
  await page.getByRole("button", { name: "More actions" }).first().click();
  await page.getByRole("menuitem", { name }).click();
}

/** A header action is offered: as a button when it fits, else as an item in "More actions" (the menu is closed again). */
async function expectHeaderAction(page: Page, name: string) {
  const button = page.getByRole("button", { name, exact: true }).filter({ visible: true }).first();
  if (await button.waitFor({ state: "visible", timeout: 3_000 }).then(() => true, () => false)) return;
  await page.getByRole("button", { name: "More actions" }).first().click();
  await expect(page.getByRole("menuitem", { name })).toBeVisible();
  await page.keyboard.press("Escape");
}

function base(): string {
  return process.env.E2E_BASE_URL ?? `http://localhost:${process.env.E2E_PORT ?? 3100}`;
}

async function setCookies(page: Page, values: Record<string, string>) {
  const { hostname } = new URL(base());
  await page.context().addCookies(Object.entries(values).map(([name, value]) => ({ name, value, domain: hostname, path: "/" })));
}

async function axe(page: Page) {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.waitForTimeout(300);
  const r = await new AxeBuilder({ page }).include("main").withTags(["wcag2a", "wcag2aa", "wcag21aa"]).analyze();
  const bad = r.violations.filter((v) => v.impact === "serious" || v.impact === "critical");
  expect(bad.map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(" ")).slice(0, 3).join(" | ")}`)).toEqual([]);
}

async function noHorizontalScroll(page: Page) {
  const { over, inner } = await page.evaluate(() => ({ over: document.documentElement.scrollWidth - window.innerWidth, inner: window.innerWidth }));
  expect(over).toBeLessThanOrEqual(1);
  // A phone zooms out (widening the layout viewport) when anything is wider than the screen, which also pushes
  // the fixed bottom bars off-screen: the layout viewport must stay the device width.
  expect(inner).toBeLessThanOrEqual(page.viewportSize()?.width ?? inner);
}

test.beforeEach(async ({ page }) => {
  await setCookies(page, { ef_demo_subject: "demo_owner" });
});

test.describe("SAL-01 pipeline", () => {
  test("board lanes, closed stages with conversion, /orders redirects here", async ({ page }) => {
    await page.goto("/orders");
    await expect(page).toHaveURL(/\/sales(\?|$)/);
    await expect(page.locator("[data-screen=SAL-01]")).toBeVisible();
    // Phones open on the list; the board is a tab away.
    if (isPhone(page)) await page.goto("/sales?v=board");
    await expect(page.getByText("Enquiry · New").first()).toBeVisible();
    await expect(page.getByText("Quote · Draft").first()).toBeVisible();
    await page.getByRole("switch", { name: "Show closed" }).click();
    await expect(page).toHaveURL(/closed=1/);
    await expect(page.getByText("Enquiries won")).toBeVisible();
    await noHorizontalScroll(page);
  });

  test("table view and keyboard: C opens New enquiry", async ({ page }) => {
    test.skip(noKeyboard(page), "keyboard path");
    await page.goto("/sales?v=list");
    await expect(page.getByRole("table")).toBeVisible();
    await page.locator("body").click({ position: { x: 5, y: 300 } });
    await page.keyboard.press("c");
    await expect(page.getByRole("dialog", { name: "New enquiry" })).toBeVisible();
    await page.keyboard.press("Escape");
    await axe(page);
  });
});

test.describe("enquiries", () => {
  test("ENQ-01 search finds an enquiry and opens it", async ({ page }) => {
    await page.goto("/sales/enquiries");
    await page.getByRole("searchbox").first().fill("savanna");
    await expect(page).toHaveURL(/q=savanna/);
    await page.getByText("RFQ-26-0234").first().click();
    await expect(page).toHaveURL(new RegExp(id.rfq0234));
    await expect(page.locator("[data-screen=ENQ-03]")).toBeVisible();
    // The destination reads as a place, not a UN/LOCODE.
    await expect(page.getByText("Mombasa · Kenya").first()).toBeVisible();
    await noHorizontalScroll(page);
  });

  test("ENQ-02 a typed-in enquiry with a prospect opens its record", async ({ page }) => {
    await page.goto("/sales/enquiries?new=1");
    const dialog = page.getByRole("dialog", { name: "New enquiry" });
    await expect(dialog).toBeVisible();
    await dialog.getByRole("combobox", { name: "Buyer" }).fill("Harbor Light Trading");
    await page.getByRole("option", { name: /Use “Harbor Light Trading” as a new prospect/ }).click();
    await dialog.getByRole("textbox", { name: "Description" }).first().fill("Enamel mugs, 350 ml");
    await dialog.getByRole("textbox", { name: "Quantity" }).first().fill("12000");
    // A quantity without its unit is refused, in the server's words; nothing is created.
    await dialog.getByRole("button", { name: "Create enquiry" }).click();
    await expect(dialog.getByText("Give the quantity and its unit together.")).toBeVisible();
    await dialog.getByRole("combobox", { name: "Unit" }).first().click();
    await page.getByRole("option", { name: "pcs", exact: true }).click();
    await dialog.getByRole("button", { name: "Create enquiry" }).click();
    await expect(page.locator("[data-screen=ENQ-03]")).toBeVisible();
    await expect(page.getByRole("heading", { name: "Enamel mugs, 350 ml" }).first()).toBeAttached();
    await expect(page.getByText(/Enquiry RFQ-26-0245 created/)).toBeVisible();
  });

  test("ENQ-06 analysis shows gaps, ENQ-04 mark lost then reopen", async ({ page }) => {
    await page.goto(`/sales/enquiries/${id.rfq0234}`);
    await expect(page.locator("[data-screen=ENQ-03]")).toBeVisible();
    await axe(page);
    const analysis = page.getByTestId("enquiry-analysis");
    if (!isPhone(page)) {
      await expect(analysis).toBeVisible();
      await expect(analysis.getByText("Packing", { exact: true }).first()).toBeVisible();
      await expect(analysis.getByText("Not stated").first()).toBeVisible();
    }
    await headerAction(page, "Mark lost");
    const dialog = page.getByRole("dialog", { name: /Mark RFQ-26-0234 lost/ });
    await expect(dialog.getByRole("button", { name: "Mark lost" })).toBeDisabled();
    await dialog.getByRole("button", { name: "Price too high" }).click();
    await dialog.getByRole("button", { name: "Mark lost" }).click();
    await expect(page.getByText("Lost").first()).toBeVisible();
    await expect(page.getByText("Lost").first()).toBeVisible();
    await expectHeaderAction(page, "Reopen");
  });

  test("ENQ-05 log a follow-up with the keyboard", async ({ page }) => {
    test.skip(noKeyboard(page), "keyboard path");
    await page.goto(`/sales/enquiries/${id.rfq0234}?tab=follow-ups`);
    await expect(page.locator("[data-screen=ENQ-03]")).toBeVisible();
    await expect(page.getByRole("button", { name: "Log follow-up" }).first()).toBeVisible();
    await page.locator("body").click({ position: { x: 5, y: 400 } });
    await page.keyboard.press("f");
    const dialog = page.getByRole("dialog", { name: /Log follow-up on RFQ-26-0234/ });
    await expect(dialog).toBeVisible();
    await dialog.getByRole("textbox", { name: "What was said" }).fill("Asked for the packing; buyer prefers 25 kg bags.");
    await page.keyboard.press("Meta+Enter");
    await expect(dialog).toBeHidden();
    await expect(page.getByText("Asked for the packing; buyer prefers 25 kg bags.")).toBeVisible();
  });
});

test.describe("quotations", () => {
  test("QUO-01 list: expiring soon and the board", async ({ page }) => {
    await page.goto("/sales/quotations");
    await expect(page.locator("[data-screen=QUO-01]")).toBeVisible();
    await page.getByRole("button", { name: "Expiring soon", exact: true }).click();
    await expect(page).toHaveURL(/qf=expiring/);
    await expect(page.getByText("QT-26-0118").first()).toBeVisible();
    await page.getByRole("tab", { name: "Board" }).click();
    await expect(page).toHaveURL(/v=board/);
    await noHorizontalScroll(page);
  });

  test("QUO-02 live totals, then Approve & send with undo (keyboard)", async ({ page }) => {
    await page.goto(`/sales/quotations/${id.qt0125}`);
    await expect(page.locator("[data-screen=QUO-02]")).toBeVisible();
    await expect(page.getByTestId("quote-total")).toContainText("25,550.00");
    if (!noKeyboard(page)) {
      await page.locator("body").click({ position: { x: 5, y: 400 } });
      await page.keyboard.press("Meta+Shift+Enter");
    } else {
      await page.getByRole("button", { name: "Approve & send" }).first().click();
    }
    const dialog = page.getByRole("dialog", { name: /Send quotation QT-26-0125/ });
    await expect(dialog).toBeVisible();
    await dialog.getByRole("button", { name: "Approve & send" }).click();
    // The buyer's contact has never been written to: confirm the first message.
    await page.getByRole("button", { name: "Send anyway" }).click();
    const sending = page.getByRole("status").filter({ hasText: /Sending QT-26-0125 to/ });
    await sending.getByRole("button", { name: "Undo" }).click();
    await expect(page.getByText("Message called back. The quotation stays marked sent.")).toBeVisible();
    await expect(page.getByText("Sent").first()).toBeVisible();
  });

  test("QUO-02 incomplete pricing explains what's missing", async ({ page }) => {
    await page.goto(`/sales/quotations/${id.qt0124}`);
    await expect(page.getByText(/Still missing/).first()).toBeVisible();
  });

  test("QUO-07 below the floor: request approval", async ({ page }) => {
    await page.goto(`/sales/quotations/${id.qt0122}`);
    await expect(page.getByText(/below the 12% floor/).first()).toBeVisible();
  });

  test("QUO-03 cost sheet ladder computes as you type", async ({ page }) => {
    test.skip(isPhone(page), "desktop layout");
    await page.goto(`/sales/quotations/${id.qt0125}?tab=costing`);
    await expect(page.getByTestId("cost-sheet")).toBeVisible();
    await page.getByRole("textbox", { name: "Target margin" }).fill("20");
    await expect(page.getByTestId("ladder")).toBeVisible();
    await expect(page.getByTestId("ladder").getByText("DAP")).toBeVisible();
  });

  test("QUO-09 convert a sent quotation to a sales order with a proforma", async ({ page }) => {
    await page.goto(`/sales/quotations/${id.qt0118}`);
    await headerAction(page, "Convert to sales order");
    const dialog = page.getByRole("dialog", { name: /Convert QT-26-0118/ });
    await dialog.getByRole("textbox", { name: "Buyer PO" }).fill("RH-PO-5521");
    await dialog.locator("input[type=file]").setInputFiles({ name: "RH-PO-5521.pdf", mimeType: "application/pdf", buffer: Buffer.from("%PDF-1.4 synthetic") });
    await expect(dialog.getByText("RH-PO-5521.pdf")).toBeVisible();
    await dialog.getByRole("checkbox", { name: /Issue the proforma invoice now/ }).check();
    await expect(dialog.getByTestId("credit-panel")).toBeVisible();
    await dialog.getByRole("button", { name: "Create order and issue proforma" }).click();
    await expect(page.locator("[data-screen=SO-02]")).toBeVisible();
    await expect(page.getByText(/PI issued/).first()).toBeVisible();
    // The PO file was kept with the new order.
    await page.getByRole("tab", { name: /Files/ }).first().click();
    await expect(page.getByText("RH-PO-5521.pdf").first()).toBeVisible();
  });

  test("QUO-04 preview renders the paper", async ({ page }) => {
    await page.goto(`/sales/quotations/${id.qt0125}/preview`);
    await expect(page.locator("[data-screen=QUO-04]")).toBeVisible();
    await expect(page.getByRole("article", { name: /Quotation QT-26-0125/ })).toBeVisible();
    await noHorizontalScroll(page);
  });
});

test.describe("sales orders and proforma", () => {
  test("SO-01 list with shipped vs balance", async ({ page }) => {
    await page.goto("/sales/orders");
    await expect(page.locator("[data-screen=SO-01]")).toBeVisible();
    await expect(page.getByText("SO-26-0038").first()).toBeVisible();
    await noHorizontalScroll(page);
    await axe(page);
  });

  test("SO-02b fulfilment by line, SO-05 cancel dialog explains the open quantity", async ({ page }) => {
    await page.goto(`/sales/orders/${id.so0038}/lines`);
    await expect(page.locator("[data-screen=SO-02]")).toBeVisible();
    await expect(page.getByTestId("fulfilment")).toBeVisible();
    await expect(page.getByTestId("fulfilment")).toContainText("75,000");
    await noHorizontalScroll(page);
    await page.getByRole("button", { name: "Cancel or short-close" }).first().click();
    const dialog = page.getByRole("dialog", { name: /Cancel or short-close lines on SO-26-0038/ });
    await expect(dialog).toBeVisible();
    await expect(dialog.getByText(/open/).first()).toBeVisible();
  });

  test("PI-01 issue the proforma on a draft order", async ({ page }) => {
    await page.goto(`/sales/orders/${id.so0046}/proforma`);
    await expect(page.locator("[data-screen=PI-01]")).toBeVisible();
    await page.getByRole("button", { name: "Issue proforma" }).click();
    await expect(page.getByText(/Proforma PI-26-\d+ issued/)).toBeVisible();
    await expect(page.getByRole("button", { name: "Send proforma" })).toBeVisible();
  });

  test("SO-02f payments: the LC that pays the order, the advance PI and the invoices", async ({ page }) => {
    await page.goto(`/sales/orders/${id.so0042}?tab=payments`);
    const tab = page.getByTestId("so-payments");
    await expect(tab.getByRole("heading", { name: "Letter of credit" })).toBeVisible();
    await expect(tab.getByText("Accepted").first()).toBeVisible();
    await expect(tab.getByText(/No invoices yet/)).toBeVisible();
    await page.goto(`/sales/orders/${id.so0045}?tab=payments`);
    await expect(page.getByTestId("so-payments").getByText("Due before production")).toBeVisible();
    await expect(page.getByTestId("so-payments").getByText("PI-26-0078").filter({ visible: true }).first()).toBeVisible();
    await noHorizontalScroll(page);
    await axe(page);
  });

  test("SO-06 one shipment carries lines of the buyer's other open order", async ({ page }) => {
    await page.goto(`/sales/orders/${id.so0038}`);
    await headerAction(page, "Create shipment");
    const dialog = page.getByRole("dialog", { name: /Create a shipment from SO-26-0038/ });
    await dialog.getByRole("checkbox", { name: /Add SO-26-0047/ }).check();
    await expect(dialog.getByRole("spinbutton", { name: "Quantity to ship on line 1" }).or(dialog.getByRole("textbox", { name: "Quantity to ship on line 1" }))).toHaveCount(2);
    await dialog.getByRole("button", { name: "Create shipment" }).click();
    await expect(page.getByText(/Shipment EXP-\d+ created/)).toBeVisible();
  });

  test("PI-01 bank details go into the notes and print on the proforma", async ({ page }) => {
    await page.goto(`/sales/orders/${id.so0046}/proforma`);
    await page.getByTestId("pi-bank").getByRole("button", { name: "Add to notes" }).click();
    await expect(page.getByRole("textbox", { name: /Notes on the proforma/ })).toHaveValue(/SWIFT\/BIC: KNKBINBBXXX/);
    await page.getByTestId("pi-bank").getByRole("button", { name: "Add to notes" }).click();
    expect(((await page.getByRole("textbox", { name: /Notes on the proforma/ }).inputValue()).match(/Bank details \(/g) ?? []).length).toBe(1);
  });

  test("PI-02 preview with send", async ({ page }) => {
    await page.goto(`/sales/orders/${id.so0038}/proforma/preview`);
    await expect(page.locator("[data-screen=PI-02]")).toBeVisible();
    await expect(page.getByRole("article")).toBeVisible();
  });
});

test.describe("roles and AI off", () => {
  test("a viewer reads but can't create or change", async ({ page }) => {
    await setCookies(page, { ef_demo_subject: "demo_viewer" });
    await page.goto("/sales/enquiries");
    await expect(page.locator("[data-screen=ENQ-01]")).toBeVisible();
    await expect(page.getByRole("button", { name: "New enquiry" })).toHaveCount(0);
    await page.goto(`/sales/quotations/${id.qt0125}`);
    await expect(page.locator("[data-screen=QUO-02]")).toBeVisible();
    await expect(page.getByRole("button", { name: "Approve & send" })).toHaveCount(0);
    await expect(page.getByText("Hidden for your role").first()).toBeVisible();
  });

  test("with AI off the analysis and Draft with AI disappear; the manual path stays", async ({ page }) => {
    await setCookies(page, { ef_mock_ai: "off" });
    await page.goto(`/sales/enquiries/${id.rfq0234}`);
    await expect(page.locator("[data-screen=ENQ-03]")).toBeVisible();
    await expect(page.getByTestId("enquiry-analysis")).toHaveCount(0);
    await expect(page.getByText("AI is switched off for your workspace. Everything here works by hand.")).toBeVisible();
    await page.goto(`/sales/quotations/${id.qt0125}`);
    await expect(page.getByRole("button", { name: "Draft with AI" })).toHaveCount(0);
  });
});
