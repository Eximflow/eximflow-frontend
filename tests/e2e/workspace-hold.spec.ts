import { expect, test, type Page } from "@playwright/test";

/**
 * ST-04 Workspace on hold (#268): EximFlow's sign-up-under-review hold closes every route, shows the copy and contact
 * from /workspace/access, and Sign out works. Mock mode: `?workspace=pending` sets the demo hold, `?workspace=active`
 * clears it; `?workspace=suspended` is still the demo billing hold.
 */

/** Straight or curly apostrophe: the API's copy and the catalogue's fallback may differ. */
const TITLE = /We[’']re reviewing your sign-up/;

async function noHorizontalScroll(page: Page) {
  await expect
    .poll(() => page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth), { message: "no horizontal page scroll", timeout: 5_000 })
    .toBeLessThanOrEqual(0);
}

test.describe("workspace on hold", () => {
  test("pending hold closes every route, onboarding included, and clears again", async ({ page }) => {
    await page.goto("/shipments?workspace=pending");
    await expect(page.getByRole("heading", { level: 1, name: TITLE })).toBeVisible();
    await expect(page.getByRole("link", { name: /hello@eximflow\.online/ })).toHaveAttribute("href", "mailto:hello@eximflow.online");
    await page.goto("/settings/billing");
    await expect(page.getByRole("heading", { level: 1, name: TITLE })).toBeVisible();
    // Onboarding (focus layout), where a new sign-up lands, is held too.
    await page.goto("/onboarding");
    await expect(page.getByRole("heading", { level: 1, name: TITLE })).toBeVisible();
    await page.goto("/?workspace=active");
    await expect(page.getByRole("heading", { level: 1, name: TITLE })).toHaveCount(0);
  });

  test("demo billing hold still offers billing", async ({ page }) => {
    await page.goto("/shipments?workspace=suspended");
    await expect(page.getByRole("heading", { level: 1, name: /is on hold/ })).toBeVisible();
    await expect(page.getByRole("link", { name: "Update billing" })).toBeVisible();
    await page.goto("/?workspace=active");
  });

  test("sign out from the hold screen", async ({ page }) => {
    await page.goto("/?workspace=pending");
    await expect(page.getByRole("heading", { level: 1, name: TITLE })).toBeVisible();
    await page.getByRole("main").getByRole("button", { name: "Sign out" }).click();
    await expect(page).toHaveURL(/\/sign-in/);
  });
});

test.describe("workspace on hold at 390 px", () => {
  test.use({ viewport: { width: 390, height: 844 }, hasTouch: true });

  test("buttons are at least 44 px and nothing scrolls sideways", async ({ page }) => {
    await page.goto("/shipments?workspace=pending");
    const main = page.getByRole("main");
    await expect(main.getByRole("heading", { level: 1, name: TITLE })).toBeVisible();
    const actions = [main.getByRole("link", { name: /hello@eximflow\.online/ }), main.getByRole("button", { name: "Check again" }), main.getByRole("button", { name: "Sign out" })];
    for (const a of actions) {
      await expect(a).toBeVisible();
      const box = await a.boundingBox();
      expect(box?.height ?? 0).toBeGreaterThanOrEqual(44);
    }
    await noHorizontalScroll(page);
  });
});
