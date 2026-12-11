import { expect, test, type Page } from "@playwright/test";

/**
 * #264 credits banners under the top bar, in mock mode (`?credits=low|exhausted|ok|not_metered` switches the demo
 * workspace's credit state): low (dismissible for the cycle), AI paused (not dismissible, request flow), and the
 * phone layout. Desktop and phone projects both run.
 */

async function as(page: Page, subject: string) {
  const { hostname } = new URL(process.env.E2E_BASE_URL ?? `http://localhost:${process.env.E2E_PORT ?? 3100}`);
  await page.context().addCookies([{ name: "ef_demo_subject", value: subject, domain: hostname, path: "/" }]);
}
const banner = (page: Page) => page.getByTestId("credit-banner");
const isPhone = (page: Page) => (page.viewportSize()?.width ?? 1440) < 768;

async function noHorizontalScroll(page: Page) {
  const over = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
  expect(over).toBeLessThanOrEqual(1);
}

test.describe("Credits banners (SH-01)", () => {
  test("no banner while the credits are plentiful", async ({ page }) => {
    await page.goto("/shipments");
    await expect(page.getByRole("main")).toBeVisible();
    await page.waitForTimeout(400);
    await expect(banner(page)).toHaveCount(0);
  });

  test("low credits: owner sees See usage, dismissal lasts after a reload", async ({ page }) => {
    await page.goto("/shipments?credits=low");
    await expect(banner(page)).toContainText("AI credits are running low: 212.5 left this month.");
    await expect(banner(page)).toHaveAttribute("role", "status");
    await expect(banner(page).getByRole("link", { name: "See usage", exact: true })).toHaveAttribute("href", "/settings/billing");
    await banner(page).getByRole("button", { name: "Dismiss this message", exact: true }).click();
    await expect(banner(page)).toHaveCount(0);
    await page.goto("/shipments?credits=low");
    await expect(page.getByRole("main")).toBeVisible();
    await page.waitForTimeout(400);
    await expect(banner(page)).toHaveCount(0);
  });

  test("low credits: a viewer can ask for more", async ({ page }) => {
    await as(page, "demo_viewer");
    await page.goto("/shipments?credits=low");
    await expect(banner(page).getByRole("button", { name: "Ask for more", exact: true })).toBeVisible();
    await expect(banner(page).getByRole("link", { name: "See usage", exact: true })).toHaveCount(0);
  });

  test("AI paused: cannot be dismissed, request sent shows waiting", async ({ page }) => {
    await page.goto("/shipments?credits=exhausted");
    await expect(banner(page)).toContainText("AI is paused: this month’s credits are used up. You can keep working by hand.");
    await expect(banner(page).getByRole("button", { name: "Dismiss this message", exact: true })).toHaveCount(0);
    await banner(page).getByRole("button", { name: "Request more credits", exact: true }).click();
    const dialog = page.getByRole("dialog", { name: "Request more credits", exact: true });
    await dialog.getByRole("textbox", { name: "What do you need the credits for?", exact: true }).fill("Onboarding a second team this month");
    await dialog.getByRole("button", { name: "Send request", exact: true }).click();
    await expect(banner(page)).toContainText("Request sent, waiting for review");
    await expect(banner(page).getByRole("button", { name: "Request more credits", exact: true })).toHaveCount(0);
  });

  test("on desktop the banner sits in one sticky block under the top bar", async ({ page }) => {
    test.skip(isPhone(page) || (page.viewportSize()?.width ?? 0) < 900, "desktop layout");
    await page.goto("/shipments?credits=exhausted");
    await expect(banner(page)).toBeVisible();
    expect(await banner(page).evaluate((el) => getComputedStyle(el.parentElement!).position)).toBe("sticky");
  });

  test("on a phone the banner wraps, nothing scrolls sideways and the action is tall enough", async ({ page }) => {
    test.skip(!isPhone(page), "phone layout");
    await page.goto("/shipments?credits=exhausted");
    await expect(banner(page)).toBeVisible();
    await noHorizontalScroll(page);
    const action = banner(page).getByRole("button", { name: "Request more credits", exact: true });
    expect((await action.boundingBox())!.height).toBeGreaterThanOrEqual(44);
    // A persistent banner scrolls away on a phone (not pinned over the page).
    expect(await banner(page).evaluate((el) => getComputedStyle(el).position)).toBe("static");
    expect(await banner(page).evaluate((el) => getComputedStyle(el.parentElement!).position)).not.toBe("sticky");
    const box = (await banner(page).boundingBox())!;
    expect(box.width).toBeLessThanOrEqual(page.viewportSize()!.width + 1);
  });
});
