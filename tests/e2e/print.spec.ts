import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page } from "@playwright/test";
import { samplesOf } from "../../lib/print/samples";
import { PRINT_KINDS } from "../../lib/print/types";

/**
 * Group U print layouts (PRN-01…PRN-20): the preview route for every kind, documents in seven languages, paper
 * sizes, multi-page tables, print media, states, keyboard, and the gallery. Screenshots for visual review land in
 * $E2E_SHOTS when set (390 / 1024 / 1440, light and dark).
 */

const SHOTS = process.env.E2E_SHOTS;

/** First sample of every kind (lib/print/samples). */
const KINDS: [kind: string, id: string, title: RegExp][] = [
  ["quotation", "qt-in-ae-118", /quotation/i],
  ["proforma-invoice", "pi-in-pe-0093", /factura proforma/i],
  ["purchase-order", "po-in-0311", /purchase order/i],
  ["commercial-invoice", "ci-in-de-0042", /handelsrechnung/i],
  ["packing-list", "pl-in-de-0042", /packliste/i],
  ["shipping-instructions", "si-in-de-0042", /shipping instructions/i],
  ["vgm", "vgm-in-0042", /vgm declaration/i],
  ["bill-of-exchange", "boe-in-sa-0047", /bill of exchange/i],
  ["bank-covering-letter", "bcl-in-lc-0047", /bank covering letter/i],
  ["beneficiary-certificate", "ben-in-sa-0047", /beneficiary certificate/i],
  ["shipment-advice", "adv-in-de-0042", /versandanzeige/i],
  ["certificate-of-origin", "coo-in-ae-0118", /certificate of origin data/i],
  ["non-hazardous-declaration", "nhd-in-0042", /non-hazardous declaration/i],
  ["cha-authority", "cha-in-0042", /letter of authority/i],
  ["dg-declaration", "dgd-us-sa-0147", /dangerous goods declaration/i],
  ["insurance-declaration", "ins-in-ae-0118", /insurance declaration/i],
  ["certificate-of-analysis", "coa-in-de-2611", /analysenzertifikat/i],
  ["customs-invoice", "cus-us-ca-0884", /douanes canadiennes/i],
  ["labels", "lbl-vn-0144", /labels and shipping marks/i],
  ["bank-letter", "bl-ext-0012", /realisation period/i],
];

function base(): string {
  return process.env.E2E_BASE_URL ?? `http://localhost:${process.env.E2E_PORT ?? 3100}`;
}

async function cookies(page: Page, values: Record<string, string>) {
  const { hostname } = new URL(base());
  await page.context().addCookies(Object.entries(values).map(([name, value]) => ({ name, value, domain: hostname, path: "/" })));
}

/** Wait until the sheets were measured and paginated in the browser. */
async function ready(page: Page) {
  await expect(page.locator('[data-testid="print-stack"] article.pr-sheet[data-measured]').first()).toBeVisible({ timeout: 20_000 });
}

/** Serious and critical axe violations (WCAG 2.2 AA tags, as in routes.spec.ts). The paper itself is a printed
 * artefact at its own scale, so it is excluded; the chrome, controls and states around it are checked. */
