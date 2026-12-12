import { expect, test, type Page } from "@playwright/test";

/**
 * #367: the bank behind a company account (SET-04), the desk's chase of the AD bank on the invoice's Next steps and in
 * Approvals, and the countdown's "See the bank chase" link. Mock mode (desktop + 390 px); the real calls, If-Match and the two
 * 422s are covered by vitest.
 */

const isPhone = (page: Page) => (page.viewportSize()?.width ?? 1440) < 768;

async function noHorizontalScroll(page: Page) {
  expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(1);
}

async function as(page: Page, subject: string) {
  const { hostname } = new URL(page.url() === "about:blank" ? (process.env.E2E_BASE_URL ?? "http://localhost:3100") : page.url());
  await page.context().addCookies([{ name: "ef_demo_subject", value: subject, domain: hostname, path: "/" }]);
}

test.describe.configure({ timeout: 90_000 });

test.beforeEach(async ({ page }) => {
  await as(page, "demo_owner");
});

test.describe("bank on a company account (SET-04)", () => {
  test("add a bank inline with the Bank role, link it, and the card names it", async ({ page }) => {
    await page.goto("/settings/bank-accounts");
    await page.getByRole("button", { name: "Actions for HDFC EEFC (USD)", exact: true }).click();
    await page.getByRole("menuitem", { name: "Edit", exact: true }).click();
    const drawer = page.getByRole("dialog").filter({ has: page.getByRole("combobox", { name: /^Bank \(for chasing payment advice\)/ }) });
    const field = drawer.getByRole("combobox", { name: /^Bank \(for chasing payment advice\)/ });
    await expect(field).toBeVisible();
    await expect(drawer.getByText("EximFlow uses this contact to ask the bank for the payment advice when an export payment arrives without one.", { exact: true })).toBeVisible();

    // 390 px: the field is as wide as the form and a touch target of 44 px.
    const box = (await field.locator('xpath=ancestor::div[contains(@class,"rounded-control")][1]').boundingBox())!; // the control's frame, not the bare input
    const form = (await drawer.getByRole("textbox", { name: /^Account name/ }).boundingBox())!;
    expect(box.width).toBeGreaterThanOrEqual(form.width * 0.9);
    if (isPhone(page)) expect(box.height).toBeGreaterThanOrEqual(43.5);

    await field.click();
    await field.pressSequentially("Lakeside Co-operative Bank");
    await page.getByRole("option", { name: "Add \u201CLakeside Co-operative Bank\u201D as a bank", exact: true }).click();
    const create = page.getByRole("dialog", { name: "New party", exact: true });
    // The role is fixed to Bank (no role choice), only the country is asked.
    await expect(create.getByText("Role", { exact: true })).toHaveCount(0);
    await create.getByRole("combobox", { name: /^Country/ }).click();
    await create.getByRole("combobox", { name: /^Country/ }).fill("Singapore");
    await page.getByRole("option", { name: /Singapore/ }).first().click();
    await create.getByRole("button", { name: "Create Lakeside Co-operative Bank", exact: true }).click();
    await expect(create).toBeHidden();
    await expect(field).toHaveValue("Lakeside Co-operative Bank");

    await drawer.getByRole("button", { name: "Save changes", exact: true }).click();
    await expect(drawer).toBeHidden();
    const card = page.getByRole("article").filter({ hasText: "HDFC EEFC (USD)" });
    await expect(card.getByText("Bank for payment advice", { exact: true })).toBeVisible();
    await expect(card.getByText("Lakeside Co-operative Bank", { exact: true })).toBeVisible();
    await noHorizontalScroll(page);
  });

  // The name on the card is asserted above (owner) and for demo_viewer in vitest (ac4): the mock database resets on reload, so a viewer page has no linked bank to show.
  test("a viewer has no way to change the bank", async ({ page }) => {
    await as(page, "demo_viewer");
    await page.goto("/settings/bank-accounts");
    await expect(page.getByRole("button", { name: /^Actions for/ })).toHaveCount(0);
    await noHorizontalScroll(page);
  });
});

