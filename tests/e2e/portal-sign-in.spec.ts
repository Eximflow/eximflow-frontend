import { expect, test, type Page } from "@playwright/test";

/**
 * #95 portal sign-in and session (POR-02…06 frame) in mock mode. The real Clerk sign-in, the workspace chooser and the
 * refusal states run against the API in the unit tests (components/portals/__tests__/portal-frame.test.tsx); here the
 * route exists, returns only to portal pages, keeps the "view as" switcher (mock only) and never shows member navigation.
 */

const isPhone = (page: Page) => (page.viewportSize()?.width ?? 1440) < 768;

async function as(page: Page, cookies: Record<string, string>) {
  const url = test.info().project.use.baseURL ?? "http://localhost:3100";
  await page.context().addCookies(Object.entries(cookies).map(([name, value]) => ({ name, value, url })));
}

async function noHorizontalScroll(page: Page) {
  const over = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
  expect(over).toBeLessThanOrEqual(1);
}

test.describe("#95 portal sign-in", () => {
  test("the sign-in route returns to the portal page it was asked for", async ({ page }) => {
    await as(page, { ef_portal_viewer: "buyer" });
    await page.goto(`/portal/sign-in?next=${encodeURIComponent("/portal?tab=invoices")}`);
    await expect(page).toHaveURL(/\/portal\?tab=invoices$/);
    await expect(page.getByRole("link", { name: "Invoices" })).toHaveAttribute("aria-current", "page");
    await noHorizontalScroll(page);
  });

  test("a return path outside the portal is ignored", async ({ page }) => {
    await as(page, { ef_portal_viewer: "forwarder" });
    for (const next of ["//evil.example/portal", "/shipments", "https://evil.example/portal"]) {
      await page.goto(`/portal/sign-in?next=${encodeURIComponent(next)}`);
      await expect(page).toHaveURL(/\/portal$/);
    }
    await expect(page.getByRole("heading", { name: "4 shipments" })).toBeVisible();
  });

  test("the portal shows only its own navigation; view-as stays in the mock build", async ({ page }) => {
    await as(page, { ef_portal_viewer: "buyer" });
    await page.goto("/portal");
    await expect(page.getByRole("navigation", { name: "Portal sections" })).toBeVisible();
    await expect(page.getByRole("navigation")).toHaveCount(1);
    if (!isPhone(page)) await expect(page.getByText("View as Buyer")).toBeVisible();
    await noHorizontalScroll(page);
  });

  test("signing out leaves no portal data on the page", async ({ page }) => {
    await as(page, { ef_portal_viewer: "forwarder" });
    await page.goto("/portal");
    await expect(page.getByRole("heading", { name: "4 shipments" })).toBeVisible();
    await page.getByRole("button", { name: /^Account of / }).click();
    await page.getByRole("menuitem", { name: "Sign out" }).click();
    await expect(page.getByRole("heading", { name: "You're signed out" })).toBeVisible();
    await expect(page.getByRole("navigation")).toHaveCount(0);
    await expect(page.getByText("EXP-2026-0418")).toHaveCount(0);
    await noHorizontalScroll(page);
  });
});
