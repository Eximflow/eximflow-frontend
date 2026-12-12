import { expect, test, type Page } from "@playwright/test";

/**
 * #95 portal sign-in and session (POR-02…06 frame) in mock mode. The real Clerk sign-in and the API's refusals run in
 * the unit tests (components/portals/__tests__/portal-frame.test.tsx); here the route returns only to portal pages, the
 * "view as" switcher stays (mock only), the mock's scenarios drive the workspace chooser and the no-access state, and
 * member navigation never shows.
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

  test("invited by two companies: choose one, then switch from the account menu", async ({ page }) => {
    await as(page, { ef_portal_viewer: "several_workspaces" });
    await page.goto("/portal");
    await expect(page.getByRole("heading", { name: "Which company's portal?" })).toBeVisible();
    await expect(page.getByRole("navigation")).toHaveCount(0);
    await noHorizontalScroll(page);
    await page.getByRole("button", { name: /Nordhafen Handel \(demo\)/ }).click();
    await expect(page.getByRole("heading", { name: "1 shipment" })).toBeVisible();
    await expect(page.getByText("Nordhafen Handel (demo)").first()).toBeVisible();
    await page.reload();
    await expect(page.getByRole("heading", { name: "1 shipment" })).toBeVisible();
    await page.getByRole("button", { name: /^Account of / }).click();
    await page.getByRole("menuitem", { name: "Switch company" }).click();
    await expect(page.getByRole("heading", { name: "Which company's portal?" })).toBeVisible();
    await page.getByRole("button", { name: /Meridian Exports \(demo\)/ }).click();
    await expect(page.getByRole("heading", { name: "4 shipments" })).toBeVisible();
  });

  test("an account with no portal access sees why, with sign-out and no data", async ({ page }) => {
    await as(page, { ef_portal_viewer: "not_invited" });
    await page.goto("/portal");
    await expect(page.getByRole("heading", { name: "This account has no portal access" })).toBeVisible();
    await expect(page.getByRole("button", { name: "Sign out" })).toBeVisible();
    await expect(page.getByRole("navigation")).toHaveCount(0);
    await noHorizontalScroll(page);
  });

  test("#440 portal pages never request member /me or the member event stream", async ({ page }) => {
    const member: string[] = [];
    page.on("request", (r) => {
      const { pathname } = new URL(r.url());
      if (/\/me(\/|$)/.test(pathname) || /\/stream$/.test(pathname)) member.push(`${r.method()} ${pathname}`);
    });
    await as(page, { ef_portal_viewer: "buyer" });
    await page.goto("/portal");
    await expect(page.getByRole("navigation", { name: "Portal sections" })).toBeVisible();
    await page.getByRole("link", { name: "Invoices" }).click();
    await expect(page.getByRole("link", { name: "Invoices" })).toHaveAttribute("aria-current", "page");
    await page.waitForTimeout(500);
    expect(member).toEqual([]);
  });
});
