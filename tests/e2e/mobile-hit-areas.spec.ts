import { expect, test } from "@playwright/test";

test.use({ viewport: { width: 390, height: 844 }, hasTouch: true });

for (const [path, ready] of [
  ["/approvals", "Deadline risk"],
  ["/tasks", "Call Savannah Auto Parts"],
  ["/shipments/EXP-0418", "On track"],
  ["/inbox", "Needs linking"],
]) {
  test(`phone buttons on ${path} have 44px hit areas`, async ({ page, baseURL }) => {
    await page.context().addCookies([{ name: "ef_demo_subject", value: "demo_owner", url: baseURL! }]);
    await page.goto(path);
    await expect(page.locator("main").first()).toContainText(ready, { timeout: 30_000 });
    await page.evaluate(() => document.fonts.ready);
    // Include pseudo-element padding. A nominal 44px box can be clipped by a scrolling ancestor.
    const targets = await page.locator("button:enabled, [role=button]:not([aria-disabled=true])").evaluateAll((buttons) => {
      const bottom = document.querySelector('nav[aria-label="Primary mobile"]')?.getBoundingClientRect().top ?? innerHeight;
      return buttons.flatMap((button) => {
        const box = button.getBoundingClientRect();
        const x = Math.floor(box.x + box.width / 2);
        const y = Math.floor(box.y + box.height / 2);
        const hit = (dx: number, dy: number) => button.contains(document.elementFromPoint(x + dx, y + dy));
        if (y >= bottom || !hit(0, 0)) return [];
        const span = (dx: number, dy: number) => {
          let pixels = 1;
          for (const sign of [-1, 1]) {
            for (let i = 1; i < 44 && hit(sign * i * dx, sign * i * dy); i++) pixels++;
          }
          return pixels;
        };
        return [{ label: button.getAttribute("aria-label") || button.textContent, width: span(1, 0), height: span(0, 1) }];
      });
    });
    expect(targets.length).toBeGreaterThan(0);
    expect(targets.filter(({ width, height }) => width < 44 || height < 44)).toEqual([]);
  });
}
