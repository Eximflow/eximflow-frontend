import AxeBuilder from "@axe-core/playwright";
import { expect as baseExpect, test, type Page } from "@playwright/test";

/**
 * Group T, assistant side (docs/frontend/modules/T-ai-assist.md): Purser page and panel (AI-01, AIA-01), voice
 * notes (AIA-02), regulatory watch (AIA-03), external systems (AIA-04), skills and evals (AIA-05), AI features
 * and usage (AIA-06), recovery plans (AIA-07). Mock mode; desktop runs the flows with the keyboard where it
 * matters, phone checks the same flows fit (cards, sheets, no horizontal scroll).
 */

const expect = baseExpect.configure({ timeout: 20_000 });
test.describe.configure({ timeout: 150_000 });

const width = (page: Page) => page.viewportSize()?.width ?? 1440;
const isPhone = (page: Page) => width(page) < 768;
/** Below 900 px the shell has bottom tabs and no sidebar or top-bar Ask Purser (tablet portrait included). */
const compactShell = (page: Page) => width(page) < 900;
/** The Purser history sits beside the thread from 1280 px; narrower, it opens as a drawer. */
async function openHistory(page: Page) {
  if (width(page) >= 1280) return page.getByRole("navigation", { name: "Conversations" }).first();
  await page.getByRole("button", { name: "Conversations" }).first().click();
  return page.getByRole("dialog", { name: "Conversations" }).getByRole("navigation", { name: "Conversations" });
}

async function as(page: Page, subject: string) {
  const url = new URL(test.info().project.use.baseURL ?? "http://localhost:3215");
  await page.context().addCookies([{ name: "ef_demo_subject", value: subject, url: url.origin }]);
}

async function aiOff(page: Page) {
  const url = new URL(test.info().project.use.baseURL ?? "http://localhost:3215");
  await page.context().addCookies([{ name: "ef_mock_ai", value: "off", url: url.origin }]);
}

