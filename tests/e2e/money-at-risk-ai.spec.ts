import { expect, test, type Page } from "@playwright/test";

/**
 * #248 Money at risk: the AI's order, the AI's sentence and "Draft next step" into Approvals (mock mode, desktop and
 * 390 px phone): switch the order (URL, "Ranked by AI", sentences), draft a next step (dialog, toast, link to the
 * approval, nothing sent), the no-contact error, a reader without finance:write, and the phone layout (the dialog is a
 * full-height sheet with its primary button in reach, the order control fits its row, no sideways scroll).
 * Run through the cloud gate, never locally.
 */

const isPhone = (page: Page) => (page.viewportSize()?.width ?? 1440) < 900;

async function as(page: Page, subject: string) {
  const { hostname } = new URL(page.url() === "about:blank" ? (process.env.E2E_BASE_URL ?? "http://localhost:3100") : page.url());
  await page.context().addCookies([{ name: "ef_demo_subject", value: subject, domain: hostname, path: "/" }]);
}

async function noHorizontalScroll(page: Page) {
  const over = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
  expect(over).toBeLessThanOrEqual(1);
}

const rows = (page: Page) => page.locator("[data-risk-row]");
const row = (page: Page, kind: string) => page.locator(`[data-risk-row][data-kind="${kind}"]`);