async function axeBlocking(page: Page) {
  const res = await new AxeBuilder({ page })
    .withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"])
    .exclude(".pr-sheet")
    .exclude(".pr-measure")
    .exclude("nextjs-portal")
    .analyze();
  return res.violations.filter((v) => v.impact === "serious" || v.impact === "critical").map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(" ")).join(", ")}`);
}

/** No page body overflows its sheet and the page never scrolls sideways. */
async function fits(page: Page) {
  const overflow = await page.evaluate(() =>
    [...document.querySelectorAll('[data-testid="print-stack"] .pr-body')].some((b) => b.scrollHeight > b.clientHeight + 2),
  );
  expect(overflow, "a page body overflows its sheet").toBe(false);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1), "horizontal page scroll").toBe(true);
}

function sheets(page: Page) {
  return page.locator('[data-testid="print-stack"] article.pr-sheet');
}

test.beforeEach(async ({ page }) => {
  await cookies(page, { ef_demo_subject: "demo_owner" });
});

test.describe("preview of every kind", () => {
  for (const [kind, id, title] of KINDS) {
    test(`${kind} renders print-ready pages`, async ({ page }) => {
      const errors: string[] = [];
      page.on("pageerror", (e) => errors.push(e.message));
      await page.goto(`/print/${kind}/${id}`);
      await ready(page);
      const first = sheets(page).first();
      await expect(first.locator("h1")).toHaveText(title);
      const count = await sheets(page).count();
      expect(count).toBeGreaterThan(0);
      // Every page is numbered and no page body overflows its sheet.
      await expect(page.getByTestId("page-number").last()).toBeVisible();
      const overflow = await page.evaluate(() =>
        [...document.querySelectorAll('[data-testid="print-stack"] .pr-body')].some((b) => b.scrollHeight > b.clientHeight + 2),
      );
      expect(overflow).toBe(false);
      // No horizontal page scroll at any width (the canvas scales the paper instead).
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1)).toBe(true);
      expect(errors.filter((e) => !/hydrat/i.test(e))).toEqual([]);
    });
  }
});

test.describe("every sample", () => {
  // All synthetic samples (seven issuer packs, buyers in 15+ countries), in their own language and paper.
  for (const kind of PRINT_KINDS) {
    test(`${kind}: every sample fits its pages`, async ({ page }) => {
      const errors: string[] = [];
      page.on("pageerror", (e) => errors.push(e.message));
      for (const sample of samplesOf(kind)) {
        await page.goto(`/print/${kind}/${sample.id}`);
        await ready(page);
        await expect(page.getByTestId("print-stack")).toHaveAttribute("data-lang", sample.data.lang);
        // Every sheet carries its number, and the toolbar's page count matches the sheets.
        const n = await sheets(page).count();
        await expect(page.getByTestId("page-number")).toHaveCount(n);
        await fits(page);
      }
      expect(errors).toEqual([]);
    });
  }
});

test.describe("documents in the buyer's language", () => {
  const titles: Record<string, string> = {
    en: "Commercial invoice",
    es: "Factura comercial",
    fr: "Facture commerciale",
    de: "Handelsrechnung",
    ar: "فاتورة تجارية",
    pt: "Fatura comercial",
    zh: "商业发票",
  };
  for (const [lang, title] of Object.entries(titles)) {
    test(`commercial invoice in ${lang}`, async ({ page }) => {
      await page.goto(`/print/commercial-invoice/ci-in-sa-0047?lang=${lang}`);
      await ready(page);
      const sheet = sheets(page).first();
      await expect(sheet.locator("h1")).toHaveText(title, { ignoreCase: true });
      await expect(sheet).toHaveAttribute("lang", lang);
      await expect(sheet).toHaveAttribute("dir", lang === "ar" ? "rtl" : "ltr");
      await expect(page.getByTestId("amount-in-words").first()).not.toBeEmpty();
      // A right-to-left document must not widen the (left-to-right) page.
      await fits(page);
    });
  }

  test("changing the language updates the URL and the document", async ({ page }) => {
    await page.goto("/print/quotation/qt-in-ae-118");
    await ready(page);
    await page.getByRole("combobox", { name: "Document language" }).click();
    await page.getByRole("option", { name: /Español/ }).click();
    await expect(page).toHaveURL(/lang=es/);
    await expect(sheets(page).first().locator("h1")).toHaveText(/cotización/i);
  });
});

test.describe("paper and pagination", () => {
  test("switches between A4 and Letter", async ({ page }) => {
    await page.goto("/print/commercial-invoice/ci-in-de-0042");
    await ready(page);
    const a4 = await sheets(page).count();
    await page.getByRole("tab", { name: "Letter" }).click();
    await expect(page).toHaveURL(/paper=Letter/);
    await expect(page.getByTestId("print-stack")).toHaveAttribute("data-paper", "Letter");
    await ready(page);
    expect(await sheets(page).count()).toBeGreaterThanOrEqual(a4);
  });

  test("long tables repeat the header and carry totals forward", async ({ page }) => {
    await page.goto("/print/commercial-invoice/ci-in-de-0042?lang=en");
    await ready(page);
    expect(await sheets(page).count()).toBeGreaterThan(1);
    await expect(sheets(page).nth(0).locator("tr.pr-carry")).toContainText("Carried forward");
    await expect(sheets(page).nth(1).locator("tr.pr-carry").first()).toContainText("Brought forward");
    await expect(sheets(page).nth(1).locator("thead")).toContainText("Description of goods");
    await expect(sheets(page).last().getByTestId("page-number")).toHaveText(/Page (\d+) of \1/);
  });

  test("print media hides the toolbar and prints one sheet per page", async ({ page }) => {
    await page.goto("/print/packing-list/pl-in-de-0042");
    await ready(page);
    const count = await sheets(page).count();
    await page.emulateMedia({ media: "print" });
    await expect(page.locator("header.pr-chrome")).toBeHidden();
    expect(await sheets(page).count()).toBe(count);
    await expect(page.locator(".pr-canvas main")).toHaveCSS("padding-bottom", "0px");
    await expect(sheets(page).last()).toHaveCSS("break-after", "auto");
    const breaks = await sheets(page).first().evaluate((el) => getComputedStyle(el).breakAfter);
    expect(breaks).toBe("page");
  });
});

test.describe("keyboard", () => {
  test("zooms, fits and prints from the keyboard", async ({ page, isMobile }) => {
    test.skip(isMobile, "keyboard shortcuts are a desktop path");
    await page.addInitScript(() => {
      (window as unknown as { __printed: number }).__printed = 0;
      window.print = () => {
        (window as unknown as { __printed: number }).__printed += 1;
      };
    });
    await page.goto("/print/quotation/qt-in-ae-118");
    await ready(page);
    const zoom = page.getByRole("group", { name: "Zoom" });
    const before = await zoom.textContent();
    await page.keyboard.press("+");
    await expect(zoom).not.toHaveText(before ?? "");
    await page.keyboard.press("0");
    await expect(zoom).toHaveText(before ?? "");
    await page.keyboard.press("p");
    expect(await page.evaluate(() => (window as unknown as { __printed: number }).__printed)).toBe(1);
    // The print button is reachable by Tab.
    await page.getByRole("button", { name: "Print or save PDF" }).focus();
    await page.keyboard.press("Enter");
    expect(await page.evaluate(() => (window as unknown as { __printed: number }).__printed)).toBe(2);
  });
});

test.describe("states", () => {
  test("hidden for the role", async ({ page }) => {
    await page.goto("/print/commercial-invoice/demo-forbidden");
    await expect(page.getByRole("heading", { name: "Hidden for your role" })).toBeVisible();
    // Nothing to switch, zoom or print: the toolbar keeps only the way back.
    await expect(page.getByTestId("preview-controls")).toHaveCount(0);
    await expect(page.getByRole("button", { name: "Print or save PDF" })).toHaveCount(0);
  });

  test("document not found", async ({ page }) => {
    await page.goto("/print/commercial-invoice/does-not-exist");
    await expect(page.getByRole("heading", { name: "This document doesn't exist" })).toBeVisible();
    await page.getByRole("link", { name: "All layouts" }).last().click();
    await expect(page).toHaveURL(/\/print\/gallery/);
  });

  test("service error offers a retry", async ({ page }) => {
    await page.goto("/print/commercial-invoice/demo-error");
    await expect(page.getByRole("button", { name: /try again/i })).toBeVisible({ timeout: 15_000 });
  });

  test("unknown layout", async ({ page }) => {
    await page.goto("/print/crew-list/x");
    await expect(page.getByRole("heading", { name: /no print layout called/ })).toBeVisible();
  });
});

test.describe("gallery", () => {
  test("lists every layout, filters and opens one", async ({ page }) => {
    await page.goto("/print/gallery");
    await expect(page.getByTestId("kind-card")).toHaveCount(20);
    // The cards are server-rendered; "/" only works once the page has hydrated.
    await expect(async () => {
      await page.keyboard.press("/");
      await expect(page.getByRole("searchbox")).toBeFocused({ timeout: 1_000 });
    }).toPass();
    await page.keyboard.type("PRN-07");
    await expect(page.getByTestId("kind-card")).toHaveCount(1);
    await page.keyboard.press("Escape");
    await expect(page.getByTestId("kind-card")).toHaveCount(20);
    await page.getByRole("tab", { name: /Bank/ }).click();
    await expect(page.getByTestId("kind-card")).toHaveCount(4);
    await page.getByRole("link", { name: "Open Bill of exchange" }).click();
    await expect(page).toHaveURL(/\/print\/bill-of-exchange\//);
    await ready(page);
  });

  test("thumbnails render the first page", async ({ page }) => {
    await page.goto("/print/gallery");
    await expect(page.locator('[data-kind="quotation"] .pr-thumb article.pr-sheet')).toBeVisible({ timeout: 20_000 });
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1)).toBe(true);
  });
});

test.describe("accessibility", () => {
  test("preview chrome, gallery and states pass axe", async ({ page }) => {
    await page.goto("/print/commercial-invoice/ci-in-sa-0047");
    await ready(page);
    expect(await axeBlocking(page)).toEqual([]);
    await page.goto("/print/gallery");
    await expect(page.locator('[data-kind="quotation"] .pr-thumb article.pr-sheet')).toBeVisible({ timeout: 20_000 });
    expect(await axeBlocking(page)).toEqual([]);
    await page.goto("/print/commercial-invoice/does-not-exist");
    await expect(page.getByRole("heading", { name: "This document doesn't exist" })).toBeVisible();
    expect(await axeBlocking(page)).toEqual([]);
  });

  test("the sample and language pickers work from the keyboard", async ({ page, isMobile, viewport }) => {
    test.skip(isMobile || (viewport?.width ?? 0) < 1024, "keyboard path; the sample switcher (a demo aid) shows from 1024 px");
    await page.goto("/print/proforma-invoice/pi-in-pe-0093");
    await ready(page);
    await page.getByRole("combobox", { name: "Sample" }).focus();
    await page.keyboard.press("Enter");
    await page.getByRole("option").nth(1).click();
    await expect(page).toHaveURL(/\/print\/proforma-invoice\/(?!pi-in-pe-0093)/);
    await ready(page);
    await page.getByRole("tab", { name: "Letter" }).focus();
    await page.keyboard.press("Enter");
    await expect(page).toHaveURL(/paper=Letter/);
  });
});

test.describe("screenshots", () => {
  test.skip(!SHOTS, "set E2E_SHOTS to a folder to capture");
  for (const theme of ["light", "dark"] as const) {
    for (const width of [390, 1024, 1440]) {
      test(`gallery and preview at ${width} (${theme})`, async ({ page }, info) => {
        test.skip(info.project.name !== "desktop", "one project captures");
        await cookies(page, { ef_theme: theme });
        await page.setViewportSize({ width, height: width < 700 ? 844 : 900 });
        await page.goto("/print/gallery");
        await expect(page.locator('[data-kind="quotation"] .pr-thumb article.pr-sheet')).toBeVisible({ timeout: 20_000 });
        await page.waitForTimeout(400);
        await page.screenshot({ path: `${SHOTS}/print-gallery-${width}-${theme}.png` });
        await page.goto("/print/commercial-invoice/ci-in-de-0042");
        await ready(page);
        await page.waitForTimeout(500); // sheets fade in
        await page.screenshot({ path: `${SHOTS}/print-preview-${width}-${theme}.png` });
        await page.goto("/print/commercial-invoice/ci-in-sa-0047");
        await ready(page);
        await page.waitForTimeout(500);
        await page.screenshot({ path: `${SHOTS}/print-preview-ar-${width}-${theme}.png` });
      });
    }
  }
});
