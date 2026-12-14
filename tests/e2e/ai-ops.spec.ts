import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page } from "@playwright/test";

/**
 * Group T · AI layer (docs/frontend/modules/T-ai.md): Approvals 2.0 (AI-02…05), automations and readiness (AI-06,
 * AI-13), learned facts (AI-07), desks and case view (AI-11), AI activity and runs, accuracy (AI-12), the autonomy
 * matrix and the Never-automatic list. Mock mode; state lives in the tab, so flows that cross pages navigate by link.
 */

const isPhone = (page: Page) => (page.viewportSize()?.width ?? 1440) < 900;
const base = () => test.info().project.use.baseURL ?? "http://localhost:3214";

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

async function as(page: Page, subject: string) {
  await page.context().addCookies([{ name: "ef_demo_subject", value: subject, url: base() }]);
}

const queue = (page: Page) => page.getByTestId("approval-queue");
const detailTitle = (page: Page) => page.locator("#approval-title");

/* ------------------------------------------------------------------ AI-02 / AI-03 desktop */

test.describe("Approvals 2.0 (desktop)", () => {
  test.beforeEach(({ page }) => test.skip(isPhone(page), "desktop flow"));

  test("queue groups by desk, then by urgency starting with Due now", async ({ page }) => {
    await page.goto("/approvals");
    for (const g of ["Documentation desk", "Logistics desk", "Collections desk", "Sales desk", "Other"]) await expect(queue(page).getByRole("region", { name: g, exact: true })).toBeVisible();
    await page.getByRole("tab", { name: "Urgency" }).click();
    await expect(page).toHaveURL(/group=urgency/);
    await expect(queue(page).getByRole("heading", { level: 3 }).first()).toHaveText(/Due now/);
    await axe(page);
  });

  test("J/K move, A approves: it leaves the queue, counts drop, then Undo", async ({ page }) => {
    await page.goto("/approvals");
    await expect(detailTitle(page)).toBeVisible();
    const first = await detailTitle(page).textContent();
    await page.keyboard.press("j");
    await expect(detailTitle(page)).not.toHaveText(first ?? "");
    await page.keyboard.press("k");
    await expect(detailTitle(page)).toHaveText(first ?? "");
    const allTab = page.getByRole("tab", { name: /^All/ });
    const before = Number((await allTab.textContent())?.replace(/\D/g, ""));
    // A decides only while focus is in the queue (#181), so focus the selected row first.
    await queue(page).getByRole("button", { name: first ?? "" }).focus();
    await page.keyboard.press("a");
    await expect(allTab).toHaveText(new RegExp(`${before - 1}$`));
    await expect(queue(page).getByRole("button", { name: first ?? "" })).toHaveCount(0);
    const tray = page.locator("[data-undo-tray]").first();
    await expect(tray).toContainText(/Sending in 0:[0-3]\d/);
    await tray.getByTestId("undo").click();
    await expect(page.getByText("Undone. Nothing was sent.")).toBeVisible();
  });

  test("editing the Osaka reply to remove the link approves it as edited", async ({ page }) => {
    await page.goto("/approvals");
    await queue(page).getByRole("button", { name: /Reply to Osaka Kitchen Trading/ }).click();
    await expect(page.getByText("Edit the message first: the outbound check found a problem.").first()).toBeVisible();
    await expect(page.getByTestId("approve")).toHaveCount(0);
    await page.keyboard.press("e");
    const body = page.locator("#approval-edit-body");
    await expect(body).toBeFocused();
    await body.fill("Dear Mr Sato,\n\nThe samples left Nhava Sheva today. We will send the courier's tracking number separately.\n\nBest regards,\nMeridian Exports");
    await page.keyboard.press("ControlOrMeta+Enter");
    await expect(page.locator("[data-undo-tray]").first()).toContainText(/Sending in|Sent for you/);
    await page.getByRole("link", { name: "Decided" }).click();
    await queue(page).getByRole("button", { name: /Reply to Osaka Kitchen Trading/ }).click();
    await expect(page.getByRole("status").filter({ hasText: "Edited and approved" })).toBeVisible();
    await expect(page.getByText("What you changed")).toBeVisible();
  });

  test("approval limits: operations can't approve the LC amendment, finance can", async ({ page }) => {
    await as(page, "demo_ops");
    await page.goto("/approvals");
    await queue(page).getByRole("button", { name: /Accept LC-26-0012 amendment 2/ }).click();
    await expect(page.getByText(/Above your approval limit/).first()).toBeVisible();
    await expect(page.getByTestId("approve")).toHaveCount(0);
    await as(page, "demo_finance");
    await page.goto("/approvals");
    await queue(page).getByRole("button", { name: /Accept LC-26-0012 amendment 2/ }).click();
    await expect(page.getByTestId("approve")).toHaveText(/Accept the amendment|Accept/);
  });

  test("batch approves the low-risk items and leaves the risky ones", async ({ page }) => {
    await page.goto("/approvals");
    await page.getByTestId("batch-approve").click();
    const dialog = page.getByRole("dialog");
    await expect(dialog).toContainText(/Approve 7 items as they are\?/);
    await dialog.getByRole("button", { name: /Approve 7 low-risk items/ }).click();
    await expect(page.getByText("7 approved")).toBeVisible();
    for (const left of [/Choose a freight quote for EXP-0425/, /Change Hamburg Süd Agency Services' bank account/, /Pay Saigon Cargo Partners/]) await expect(queue(page).getByRole("button", { name: left })).toBeVisible();
  });

  test("reject needs a reason; a wrong fact lowers that policy to Always ask", async ({ page }) => {
    await page.goto("/approvals");
    await queue(page).getByRole("button", { name: /Send a payment reminder for INV-26-0091/ }).click();
    await page.keyboard.press("r");
    const dialog = page.getByRole("dialog", { name: "Reject this suggestion" });
    await expect(dialog.getByLabel(/Why are you rejecting it/)).toBeFocused();
    await dialog.getByRole("button", { name: /Reject suggestion/ }).click();
    await expect(dialog.getByText("Say why, in a few words.")).toBeVisible();
    await dialog.getByRole("button", { name: "A fact is wrong" }).click();
    await expect(dialog.getByText("This lowers similar actions to Always ask")).toBeVisible();
    await dialog.getByLabel(/Why are you rejecting it/).fill("The amount is wrong: a credit note reduced it.");
    await page.keyboard.press("ControlOrMeta+Enter");
    await expect(dialog).toBeHidden();
    await expect(queue(page).getByRole("button", { name: /Send a payment reminder for INV-26-0091/ })).toHaveCount(0);
    await page.getByRole("navigation").getByRole("link", { name: "Autonomy" }).click();
    await expect(page.locator('[data-cell="send_payment_reminder:customer"]')).toContainText("Lowered after a mistake");
  });

  test("deep links: a decided approval shows its outcome; an unknown one says so and the queue stays", async ({ page }) => {
    await page.goto("/approvals?id=a1000000-0000-4000-8000-000000000023");
    await expect(page.getByRole("status").filter({ hasText: "Rejected" })).toBeVisible();
    await page.goto("/approvals?id=00000000-0000-4000-8000-00000000dead");
    await expect(page.getByText("This approval wasn't found")).toBeVisible();
    await expect(queue(page).getByRole("button").first()).toBeVisible();
  });

  test("a viewer reads approvals but can't decide", async ({ page }) => {
    await as(page, "demo_viewer");
    await page.goto("/approvals");
    await expect(detailTitle(page)).toBeVisible();
    await expect(page.getByTestId("approve")).toHaveCount(0);
    await expect(page.getByText("Your role can't approve this.")).toBeVisible();
  });
});

/* ------------------------------------------------------------------ AI-05 phone */

test.describe("Phone approvals (AI-05)", () => {
  test.beforeEach(({ page }) => test.skip(!isPhone(page), "phone flow"));

  async function swipe(page: Page, id: string, dx: number) {
    const card = page.locator(`[data-swipe-card="${id}"] article`);
    const box = (await card.boundingBox())!;
    const y = box.y + 40;
    await page.mouse.move(box.x + 30, y);
    await page.mouse.down();
    for (let i = 1; i <= 8; i++) await page.mouse.move(box.x + 30 + (dx * i) / 8, y);
    await page.mouse.up();
  }

  test("cards, no horizontal scroll, swipe approves low risk with undo", async ({ page }) => {
    await page.goto("/approvals");
    await expect(page.locator("[data-swipe-card]").first()).toBeVisible();
    await noHorizontalScroll(page);
    const id = "a1000000-0000-4000-8000-000000000001";
    await swipe(page, id, 220);
    await expect(page.locator(`[data-swipe-card="${id}"]`)).toHaveCount(0);
    await expect(page.locator("[data-undo-tray]").first()).toContainText(/Sending in/);
    await axe(page);
  });

  test("swipe on the freight quote asks first; on the Osaka reply it can't approve", async ({ page }) => {
    await page.goto("/approvals");
    const quote = "a1000000-0000-4000-8000-000000000006";
    await page.locator(`[data-swipe-card="${quote}"]`).scrollIntoViewIfNeeded();
    await swipe(page, quote, 220);
    await expect(page.getByRole("dialog", { name: "Approve this? It has something to check." })).toBeVisible();
    await page.getByRole("dialog").getByRole("button", { name: "Cancel" }).click();
    const osaka = "a1000000-0000-4000-8000-00000000000b";
    await expect(page.locator(`[data-swipe-card="${osaka}"]`)).toHaveAttribute("data-swipe-action", "open");
    await page.locator(`[data-swipe-card="${osaka}"]`).scrollIntoViewIfNeeded();
    await swipe(page, osaka, 220);
    await expect(page.locator(`[data-swipe-card="${osaka}"]`)).toContainText("Edit the message first");
  });

  test("tapping a card opens the full-screen detail with a sticky approve", async ({ page }) => {
    await page.goto("/approvals");
    await page.locator("[data-swipe-card] article button").first().click();
    await expect(page.getByRole("dialog")).toBeVisible();
    const approve = page.getByRole("dialog").getByTestId("approve");
    await expect(approve).toBeVisible();
    expect((await approve.boundingBox())!.height).toBeGreaterThanOrEqual(44);
  });
});

/* ------------------------------------------------------------------ AI-06 / AI-13 / AI-07 */

test.describe("Automations and learned facts", () => {
  test("lower a level at once; a raise without evidence shows the gate; pause shows the manual way", async ({ page }) => {
    await page.goto("/automations");
    const followUps = page.locator('[data-automation="follow_ups"]');
    await expect(followUps).toBeVisible();
    const supplier = followUps.locator('[data-policy]').filter({ hasText: "Suppliers" }).first();
    await supplier.getByRole("radio", { name: /Act, then tell me/ }).click();
    await expect(supplier.getByRole("alert")).toContainText(/samples/);
    const forwarders = followUps.locator('[data-policy]').filter({ hasText: "Forwarders and logistics partners" }).first();
    await forwarders.getByRole("radio", { name: "Always ask" }).click();
    await expect(forwarders.getByRole("radio", { name: "Always ask" })).toHaveAttribute("aria-checked", "true");
    await followUps.getByRole("switch").click();
    await expect(followUps).toContainText("Paused");
    await expect(followUps).toContainText("The manual way");
    if (!isPhone(page)) await axe(page);
  });

  test("readiness drawer shows the gate checks and examples", async ({ page }) => {
    await page.goto("/automations?key=follow_ups");
    const drawer = page.getByRole("dialog");
    await expect(drawer).toContainText("Follow-ups · readiness");
    await expect(drawer.locator('[data-readiness="send_reminder:supplier"]')).toContainText(/41\/50 samples/);
  });

  test("confirming the Sortex fact removes it from to-check and closes its approval", async ({ page }) => {
    test.skip(isPhone(page), "desktop flow");
    await page.goto("/ai/memory");
    const fact = page.locator("[data-memory]").filter({ hasText: "Sortex" }).first();
    await fact.getByRole("button", { name: "Confirm" }).click();
    await expect(page.locator("[data-memory]").filter({ hasText: "Sortex" })).toHaveCount(0);
    await page.getByRole("navigation").getByRole("link", { name: /Approvals|Waiting for you/ }).first().click();
    await expect(queue(page).getByRole("button", { name: /Remember: Al Noor Foodstuff Trading wants a Sortex report/ })).toHaveCount(0);
  });

  test("finance reads learned facts without buttons", async ({ page }) => {
    await as(page, "demo_finance");
    await page.goto("/ai/memory");
    await expect(page.locator("[data-memory]").first()).toBeVisible();
    await expect(page.getByRole("button", { name: "Confirm" })).toHaveCount(0);
  });
});

/* ------------------------------------------------------------------ desks, AI-11, runs, accuracy, autonomy */

test.describe("Desks and case view", () => {
  test("approving the BL correction marks the plan step done with who approved it", async ({ page }) => {
    test.skip(isPhone(page), "desktop flow");
    await page.goto("/approvals?id=a1000000-0000-4000-8000-000000000001");
    await page.getByTestId("approve").click();
    await expect(page.locator("[data-undo-tray]").first()).toBeVisible();
    await page.getByRole("navigation").getByRole("link", { name: "Desks" }).click();
    await page.getByRole("link", { name: "Documentation desk" }).click();
    await page.locator('[data-case]').filter({ hasText: "EXP-0418" }).click();
    await expect(page.locator('[data-plan-item][data-state="done"]').filter({ hasText: "Draft BL" })).toContainText(/approved by/);
  });

  test("Run now on a paused plan says resume first", async ({ page }) => {
    await page.goto("/ai/desks/cases/dc000000-0000-4000-8000-000000000199");
    await expect(page.getByText("This plan is paused. Resume it first.")).toBeVisible();
    await expect(page.getByRole("button", { name: "Resume" })).toBeVisible();
    if (!isPhone(page)) await axe(page);
  });

  test("Sales desk in shadow mode shows what it would have done", async ({ page }) => {
    await page.goto("/ai/desks/sales");
    await expect(page.getByText(/Shadow mode: the desk plans without showing or sending anything/)).toBeVisible();
    await expect(page.locator("[data-turn]").filter({ hasText: "Would have" }).first()).toBeVisible();
  });

  test("switching Documentation off keeps plans readable and Run now says the desk is off", async ({ page }) => {
    test.skip(isPhone(page), "desktop flow");
    await page.goto("/ai/desks");
    await page.locator('[data-desk="documentation"]').getByRole("tab", { name: "Off" }).click();
    await page.locator('[data-desk="documentation"]').getByRole("link", { name: "Open desk" }).click();
    await page.locator("[data-case]").first().click();
    await expect(page.getByText("This desk is off.")).toBeVisible();
    await expect(page.locator("[data-plan-item]").first()).toBeVisible();
  });
});

test.describe("Next steps on records", () => {
  test("shows on a shipment, an invoice and an enquiry", async ({ page }) => {
    await page.goto("/shipments/EXP-0418");
    await expect(page.locator("[data-next-steps]").first()).toBeVisible();
    if (!isPhone(page)) await axe(page);
    await page.goto("/payments/invoices/00000000-0000-4000-8004-000000005002");
    await expect(page.locator("[data-next-steps]").first()).toBeVisible();
    await page.goto("/sales/enquiries/r0000000-0000-4000-8000-000000000004");
    await expect(page.locator("[data-next-steps]").first()).toBeVisible();
  });
});

test.describe("AI activity, accuracy and autonomy", () => {
  test("runs filter by desk; the deferred check shows its timed-out call", async ({ page }) => {
    await page.goto("/ai/activity?desk=logistics");
    await expect(page.locator("[data-run]").first()).toBeVisible();
    await expect(page.locator("[data-run]").filter({ hasText: "Document check" })).toHaveCount(0);
    await page.goto("/ai/activity/e3000000-0000-4000-8000-000000000009");
    await expect(page.getByText("Provider timed out").first()).toBeVisible();
    await expect(page.getByText("Deferred").first()).toBeVisible();
    if (!isPhone(page)) await axe(page);
  });

  test("run filters: inline on desktop, behind a Filters toggle on phone; the outcome filter narrows the list", async ({ page }) => {
    await page.goto("/ai/activity");
    await expect(page.locator("[data-run]").first()).toBeVisible();
    const outcome = page.getByRole("group", { name: "Filter runs" }).getByText("Outcome", { exact: true });
    // The run filters fold behind their toggle below 768 px (md), not at the 900 px shell breakpoint.
    const folded = (page.viewportSize()?.width ?? 1440) < 768;
    if (folded) {
      await expect(outcome).toBeHidden();
      await page.getByRole("button", { name: /^Filters/ }).click();
    }
    await expect(outcome).toBeVisible();
    await page.goto("/ai/activity?outcome=waiting");
    if (folded) await expect(page.getByRole("button", { name: "Filters · 1" })).toBeVisible();
    await expect(page.locator("[data-run]").first()).toBeVisible();
    for (const t of await page.locator("[data-run]").allTextContents()) expect(t).toContain("Waiting for you");
    await noHorizontalScroll(page);
  });

  test("accuracy shows intervals and the samples behind each job, with verdict and critical filters", async ({ page }) => {
    await page.goto("/ai/accuracy");
    await expect(page.locator("[data-job]")).toHaveCount(7);
    const row = page.locator('[data-job="follow_ups"]');
    await expect(row).toContainText(/%/);
    await expect(row).toContainText(/items/);
    await noHorizontalScroll(page);
    await row.getByRole("button", { name: "Samples" }).click();
    const dialog = page.getByRole("dialog");
    await expect(dialog).toContainText("Follow-ups · samples");
    await expect(dialog.locator("[data-sample]").first()).toBeVisible();
    await dialog.getByRole("tab", { name: "Waiting to be compared" }).click();
    await expect(dialog.locator("[data-sample]")).toHaveCount(1);
    await dialog.getByRole("tab", { name: "All" }).click();
    await dialog.getByRole("checkbox", { name: "Critical errors only" }).click();
    await expect(dialog.getByText("No samples match.")).toBeVisible();
    if (!isPhone(page)) await axe(page);
  });

  test("never list on screen; one proposal applies, the supplier one is refused with the gate", async ({ page }) => {
    await page.goto("/ai/autonomy");
    const never = page.locator("[data-never-list]");
    await expect(never).toContainText("Move money");
    if (!isPhone(page)) await expect(never).toBeInViewport();
    const brokers = page.locator("[data-proposal]").filter({ hasText: "Follow-ups · Internal" });
    await brokers.getByRole("button", { name: "Apply" }).click();
    await expect(brokers).toHaveCount(0);
    const suppliers = page.locator("[data-proposal]").filter({ hasText: "Follow-ups · Suppliers" });
    await suppliers.getByRole("button", { name: "Apply" }).click();
    await expect(suppliers.getByRole("alert")).toContainText(/samples/);
    await expect(suppliers).toHaveCount(1);
    if (!isPhone(page)) await axe(page);
  });
});

/* ------------------------------------------------------------------ AI off, themes, every route */

test.describe("AI off and every route", () => {
  test("with AI off, AI pages show the manual way and approvals still list decisions", async ({ page }) => {
    await page.context().addCookies([{ name: "ef_mock_ai", value: "off", url: base() }]);
    await page.goto("/automations");
    await expect(page.locator("[data-ai-off]")).toBeVisible({ timeout: 15_000 });
    await page.goto("/ai/desks");
    await expect(page.locator("[data-ai-off]")).toBeVisible({ timeout: 15_000 });
    await page.goto("/approvals");
    await expect(page.getByText(/AI is off for this workspace\. Decisions people send/)).toBeVisible({ timeout: 15_000 });
    await expect(page.getByText(/Suggested by AI/)).toHaveCount(0);
  });

  for (const route of ["/approvals", "/automations", "/ai/desks", "/ai/desks/logistics", "/ai/desks/cases/dc000000-0000-4000-8000-0000000001a2", "/ai/activity", "/ai/activity/e3000000-0000-4000-8000-000000000001", "/ai/accuracy", "/ai/autonomy", "/ai/memory"]) {
    test(`${route}: one h1, no horizontal scroll, no console errors (dark)`, async ({ page }) => {
      const errors: string[] = [];
      page.on("pageerror", (e) => errors.push(String(e)));
      await page.context().addCookies([{ name: "ef_theme", value: "dark", url: base() }]);
      await page.goto(route);
      await expect(page.locator("main [data-screen]")).toBeVisible();
      await page.waitForTimeout(400);
      await expect(page.locator("main h1")).toHaveCount(1);
      await noHorizontalScroll(page);
      expect(errors).toEqual([]);
    });
  }
});

test("automation policy controls wrap on narrow screens", async ({ page }) => {
  await as(page, "demo_owner");
  await page.goto("/automations");
  const radios = page.locator("[data-policy] [role=radio]");
  await expect(radios.first()).toBeVisible();
  for (const width of [320, 360, 375, 390, 414]) {
    await page.setViewportSize({ width, height: 820 });
    await noHorizontalScroll(page);
    expect(await radios.evaluateAll((buttons) => buttons.every((b) => b.getBoundingClientRect().right <= innerWidth))).toBe(true);
  }
});
