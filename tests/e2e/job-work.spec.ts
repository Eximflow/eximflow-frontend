import { expect, test, type Page } from "@playwright/test";

/** JW-01 / JW-02 Job work, mock mode: the list, the balance warn, issue from a lot, cancel with a reason, bills. */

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

/** A record action is a header button, or an item of "More actions" when it doesn't fit (phone). */
async function act(page: Page, name: string) {
  await expect(page.getByTestId("jw-balance")).toBeVisible();
  const direct = page.getByRole("button", { name, exact: true });
  if (await direct.count()) {
    await direct.first().click();
    return;
  }
  await page.getByRole("button", { name: "More actions" }).first().click();
  await page.getByRole("menuitem", { name, exact: true }).click();
}

const partly = "0000007a-0000-7000-8000-000000000002";
const draft = "0000007a-0000-7000-8000-000000000001";

test.describe("JW-01 job work", () => {
  test("the list shows the orders and opens a record", async ({ page }) => {
    await as(page, "demo_owner");
    await page.goto("/purchasing/job-work");
    await expect(page.getByText("JW-26-0002").first()).toBeVisible();
    await expect(page.getByText("JW-26-0001").first()).toBeVisible();
    await noHorizontalScroll(page);
    await page.getByText("JW-26-0002").first().click();
    await expect(page).toHaveURL(new RegExp(`/purchasing/job-work/${partly}`));
  });
});

test.describe("JW-02 job work record", () => {
  test("a loss above the allowed shows the warn balance with the percentage and a linked bill opens its record", async ({ page }) => {
    await as(page, "demo_owner");
    await page.goto(`/purchasing/job-work/${partly}`);
    const balance = page.getByTestId("jw-balance");
    await expect(balance).toHaveAttribute("data-result", "warn");
    await expect(balance).toContainText("3.8");
    await expect(page.getByTestId("jw-receipt")).toHaveCount(1);
    const bill = page.getByTestId("jw-bill").first();
    await expect(bill).toContainText("KS-0462");
    const link = bill.getByRole("link").first();
    await expect(link).toHaveAttribute("href", "/payments/costs?segment=shipment&id=vb_mock_4");
    await noHorizontalScroll(page);
    await link.click();
    const drawer = page.getByRole("dialog", { name: /KS-0462/ });
    await expect(drawer).toBeVisible();
    await page.reload();
    await expect(drawer).toBeVisible();
    await noHorizontalScroll(page);
  });

  test("issuing more than a lot has free names the free quantity", async ({ page }) => {
    await as(page, "demo_owner");
    await page.goto(`/purchasing/job-work/${draft}`);
    await act(page, "Issue material");
    const drawer = page.getByRole("dialog");
    await drawer.getByRole("combobox", { name: /^Product/ }).fill("Black pepper");
    await page.getByRole("option", { name: /Black pepper 550 GL/ }).first().click();
    await drawer.getByRole("combobox", { name: /From lot/ }).click();
    await page.getByRole("option", { name: /free/ }).first().click();
    await drawer.getByLabel(/Quantity/).fill("99999999");
    await drawer.getByRole("button", { name: "Issue material" }).click();
    await expect(drawer.getByText(/has only .* free/)).toBeVisible();
    await noHorizontalScroll(page);
  });

  test("cancelling asks for a reason", async ({ page }) => {
    await as(page, "demo_owner");
    await page.goto(`/purchasing/job-work/${draft}`);
    await act(page, "Cancel order");
    const dialog = page.getByRole("dialog");
    await dialog.getByRole("button", { name: "Cancel order" }).click();
    await expect(dialog.getByText("Give a reason")).toBeVisible();
    await dialog.getByRole("textbox").fill("Job worker closed");
    await dialog.getByRole("button", { name: "Cancel order" }).click();
    await expect(page.getByText("Cancelled").first()).toBeVisible();
  });
});

test.describe("job work at phone width", () => {
  test.use({ viewport: { width: 390, height: 844 } });

  test("the list and the record fit the screen and keep their actions reachable", async ({ page }) => {
    await as(page, "demo_owner");
    await page.goto("/purchasing/job-work");
    await expect(page.getByText("JW-26-0002").first()).toBeVisible();
    await noHorizontalScroll(page);
    await page.goto(`/purchasing/job-work/${partly}`);
    await expect(page.getByTestId("jw-balance")).toHaveAttribute("data-result", "warn");
    await noHorizontalScroll(page);
    await act(page, "Issue material");
    await expect(page.getByRole("dialog")).toBeVisible();
    await noHorizontalScroll(page);
  });
});
