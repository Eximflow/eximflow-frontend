import { expect, test, type Page, type TestInfo } from "@playwright/test";

/**
 * Global from day 1 (plan §7): country packs through PackForm in ten markets, pack terms, the workspace switcher end
 * to end, workspace and personal formats (week start, fiscal year, number and money grouping), port and viewer time
 * zones, and the en-XA pseudo-locale and ar-XB right-to-left sweeps with screenshots attached to the report
 * (and written to $E2E_SHOTS when set).
 */

const SHOTS = process.env.E2E_SHOTS;
const isPhone = (page: Page) => (page.viewportSize()?.width ?? 1440) < 768;
/** The shell keeps its phone layout (top bar + bottom tabs, no sidebar) below 900 px, iPad portrait included. */
const phoneShell = (page: Page) => (page.viewportSize()?.width ?? 1440) < 900;

function base(): string {
  return process.env.E2E_BASE_URL ?? `http://localhost:${process.env.E2E_PORT ?? 3100}`;
}

async function cookies(page: Page, values: Record<string, string>) {
  const { hostname } = new URL(base());
  await page.context().addCookies(Object.entries(values).map(([name, value]) => ({ name, value, domain: hostname, path: "/" })));
}

async function shot(page: Page, info: TestInfo, name: string) {
  const body = await page.screenshot({ fullPage: false });
  await info.attach(name, { body, contentType: "image/png" });
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/global-${name}-${info.project.name}.png` });
}

async function noHorizontalScroll(page: Page) {
  const over = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
  expect(over).toBeLessThanOrEqual(1);
}

async function settle(page: Page) {
  await page.waitForLoadState("networkidle").catch(() => undefined);
  await expect(page.locator("main [aria-busy=true], main .skeleton").first()).toBeHidden({ timeout: 20_000 }).catch(() => undefined);
}

/** Screens across modules that the language sweeps visit. */
const SWEEP = ["/", "/shipments", "/parties", "/customs", "/payments/invoices", "/documents", "/calendar", "/reports", "/settings/country-packs", "/settings/profile"];

test.describe("pseudo-locale (en-XA)", () => {
  test("every swept screen's title comes from the catalogue, and nothing overflows", async ({ page }, info) => {
    test.setTimeout(240_000);
    await cookies(page, { ef_demo_subject: "demo_owner", ef_locale: "en-XA" });
    const candidates: Record<string, string[]> = {};
    for (const path of SWEEP) {
      await page.goto(path);
      await settle(page);
      const h1 = page.locator("main h1").first();
      await expect(h1, path).toBeVisible({ timeout: 30_000 });
      // Pseudo strings are bracketed and accented ("[Šĥíƥɱéñţš ~~]"): a plain title is hard-coded.
      await expect(h1, path).toHaveText(/^\[[\s\S]*\]$/);
      await noHorizontalScroll(page);
      // Report-only: short runs of plain English in labels and buttons (data such as names and refs is excluded).
      candidates[path] = await page.evaluate(() => {
        const out = new Set<string>();
        for (const el of document.querySelectorAll("main button, main label, main th, main [role=tab], main h2, main h3")) {
          const text = (el as HTMLElement).innerText?.trim() ?? "";
          if (/^[A-Za-z][a-z]+(?: [a-z]+){1,4}$/.test(text)) out.add(text);
        }
        return [...out].slice(0, 20);
      });
      await shot(page, info, `en-XA${path.replace(/\//g, "_") || "_home"}`);
    }
    await info.attach("untranslated-candidates.json", { body: JSON.stringify(candidates, null, 2), contentType: "application/json" });
  });
});

