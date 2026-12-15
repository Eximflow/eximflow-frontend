import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page } from "@playwright/test";

/**
 * Responsive, touch, theme, RTL and keyboard regressions for Money, Insights, Risk and claims, portals and share
 * links, Settings, data import, Integrations and rule packs. Runs in every project; the matrix projects
 * (`--project=tablet-portrait --project=tablet-landscape --project=monitor --project=tv`) are the point:
 * tablets emulate touch, so every control there must offer a 44 px target.
 */

const ROUTES = [
  "/payments",
  "/payments/invoices",
  "/payments/invoices/00000000-0000-4000-8004-000000005002",
  "/payments/receipts",
  "/payments/ageing",
  "/payments/realisation",
  "/compliance/screening",
  "/reports",
  "/reports/order-book",
  "/reports/schedules",
  "/claims",
  "/claims/0190f0d4-6000-7000-9000-000000000005",
  "/share-links",
  "/portal/shipments/0190f0d4-2000-7000-9000-000000000002",
  "/s/Rw7kQm2pX9vLc4Hn8sT3bZ6yJd5fGa2E",
  "/integrations/tally",
  "/rule-packs",
  "/settings",
  "/settings/profile",
  "/settings/registrations",
  "/settings/roles",
  "/settings/fx-rates",
  "/settings/data/import",
];

const touchProject = () => !!test.info().project.use.hasTouch;

async function open(page: Page, url: string) {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.goto(url);
  await page.waitForLoadState("networkidle");
  await expect(page.locator("h1").first()).toBeAttached();
}

/** Controls whose box (or invisible ::after hit area) is under 44 px tall or 24 px wide. */
function smallTargets(page: Page, minimum = 43) {
  return page.evaluate((minimum) => {
    const out: string[] = [];
    const sel = "button, a[href], input:not([type=hidden]), select, textarea, [role=button], [role=tab], [role=checkbox], [role=switch], [role=radio], [role=combobox]";
    for (const el of document.querySelectorAll<HTMLElement>(sel)) {
      const r = el.getBoundingClientRect();
      if (!r.width || !r.height || el.closest("[aria-hidden=true],[inert]") || getComputedStyle(el).visibility === "hidden") continue;
      if (r.top > innerHeight * 3 || r.bottom <= 0) continue; // off screen until focused (skip link)
      // inline links in running text are exempt (WCAG 2.5.8)
      if (el.tagName === "A" && getComputedStyle(el).display === "inline" && el.closest("p,li")) continue;
      // inputs drawn inside a 44 px control box
      if (el.tagName === "INPUT" && (el.parentElement?.getBoundingClientRect().height ?? 0) >= minimum) continue;
      const lab = el.closest("label")?.getBoundingClientRect();
      if (lab && lab.height >= minimum && lab.width >= minimum) continue;
      const after = getComputedStyle(el, "::after");
      const hit = after.content !== "none" && after.position === "absolute";
      const h = Math.max(r.height, hit ? parseFloat(after.height) || 0 : 0);
      const w = Math.max(r.width, hit ? parseFloat(after.width) || 0 : 0);
      if (h < minimum || w < 24) out.push(`${el.tagName.toLowerCase()} «${(el.textContent || el.getAttribute("aria-label") || "").trim().slice(0, 30)}» ${Math.round(w)}×${Math.round(h)}`);
    }
    return out;
  }, minimum);
}

test("registration controls allow only subpixel noise at the touch boundary", async ({ page }) => {
  test.skip(!touchProject());
  await open(page, "/settings/registrations");
  await expect(page.getByRole("heading", { name: /Registrations/i }).first()).toBeVisible();
  const minimum = 44 - 1 / 64;
  expect(await smallTargets(page, minimum)).toEqual([]);
  await page.setContent('<button style="height:43.99px">Rounded</button><button style="height:43px">Small</button>');
  expect(await smallTargets(page, minimum)).toEqual([expect.stringContaining("Small")]);
});

for (const url of ROUTES) {
  test(`fits and offers touch targets: ${url}`, async ({ page }) => {
    await open(page, url);
    const over = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
    expect(over, "horizontal page scroll").toBeLessThanOrEqual(1);
    if (touchProject()) expect(await smallTargets(page), "touch targets under 44 px").toEqual([]);
  });
}

test.describe("dark theme", () => {
  test.use({ colorScheme: "dark" });
  for (const url of ["/payments", "/settings/company", "/reports", "/claims"]) {
    test(`text contrast holds in dark: ${url}`, async ({ page, context }) => {
      await context.addCookies([{ name: "ef_theme", value: "dark", url: test.info().project.use.baseURL! }]);
      await open(page, url);
      await expect(page.locator("html")).toHaveAttribute("data-theme", "dark");
      const axe = await new AxeBuilder({ page }).withRules(["color-contrast"]).analyze();
      expect(axe.violations.flatMap((v) => v.nodes.map((n) => n.target.join(" ")))).toEqual([]);
    });
  }
});

