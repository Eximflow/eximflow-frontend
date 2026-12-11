import { expect, test } from "@playwright/test";

/** The Push column of the notification table fits a 360px phone in the longer languages (FE #27). */
for (const locale of ["en", "fr", "es", "ar"]) {
  test(`notification table has no sideways overflow at 360px (${locale})`, async ({ page }) => {
    const { hostname } = new URL(test.info().project.use.baseURL ?? "http://localhost:3000");
    await page.context().addCookies(Object.entries({ ef_demo_subject: "demo_owner", ef_locale: locale }).map(([name, value]) => ({ name, value, domain: hostname, path: "/" })));
    await page.setViewportSize({ width: 360, height: 780 });
    await page.goto("/settings/profile#notifications");
    const table = page.locator("table").first();
    await expect(table).toBeVisible();
    const heads = table.locator("thead th");
    await expect(heads).toHaveCount(4);
    const overflow = await page.evaluate(() => {
      const t = document.querySelector("table")!;
      const box = t.parentElement!.getBoundingClientRect();
      const cells = [...t.querySelectorAll("thead th")].map((th) => ({ over: th.scrollWidth - th.clientWidth, right: th.getBoundingClientRect().right, left: th.getBoundingClientRect().left }));
      return { page: document.documentElement.scrollWidth - document.documentElement.clientWidth, cells, boxLeft: box.left, boxRight: box.right };
    });
    expect(overflow.page).toBeLessThanOrEqual(0);
    for (const c of overflow.cells) {
      expect(c.over).toBeLessThanOrEqual(1);
      expect(c.right).toBeLessThanOrEqual(overflow.boxRight + 1);
      expect(c.left).toBeGreaterThanOrEqual(overflow.boxLeft - 1);
    }
  });
}
