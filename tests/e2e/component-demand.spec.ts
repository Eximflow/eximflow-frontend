import { expect, test, type Page } from "@playwright/test";

/** PO-01 Open demand and SO-07 procurement coverage, mock mode (FE #242): select rows of one component, raise one draft purchase order. */

const SO_0042 = "so000000-0000-4000-8000-000000000001";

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

test.describe("PO-01 open demand", () => {
  test("the purchase action clears bottom navigation across the tablet breakpoint", async ({ page }) => {
    await as(page, "demo_owner");
    await page.setViewportSize({ width: 768, height: 1024 });
    await page.goto("/purchasing/demand");
    const poplin = page.getByRole("listitem").filter({ hasText: "TEX-CPW-58" }).first();
    await poplin.getByRole("checkbox", { name: "Select SO-26-0038", exact: true }).filter({ visible: true }).click();
    const raise = page.getByRole("button", { name: "Raise purchase order", exact: true });
    for (const width of [767, 768, 800, 820, 899, 900, 901, 1024]) {
      await page.setViewportSize({ width, height: 1024 });
      await expect(raise).toBeInViewport();
      await raise.click({ trial: true, timeout: 3000 });
      await noHorizontalScroll(page);
    }
    await page.setViewportSize({ width: 768, height: 1024 });
    await raise.click();
    await expect(page.getByRole("dialog", { name: "Raise purchase order" })).toBeVisible();
  });

  test("two orders' rows of one component become one line of one draft purchase order", async ({ page }) => {
    await as(page, "demo_owner");
    await page.goto("/purchasing/demand");
    const poplin = page.getByRole("listitem").filter({ hasText: "TEX-CPW-58" }).first();
    await expect(poplin).toBeVisible();
    await expect(poplin.getByText("Bill of materials revised")).toBeVisible();
    await noHorizontalScroll(page);

    await poplin.getByRole("checkbox", { name: "Select SO-26-0042", exact: true }).filter({ visible: true }).click();
    await poplin.getByRole("checkbox", { name: "Select SO-26-0038", exact: true }).filter({ visible: true }).click();
    await expect(page.getByText("2 rows selected", { exact: true })).toBeVisible();
    const raise = page.getByRole("button", { name: "Raise purchase order", exact: true });
    await expect(raise).toBeInViewport();
    await raise.click();

    const dialog = page.getByRole("dialog", { name: "Raise purchase order" });
    await expect(dialog.getByText("TEX-CPW-58")).toBeVisible();
    await expect(dialog.getByRole("textbox", { name: /^Share for SO-26-0042/ })).toBeVisible();
    await expect(dialog.getByRole("textbox", { name: /^Share for SO-26-0038/ })).toBeVisible();
    // A share above what the order still needs is refused before anything is sent.
    await dialog.getByRole("textbox", { name: /^Share for SO-26-0038/ }).fill("400");
    await expect(dialog.getByText("More than the order still needs (300).")).toBeVisible();
    await expect(dialog.getByRole("button", { name: "Create draft purchase order", exact: true })).toBeDisabled();
    await dialog.getByRole("textbox", { name: /^Share for SO-26-0038/ }).fill("250");
    // Both orders get a share: 200 + 250 on one line of 450.
    await dialog.getByRole("textbox", { name: /^Share for SO-26-0042/ }).fill("200");
    await dialog.getByRole("textbox", { name: /^Quantity \(/ }).fill("450");
    await dialog.getByRole("button", { name: "Create draft purchase order", exact: true }).click();

    await expect(page).toHaveURL(/\/purchasing\/orders\/[^/]+$/);
    await expect(page.getByText(/Purchase order PO-\d+-\d+ drafted for 2 sales orders/)).toBeVisible();
    await expect(page.getByText("Draft").first()).toBeVisible();
    await noHorizontalScroll(page);
  });

  test("Mark reviewed clears a flag", async ({ page }) => {
    await as(page, "demo_owner");
    await page.goto("/purchasing/demand");
    const row = page.locator('[data-row="SO-26-0038"]').filter({ visible: true });
    await expect(row.getByText("Bill of materials revised")).toBeVisible();
    await row.getByRole("button", { name: "Mark reviewed", exact: true }).click();
    await page.getByRole("dialog", { name: "Mark SO-26-0038 reviewed" }).getByRole("button", { name: "Mark reviewed", exact: true }).click();
    await expect(page.getByText("Bill of materials revised")).toHaveCount(0);
    await noHorizontalScroll(page);
  });
});

test.describe("SO-07 procurement coverage", () => {
  test("the sales order's Purchasing tab shows coverage and links to its open demand", async ({ page }) => {
    await as(page, "demo_owner");
    await page.goto(`/sales/orders/${SO_0042}?tab=purchasing`);
    await expect(page.getByText(/Procurement coverage \d+\.\d%/).first()).toBeVisible();
    await expect(page.getByTestId("procurement-panel").getByText("TEX-CPW-58")).toBeVisible();
    await page.getByTestId("procurement-panel").getByRole("link", { name: "Open demand", exact: true }).click();
    await expect(page).toHaveURL(new RegExp(`/purchasing/demand\\?sales_order_id=${SO_0042}`));
    await expect(page.getByText("Only SO-26-0042")).toBeVisible();
    await expect(page.getByText("SO-26-0040")).toHaveCount(0);
    await noHorizontalScroll(page);
  });
});