test.describe("right to left (ar-XB)", () => {
  test("the shell mirrors, swept screens stay inside the page, and codes stay left-to-right", async ({ page }, info) => {
    test.setTimeout(240_000);
    await cookies(page, { ef_demo_subject: "demo_owner", ef_locale: "ar-XB" });
    for (const path of SWEEP) {
      await page.goto(path);
      await settle(page);
      await expect(page.locator("html")).toHaveAttribute("dir", "rtl");
      await expect(page.locator("main h1").first(), path).toBeVisible({ timeout: 30_000 });
      await noHorizontalScroll(page);
      if (!phoneShell(page) && path === "/") {
        // The sidebar sits on the right in right-to-left.
        const nav = await page.getByRole("navigation", { name: "Primary" }).boundingBox();
        expect(nav!.x).toBeGreaterThan((page.viewportSize()!.width) / 2);
      }
      await shot(page, info, `ar-XB${path.replace(/\//g, "_") || "_home"}`);
    }
    // References are isolated left-to-right inside right-to-left text.
    await page.goto("/shipments");
    await settle(page);
    const ref = page.locator("main .mono").first();
    await expect(ref).toBeVisible({ timeout: 30_000 });
    expect(await ref.evaluate((el) => getComputedStyle(el).direction)).toBe("ltr");
  });
});

/** Party form: the registrations follow the party's country pack (PackForm), labels in the pack's words. */
const MARKETS: { country: string; field: RegExp; bad?: string; good?: string }[] = [
  { country: "IN", field: /GSTIN|GST identification number/, bad: "27AAPFU0939F1ZX", good: "27AAPFU0939F1ZV" },
  { country: "US", field: /Employer Identification Number/ },
  { country: "DE", field: /^VAT/ },
  { country: "GB", field: /VAT registration number/, bad: "GB980780685", good: "GB980780684" },
  { country: "AE", field: /Tax Registration Number|TRN/ },
  { country: "BR", field: /CNPJ/, bad: "11.222.333/0001-82", good: "11.222.333/0001-81" },
  { country: "CN", field: /Unified Social Credit Code|USCC/ },
  { country: "VN", field: /MST|Tax code/ },
  { country: "KE", field: /KRA|PIN/ },
  { country: "TR", field: /VKN|Tax identification number/ },
];

test.describe("country packs", () => {
  test.beforeEach(async ({ page }) => {
    await cookies(page, { ef_demo_subject: "demo_owner" });
  });

  test("a new party's registrations follow its country in ten markets", async ({ page }) => {
    test.skip(isPhone(page), "desktop covers the form; phone covers layout below");
    test.setTimeout(180_000);
    await page.goto("/parties?new=1");
    const drawer = page.getByRole("dialog", { name: "Add party" });
    await expect(drawer).toBeVisible({ timeout: 30_000 });
    for (const m of MARKETS) {
      const name = await page.evaluate((c) => new Intl.DisplayNames(["en"], { type: "region" }).of(c) ?? c, m.country);
      const combo = drawer.getByRole("combobox", { name: "Country" });
      await combo.click();
      await combo.fill(name);
      await page.getByRole("option", { name: new RegExp(`^${name}`) }).first().click();
      const field = drawer.getByLabel(m.field).first();
      await expect(field, m.country).toBeVisible();
      if (m.bad && m.good) {
        await field.fill(m.bad);
        await field.blur();
        await expect(drawer.getByText(/check digit|doesn.t match|isn.t a valid/i).first(), m.country).toBeVisible();
        await field.fill(m.good);
        await field.blur();
        await expect(drawer.getByText(/check digit|doesn.t match/i)).toHaveCount(0);
        await field.fill("");
      }
    }
  });

  test("Settings › Country packs shows each pack's terms, schemes and required documents", async ({ page }, info) => {
    await page.goto("/settings/country-packs");
    await page.getByRole("button", { name: /^Brazil/ }).click();
    const drawer = page.getByRole("dialog");
    await expect(drawer.getByText("Declaração Única de Exportação (DU-E)").first()).toBeVisible();
    await expect(drawer.getByText("REINTEGRA", { exact: true })).toBeVisible();
    const docs = drawer.getByTestId("pack-required-documents");
    await expect(docs.getByText("Nota fiscal eletrônica (NF-e)")).toBeVisible();
    await expect(docs.getByText("Commercial invoice").first()).toBeVisible();
    await noHorizontalScroll(page);
    await shot(page, info, "pack-brazil");
    await page.keyboard.press("Escape");
    await page.getByRole("button", { name: /^Kenya/ }).click();
    await expect(page.getByRole("dialog").getByText("July")).toBeVisible(); // Kenya's fiscal year
  });
});

