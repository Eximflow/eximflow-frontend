import { expect as baseExpect, test, type Page } from "@playwright/test";

const expect = baseExpect.configure({ timeout: 20_000 });
test.describe.configure({ timeout: 150_000 });

/**
 * IMX-05 Review tab in mock mode: open a batch, wait for the Tally export to be read, edit a proposed party, accept it,
 * link a duplicate to the existing record, accept in bulk and reject in bulk. Desktop and 390 px. Run through the cloud
 * gate (scripts/agents/cloud-gate.sh), not locally.
 */
async function asRole(page: Page, subject: string) {
  const url = test.info().project.use.baseURL ?? "http://localhost:3100";
  await page.context().addCookies([{ name: "ef_demo_subject", value: subject, url }]);
}

const tab = (page: Page, i: 0 | 1) => page.getByRole("tablist", { name: "Import sections", exact: true }).getByRole("tab").nth(i);
const kind = (page: Page, name: string) => page.getByRole("tablist", { name: "Kinds of records", exact: true }).getByRole("tab", { name, exact: true });
const row = (page: Page, name: string) => page.getByTestId("review-row").filter({ has: page.getByRole("button", { name: `Review ${name}`, exact: true }) });

async function noSidewaysScroll(page: Page) {
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
  expect(overflow).toBeLessThanOrEqual(0);
}

async function openReview(page: Page) {
  await asRole(page, "demo_owner");
  await page.goto("/settings/data/onboarding-import");
  await page.getByRole("link").filter({ has: page.getByText("Old Expodite documents", { exact: true }) }).click();
  // The mock reads a file per poll (3 s): the Tally export is read after two.
  await expect(page.getByTestId("onboarding-file").filter({ hasText: "tally-masters.xml" })).toContainText("Read · 12 records", { timeout: 40_000 });
  await tab(page, 1).click();
  await expect(kind(page, "Parties 8 to review")).toBeVisible({ timeout: 20_000 });
}

test("edit, accept, link a duplicate, then reject in bulk", async ({ page }, info) => {
  const phone = info.project.name === "phone";
  await openReview(page);
  await expect(kind(page, "Products 4 to review")).toBeVisible();
  await expect(page.getByTestId("review-row")).toHaveCount(8);

  // the AI reading and the duplicate are marked
  const north = row(page, "Demo Northwind GmbH");
  await expect(north).toContainText("Seen in 14 files");
  await expect(north).toContainText("90% confident");
  await expect(row(page, "Demo Noor Trading LLC")).toContainText("Already in EximFlow: Demo Noor Trading L.L.C.");
  if (phone) await noSidewaysScroll(page);

  // edit: open the sheet, change the city, save, then accept
  await north.getByRole("button", { name: "Review Demo Northwind GmbH", exact: true }).click();
  const sheet = page.getByRole("dialog");
  await expect(sheet.getByTestId("proposal-evidence").first()).toContainText("INV-2025-118.pdf · page 1");
  if (phone) {
    const box = await sheet.boundingBox();
    expect(box!.height).toBeGreaterThanOrEqual((page.viewportSize()?.height ?? 0) - 2);
    await noSidewaysScroll(page);
  }
  await sheet.getByLabel("City", { exact: true }).fill("Bremen");
  await sheet.getByRole("button", { name: "Save changes", exact: true }).click();
  await expect(page.getByText("Changes saved", { exact: true })).toBeVisible();
  await expect(sheet.getByLabel("City", { exact: true })).toHaveValue("Bremen");
  await sheet.getByRole("button", { name: "Accept Demo Northwind GmbH", exact: true }).click();
  await expect(sheet.getByText("Created", { exact: true })).toBeVisible();
  await sheet.getByRole("button", { name: "Close", exact: true }).click();
  await expect(sheet).toHaveCount(0);
  await expect(row(page, "Demo Northwind GmbH")).toContainText("Created");
  await expect(row(page, "Demo Northwind GmbH")).toContainText("Bremen");
  await expect(row(page, "Demo Northwind GmbH").getByRole("link", { name: "Open record", exact: true })).toBeVisible();

  // link the duplicate to the existing party
  const alNoor = row(page, "Demo Noor Trading LLC");
  if (phone) {
    const box = await alNoor.getByRole("button", { name: "Link Demo Noor Trading LLC to the existing record", exact: true }).boundingBox();
    expect(box!.height).toBeGreaterThanOrEqual(44);
  }
  await alNoor.getByRole("button", { name: "Link Demo Noor Trading LLC to the existing record", exact: true }).click();
  await expect(alNoor).toContainText("Linked");
  await expect(kind(page, "Parties 6 to review")).toBeVisible();

  // bulk reject two buyers
  await page.getByRole("checkbox", { name: "Select Demo Pacific Rim Imports", exact: true }).click();
  await page.getByRole("checkbox", { name: "Select Buyer 4 Trading Co", exact: true }).click();
  const bar = page.getByTestId("bulk-bar");
  await expect(bar).toContainText("2 selected");
  const reject = bar.getByRole("button", { name: "Reject selected", exact: true });
  if (phone) {
    expect((await reject.boundingBox())!.height).toBeGreaterThanOrEqual(44);
    // the bar is inside the screen and nothing (a bottom tab bar) sits over its buttons
    const viewport = page.viewportSize()!;
    const box = (await bar.boundingBox())!;
    expect(box.y + box.height).toBeLessThanOrEqual(viewport.height + 1);
    const covered = await reject.evaluate((el) => {
      const r = el.getBoundingClientRect();
      const top = document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2);
      return !(top && el.contains(top));
    });
    expect(covered).toBe(false);
  }
  await reject.click();
  await expect(page.getByTestId("bulk-summary")).toHaveText("2 rejected · 0 need fixing");
  await expect(row(page, "Demo Pacific Rim Imports")).toContainText("Rejected");
  await expect(row(page, "Buyer 4 Trading Co")).toContainText("Rejected");
  await expect(kind(page, "Parties 4 to review")).toBeVisible();
  if (phone) await noSidewaysScroll(page);
});

test("bulk accept reports what needs fixing and keeps those rows selected", async ({ page }) => {
  await openReview(page);
  for (const name of ["Sunrise Foods", "Buyer 5 Trading Co"]) await page.getByRole("checkbox", { name: `Select ${name}`, exact: true }).click();
  await page.getByTestId("bulk-bar").getByRole("button", { name: "Accept selected", exact: true }).click();
  await expect(page.getByTestId("bulk-summary")).toHaveText("1 created · 0 linked · 1 need fixing");
  await expect(row(page, "Buyer 5 Trading Co")).toContainText("Created");
  await expect(row(page, "Sunrise Foods")).toContainText("Country is missing.");
  await expect(page.getByRole("checkbox", { name: "Select Sunrise Foods", exact: true })).toBeChecked();
});

test("finance-only kinds are disabled without finance access", async ({ page }) => {
  await asRole(page, "demo_admin");
  await page.goto("/settings/data/onboarding-import");
  await page.getByRole("link").filter({ has: page.getByText("Old Expodite documents", { exact: true }) }).click();
  await expect(page.getByTestId("onboarding-file").filter({ hasText: "tally-masters.xml" })).toContainText("Read · 12 records", { timeout: 40_000 });
  await tab(page, 1).click();
  await kind(page, "Bank accounts 1 to review").click();
  await expect(page.getByRole("button", { name: "Accept Main account", exact: true })).toBeDisabled();
  await expect(page.getByText("Accepting bank accounts needs finance access", { exact: true })).toBeVisible();
});
