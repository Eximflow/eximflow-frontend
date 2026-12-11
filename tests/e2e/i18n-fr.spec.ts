import { expect, test, type Page } from "@playwright/test";

/**
 * The app in French (wave F8): main routes render with <html lang="fr">, French headings, no sideways scroll
 * at phone width (French strings run ~20% longer) and never say "agent"; the language picker switches to Français.
 * Set SHOT_DIR to also save a full-page screenshot of every route (used to review wrapping by eye).
 */

const ROUTES: [string, RegExp][] = [
  ["/", /Opérations|Bonjour|Bonsoir/],
  ["/tasks", /Mes tâches/],
  ["/inbox", /Boîte de réception/],
  ["/approvals", /En attente de vous/],
  ["/shipments", /Expéditions/],
  ["/sales", /Pipeline/],
  ["/sales/quotations", /Devis/],
  ["/documents", /Documents/],
  ["/payments", /Paiements/],
  ["/payments/invoices", /Factures/],
  ["/letters-of-credit", /Crédits documentaires/],
  ["/parties", /Tiers/],
  ["/products", /Produits/],
  ["/reports", /Rapports/],
  ["/purser", /Purser|conversation/],
  ["/settings", /Paramètres/],
  ["/settings/profile", /Profil/],
];

async function asFrenchOwner(page: Page) {
  const { hostname } = new URL(test.info().project.use.baseURL ?? "http://localhost:3000");
  await page.context().addCookies(
    Object.entries({ ef_demo_subject: "demo_owner", ef_locale: "fr" }).map(([name, value]) => ({ name, value, domain: hostname, path: "/" })),
  );
}

test.describe("French UI", () => {
  for (const [route, heading] of ROUTES) {
    test(`${route} renders in French`, async ({ page }) => {
      await asFrenchOwner(page);
      await page.goto(route);
      await expect(page.locator("html")).toHaveAttribute("lang", "fr");
      await expect(page.locator("h1").first()).toHaveText(heading, { timeout: 15_000 });
      await page.waitForLoadState("networkidle");
      const body = await page.locator("body").innerText();
      expect(body).not.toMatch(/\bagents?\b/i);
      // The queue loads after the heading: measure once its first card or row is on screen, not on an empty skeleton.
      if (route === "/approvals") await expect(page.locator("[data-swipe-card], [data-approval-row]").first()).toBeVisible({ timeout: 15_000 });
      const { overflow, offenders } = await page.evaluate(() => {
        const root = document.documentElement;
        const clipped = (el: Element) => {
          for (let p = el.parentElement; p && p !== document.body; p = p.parentElement) {
            const o = getComputedStyle(p);
            if (o.overflowX !== "visible" || o.position === "fixed") return true;
          }
          return false;
        };
        const found = [...document.querySelectorAll("body *")]
          .filter((el) => el.getBoundingClientRect().right > window.innerWidth + 1 && el.getBoundingClientRect().width > 0 && !clipped(el))
          .slice(0, 6)
          .map((el) => `${el.tagName.toLowerCase()}.${String(el.className).slice(0, 80)} right=${Math.round(el.getBoundingClientRect().right)} "${(el.textContent ?? "").slice(0, 40)}"`);
        return { overflow: root.scrollWidth - root.clientWidth, offenders: found };
      });
      expect(overflow, `no sideways page scroll; wider than the screen: ${offenders.join(" | ")}`).toBeLessThanOrEqual(1);
      const dir = process.env.SHOT_DIR;
      if (dir) {
        const name = `${test.info().project.name}${route.replace(/\//g, "_") || "_home"}.png`;
        await page.screenshot({ path: `${dir}/${name}`, fullPage: false });
      }
    });
  }

  test("the language picker switches the UI to Français", async ({ page }) => {
    const { hostname } = new URL(test.info().project.use.baseURL ?? "http://localhost:3000");
    await page.context().addCookies([{ name: "ef_demo_subject", value: "demo_owner", domain: hostname, path: "/" }]);
    await page.goto("/settings/profile");
    await expect(page.locator("html")).toHaveAttribute("lang", "en");
    await page.getByRole("combobox", { name: /^Language/ }).first().selectOption("fr");
    await expect(page.locator("html")).toHaveAttribute("lang", "fr");
    await expect(page.locator("h1").first()).toHaveText(/Profil/, { timeout: 15_000 });
  });
});
