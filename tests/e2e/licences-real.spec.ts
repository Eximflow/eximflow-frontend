import { expect, test, type Page } from "@playwright/test";

/**
 * LIC-01…03 duty-relief licences (mock mode, the same screens the real API serves): list with programme, obligation and
 * next due; record a licence under a relief programme; closure application then closure; 390 px layout.
 */

const cardTables = (page: Page) => (page.viewportSize()?.width ?? 1440) < 900;

test.describe("licences on the real-API screens (LIC-01 to LIC-03)", () => {
  test("the list names the programme, the obligation and what is due next", async ({ page }) => {
    test.skip(cardTables(page), "desktop flow");
    await page.goto("/licences");
    const row = page.getByRole("row", { name: /0310876543/ });
    await expect(row).toContainText("Advance Authorisation");
    await expect(row).toContainText(/Next: /);
    await expect(page.getByRole("row", { name: /IP-DE-SYN-001/ })).toContainText("Over entitlement");
  });

  test("record a licence under a relief programme of an enabled pack", async ({ page }) => {
    test.skip(cardTables(page), "desktop flow");
    await page.goto("/licences?new=1");
    const dialog = page.getByRole("dialog", { name: "New licence" });
    await dialog.getByRole("combobox", { name: /Programme/ }).click();
    await expect(page.getByRole("option", { name: /Inward processing/ })).toBeVisible();
    await expect(page.getByRole("option", { name: /RoDTEP/ })).toHaveCount(0);
    await page.getByRole("option", { name: /EPCG/ }).click();
    await dialog.getByLabel(/^EPCG authorisation number/).fill("0330999888");
    await dialog.getByLabel("Import valid until").fill("2027-12-31");
    await dialog.getByLabel(/^Obligation due/).fill("2029-12-31");
    await dialog.getByLabel(/^Duty saved/).fill("100000");
    await dialog.getByLabel(/^Export obligation \(value\)/).fill("600000");
    await dialog.getByLabel(/^Description/).fill("Packing line");
    await dialog.getByLabel(/^Unit/).fill("set");
    await dialog.getByLabel(/^Value/).fill("500000");
    await dialog.getByRole("button", { name: "Create licence" }).click();
    await expect(page.getByText("0330999888").first()).toBeVisible();
  });

  test("record the closure application, then the closure", async ({ page }) => {
    test.skip(cardTables(page), "desktop flow");
    await page.goto("/licences");
    await page.getByRole("row", { name: /0310876543/ }).getByText("0310876543").click();
    await page.getByRole("button", { name: "Record closure application" }).click();
    const dialog = page.getByRole("dialog", { name: "Record the closure application" });
    await dialog.getByLabel("Reference").fill("EODC-APP-2026-1");
    await dialog.getByRole("button", { name: "Record application" }).click();
    await expect(page.getByText("Closure applied").first()).toBeVisible();
    await page.getByRole("button", { name: "Record closure", exact: true }).click();
    await page.getByRole("dialog", { name: "Record closure" }).getByLabel("Reference").fill("EODC-2026-1");
    await page.getByRole("dialog", { name: "Record closure" }).getByRole("button", { name: "Record closure" }).click();
    await expect(page.getByText("Closed").first()).toBeVisible();
  });

  test("phone layout has no horizontal overflow", async ({ page }) => {
    test.skip(!cardTables(page), "phone layout");
    await page.goto("/licences");
    await expect(page.getByText("0310876543").first()).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth > document.documentElement.clientWidth)).toBe(false);
  });
});

test.describe("390 px phone layout (LIC-02, LIC-03)", () => {
  test.use({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });

  const noOverflow = async (page: Page) => expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(1);
  const tall = async (loc: ReturnType<Page["locator"]>) => {
    for (const el of await loc.all()) {
      if (!(await el.isVisible())) continue;
      // Buttons keep their visual size and grow a 44 px hit area (`hit`); fields are the shared ui primitives, 42 px tall on touch layouts.
      if (/(^|\s)hit(\s|$)/.test((await el.getAttribute("class")) ?? "")) continue;
      const box = await el.boundingBox();
      expect(box?.height ?? 0, (await el.innerText()) || (await el.getAttribute("aria-label")) || "control").toBeGreaterThanOrEqual(41.5);
    }
  };

  test("the licence record: tabs fit and reach every tab", async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto("/licences");
    await page.getByText("0310876543").first().click();
    await expect(page.getByRole("tab", { name: /Import entitlement/ })).toBeVisible();
    await noOverflow(page);
    await tall(page.getByRole("tab"));
    await page.getByRole("tab", { name: /Links/ }).click();
    await expect(page.getByText("SB 7338701")).toBeVisible();
    await expect(page.getByText(/follows its claim/)).toBeVisible();
    await noOverflow(page);
  });

  test("the new-licence dialog fits and its controls are touch sized", async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto("/licences?new=1");
    const dialog = page.getByRole("dialog", { name: "New licence" });
    await expect(dialog).toBeVisible();
    await noOverflow(page);
    await tall(dialog.getByRole("button", { name: /^(Cancel|Create licence|Add item)$/ }));
    await tall(dialog.getByRole("combobox"));
    await tall(dialog.getByRole("textbox"));
  });
});
