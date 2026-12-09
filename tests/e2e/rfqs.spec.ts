import { expect, test, type Page } from "@playwright/test";

/** RFQ-01 Supplier RFQs, mock mode: send for approval, compare and award with a draft PO, cancel with a reason. */

function base(): string {
  return process.env.E2E_BASE_URL ?? `http://localhost:${process.env.E2E_PORT ?? 3100}`;
}

async function as(page: Page, subject: string) {
  const { hostname } = new URL(base());
  await page.context().addCookies([{ name: "ef_demo_subject", value: subject, domain: hostname, path: "/" }]);
}

async function noHorizontalScroll(page: Page) {
  const over = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
  expect(over).toBeLessThanOrEqual(1);
}

test.describe("RFQ-01 supplier RFQs", () => {
  test("a draft is sent for approval with a link to /approvals", async ({ page }) => {
    await as(page, "demo_owner");
    await page.goto("/purchasing/rfqs");
    await page.getByText("RFQ-26-0004").first().click();
    await page.getByRole("button", { name: "Send for approval" }).click();
    await expect(page.getByText("Sent for approval: 1 message")).toBeVisible();
    await expect(page.getByRole("button", { name: "Open approvals" })).toBeVisible();
    await noHorizontalScroll(page);
  });

  test("awarding with the default option creates a draft purchase order", async ({ page }) => {
    await as(page, "demo_owner");
    await page.goto("/purchasing/rfqs");
    await page.getByText("RFQ-26-0001").first().click();
    await expect(page.getByText("Best price").first()).toBeVisible();
    await page.getByRole("button", { name: "Award" }).first().click();
    const dialog = page.getByRole("dialog", { name: /Award to/ });
    await expect(dialog.getByRole("checkbox", { name: /Also create a draft purchase order/ })).toBeChecked();
    await dialog.getByRole("button", { name: "Award" }).click();
    await expect(page.getByText(/Draft purchase order PO-\d+-\d+ created/)).toBeVisible();
    await expect(page.getByRole("link", { name: "Open purchase order" })).toHaveAttribute("href", /\/purchasing\/orders\//);
  });

  test("cancelling asks for a reason", async ({ page }) => {
    await as(page, "demo_owner");
    await page.goto("/purchasing/rfqs");
    await page.getByText("RFQ-26-0002").first().click();
    await page.getByRole("button", { name: "Cancel RFQ" }).click();
    const dialog = page.getByRole("dialog", { name: "Cancel RFQ-26-0002" });
    await dialog.getByRole("button", { name: "Cancel RFQ" }).click();
    await expect(dialog.getByText("Give a reason")).toBeVisible();
    await dialog.getByRole("textbox").fill("Supplier withdrew");
    await dialog.getByRole("button", { name: "Cancel RFQ" }).click();
    await expect(page.getByText("Cancelled").first()).toBeVisible();
  });
});