async function axe(page: Page) {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.waitForTimeout(300);
  const r = await new AxeBuilder({ page }).include("main").withTags(["wcag2a", "wcag2aa", "wcag21aa"]).analyze();
  const bad = r.violations.filter((v) => v.impact === "serious" || v.impact === "critical");
  expect(bad.map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(" ")).slice(0, 3).join(" | ")}`)).toEqual([]);
}

async function noHorizontalScroll(page: Page) {
  const over = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
  expect(over).toBeLessThanOrEqual(1);
}

const composer = (page: Page) => page.locator("#purser-composer");

/* ------------------------------------------------------------------ AI-01 Purser */

test.describe("Purser (AI-01)", () => {
  test("asks with the keyboard, streams an answer and opens a cited record", async ({ page }) => {
    await page.goto("/purser?c=new");
    await expect(page.getByRole("heading", { name: "Ask about your trade" })).toBeVisible();
    if (!isPhone(page)) await page.keyboard.press("/");
    else await composer(page).click();
    await composer(page).fill("What could miss the vessel this week?");
    await composer(page).press("Enter");
    await expect(page).toHaveURL(/c=[0-9a-f-]{36}/);
    const chip = page.getByRole("link", { name: "Open EXP-0421" }).first();
    await expect(chip).toBeVisible();
    await expect(page.getByRole("link", { name: "Open EXP-0418" }).first()).toBeVisible();
    await expect(chip).toHaveAttribute("href", /\/shipments\//);
    await noHorizontalScroll(page);
    if (!isPhone(page)) {
      await chip.focus();
      await page.keyboard.press("Enter");
      await expect(page).toHaveURL(/\/shipments\//);
    }
  });

  test("a reminder becomes a draft waiting in Approvals", async ({ page }) => {
    await page.goto("/purser?c=new");
    await composer(page).fill("Remind Al Noor about EXP-0421");
    await composer(page).press("Enter");
    await expect(page.getByText("Waiting in Approvals").first()).toBeVisible();
    await expect(page.getByRole("link", { name: /Review in Approvals/ }).first()).toHaveAttribute("href", /\/approvals\?id=/);
  });

  test("a viewer is told receivables aren't available, with no record chips", async ({ page }) => {
    await as(page, "demo_viewer");
    await page.goto("/purser?c=new");
    await composer(page).fill("Which invoices are overdue?");
    await composer(page).press("Enter");
    await expect(page.getByText("Receivables aren't available to your role.")).toBeVisible();
    await expect(page.getByRole("link", { name: /Open INV-/ })).toHaveCount(0);
  });

  test("reading outside content stops further steps", async ({ page }) => {
    await page.goto("/purser?c=new");
    await composer(page).fill("Draft a reply to the latest email from Al Noor");
    await composer(page).press("Enter");
    await expect(page.getByText(/read messages or documents from outside the company/).first()).toBeVisible();
    await expect(page.getByRole("link", { name: /Review in Approvals/ })).toHaveCount(0);
  });

  test("history: search, archive and restore", async ({ page }) => {
    test.skip(isPhone(page), "desktop sidebar; phone has its own history test");
    await page.goto("/purser");
    await expect(composer(page)).toBeVisible();
    const history = await openHistory(page);
    await expect(history.getByRole("link", { name: /Remind Al Noor about EXP-0421/ })).toBeVisible();
    await page.getByRole("searchbox", { name: "Search conversations" }).first().fill("overdue");
    await expect(history.getByRole("link", { name: /Which invoices are overdue/ })).toBeVisible();
    await expect(history.getByRole("link", { name: /Remind Al Noor/ })).toHaveCount(0);
    await history.getByRole("link", { name: /Which invoices are overdue/ }).click();
    await page.getByRole("button", { name: "Conversation actions" }).first().click();
    await page.getByRole("menuitem", { name: "Archive conversation" }).click();
    await expect(page.getByText("This conversation is archived. Restore it to ask again.").first()).toBeVisible();
    await page.getByRole("button", { name: "Restore conversation" }).first().click();
    await expect(composer(page)).toBeVisible();
    await axe(page);
  });

  test("phone: history is its own screen and a conversation opens full screen", async ({ page }) => {
    test.skip(!isPhone(page), "phone layout");
    await page.goto("/purser");
    await page.getByRole("link", { name: /Remind Al Noor about EXP-0421/ }).click();
    await expect(page).toHaveURL(/c=/);
    await expect(page.getByText("Waiting in Approvals").first()).toBeVisible();
    await expect(composer(page)).toBeVisible();
    await noHorizontalScroll(page);
  });

  test("AI off: the manual path", async ({ page }) => {
    await aiOff(page);
    await page.goto("/purser");
    await expect(page.getByRole("heading", { name: "Purser is off" })).toBeVisible();
    await expect(page.getByRole("link", { name: "Open search" })).toHaveAttribute("href", "/search");
  });
});

/* ------------------------------------------------------------------ AIA-01 assist panel */

test.describe("Purser tab in the assist panel (AIA-01)", () => {
  test("Ask Purser opens the tab with the page's prompts and answers in place", async ({ page }) => {
    test.skip(compactShell(page), "below 900 px the shell has no top-bar Ask Purser; ⌘K asks Purser instead");
    await page.goto("/shipments");
    const ask = page.getByRole("button", { name: /Ask Purser/ });
    await ask.focus();
    await page.keyboard.press("Enter");
    const panel = page.getByRole("complementary", { name: /Assist|Purser/ }).last();
    await expect(page.locator("#assist-purser-composer")).toBeVisible();
    await expect(panel.getByRole("button", { name: "What could miss the vessel this week?" })).toBeVisible();
    await panel.getByRole("button", { name: "What could miss the vessel this week?" }).click();
    await expect(panel.getByRole("link", { name: "Open EXP-0421" }).first()).toBeVisible();
    await expect(panel.getByRole("link", { name: /Open in Purser/ })).toHaveAttribute("href", /\/purser\?c=/);
  });
});

/* ------------------------------------------------------------------ AIA-02 Voice notes */

test.describe("Voice notes (AIA-02)", () => {
  test("upload a Spanish note, read the translation, save the task", async ({ page }) => {
    test.skip(isPhone(page), "upload from the desktop toolbar; phone uses the same dialog from the menu");
    await page.goto("/ai/voice-notes");
    await page.getByRole("button", { name: "Upload a recording" }).click();
    const dialog = page.getByRole("dialog", { name: "Upload a recording" });
    await dialog.locator('input[type="file"]').setInputFiles({ name: "nota-exp0425.ogg", mimeType: "audio/ogg", buffer: Buffer.alloc(244_000, 1) });
    await expect(dialog.getByText("nota-exp0425.ogg")).toBeVisible();
    await dialog.getByRole("combobox", { name: "Language" }).click();
    await page.getByRole("option", { name: "Spanish" }).first().click();
    await dialog.getByRole("button", { name: "Save the note" }).click();
    const drawer = page.getByRole("dialog", { name: /Voice note from/ });
    await expect(drawer).toBeVisible();
    await drawer.getByRole("tab", { name: "English" }).click();
    await expect(drawer.getByText(/Translated from Spanish/)).toBeVisible();
    await drawer.getByRole("button", { name: "Create task" }).click();
    await expect(page.getByText("Task created").first()).toBeVisible();
    await expect(drawer.getByText("1 of 1 decided")).toBeVisible();
  });

  test("a party's note proposes nothing; an owner's note with an open task can't be archived", async ({ page }) => {
    await page.goto("/ai/voice-notes");
    await page.getByText("Al Noor Trading LLC").first().click();
    const drawer = page.getByRole("dialog", { name: /Voice note from Al Noor/ });
    await expect(drawer.getByText(/goes through the inbox like any message/)).toBeVisible();
    await expect(drawer.getByRole("button", { name: "Create task" })).toHaveCount(0);
    await drawer.getByRole("button", { name: "Close" }).first().click();
    await page.getByText("Daniel Okafor").first().click();
    const d2 = page.getByRole("dialog", { name: /Voice note from Daniel Okafor/ });
    await d2.getByRole("button", { name: "Note actions" }).click();
    await page.getByRole("menuitem", { name: "Archive note" }).click();
    await page.getByRole("button", { name: /^Archive/ }).last().click();
    await expect(page.getByText(/Open tasks/).first()).toBeVisible();
    await noHorizontalScroll(page);
  });

  test("reject a suggestion with a reason; AI off shows the manual twin", async ({ page }) => {
    await page.goto("/ai/voice-notes");
    await page.getByText("Minh Tran").first().click();
    const drawer = page.getByRole("dialog", { name: /Voice note from Minh Tran/ });
    await drawer.getByRole("button", { name: "Not this" }).first().click();
    await drawer.getByRole("textbox", { name: /Why not/ }).fill("Already agreed by email");
    await drawer.getByRole("button", { name: "Don't save this" }).click();
    await expect(drawer.getByText("“Already agreed by email”")).toBeVisible();
    if (!isPhone(page)) await axe(page);
  });
});

test("voice notes with AI off: type the note", async ({ page }) => {
  await aiOff(page);
  await page.goto("/ai/voice-notes");
  await expect(page.getByText("Transcription is off: listen and type the note.").first()).toBeVisible();
});

/* ------------------------------------------------------------------ AIA-03 Regulatory watch */

test.describe("Regulatory watch (AIA-03)", () => {
  test("approve the Brazil document list for its date; India needs an override note; EU can't be approved", async ({ page }) => {
    await page.goto("/ai/regulatory-watch");
    await page.getByRole("button", { name: /Documents the buyer needs for import/ }).click();
    const drawer = page.getByRole("dialog", { name: "Documents the buyer needs for import" });
    await expect(drawer.getByText("Phytosanitary certificate (plant products)").first()).toBeVisible();
    await drawer.getByRole("button", { name: /Approve for/ }).click();
    await expect(page.getByText(/Approved\. It applies on/).first()).toBeVisible();
    await drawer.getByRole("button", { name: "Close" }).first().click();

    await page.getByRole("button", { name: /Export proceeds realisation period/ }).click();
    const india = page.getByRole("dialog", { name: "Export proceeds realisation period" });
    const approve = india.getByRole("button", { name: "Approve & apply" });
    await expect(approve).toBeDisabled();
    await india.getByRole("textbox", { name: "Why you accept this reading" }).fill("The circular's para 3(b) applies to all exporters from 1 Dec.");
    await expect(approve).toBeEnabled();
    await india.getByRole("button", { name: "Close" }).first().click();

    await page.getByRole("button", { name: /Export declaration · exit office guidance/ }).click();
    const eu = page.getByRole("dialog", { name: /Export declaration/ });
    await expect(eu.getByText("A quote wasn't found in its source; it can't be applied yet.")).toBeVisible();
    await expect(eu.getByRole("button", { name: /Approve/ })).toBeDisabled();
    await noHorizontalScroll(page);
  });

  test("reject with a reason, and the watched sources", async ({ page }) => {
    await page.goto("/ai/regulatory-watch");
    await page.getByRole("button", { name: /Import declaration fee/ }).click();
    const drawer = page.getByRole("dialog", { name: "Import declaration fee" });
    await drawer.getByRole("button", { name: "Reject", exact: true }).click();
    await drawer.getByRole("button", { name: "Reject proposal" }).click();
    await expect(drawer.getByText("Say why, so the next reading improves.")).toBeVisible();
    await drawer.getByRole("textbox", { name: "Why reject it?" }).fill("The fee notice was withdrawn the next day.");
    await drawer.getByRole("button", { name: "Reject proposal" }).click();
    await expect(page.getByText("Proposal rejected").first()).toBeVisible();
    await drawer.getByRole("button", { name: "Close" }).first().click();
    await page.getByRole("tab", { name: "Watched sources" }).click();
    await expect(page).toHaveURL(/view=sources/);
    if (!isPhone(page)) await axe(page);
  });

  test("a viewer reads without a decision bar", async ({ page }) => {
    await as(page, "demo_viewer");
    await page.goto("/ai/regulatory-watch");
    await page.getByRole("button", { name: /Documents the buyer needs for import/ }).click();
    const drawer = page.getByRole("dialog", { name: "Documents the buyer needs for import" });
    await expect(drawer.getByText("Only people who manage settings can approve.")).toBeVisible();
    await expect(drawer.getByRole("button", { name: /Approve/ })).toHaveCount(0);
  });
});

/* ------------------------------------------------------------------ AIA-04 External systems */

test.describe("External systems (AIA-04)", () => {
  test("owner allows outside content with the acknowledgement; revoke a client", async ({ page }) => {
    await page.goto("/settings/external-systems");
    const ops = page.getByRole("listitem").filter({ hasText: "Ops team assistant" });
    await ops.getByRole("switch", { name: /Read outside content/ }).click();
    const dialog = page.getByRole("dialog", { name: /Let Ops team assistant read outside content/ });
    const allow = dialog.getByRole("button", { name: "Allow outside content" });
    await expect(allow).toBeDisabled();
    await dialog.getByRole("checkbox").check();
    await allow.click();
    await expect(page.getByText("Access updated").first()).toBeVisible();
    await expect(ops.getByRole("switch", { name: /Read outside content/ })).toBeChecked();

    const sales = page.getByRole("listitem").filter({ hasText: "Sales copilot" });
    await sales.getByRole("button", { name: "Revoke access" }).click();
    await page.getByRole("dialog", { name: /Revoke Sales copilot/ }).getByRole("button", { name: "Revoke access" }).click();
    await expect(page.getByText("Access revoked").first()).toBeVisible();
    if (!isPhone(page)) await axe(page);
  });

  test("an admin can't allow outside content", async ({ page }) => {
    await as(page, "demo_admin");
    await page.goto("/settings/external-systems");
    const ops = page.getByRole("listitem").filter({ hasText: "Ops team assistant" });
    await expect(ops.getByText("Only an owner can allow outside content.")).toBeVisible();
    await expect(ops.getByRole("switch", { name: /Read outside content/ })).toBeDisabled();
  });

  test("partners: re-approve a changed tool, write tools are never offered, disconnect is blocked by queued messages", async ({ page }) => {
    await page.goto("/settings/external-systems?tab=partners");
    const atlas = page.getByRole("listitem").filter({ hasText: "Atlas Global Logistics" }).first();
    await expect(atlas.getByText("Needs review")).toBeVisible();
    await atlas.getByRole("button", { name: "Allow the change" }).click();
    await expect(atlas.getByText("Connected")).toBeVisible();
    await expect(atlas.getByRole("switch", { name: /cancel_booking/ })).toHaveCount(0);
    await atlas.getByRole("button", { name: "Disconnect" }).click();
    await page.getByRole("dialog", { name: /Disconnect Atlas/ }).getByRole("button", { name: "Disconnect" }).click();
    await expect(page.getByRole("dialog", { name: /still has messages queued/ })).toBeVisible();
    await noHorizontalScroll(page);
  });

  test("connect a partner: the address is checked, then finish connecting", async ({ page }) => {
    await page.goto("/settings/external-systems?tab=partners");
    await page.getByRole("button", { name: "Connect a partner" }).click();
    const dialog = page.getByRole("dialog", { name: "Connect a partner" });
    await dialog.getByRole("button", { name: "Connect partner" }).click();
    await expect(dialog.getByText("Choose a partner").first()).toBeVisible();
    await dialog.getByRole("combobox", { name: /Partner/ }).click();
    await page.getByRole("option", { name: /Oceanic Line/ }).click();
    await dialog.getByRole("textbox", { name: /Server address/ }).fill("http://mcp.oceanic-line.example/v1");
    await dialog.getByRole("button", { name: "Connect partner" }).click();
    await expect(dialog.getByText("The address must start with https://.")).toBeVisible();
    await dialog.getByRole("textbox", { name: /Server address/ }).fill("https://mcp.oceanic-line.example/v1");
    await dialog.getByRole("button", { name: "Connect partner" }).click();
    await expect(page.getByText("Oceanic Line added. Finish connecting with their consent.").first()).toBeVisible();
    const oceanic = page.getByRole("listitem").filter({ hasText: "Oceanic Line" }).first();
    await oceanic.getByRole("button", { name: "Finish connecting" }).click();
    await expect(page.getByText("Partner connected. Choose which tools to allow.").first()).toBeVisible();
    await noHorizontalScroll(page);
  });

  test("assistants: verify Harbor Lane; Mekong and Sertão can't be verified; filter the log to failures", async ({ page }) => {
    await page.goto("/settings/external-systems?tab=assistants");
    const harbor = page.getByRole("listitem").filter({ hasText: "Harbor Lane Foods Inc." });
    await harbor.getByRole("button", { name: "Verify" }).click();
    await expect(harbor.getByText("Verified").first()).toBeVisible();
    const mekong = page.getByRole("listitem").filter({ hasText: "Mekong Spice Co." });
    await expect(mekong.getByRole("button", { name: "Verify" })).toBeDisabled();
    await expect(mekong.getByText("The card isn't served from the party's domain.")).toBeVisible();
    const sertao = page.getByRole("listitem").filter({ hasText: "Sertão Alimentos Ltda" });
    await expect(sertao.getByRole("button", { name: "Verify" })).toBeDisabled();
    await page.getByRole("tab", { name: "Activity" }).click();
    await page.getByRole("combobox", { name: "Result" }).click();
    await page.getByRole("option", { name: "Failed" }).click();
    await expect(page).toHaveURL(/status=error/);
  });
});

/* ------------------------------------------------------------------ AIA-05 Skills */

test.describe("Skills and evals (AIA-05)", () => {
  test("Gulf v2: refused until evals run, then live with v1 retired", async ({ page }) => {
    await page.goto("/settings/ai/skills");
    await page.getByRole("link", { name: /Gulf collections tone/ }).click();
    await expect(page.getByRole("heading", { name: "Gulf collections tone" })).toBeVisible();
    const activate = page.getByRole("button", { name: "Make active" }).first();
    await expect(activate).toBeDisabled();
    await page.getByRole("button", { name: "Run evals" }).first().click();
    await expect(page.getByText(/v2 passed its evals|v2 failed some eval cases/).first()).toBeVisible();
    await expect(activate).toBeEnabled();
    await activate.click();
    await expect(page.getByText("v2 is live").first()).toBeVisible();
    await expect(page.getByText("Retired").first()).toBeVisible();
    if (!isPhone(page)) await axe(page);
  });

  test("freight comparison shows its failed case; owner brief rolls back to v1", async ({ page }) => {
    await page.goto("/settings/ai/skills");
    await page.getByRole("link", { name: /Freight comparison/ }).click();
    await expect(page.getByText("Evals failed").first()).toBeVisible();
    await page.goto("/settings/ai/skills");
    await page.getByRole("link", { name: /Owner brief/ }).click();
    await page.getByRole("button", { name: "Go back to v1" }).click();
    await page.getByRole("dialog").getByRole("button", { name: "Go back to v1" }).click();
    await expect(page.getByText("v1 is live again").first()).toBeVisible();
  });

  test("a new skill with an unknown tool gets a field error", async ({ page }) => {
    await page.goto("/settings/ai/skills");
    await page.getByRole("button", { name: "New skill" }).click();
    const drawer = page.getByRole("dialog", { name: "New skill" });
    await drawer.getByRole("textbox", { name: /^Name/ }).fill("Customs checklist");
    await drawer.getByRole("textbox", { name: /What it's for/ }).fill("Lists the declarations a shipment still needs.");
    await drawer.getByRole("textbox", { name: /Instructions/ }).fill("List open declarations per shipment, oldest first.");
    await drawer.getByRole("textbox", { name: "Another tool by name" }).fill("file_declaration");
    await drawer.getByRole("button", { name: "Add", exact: true }).click();
    await drawer.getByRole("button", { name: "Create skill" }).click();
    await expect(drawer.getByText(/aren't Purser tools: file_declaration/)).toBeVisible();
  });
});

/* ------------------------------------------------------------------ AIA-06 AI features and usage */

test.describe("AI features and usage (AIA-06)", () => {
  test("switch Purser off and Purser shows the manual path; voice notes off too", async ({ page }) => {
    await page.goto("/settings/ai");
    await expect(page.getByRole("heading", { name: "AI for this workspace" })).toBeVisible();
    if (!isPhone(page)) await axe(page);
    const purser = page.getByRole("switch", { name: "Purser" });
    await purser.focus();
    await page.keyboard.press("Space");
    await expect(page.getByText("Purser turned off").first()).toBeVisible();
    await expect(purser).not.toBeChecked();
    await page.getByRole("switch", { name: "Voice notes" }).click();
    await expect(page.getByText("Voice notes turned off").first()).toBeVisible();
    // Mock switches live in this tab's memory: a client-side navigation keeps them.
    if (!compactShell(page)) {
      await page.getByRole("link", { name: "Purser", exact: true }).first().click();
      await expect(page.getByRole("heading", { name: "Purser is off" })).toBeVisible();
    }
  });

  test("usage: meters with tone, per-meter behaviour at 100%, fits the phone", async ({ page }) => {
    // Keep the records warning visible before daily voice usage exhausts its allowance.
    await page.clock.setFixedTime(new Date("2026-12-10T12:00:00Z"));
    await page.goto("/settings/ai/usage");
    await expect(page.getByText("Records AI looked after").first()).toBeVisible();
    await expect(page.getByText(/is at \d+% of your plan/).first()).toBeVisible();
    const voice = page.getByRole("combobox", { name: /Voice minutes: At 100% of a meter/ });
    await voice.click();
    await page.getByRole("option", { name: "Keeps going at 100%" }).click();
    await expect(page.getByText("Usage settings saved").first()).toBeVisible();
    await expect(voice).toContainText("Keeps going at 100%");
    await noHorizontalScroll(page);
  });

  test("usage downloads as CSV for the month", async ({ page }) => {
    test.skip(isPhone(page), "same link on the phone");
    await page.goto("/settings/ai/usage");
    const [download] = await Promise.all([page.waitForEvent("download"), page.getByRole("link", { name: "Download usage (CSV)" }).click()]);
    expect(download.suggestedFilename()).toMatch(/^ai-usage-\d{4}-\d{2}\.csv$/);
    await expect(page.getByText("Each record counts once this month, however often AI works on it")).toBeVisible();
  });

  test("sales has no access to usage, like the real API", async ({ page }) => {
    await as(page, "demo_sales");
    await page.goto("/settings/ai/usage");
    await expect(page.getByText("You don't have access to this")).toBeVisible();
    await noHorizontalScroll(page);
  });
});

/* ------------------------------------------------------------------ AIA-07 Recovery plans */

test.describe("Recovery plans (AIA-07)", () => {
  test("EXP-0421: four options, priority loading suggested; choose Kestrel with the keyboard", async ({ page }) => {
    await page.goto("/ai/recovery");
    await page.getByRole("button", { name: /Container rolled/ }).click();
    const drawer = page.getByRole("dialog", { name: /EXP-0421/ });
    await expect(drawer.getByRole("radio")).toHaveCount(4);
    await expect(drawer.getByRole("radio", { name: /Ask the carrier for priority loading.*Suggested/ })).toHaveAttribute("aria-checked", "true");
    const kestrel = drawer.getByRole("radio", { name: /Rebook with Kestrel/ });
    await kestrel.focus();
    await page.keyboard.press("Enter");
    await expect(kestrel).toHaveAttribute("aria-checked", "true");
    await drawer.getByRole("button", { name: "Choose this plan" }).click();
    const confirm = page.getByRole("dialog", { name: /Go with “Rebook with Kestrel/ });
    await expect(confirm.getByText(/2 proposed messages for approval/)).toBeVisible();
    await confirm.getByRole("button", { name: "Choose this plan" }).click();
    await expect(drawer.getByText(/Chose “Rebook with Kestrel/)).toBeVisible();
    await noHorizontalScroll(page);
    if (!isPhone(page)) await axe(page);
  });

  test("plan a recovery for a shipment with none open; the new plan opens", async ({ page }) => {
    await page.goto("/ai/recovery");
    await page.getByRole("button", { name: "Plan recovery" }).click();
    const pick = page.getByRole("dialog", { name: "Plan a recovery" });
    await expect(pick.getByRole("button", { name: "Continue" })).toBeDisabled();
    await pick.getByRole("combobox", { name: /Shipment/ }).click();
    await page.getByRole("option", { name: /EXP-0425/ }).click();
    await pick.getByRole("button", { name: "Continue" }).click();
    const plan = page.getByRole("dialog", { name: "Plan the recovery" });
    await plan.getByRole("combobox", { name: /What happened/ }).click();
    await page.getByRole("option", { name: "Arrival late" }).click();
    await plan.getByRole("button", { name: "Plan recovery" }).click();
    await expect(page.getByText("Recovery options are ready to compare").first()).toBeVisible();
    await expect(page).toHaveURL(/[?&]id=/);
    const drawer = page.getByRole("dialog", { name: /EXP-0425/ });
    await expect(drawer.getByRole("radio").first()).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(drawer).toBeHidden();
    await expect(page.getByRole("button", { name: /Arrival late/ }).filter({ hasText: "EXP-0425" }).first()).toBeVisible();
  });

  test("a viewer gets Hidden for your role", async ({ page }) => {
    await as(page, "demo_viewer");
    await page.goto("/ai/recovery");
    await expect(page.getByText("Hidden for your role").first()).toBeVisible();
  });
});
