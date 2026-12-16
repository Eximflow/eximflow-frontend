import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page } from "@playwright/test";

/**
 * Group G — Purchasing and stock (PO-01…PO-05, GRN-01, STK-01…03, QC-01, QC-02, RFQ-01), mock mode. Acceptance
 * flows from docs/frontend/modules/G-purchasing-stock.md at desktop and phone, keyboard paths for the main actions.
 */

const po = (n: number) => `00000041-0000-7000-8000-${n.toString(16).padStart(12, "0")}`;
const LOT_IPA = "00000064-0000-7000-8000-000000000001";

const isPhone = (page: Page) => (page.viewportSize()?.width ?? 1440) < 768;

function base(): string {
  return process.env.E2E_BASE_URL ?? `http://localhost:${process.env.E2E_PORT ?? 3100}`;
}

async function as(page: Page, subject: string) {
  const { hostname } = new URL(base());
  await page.context().addCookies([{ name: "ef_demo_subject", value: subject, domain: hostname, path: "/" }]);
}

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

test.describe("PO-01 purchase orders", () => {
  test("board shows Issued with per-currency totals", async ({ page }) => {
    await as(page, "demo_owner");
    await page.goto("/purchasing/orders?v=board");
    await expect(page.getByRole("group", { name: /^Issued, 2/ })).toBeVisible();
    await expect(page.getByText("95,33,250.00").or(page.getByText("9,533,250.00")).first()).toBeVisible();
  });

  test("a viewer sees amounts as Hidden for your role", async ({ page }) => {
    await as(page, "demo_viewer");
    await page.goto("/purchasing/orders");
    await expect(page.getByText("PO-26-0032").first()).toBeVisible();
    await expect(page.getByText("Hidden for your role").first()).toBeVisible();
    await expect(page.getByRole("link", { name: "New purchase order" })).toHaveCount(0);
  });

  test("list on phone: cards, no horizontal scroll; axe on desktop", async ({ page }) => {
    await as(page, "demo_owner");
    await page.goto("/purchasing/orders");
    await expect(page.getByText("PO-26-0031").first()).toBeVisible();
    if (isPhone(page)) await noHorizontalScroll(page);
    else await axe(page);
  });

  test("new purchase order: keyboard create with a line", async ({ page }) => {
    test.skip(isPhone(page), "grid entry on desktop");
    await as(page, "demo_owner");
    await page.goto("/purchasing/orders/new");
    await expect(page.getByRole("heading", { level: 1, name: "New purchase order" })).toBeVisible();
    await page.getByRole("button", { name: "Create draft purchase order" }).click();
    await expect(page.getByText("Choose the supplier")).toBeVisible();
  });
});

