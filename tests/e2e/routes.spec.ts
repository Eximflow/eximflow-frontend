import { expect, test } from "@playwright/test";
import { checkRoute, routes, supplierPreviewRoute, visits } from "./route-check";

// Sandboxed previews require a separate Playwright worker (see po-preview-routes.spec.ts).
for (const visit of visits) {
  if (visit.route !== supplierPreviewRoute) {
    test(`renders ${visit.url ?? visit.route}`, async ({ page }, info) => checkRoute(page, info, visit));
  }
}

test("discovers the routes", () => {
  expect(routes).toContain("/");
  expect(routes).toContain("/search");
  expect(routes).toContain("/sign-in");
});

test("unknown route shows not found inside the shell", async ({ page }) => {
  const res = await page.goto("/no-such-page");
  expect(res?.status()).toBe(404);
  await expect(page.getByRole("heading", { name: "This page doesn’t exist" })).toBeVisible();
  await expect(page.getByRole("link", { name: "Back to Operations" })).toBeVisible();
});

test("a nav route still being built says so", async ({ page }) => {
  const res = await page.goto("/dashboards");
  test.skip(res?.status() === 200, "Dashboards has its screen now");
  await expect(page.getByRole("heading", { name: "Dashboards is on its way" })).toBeVisible();
});
