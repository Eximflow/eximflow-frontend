import { expect as baseExpect, test, type Page } from "@playwright/test";

// The dev server compiles a route on its first visit: give screens time to arrive.
const expect = baseExpect.configure({ timeout: 15_000 });

/**
 * Enquiry owner (#231): "My enquiries" and "Unassigned" quick filters, the owner on the list card, and changing the
 * owner on the record, in mock mode at desktop and phone. The mock database lives in the browser, so each test starts
 * from the fixtures; flows stay on client-side navigation.
 */

const isPhone = (page: Page) => (page.viewportSize()?.width ?? 1440) < 768;

function base(): string {
  return process.env.E2E_BASE_URL ?? `http://localhost:${process.env.E2E_PORT ?? 3100}`;
}

async function setCookies(page: Page, values: Record<string, string>) {
  const { hostname } = new URL(base());
  await page.context().addCookies(Object.entries(values).map(([name, value]) => ({ name, value, domain: hostname, path: "/" })));
}

async function noHorizontalScroll(page: Page) {
  const over = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
  expect(over).toBeLessThanOrEqual(1);
}

test.beforeEach(async ({ page }) => {
  await setCookies(page, { ef_demo_subject: "demo_owner" });
});

test.describe("enquiry owner", () => {
  test("My enquiries and Unassigned filter the list; the owner shows on the row or card", async ({ page }) => {
    await page.goto("/sales/enquiries");
    await expect(page.locator("[data-screen=ENQ-01]")).toBeVisible();
    // RFQ-26-0234 is mine (Asha Mehta); RFQ-26-0240 (lost) has no owner; RFQ-26-0232 is Kiran Shah's.
    await expect(page.getByText("RFQ-26-0240").first()).toBeVisible();

    await page.getByRole("button", { name: "My enquiries", exact: true }).click();
    await expect(page).toHaveURL(/qf=mine/);
    await expect(page.getByText("RFQ-26-0234").first()).toBeVisible();
    await expect(page.getByText("Asha Mehta").first()).toBeVisible();
    await expect(page.getByText("RFQ-26-0240")).toHaveCount(0);
    await expect(page.getByText("RFQ-26-0232")).toHaveCount(0);
    await noHorizontalScroll(page);

    await page.getByRole("button", { name: "My enquiries", exact: true }).click();
    await page.getByRole("button", { name: "Unassigned", exact: true }).click();
    await expect(page).toHaveURL(/qf=unassigned/);
    await expect(page.getByText("RFQ-26-0240").first()).toBeVisible();
    await expect(page.getByText("RFQ-26-0234")).toHaveCount(0);
    if (isPhone(page)) await noHorizontalScroll(page);
  });

  test("change the owner on a record, and the list shows it", async ({ page }) => {
    await page.goto("/sales/enquiries");
    await page.getByText("RFQ-26-0240").first().click();
    await expect(page.locator("[data-screen=ENQ-03]")).toBeVisible();

    const box = page.getByTestId("enquiry-owner").getByRole("combobox", { name: "Owner" });
    await expect(box).toContainText("Unassigned");
    // The owner picker is a 44 px touch target on phones.
    if (isPhone(page)) expect((await box.boundingBox())?.height ?? 0).toBeGreaterThanOrEqual(43);
    await box.click();
    await page.getByRole("option", { name: "Arjun Mehta" }).click();
    await expect(page.getByText("Owner changed to Arjun Mehta")).toBeVisible();
    await expect(box).toContainText("Arjun Mehta");
    await noHorizontalScroll(page);

    await page.goBack();
    await expect(page.locator("[data-screen=ENQ-01]")).toBeVisible();
    await expect(page.getByText("Arjun Mehta").first()).toBeVisible();
  });
});