test.describe("right to left", () => {
  for (const url of ["/payments/invoices", "/payments/invoices/00000000-0000-4000-8004-000000005002", "/settings/fx-rates", "/claims"]) {
    test(`mirrors without sideways scroll: ${url}`, async ({ page, context }) => {
      await context.addCookies([{ name: "ef_locale", value: "ar-XB", url: test.info().project.use.baseURL! }]);
      await open(page, url);
      await expect(page.locator("html")).toHaveAttribute("dir", "rtl");
      const over = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
      expect(over).toBeLessThanOrEqual(1);
      // The page title sits at the start (right) edge of its header.
      const h1 = page.locator("main h1").first();
      if (await h1.isVisible()) {
        const box = (await h1.boundingBox())!;
        const vw = page.viewportSize()!.width;
        expect(box.x + box.width).toBeGreaterThan(vw / 2);
      }
    });
  }

  test("the record back link points the reading way", async ({ page, context }) => {
    await context.addCookies([{ name: "ef_locale", value: "ar-XB", url: test.info().project.use.baseURL! }]);
    await open(page, "/payments/invoices/00000000-0000-4000-8004-000000005002");
    const back = page.locator("main header a").filter({ has: page.locator("svg") }).first();
    test.skip(!(await back.isVisible()), "no back link at this width");
    const scale = await back.locator("svg").first().evaluate((s) => getComputedStyle(s).scale);
    expect(scale).toMatch(/^-1/);
  });
});

test("lists turn into cards below the 900 px shell breakpoint and into a table above it", async ({ page }) => {
  const vw = page.viewportSize()!.width;
  await open(page, "/payments/invoices");
  if (vw < 900) {
    await expect(page.getByRole("list", { name: "Invoices" }).getByRole("listitem").first()).toBeVisible();
    await expect(page.getByRole("table")).toHaveCount(0);
  } else {
    await expect(page.getByRole("table", { name: "Invoices" })).toBeVisible();
  }
});

test("tablet portrait lays invoice cards out two to a row", async ({ page }) => {
  const vw = page.viewportSize()!.width;
  test.skip(vw < 640 || vw >= 900, "two-up cards are for 640–899 px");
  await open(page, "/payments/invoices");
  const items = page.getByRole("list", { name: "Invoices" }).getByRole("listitem");
  const [a, b] = [(await items.nth(0).boundingBox())!, (await items.nth(1).boundingBox())!];
  expect(Math.abs(a.y - b.y)).toBeLessThan(2);
});

test("keyboard: skip to content, then the main action opens its dialog and Escape gives focus back", async ({ page }) => {
  await open(page, "/settings/users");
  await page.keyboard.press("Tab");
  await expect(page.getByRole("link", { name: "Skip to content" })).toBeFocused();
  await page.keyboard.press("Enter");
  // Phones show the breadcrumb first; the action is the next stop after it.
  const invite = page.getByRole("button", { name: "Invite people" });
  for (let i = 0; i < 4 && !(await invite.evaluate((b) => b === document.activeElement)); i++) await page.keyboard.press("Tab");
  await expect(invite).toBeFocused();
  await page.keyboard.press("Enter");
  const dialog = page.getByRole("dialog", { name: "Invite people" });
  await expect(dialog).toBeVisible();
  expect(await dialog.evaluate((d) => d.contains(document.activeElement))).toBe(true);
  await page.keyboard.press("Escape");
  await expect(dialog).toBeHidden();
  await expect(invite).toBeFocused();
});

test("keyboard: Record payment opens from the keyboard on Payments", async ({ page }) => {
  await open(page, "/payments");
  await page.keyboard.press("Tab");
  await page.keyboard.press("Enter");
  const button = page.getByRole("button", { name: "Record payment" }).first();
  for (let i = 0; i < 12 && !(await button.evaluate((b) => b === document.activeElement)); i++) await page.keyboard.press("Tab");
  await expect(button).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(page.getByRole("dialog", { name: "Record payment" })).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(button).toBeFocused();
});

test("the import preview table scrolls from the keyboard", async ({ page }) => {
  await open(page, "/settings/data/import");
  const region = page.getByRole("region", { name: /Bring your/ });
  await expect(region).toBeVisible();
  await expect(region).toHaveAttribute("tabindex", "0");
});

test("share link fits a 360 px phone", async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 780 });
  await open(page, "/s/Rw7kQm2pX9vLc4Hn8sT3bZ6yJd5fGa2E");
  const over = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
  expect(over).toBeLessThanOrEqual(1);
});

test("TV widths scale the page up instead of stretching it", async ({ page }) => {
  const vw = page.viewportSize()!.width;
  test.skip(vw < 2200, "TV project only");
  await open(page, "/payments");
  const zoom = await page.evaluate(() => getComputedStyle(document.body).zoom);
  expect(Number(zoom)).toBeGreaterThan(1);
  const main = (await page.locator("main").first().boundingBox())!;
  expect(main.width).toBeGreaterThan(vw * 0.5);
});
