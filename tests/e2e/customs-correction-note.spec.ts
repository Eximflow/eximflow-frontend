import { expect as baseExpect, test, type Page } from "@playwright/test";

const expect = baseExpect.configure({ timeout: 15_000 });
test.describe.configure({ timeout: 90_000 });

/**
 * CUS-02 Checklist tab (#252), mock mode: a returned checklist offers "Draft note to broker"; the note waits in
 * Approvals (nothing is sent), the row then links to it, and a second look is safe. Runs on desktop and at 390 px.
 */

const JOB_0412 = "sh000000-0000-4000-8000-000000000007";
const isPhone = (page: Page) => (page.viewportSize()?.width ?? 1440) < 768;

async function returnTheChecklist(page: Page) {
  await page.goto(`/customs/jobs/${JOB_0412}`);
  await expect(page.getByRole("heading", { level: 1, name: "Customs broker" })).toBeVisible();
  await page.getByRole("button", { name: "Review checklist v1" }).click();
  const dlg = page.getByRole("dialog", { name: "Review the broker's checklist" });
  // the comparison is the backend's: the blocking FOB difference is asked of the broker, then the checklist goes back
  await dlg.getByRole("button", { name: "Decide Invoice value" }).click();
  await page.getByRole("menuitem", { name: "Ask the broker to correct" }).click();
  await page.getByRole("dialog", { name: "Ask the broker to correct" }).getByRole("button", { name: "Save decision" }).click();
  await dlg.getByRole("button", { name: "Return with 1 correction" }).click();
  await expect(dlg).toBeHidden();
  await page.getByRole("tab", { name: /Checklist/ }).click();
}

test("a returned checklist: draft the note, open it in Approvals", async ({ page }) => {
  await returnTheChecklist(page);
  const draft = page.getByRole("button", { name: "Draft note to broker" });
  await expect(draft).toBeVisible();
  if (isPhone(page)) {
    const box = await draft.boundingBox();
    expect(box?.height ?? 0).toBeGreaterThanOrEqual(44);
    const list = await draft.locator("xpath=preceding-sibling::ul[1]").boundingBox();
    expect(Math.abs((box?.width ?? 0) - (list?.width ?? 0))).toBeLessThanOrEqual(24);
    const over = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
    expect(over).toBeLessThanOrEqual(1);
  }
  await draft.click();
  const dlg = page.getByRole("dialog", { name: "Draft the note to the broker" });
  await dlg.getByLabel("Closing line").fill("Please send the revised checklist today.");
  await dlg.getByRole("button", { name: "Draft note" }).click();
  await expect(page.getByText("Correction note drafted for approval")).toBeVisible();
  const open = page.getByRole("link", { name: "Open note in Approvals" });
  await expect(open).toBeVisible();
  await expect(open).toHaveAttribute("href", /\/approvals\?id=.+/);
  await expect(page.getByText("To the broker by email, after approval")).toBeVisible();
});

test("a pending checklist has no note button", async ({ page }) => {
  await page.goto(`/customs/jobs/${JOB_0412}?tab=checklist`);
  await expect(page.getByText("Version 1").first()).toBeVisible();
  await expect(page.getByRole("button", { name: "Draft note to broker" })).toHaveCount(0);
});