test.describe("money at risk: AI order and draft next step", () => {
  test("switch to the AI's order: it lives in the URL, shows who ranked, and the AI's sentences sit under the server's", async ({ page }) => {
    await page.goto("/money-at-risk");
    await expect(rows(page)).toHaveCount(11);
    const toggle = page.locator("[data-order-toggle]");
    await expect(toggle).toBeVisible();
    await expect(page.locator("[data-ranked-by]")).toHaveCount(0);
    // Default order: the largest amount first (the overdue USD item), and the AI's sentence is already under its item.
    await expect(rows(page).first()).toHaveAttribute("data-kind", "proceeds_deadline");
    await expect(row(page, "incentive_not_credited").locator("[data-ai-sentence]")).toContainText("Claimed 41 days ago");
    await expect(row(page, "bank_overcharge").locator("[data-ai-sentence]")).toHaveCount(0);

    await toggle.getByRole("tab", { name: "Most important first", exact: true }).click();
    await expect(page).toHaveURL(/\/money-at-risk\?order=ai$/);
    await expect(page.locator("[data-ranked-by]")).toContainText("Ranked by AI");
    await expect(page.locator("[data-ranked-by] [data-ai-mark]")).toBeVisible();
    await expect(rows(page).first()).toHaveAttribute("data-kind", "incentive_not_credited");
    await expect(rows(page).nth(1)).toHaveAttribute("data-kind", "incentive_unclaimed");
    await expect(rows(page)).toHaveCount(11);
    // The server's own sentence stays visible above the AI's.
    await expect(row(page, "incentive_not_credited").getByText("INR 1,50,000.00 claimed 41 days ago has not been credited.", { exact: true })).toBeVisible();
    await noHorizontalScroll(page);
    if (isPhone(page)) {
      const box = await toggle.boundingBox();
      const width = page.viewportSize()!.width;
      expect(box!.x).toBeGreaterThanOrEqual(0);
      expect(box!.x + box!.width).toBeLessThanOrEqual(width);
    }
    // A reload keeps the order; the kind filter and the order live side by side.
    await page.reload();
    await expect(rows(page).first()).toHaveAttribute("data-kind", "incentive_not_credited");
    await page.locator('[data-kind-tab="scrip_expiring"]').click();
    await expect(page).toHaveURL(/order=ai/);
    await expect(page).toHaveURL(/kind=scrip_expiring/);
    await expect(rows(page)).toHaveCount(1);
    await page.locator("[data-order-toggle]").getByRole("tab", { name: "Largest amount first", exact: true }).click();
    await expect(page).toHaveURL(/\/money-at-risk\?kind=scrip_expiring$/);
  });

  test("draft a next step: the dialog, the toast and the link to Approvals; nothing is sent", async ({ page }) => {
    await page.goto("/money-at-risk");
    await expect(rows(page)).toHaveCount(11);
    await row(page, "incentive_unclaimed").getByRole("button", { name: "Draft next step", exact: true }).click();
    const dialog = page.getByRole("dialog");
    await expect(dialog.getByRole("heading", { name: "Draft the next step", exact: true })).toBeVisible();
    await expect(dialog.getByText("EximFlow writes the message. It waits in Approvals and nothing is sent until someone approves it.", { exact: true })).toBeVisible();
    const submit = dialog.getByRole("button", { name: "Draft for approval", exact: true });
    await expect(submit).toBeEnabled();
    await expect(submit).toBeInViewport();
    if (isPhone(page)) {
      // A full-height sheet: it fills most of the screen and the primary button is inside it.
      const box = await dialog.boundingBox();
      expect(box!.height).toBeGreaterThanOrEqual(page.viewportSize()!.height * 0.85);
      expect(box!.width).toBeLessThanOrEqual(page.viewportSize()!.width + 1);
      await noHorizontalScroll(page);
    }
    await dialog.getByRole("textbox", { name: /Note for the message/ }).fill("Please confirm by Friday");
    await expect(dialog.getByText("24 of 500 characters", { exact: true })).toBeVisible();
    await submit.click();
    await expect(dialog).toBeHidden();
    await expect(page.locator("[role=status]").getByText("Draft waiting in Approvals", { exact: true }).filter({ visible: true }).first()).toBeVisible();
    const made = row(page, "incentive_unclaimed").locator("[data-draft-made]");
    await expect(made.getByRole("link", { name: "Draft waiting in Approvals", exact: true })).toHaveAttribute("href", /^\/approvals\?id=[0-9a-f-]{36}$/);
    await expect(made.locator("[data-ai-mark]")).toBeVisible();
    await expect(page.getByText(/\bsent to\b/i)).toHaveCount(0);
    // The item is still at risk: drafting changes nothing about the list.
    await expect(rows(page)).toHaveCount(11);
  });

  test("a party without a WhatsApp contact is told so inline, and an item without a suggested party starts with no recipient", async ({ page }) => {
    await page.goto("/money-at-risk");
    await expect(rows(page)).toHaveCount(11);
    await row(page, "incentive_unclaimed").getByRole("button", { name: "Draft next step", exact: true }).click();
    const dialog = page.getByRole("dialog");
    await dialog.getByRole("tab", { name: "WhatsApp", exact: true }).click();
    await dialog.getByRole("button", { name: "Draft for approval", exact: true }).click();
    await expect(dialog.getByText("This party has no WhatsApp contact", { exact: true })).toBeVisible();
    await expect(dialog).toBeVisible();
    await dialog.getByRole("button", { name: "Cancel", exact: true }).click();
    await expect(dialog).toBeHidden();
    await row(page, "scrip_expiring").getByRole("button", { name: "Draft next step", exact: true }).click();
    await expect(page.getByRole("dialog").getByRole("button", { name: "Draft for approval", exact: true })).toBeDisabled();
  });

  test("contacts follow the channel: the party's preferred channel starts, a contact is picked, switching channel clears it", async ({ page }) => {
    await page.goto("/money-at-risk");
    await expect(rows(page)).toHaveCount(11);
    // Demo Noor Al Khaleej prefers WhatsApp.
    await row(page, "forward_cover_unused").getByRole("button", { name: "Draft next step", exact: true }).click();
    let dialog = page.getByRole("dialog");
    await expect(dialog.getByRole("tab", { name: "WhatsApp", exact: true })).toHaveAttribute("aria-selected", "true");
    await dialog.getByRole("combobox", { name: /Contact/ }).click();
    await expect(page.getByRole("option", { name: /Omar Haddad/ })).toBeVisible();
    await page.keyboard.press("Escape");
    await dialog.getByRole("button", { name: "Cancel", exact: true }).click();
    // Rheinfeld has two email contacts and no WhatsApp one.
    await row(page, "lc_presentation_closing").getByRole("button", { name: "Draft next step", exact: true }).click();
    dialog = page.getByRole("dialog");
    await dialog.getByRole("combobox", { name: /Contact/ }).click();
    await page.getByRole("option", { name: /Jonas Brandt/ }).click();
    await expect(dialog.getByRole("combobox", { name: /Contact/ })).toContainText("Jonas Brandt");
    await dialog.getByRole("tab", { name: "WhatsApp", exact: true }).click();
    await expect(dialog.getByRole("combobox", { name: /Contact/ })).toContainText("First contact with this channel");
    await dialog.getByRole("tab", { name: "Email", exact: true }).click();
    await dialog.getByRole("combobox", { name: /Contact/ }).click();
    await page.getByRole("option", { name: /Jonas Brandt/ }).click();
    await dialog.getByRole("button", { name: "Draft for approval", exact: true }).click();
    await expect(dialog).toBeHidden();
    await expect(row(page, "lc_presentation_closing").locator("[data-draft-made]")).toBeVisible();
  });

  test("a reader without finance:write sees the list and the AI's sentences but no Draft next step", async ({ page }) => {
    await as(page, "demo_admin");
    await page.goto("/money-at-risk");
    await expect(rows(page)).toHaveCount(11);
    await expect(page.getByRole("button", { name: "Draft next step", exact: true })).toHaveCount(0);
    await expect(row(page, "incentive_not_credited").locator("[data-ai-sentence]")).toBeVisible();
  });
});
