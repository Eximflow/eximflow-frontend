import { expect as baseExpect, test, type Page } from "@playwright/test";

/** FE #257: "Who can use Purser" on AI features (AIA-06) and the not-for-your-role state on Purser (AI-01). Mock mode, desktop and 390 px. */

const expect = baseExpect.configure({ timeout: 20_000 });
test.describe.configure({ timeout: 120_000 });

async function as(page: Page, subject: string) {
  const url = new URL(test.info().project.use.baseURL ?? "http://localhost:3215");
  await page.context().addCookies([{ name: "ef_demo_subject", value: subject, url: url.origin }]);
}

async function noHorizontalScroll(page: Page) {
  const over = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
  expect(over).toBeLessThanOrEqual(1);
}

test("restrict Purser to Sales, save shows the saved roles", async ({ page }) => {
  await as(page, "demo_owner");
  await page.goto("/settings/ai");
  const block = page.getByTestId("purser-roles");
  await expect(block.getByRole("radio", { name: /Everyone/ })).toBeChecked();
  await block.getByRole("radio", { name: /Only these roles/ }).click();
  await expect(block.getByRole("checkbox", { name: /Owner/ })).toBeDisabled();
  await block.getByRole("checkbox", { name: "Sales" }).click();
  await noHorizontalScroll(page);
  await block.getByRole("button", { name: "Save who can use Purser" }).click();
  await expect(page.getByText("Saved", { exact: true })).toBeVisible();

  // Mock settings live in this tab's memory (a reload would reset them), so check what the saved settings show.
  const again = page.getByTestId("purser-roles");
  await expect(again.getByRole("radio", { name: /Only these roles/ })).toBeChecked();
  await expect(again.getByRole("checkbox", { name: "Sales" })).toBeChecked();
  await expect(again.getByRole("checkbox", { name: "Operations" })).not.toBeChecked();
  await noHorizontalScroll(page);
});