test.describe("the bank chase on the invoice and in Approvals", () => {
  test("Next steps says waiting on the bank and the link opens the proposal", async ({ page }) => {
    await page.goto("/payments/invoices/00000000-0000-4000-8004-000000005004");
    const steps = page.locator("[data-next-steps]").filter({ hasText: "Waiting on the bank" }).first();
    await expect(steps.getByText("Waiting on the bank", { exact: true })).toBeVisible();
    await expect(steps.getByText(/Inward remittance message \(IRM\) not received yet for USD 18,900\.00 paid on .* against INV-2026-0144/)).toBeVisible();
    await noHorizontalScroll(page);
    await steps.getByRole("link", { name: /Open to decide/ }).click();
    await expect(page).toHaveURL(/\/approvals\?id=/);
    await expect(page.getByRole("heading", { name: /Ask Harbour Trade Bank for the inward remittance message \(IRM\) for INV-2026-0144/ }).filter({ visible: true }).first()).toBeVisible();
    await noHorizontalScroll(page);
  });
});

test.describe("the countdown row waiting for the bank's advice", () => {
  test("shows Map the IRM and See the bank chase", async ({ page }) => {
    await page.goto("/payments/realisation/countdown");
    await page.getByText("4410981", { exact: true }).filter({ visible: true }).first().click();
    const drawer = page.getByRole("dialog").filter({ has: page.getByRole("region", { name: "Chain", exact: true }) });
    await expect(drawer.getByRole("link", { name: /^Map the / })).toBeVisible();
    const chase = drawer.getByRole("link", { name: "See the bank chase", exact: true });
    await expect(chase).toBeVisible();
    await expect(chase).toHaveAttribute("href", "/payments/invoices/00000000-0000-4000-8004-000000005004#next-steps");
    if (isPhone(page)) expect((await chase.boundingBox())!.height).toBeGreaterThanOrEqual(43.5);
    await noHorizontalScroll(page);
    // S2: the link lands on the invoice with the bank chase in view.
    await chase.click();
    await expect(page).toHaveURL(/\/payments\/invoices\/00000000-0000-4000-8004-000000005004/);
    await expect(page.getByText("Waiting on the bank", { exact: true }).filter({ visible: true }).first()).toBeInViewport();
  });
});

// S5: the phone project is a Pixel 7 (412 px); the ticket's width is 390 px.
test.describe("at 390 px", () => {
  test.use({ viewport: { width: 390, height: 844 } });

  test("the bank field fills the form and the chase link is a 44 px target, with no sideways scroll", async ({ page }) => {
    await page.goto("/settings/bank-accounts");
    await page.getByRole("button", { name: "Actions for HDFC EEFC (USD)", exact: true }).click();
    await page.getByRole("menuitem", { name: "Edit", exact: true }).click();
    const field = page.getByRole("combobox", { name: /^Bank \(for chasing payment advice\)/ });
    await expect(field).toBeVisible();
    const frame = (await field.locator('xpath=ancestor::div[contains(@class,"rounded-control")][1]').boundingBox())!;
    const name = (await page.getByRole("textbox", { name: /^Account name/ }).boundingBox())!;
    expect(frame.width).toBeGreaterThanOrEqual(name.width * 0.9);
    expect(frame.height).toBeGreaterThanOrEqual(43.5);
    expect(frame.x + frame.width).toBeLessThanOrEqual(390);
    await noHorizontalScroll(page);

    await page.goto("/payments/realisation/countdown");
    await page.getByText("4410981", { exact: true }).filter({ visible: true }).first().click();
    const chase = page.getByRole("dialog").getByRole("link", { name: "See the bank chase", exact: true });
    await expect(chase).toBeVisible();
    expect((await chase.boundingBox())!.height).toBeGreaterThanOrEqual(43.5);
    await noHorizontalScroll(page);
  });
});
