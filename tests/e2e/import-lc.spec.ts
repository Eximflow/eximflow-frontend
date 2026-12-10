import { expect as baseExpect, test, type Page } from "@playwright/test";

const expect = baseExpect.configure({ timeout: 15_000 });
test.describe.configure({ timeout: 90_000 });

/**
 * Import LCs (LC-01…LC-03f) in mock mode: the Import tab, "Apply for an LC" from an import purchase order, the
 * application → approval → issued flow and the presentations received. Run through the cloud gate, not locally.
 */
const PO5 = "00000041-0000-7000-8000-000000000005";

async function asRole(page: Page, subject: string) {
  const url = test.info().project.use.baseURL ?? "http://localhost:3210";
  await page.context().addCookies([{ name: "ef_demo_subject", value: subject, url }]);
}

/** A header action: a button when it fits, else in the record's "More actions" menu (phone). */
async function headerAction(page: Page, name: string) {
  await expect(page.locator("main h1").first()).toBeAttached();
  const button = page.getByRole("button", { name, exact: true }).filter({ visible: true }).first();
  if (await button.waitFor({ state: "visible", timeout: 3_000 }).then(() => true, () => false)) return button.click();
  await page.getByRole("button", { name: "More actions" }).first().click();
  await page.getByRole("menuitem", { name }).click();
}

test("the Import tab lists import LCs and the Export tab the export LCs", async ({ page }) => {
  await asRole(page, "demo_owner");
  await page.goto("/letters-of-credit?role=import");
  await expect(page.getByText("HTB/ILC/26/00873").first()).toBeVisible();
  await expect(page.getByText("GPB/ILC/26/04417")).toHaveCount(0);
  await page.getByRole("tab", { name: "Export LCs (we receive)" }).click();
  await expect(page.getByText("GPB/ILC/26/04417").first()).toBeVisible();
});

test("apply from an import PO, submit for approval, record issued", async ({ page }) => {
  await asRole(page, "demo_owner");
  await page.goto(`/purchasing/orders/${PO5}`);
  await headerAction(page, "Apply for an LC");
  const dlg = page.getByRole("dialog", { name: "Apply for an LC" });
  await dlg.getByLabel(/Requested expiry date/).fill("+90");
  await dlg.getByLabel(/Requested expiry date/).blur();
  await dlg.getByRole("button", { name: "Create application" }).click();
  await expect(page).toHaveURL(/\/letters-of-credit\/[0-9a-f-]+$/);
  await expect(page.getByText("Application draft").first()).toBeVisible();
  await page.getByRole("button", { name: "Submit application" }).click();
  await expect(page.getByText("Sent for approval").first()).toBeVisible();
  await expect(page.getByRole("link", { name: "Open approval" })).toBeVisible();
  // On a phone the toast sits over the header's buttons: clear it, as a person would.
  const dismiss = page.locator("[aria-live=polite]").getByRole("button", { name: "Dismiss" });
  for (let i = await dismiss.count(); i > 0; i--) await dismiss.first().click().catch(() => {});
  await headerAction(page, "Record issued");
  const issued = page.getByRole("dialog", { name: "Record issued" });
  await issued.getByRole("button", { name: "Record issued" }).click();
  await expect(issued.getByText("Required").first()).toBeVisible();
  await issued.getByLabel(/LC number/).fill("HTB/ILC/26/01000");
  await issued.getByLabel(/Issue date/).fill("today");
  await issued.getByLabel(/Issue date/).blur();
  await issued.getByRole("button", { name: "Record issued" }).click();
  await expect(page.getByText("Issued").first()).toBeVisible();
});

test("presentations received: accept discrepancies goes to approval, refuse needs a reason", async ({ page }) => {
  await asRole(page, "demo_owner");
  await page.goto("/letters-of-credit?role=import");
  await page.getByText("HTB/ILC/26/00873").first().click();
  await page.getByRole("tab", { name: /Presentations/ }).click();
  await expect(page.getByText("IMPBILL-7781")).toBeVisible();
  await page.getByRole("button", { name: "Accept discrepancies" }).click();
  await expect(page.getByText("Sent for approval").first()).toBeVisible();
  await page.getByRole("button", { name: "Refuse documents" }).first().click();
  const dlg = page.getByRole("dialog", { name: "Refuse documents" });
  await dlg.getByRole("button", { name: "Refuse documents" }).click();
  await expect(dlg.getByText("Give a reason.")).toBeVisible();
});

test("without finance:write the applicant actions are hidden", async ({ page }) => {
  await asRole(page, "demo_sales");
  await page.goto(`/purchasing/orders/${PO5}`);
  await expect(page.getByRole("heading", { level: 1 }).first()).toBeVisible();
  await expect(page.getByRole("button", { name: "Apply for an LC" })).toHaveCount(0);
});
