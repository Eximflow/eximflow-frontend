import { expect, test, type Page } from "@playwright/test";

/**
 * Preferential certificate of origin and statement on origin (#227), mock mode, desktop and 390 px. Mock state lives
 * in the page, so the flow moves by clicking (client navigation), never by a second page.goto.
 * EXP-0418 is an India export; the mock pack lists the India-Korea CEPA form (with criteria) and a REX statement.
 */
test.setTimeout(120_000);

function base(): string {
  return process.env.E2E_BASE_URL ?? `http://localhost:${process.env.E2E_PORT ?? 3100}`;
}

async function asOwner(page: Page) {
  const { hostname } = new URL(base());
  await page.context().addCookies([{ name: "ef_demo_subject", value: "demo_owner", domain: hostname, path: "/" }]);
}

async function noHorizontalScroll(page: Page) {
  const over = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
  expect(over).toBeLessThanOrEqual(1);
}

for (const [label, viewport] of [["desktop", null], ["390 px", { width: 390, height: 844 }]] as const) {
  test.describe(label, () => {
    if (viewport) test.use({ viewport });
    test("picks a preferential form with a criterion and drafts the certificate", async ({ page }) => {
      await asOwner(page);
      await page.goto("/shipments/EXP-0418/documents");
      const section = page.locator("#origin-certificates");
      await section.getByRole("button", { name: "Add certificate of origin" }).click();
      const drawer = page.getByRole("dialog");
      // the pack's first preferential form is preselected (APTA lists no criteria: free text)
      await expect(drawer.getByRole("combobox", { name: "Form" })).toContainText("APTA");
      await drawer.getByRole("combobox", { name: "Form" }).click();
      await page.getByRole("option", { name: /EUR\.1 movement certificate/ }).click();
      await drawer.getByRole("checkbox").first().check();
      const criterion = drawer.getByRole("combobox", { name: /^Criterion/ });
      await expect(criterion).toBeVisible();
      const box = await criterion.boundingBox();
      expect(box!.x + box!.width).toBeLessThanOrEqual(page.viewportSize()!.width);
      await noHorizontalScroll(page);
      await criterion.click();
      await page.getByRole("option", { name: "WO", exact: true }).click();
      await drawer.getByRole("button", { name: "Create certificate" }).click();

      const row = section.getByTestId("origin-row").filter({ hasText: "Draft" }).last();
      await expect(row.getByText("Preferential")).toBeVisible();
      await row.getByRole("button", { name: "Draft certificate" }).click();
      await expect(page.getByRole("dialog", { name: /Generate/i })).toBeVisible();
      await noHorizontalScroll(page);
    });

    test("a statement on origin without a REX number links to adding it", async ({ page }) => {
      await asOwner(page);
      await page.goto("/shipments/EXP-0418/documents");
      const section = page.locator("#origin-certificates");
      await section.getByRole("button", { name: "Add certificate of origin" }).click();
      const drawer = page.getByRole("dialog");
      await drawer.getByRole("combobox", { name: "Form" }).click();
      await page.getByRole("option", { name: /Statement on origin \(EU GSP\)/ }).click();
      await expect(drawer.getByTestId("origin-prints-on-invoice")).toBeVisible();
      await drawer.getByRole("checkbox").first().check();

      // every line needs its criterion before anything is sent
      await drawer.getByRole("button", { name: "Create certificate" }).click();
      await expect(drawer.getByText("Choose the origin criterion for this line.")).toBeVisible();
      await drawer.getByRole("combobox", { name: /^Criterion/ }).click();
      await page.getByRole("option", { name: "P", exact: true }).click();
      await drawer.getByRole("button", { name: "Create certificate" }).click();

      await expect(drawer.getByText("Add the company's REX number before making a statement on origin.")).toBeVisible();
      await noHorizontalScroll(page);
      await drawer.getByRole("link", { name: "Add the REX number" }).click();

      // Settings > Registrations opens with the type and the legal entity filled in
      const add = page.getByRole("dialog", { name: "Add registration" });
      await expect(add).toBeVisible();
      await expect(add.getByRole("combobox", { name: /^Type/ })).toContainText("REX");
      // the link names no entity (the shipment's isn't exposed yet): the person picks it, and the type stays
      await add.getByRole("combobox", { name: /Legal entity/ }).click();
      await page.getByRole("option", { name: /Synthetic Exports/ }).click();
      await expect(add.getByRole("combobox", { name: /^Type/ })).toContainText("REX");
      await add.getByRole("textbox", { name: /Number/ }).fill("INREX00000123");
      await add.getByRole("button", { name: "Add registration" }).click();
      await expect(page.getByText("INREX00000123")).toBeVisible();
      await noHorizontalScroll(page);
    });
  });
}