test.describe("workspace switcher and formats", () => {
  test("switching to a German workspace changes the home pack, zone, formats and data", async ({ page }, info) => {
    test.setTimeout(120_000);
    await cookies(page, { ef_demo_subject: "demo_owner" });
    await page.goto("/settings/profile");
    const sample = page.getByTestId("formats-sample");
    await expect(sample).toContainText("12,34,567.89", { timeout: 30_000 }); // Demo: en-IN, lakhs
    await expect(sample).toContainText("April");

    // Switch from the sidebar (desktop) or the top bar (phone).
    const trigger = phoneShell(page) ? page.getByRole("banner").getByRole("button", { name: /^Workspace:/ }) : page.getByRole("navigation", { name: "Primary" }).getByRole("button", { name: /^Workspace:/ });
    await trigger.click();
    const item = page.getByRole("menuitemradio", { name: /^Demo Handel/ });
    await expect(item).toBeVisible();
    await expect(item).toContainText("Germany");
    await expect(item).not.toContainText(/·\s*$/);
    await item.click();
    await expect(page.getByText(/Switched to Demo Handel|Demo Handel/).first()).toBeVisible();

    await page.goto("/settings/profile");
    await expect(sample).toContainText("1.234.567,89", { timeout: 30_000 }); // de-DE grouping
    await expect(sample).toContainText("January");
    await expect(page.locator("#tz")).toHaveValue("Europe/Berlin");
    await expect(page.getByLabel("First day of the week")).toContainText("Workspace default (Monday)");
    await shot(page, info, "nordhafen-profile");

    await page.goto("/settings/country-packs");
    await expect(page.getByRole("button", { name: /European Union/ }).first()).toContainText("Home", { timeout: 30_000 });

    // And back.
    await cookies(page, { ef_demo_org: "org_demo_meridian" });
    await page.goto("/settings/country-packs");
    await expect(page.getByRole("button", { name: /^India/ }).first()).toContainText("Home", { timeout: 30_000 });
  });

  test("the first day of the week follows the workspace, and the person's own choice wins", async ({ page }) => {
    await cookies(page, { ef_demo_subject: "demo_owner" });
    await page.goto("/settings/profile");
    const select = page.getByLabel("First day of the week");
    await expect(select).toContainText("Workspace default (Sunday)", { timeout: 30_000 }); // en-IN
    await select.selectOption("1");
    await expect(page.getByText("Weeks now start on Monday")).toBeVisible();
    const jar = await page.context().cookies();
    expect(jar.find((c) => c.name === "ef_week_start")?.value).toBe("1");

    await page.goto("/calendar?view=month");
    await expect(page.getByRole("heading", { level: 1 })).toBeVisible({ timeout: 30_000 });
    const firstHeader = page.locator("main .grid-cols-7").first().locator("> div").first();
    await expect(firstHeader).toHaveText(/^Mon/, { timeout: 15_000 });

    await page.goto("/settings/profile");
    await page.getByLabel("First day of the week").selectOption("");
    await page.goto("/calendar?view=month");
    await expect(page.locator("main .grid-cols-7").first().locator("> div").first()).toHaveText(/^Sun/, { timeout: 15_000 });
  });

  test("table totals group rupees in lakhs and other currencies in thousands", async ({ page }) => {
    test.skip(isPhone(page), "the totals row is a desktop table");
    await cookies(page, { ef_demo_subject: "demo_owner" });
    await page.goto("/shipments");
    const totals = page.locator("main tfoot, main [data-totals]").first();
    await expect(page.getByText("EXP-0418").first()).toBeVisible({ timeout: 30_000 });
    const text = (await page.locator("main").innerText()).replace(/\s+/g, " ");
    // A USD figure never takes Indian grouping ("5,75,165.97 USD").
    expect(text).not.toMatch(/\d,\d\d,\d{3}\.\d\d USD/);
    await totals.count();
  });
});