test.describe("PO-02 record", () => {
  test("a draft without a price says what's missing; entering it updates the total", async ({ page }) => {
    test.skip(isPhone(page), "grid entry on desktop");
    await as(page, "demo_owner");
    await page.goto(`/purchasing/orders/${po(9)}`);
    await expect(page.getByText(/Still missing: price on line 1/).first()).toBeVisible();
    const grid = page.getByRole("grid", { name: "Purchase order lines" });
    await grid.focus();
    for (let i = 0; i < 5; i++) await page.keyboard.press("ArrowRight");
    await page.keyboard.type("71.50");
    await page.keyboard.press("Enter");
    await expect(page.getByText("17,16,000.00").or(page.getByText("1,716,000.00")).first()).toBeVisible();
  });

  test("an issued order: acknowledgement moves it to Acknowledged", async ({ page }) => {
    await as(page, "demo_owner");
    await page.goto(`/purchasing/orders/${po(2)}`);
    await expect(page.getByText("Issued").first()).toBeVisible();
    await page.getByRole("button", { name: "Record acknowledgement" }).first().click();
    const dialog = page.getByRole("dialog", { name: /Record acknowledgement/ });
    await dialog.getByRole("button", { name: /Record and move to Acknowledged/ }).click();
    await expect(page.getByText("Acknowledged").first()).toBeVisible();
  });

  test("cancelling needs a reason, which then shows under the status", async ({ page }) => {
    await as(page, "demo_owner");
    await page.goto(`/purchasing/orders/${po(10)}`);
    await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
    // Narrow headers (phone, tablet) keep secondary actions in the more menu.
    const inline = page.getByRole("button", { name: "Cancel order" }).first();
    if (await inline.isVisible()) await inline.click();
    else {
      await page.getByRole("button", { name: "More actions", exact: true }).first().click();
      await page.getByRole("menuitem", { name: "Cancel order" }).click();
    }
    const dialog = page.getByRole("dialog", { name: "Cancel PO-26-0040?" });
    const confirm = dialog.getByRole("button", { name: "Cancel PO-26-0040" });
    await confirm.click();
    await expect(dialog.getByText("Say why, so colleagues know what happened.")).toBeVisible();
    await dialog.getByRole("button", { name: "Supplier can't supply" }).click();
    await confirm.click();
    await expect(page.getByText(/Cancelled: Supplier can't supply/).first()).toBeVisible();
  });

  test("receiving goods posts a receipt and lots", async ({ page }) => {
    await as(page, "demo_owner");
    await page.goto(`/purchasing/orders/${po(10)}?tab=receipts`);
    await page.getByRole("button", { name: "Receive goods" }).first().click();
    const dialog = page.getByRole("dialog", { name: "Receive goods" });
    await dialog.getByRole("combobox", { name: /Warehouse/ }).click();
    await page.getByRole("option").first().click();
    await dialog.getByRole("button", { name: /Post receipt/ }).click();
    await expect(page.getByText(/GRN-.* posted/).first()).toBeVisible();
  });

  async function openSupplierPreview(page: Page) {
    await as(page, "demo_owner");
    await page.goto(`/purchasing/orders/${po(2)}/preview`);
    if (isPhone(page)) await page.getByRole("radio", { name: "Preview" }).click();
  }

  test("tablet shows the supplier copy directly at the 768px document breakpoint", async ({ page }) => {
    await page.setViewportSize({ width: 768, height: 1024 });
    await openSupplierPreview(page);
    await expect(page.locator("main iframe[sandbox]").contentFrame().locator("body")).toContainText("PO-26-0032");
    await expect(page.getByRole("radio", { name: "Preview" })).toHaveCount(0);
  });

  test("preview and sandboxed supplier sheet pass separate accessibility checks", async ({ page }) => {
    await openSupplierPreview(page);
    const frame = page.locator("main iframe").first();
    await expect(frame).toBeVisible();
    const body = frame.contentFrame().locator("body");
    for (const text of ["Kerala Spice Growers Co-op", "PO-26-0032", "8,568,000.00"]) {
      await expect(body).toContainText(text);
    }
    const tags = ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"];
    const parent = await new AxeBuilder({ page }).exclude("iframe").withTags(tags).analyze();
    // Keep the application iframe sandboxed. Scan the same synthetic srcDoc in a fresh test page.
    const sheet = await page.context().newPage();
    try {
      await sheet.setContent((await frame.getAttribute("srcdoc"))!);
      const embedded = await new AxeBuilder({ page: sheet }).withTags(tags).analyze();
      for (const scan of [parent, embedded]) {
        expect(scan.passes.length).toBeGreaterThan(0);
        expect(scan.violations.filter((v) => v.impact === "serious" || v.impact === "critical").map((v) => [v.id, v.nodes.map((n) => n.target)])).toEqual([]);
      }
    } finally {
      await sheet.close();
    }
  });

  test("preview renders the supplier copy", async ({ page }) => {
    await as(page, "demo_owner");
    await page.goto(`/purchasing/orders/${po(2)}/preview`);
    await expect(page.getByRole("heading", { level: 1, name: /Purchase order PO-26-0032/ })).toBeVisible();
    await expect(page.getByRole("button", { name: "Send to supplier" })).toBeVisible();
  });
});

test.describe("stock and QC", () => {
  test("stock by product and by lot", async ({ page }) => {
    await as(page, "demo_owner");
    await page.goto("/stock");
    await expect(page.getByText("CHM-IPA-99").first()).toBeVisible();
    await page.getByRole("tab", { name: "By lot" }).click();
    await expect(page.getByText("IPA-2609-01").first()).toBeVisible();
    if (isPhone(page)) await noHorizontalScroll(page);
  });

  test("lot record: reserve with FEFO suggestion", async ({ page }) => {
    await as(page, "demo_owner");
    await page.goto(`/stock/lots/${LOT_IPA}`);
    await expect(page.getByRole("heading", { level: 1, name: "Isopropyl alcohol 99.9%" })).toBeVisible();
    await page.getByRole("button", { name: "Reserve stock" }).first().click();
    const dialog = page.getByRole("dialog", { name: "Reserve stock" });
    await dialog.getByRole("combobox", { name: /Sales order/ }).click();
    await page.getByRole("option", { name: /SO-26-0061/ }).click();
    // The order's line for this product (the backend reserves against lines).
    await dialog.getByRole("combobox", { name: /Line/ }).click();
    await page.getByRole("option", { name: /Isopropyl alcohol/ }).click();
    await dialog.getByLabel(/Quantity needed/).fill("1000");
    await dialog.getByRole("button", { name: "Suggest lots" }).click();
    await dialog.getByRole("button", { name: /Reserve from 1 lot/ }).click();
    await expect(page.getByText(/Reserved from 1 lot/).first()).toBeVisible();
  });

  test("lot record: holding needs a reason, then the lot can be released", async ({ page }) => {
    await as(page, "demo_owner");
    await page.goto(`/stock/lots/${LOT_IPA}`);
    await page.getByRole("tab", { name: "QC", exact: true }).click();
    await page.getByRole("combobox", { name: "Change status" }).click();
    await page.getByRole("option", { name: "On hold", exact: true }).click();
    const dialog = page.getByRole("dialog", { name: /to On hold/ });
    await dialog.getByRole("button", { name: "Change status" }).click();
    await expect(dialog.getByText("Say why the lot is on hold.", { exact: true })).toBeVisible();
    await dialog.getByLabel(/Reason for the hold/).fill("Recount of the drums");
    await dialog.getByRole("button", { name: "Change status" }).click();
    await expect(page.getByText("QC status is now On hold", { exact: true }).first()).toBeVisible();
    await expect(page.getByText("Recount of the drums", { exact: true }).first()).toBeVisible();
    await page.getByRole("combobox", { name: "Change status" }).click();
    await page.getByRole("option", { name: "Available", exact: true }).click();
    await page.getByRole("dialog", { name: /to Available/ }).getByRole("button", { name: "Change status" }).click();
    await expect(page.getByText("QC status is now Available", { exact: true }).first()).toBeVisible();
  });

  test("certificate of analysis: verdicts per parameter", async ({ page }) => {
    await as(page, "demo_owner");
    await page.goto(`/stock/lots/${LOT_IPA}/coa`);
    await expect(page.getByText("Within spec").first()).toBeVisible();
    if (!isPhone(page)) await expect(page.getByRole("button", { name: "Generate certificate" })).toBeEnabled();
  });

  test("goods receipts list and RFQ comparison", async ({ page }) => {
    await as(page, "demo_owner");
    await page.goto("/purchasing/receipts");
    await expect(page.getByRole("heading", { level: 1, name: "Goods receipts" })).toBeVisible();
    await page.goto("/purchasing/rfqs");
    await expect(page.getByText("RFQ-26-0001").first()).toBeVisible();
    await page.getByText("RFQ-26-0001").first().click();
    await expect(page.getByText("Best price").first()).toBeVisible();
  });
});

test.describe("audit flows", () => {
  test("new purchase order: a picked supplier and a typed SKU create a draft", async ({ page }) => {
    test.skip(isPhone(page), "grid entry on desktop");
    await as(page, "demo_owner");
    await page.goto("/purchasing/orders/new");
    await page.getByRole("combobox", { name: "Supplier" }).click();
    await page.getByRole("option", { name: /Mekong Textile/ }).click();
    const grid = page.getByRole("grid");
    await grid.getByRole("gridcell").first().click();
    await page.keyboard.type("CHM-IPA-99");
    await page.keyboard.press("Tab");
    // The typed SKU resolves to the product: description and unit fill themselves.
    await expect(grid.getByText("Isopropyl alcohol 99.9%")).toBeVisible();
    await page.keyboard.press("Tab");
    await page.keyboard.type("1000");
    await page.keyboard.press("Tab");
    await page.keyboard.press("Tab");
    await page.keyboard.press("Tab");
    await page.keyboard.type("90");
    await page.keyboard.press("Enter");
    await expect(page.getByText("90,000.00").first()).toBeVisible();
    await page.getByRole("button", { name: "Create draft purchase order" }).click();
    await expect(page.getByText(/created as a draft/)).toBeVisible();
    await expect(page).toHaveURL(/\/purchasing\/orders\/[0-9a-f-]{36}$/);
    await expect(page.getByText("Mekong Textile").filter({ visible: true }).first()).toBeVisible();
  });

  test("recording an inspection: the backend judges the results, then it is completed and decided", async ({ page }) => {
    await as(page, "demo_owner");
    await page.goto(`/stock/lots/${LOT_IPA}`);
    await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
    const open = page.getByRole("button", { name: "Record inspection" });
    if (await open.isVisible()) await open.click();
    else {
      await page.getByRole("button", { name: "More actions", exact: true }).first().click();
      await page.getByRole("menuitem", { name: "Record inspection" }).click();
    }
    const dialog = page.getByRole("dialog", { name: "Record inspection" });
    await expect(dialog.getByText("IPA-2609-01 · CHM-IPA-99")).toBeVisible();
    // The person types results; there is no pass/fail choice.
    await expect(dialog.getByRole("radio", { name: /pass|fail/i })).toHaveCount(0);
    await dialog.getByLabel("Result for Water", { exact: true }).fill("0.5");
    await dialog.getByRole("button", { name: "Save inspection" }).click();
    await expect(dialog).toBeHidden();
    // The new check is on the QC tab; open it, complete it, and accept it with a reason.
    await page.getByRole("tab", { name: /^QC/ }).click();
    await page.getByRole("button", { name: /^Open INS-/ }).filter({ visible: true }).first().click();
    const record = page.getByRole("dialog").last();
    await expect(record.getByText("Out of specification")).toBeVisible();
    await record.getByRole("button", { name: "Complete inspection" }).click();
    // The dialog stays open on the completed record, with the decision form.
    await expect(record.getByRole("heading", { name: "Decision on the goods" })).toBeVisible();
    await record.getByRole("combobox", { name: "Decision on the goods" }).click();
    await page.getByRole("option", { name: "Accepted", exact: true }).click();
    // The goods failed, so accepting them needs a reason (a concession).
    await expect(record.getByText("Accepting goods that did not pass needs a reason.")).toBeVisible();
    await expect(record.getByRole("button", { name: "Save decision" })).toBeDisabled();
    await record.getByLabel(/^Reason/).fill("Buyer agreed in writing");
    await record.getByRole("button", { name: "Save decision" }).click();
    await expect(page.getByText("Decision saved").first()).toBeVisible();
    await record.getByRole("button", { name: "Close", exact: true }).last().click();
    await expect(page.getByText(/Accepted/).first()).toBeVisible();
  });
});
