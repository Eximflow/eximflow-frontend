import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page } from "@playwright/test";

/**
 * OPS-06/OPS-07 platform console workspaces (#267), mock mode: demo_owner is an operator. The list (search, hold filter),
 * the detail (members, credits, usage), suspend and resume with a reason, the AI override, the monthly limits, no
 * horizontal scroll at 390 px. Anyone else gets the not-found page (#263 gate).
 */

async function as(page: Page, subject: string) {
  const { hostname } = new URL(page.url() === "about:blank" ? (process.env.E2E_BASE_URL ?? "http://localhost:3100") : page.url());
  await page.context().addCookies([{ name: "ef_demo_subject", value: subject, domain: hostname, path: "/" }]);
}

async function noHorizontalScroll(page: Page) {
  const over = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
  expect(over).toBeLessThanOrEqual(1);
}

async function noSeriousA11y(page: Page) {
  const r = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa", "wcag21aa"]).analyze();
  expect(r.violations.filter((v) => v.impact === "serious" || v.impact === "critical").map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(" ")).join(", ")}`)).toEqual([]);
}

test.describe.configure({ timeout: 90_000 });

test.describe("Platform console workspaces (OPS-06, OPS-07)", () => {
  test("an operator finds a workspace and opens it", async ({ page }) => {
    await as(page, "demo_owner");
    await page.goto("/ops/workspaces");
    await expect(page.getByRole("heading", { level: 1, name: "Workspaces", exact: true })).toBeVisible();
    const rows = page.getByRole("list", { name: "Workspaces", exact: true }).getByRole("listitem");
    await expect(rows).toHaveCount(4);
    await expect(page.getByRole("link", { name: "Open Quick Trade Synthetic", exact: true }).locator("xpath=ancestor::li")).toContainText("Paused by EximFlow");
    await noHorizontalScroll(page);
    await noSeriousA11y(page);

    // search, then the hold filter
    await page.getByRole("searchbox", { name: "Search by name" }).fill("meridian");
    await expect(rows).toHaveCount(1);
    await page.getByRole("searchbox", { name: "Search by name" }).fill("");
    await expect(rows).toHaveCount(4);
    await page.getByRole("tab", { name: "Paused", exact: true }).click();
    await expect(rows).toHaveCount(1);
    await expect(rows.first()).toContainText("Quick Trade Synthetic");
    await page.getByRole("tab", { name: "All", exact: true }).click();
    await expect(rows).toHaveCount(4);

    // open one
    await page.getByRole("link", { name: "Open Meridian Exports Synthetic", exact: true }).click();
    await expect(page).toHaveURL(/\/ops\/workspaces\/0190f0d4-7c1a-7000-a000-000000000001$/);
    await expect(page.getByRole("heading", { level: 1, name: "Meridian Exports Synthetic", exact: true })).toBeVisible();
    await expect(page.getByTestId("ops-workspace-members")).toContainText("anita@meridian.example");
    await expect(page.getByTestId("ops-workspace-credits")).toContainText("212.5 credits");
    await expect(page.getByTestId("ops-workspace-cost")).toContainText("$14.21");
    await expect(page.getByRole("link", { name: "Manage credits", exact: true })).toHaveAttribute("href", /\/ops\/workspaces\/0190f0d4-7c1a-7000-a000-000000000001\/credits$/);
    await noHorizontalScroll(page);
    await noSeriousA11y(page);

    // "Manage credits" opens #265's page for the same workspace
    await page.getByRole("link", { name: "Manage credits", exact: true }).click();
    await expect(page).toHaveURL(/\/ops\/workspaces\/0190f0d4-7c1a-7000-a000-000000000001\/credits$/);
    await expect(page.getByRole("heading", { level: 1, name: "Meridian Exports Synthetic", exact: true })).toBeVisible();
  });

  test("an operator suspends and resumes, switches AI off and sets limits", async ({ page }) => {
    await as(page, "demo_owner");
    await page.goto("/ops/workspaces/0190f0d4-7c1a-7000-a000-000000000001");
    await expect(page.getByRole("heading", { level: 1, name: "Meridian Exports Synthetic", exact: true })).toBeVisible();

    // suspend needs a reason
    await page.getByRole("button", { name: "Suspend", exact: true }).click();
    const dialog = page.getByRole("dialog");
    await expect(dialog).toContainText("Its people can sign in but can't use EximFlow until you resume it. Their data is kept.");
    await dialog.getByRole("button", { name: "Suspend", exact: true }).click();
    await expect(dialog.getByText("Enter a reason.")).toBeVisible();
    await dialog.getByRole("textbox", { name: /^Reason \(internal\)/ }).fill("Chargeback dispute");
    await dialog.getByRole("button", { name: "Suspend", exact: true }).click();
    await expect(page.getByText("Meridian Exports Synthetic suspended.")).toBeVisible();
    await expect(page.getByTestId("ops-workspace-summary")).toContainText("Paused by EximFlow since");
    await expect(page.getByText("Reason (internal): Chargeback dispute")).toBeVisible();

    // resume
    await page.getByRole("button", { name: "Resume", exact: true }).click();
    await page.getByRole("dialog").getByRole("button", { name: "Resume", exact: true }).click();
    await expect(page.getByText("Meridian Exports Synthetic resumed.")).toBeVisible();
    await expect(page.getByRole("button", { name: "Suspend", exact: true })).toBeVisible();

    // AI override: chosen features off
    const ai = page.getByTestId("ops-ai-override");
    await ai.getByRole("tab", { name: "Chosen features off", exact: true }).click();
    await ai.getByRole("checkbox", { name: "Voice notes", exact: true }).click();
    await ai.getByRole("checkbox", { name: "Translation", exact: true }).click();
    await ai.getByRole("textbox", { name: /^Reason \(internal\)/ }).fill("Cost spike");
    await ai.getByRole("button", { name: "Save override", exact: true }).click();
    await expect(page.getByText("AI override saved.")).toBeVisible();
    await expect(ai).toContainText("Set by ops@example.test");

    // limits: 10.05 voice minutes is refused in the form, 60 goes through
    const limits = page.getByTestId("ops-limits");
    await expect(limits.locator("li[data-limit]")).toHaveCount(10);
    const voice = limits.locator('li[data-limit="voice_minutes"]').getByRole("textbox", { name: "Limit for Voice minutes" });
    await voice.fill("10.05");
    await limits.locator('li[data-limit="assistant_questions"]').getByRole("textbox", { name: "Limit for Questions to Purser" }).fill("300");
    await limits.getByRole("textbox", { name: /^Reason \(internal\)/ }).fill("Early access trial");
    await limits.getByRole("button", { name: "Save limits", exact: true }).click();
    await expect(limits.getByText("Fix the limits marked in red first.")).toBeVisible();
    await voice.fill("60");
    await limits.getByRole("button", { name: "Save limits", exact: true }).click();
    await expect(page.getByText("Limits saved.")).toBeVisible();
    await expect(limits.locator('li[data-limit="voice_minutes"]')).toContainText("Set for this workspace");
    await noHorizontalScroll(page);
    await noSeriousA11y(page);
  });

  test("anyone else gets the not-found page", async ({ page }) => {
    await as(page, "demo_viewer");
    await page.goto("/ops/workspaces");
    await expect(page.getByTestId("ops-not-found")).toBeVisible();
    await expect(page.getByRole("heading", { name: "Workspaces", exact: true })).toHaveCount(0);
  });
});
