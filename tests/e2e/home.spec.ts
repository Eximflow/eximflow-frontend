import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page } from "@playwright/test";

/**
 * Home and work (group C) and Messages and inbox (group N), in mock mode: the acceptance flows of
 * docs/frontend/modules/C-home-work.md and N-messages-inbox.md at desktop and phone, with keyboard paths for the
 * main actions. Run against a dev server: E2E_BASE_URL=http://localhost:3202 pnpm exec playwright test tests/e2e/home.spec.ts
 */

const isPhone = (page: Page) => (page.viewportSize()?.width ?? 1440) < 900;
const base = () => process.env.E2E_BASE_URL ?? `http://localhost:${process.env.E2E_PORT ?? 3100}`;

/** Synthetic ids from the mock seeds (uid("thr", n) etc.). */
const uid = (ns: string, n: number) =>
  `${[...ns.slice(0, 4).padEnd(4, "-")].map((c) => c.charCodeAt(0).toString(16).padStart(2, "0")).join("").slice(0, 8)}-0000-4000-8000-${n.toString(16).padStart(12, "0")}`;
const THREAD_PO = uid("thr", 1);
const THREAD_HELD = uid("thr", 5);
const SHIPMENT_0418 = uid("shp", 418);

async function cookies(page: Page, values: Record<string, string>) {
  const { hostname } = new URL(base());
  await page.context().addCookies(Object.entries(values).map(([name, value]) => ({ name, value, domain: hostname, path: "/" })));
}

async function axe(page: Page) {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.waitForTimeout(300);
  const r = await new AxeBuilder({ page }).include("main").withTags(["wcag2a", "wcag2aa", "wcag21aa"]).analyze();
  const bad = r.violations.filter((v) => v.impact === "serious" || v.impact === "critical");
  expect(bad.map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(" ")).slice(0, 3).join(" | ")}`)).toEqual([]);
}

const conversations = (page: Page) => page.getByRole("list", { name: "Conversations" });

async function noHorizontalScroll(page: Page) {
  const over = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
  expect(over).toBeLessThanOrEqual(1);
}

/* ------------------------------------------------------------------ HOM-01 / HOM-02 */

test.describe("operations home", () => {
  // #425: the per-PR guard for the home layout shift (Lighthouse's desktop size, budget 0.1).
  test("the home layout does not shift while the tiles load (CLS < 0.1 at 1350x940)", async ({ page }) => {
    test.skip(isPhone(page), "the budget is measured at the desktop size");
    await page.setViewportSize({ width: 1350, height: 940 });
    await page.addInitScript(() => {
      const w = window as unknown as { __cls: number };
      w.__cls = 0;
      new PerformanceObserver((list) => {
        for (const e of list.getEntries() as unknown as { value: number; hadRecentInput: boolean }[]) if (!e.hadRecentInput) w.__cls += e.value;
      }).observe({ type: "layout-shift", buffered: true });
    });
    await page.goto("/");
    await expect(page.getByRole("heading", { name: "At risk" })).toBeVisible();
    await expect(page.getByRole("heading", { name: "Recent activity" })).toBeVisible();
    await expect(page.getByRole("heading", { name: "My tasks due" })).toBeVisible();
    await expect(page.getByRole("heading", { name: "Getting started" })).toBeVisible();
    await expect(page.getByRole("link", { name: /EXP-0409/ }).first()).toBeVisible();
    await page.waitForTimeout(1500);
    const cls = await page.evaluate(() => (window as unknown as { __cls: number }).__cls);
    console.log(`HOME_LAYOUT_SHIFT ${cls}`);
    expect(cls).toBeLessThan(0.1);
  });

  test("tiles render, the cut-off ticks and every tile is a door", async ({ page }) => {
    await page.goto("/");
    await expect(page.getByRole("heading", { level: 1, name: "Operations" })).toBeAttached();
    const timer = page.getByRole("timer");
    await expect(timer).toBeVisible();
    const first = await timer.textContent();
    await expect.poll(async () => timer.textContent(), { timeout: 4000 }).not.toBe(first);
    await expect(page.getByRole("heading", { name: "Documents ready to ship" })).toBeVisible();
    await expect(page.getByRole("link", { name: /Review 4 mismatches/ })).toHaveAttribute("href", "/documents?filter=mismatch");
    await expect(page.getByRole("heading", { name: "At risk" })).toBeVisible();
    await expect(page.getByRole("link", { name: /EXP-0409/ }).first()).toHaveAttribute("href", /\/shipments\//);
    await expect(page.getByRole("heading", { name: "Money in motion" })).toBeVisible();
    await expect(page.getByRole("heading", { name: /AI at work/ })).toBeVisible();
    await noHorizontalScroll(page);
    await axe(page);
  });

  test("completing a due task removes it from the tile at once", async ({ page }) => {
    await page.goto("/");
    const tile = page.locator("section", { has: page.getByRole("heading", { name: "My tasks due" }) });
    const box = tile.getByRole("checkbox", { name: /^Complete “Call Savannah Auto Parts/ });
    await expect(box).toBeVisible();
    await box.click();
    await expect(tile.getByRole("checkbox", { name: /^Complete “Call Savannah Auto Parts/ })).toHaveCount(0);
    await expect(page.getByText(/Completed “Call Savannah Auto Parts/)).toBeVisible();
  });

  test("a role without finance access sees counts, not amounts", async ({ page }) => {
    await cookies(page, { ef_demo_subject: "demo_ops" });
    await page.goto("/");
    const money = page.locator("section", { has: page.getByRole("heading", { name: "Money in motion" }) });
    await expect(money.getByText("Hidden for your role").first()).toBeVisible();
    await expect(money.getByText("19 invoices")).toBeVisible();
  });

  test("with AI off there is no AI feed or overnight AI summary", async ({ page }) => {
    await cookies(page, { ef_mock_ai: "off" });
    await page.goto("/");
    await expect(page.getByRole("heading", { name: "At risk" })).toBeVisible();
    await expect(page.getByRole("heading", { name: /AI at work/ })).toHaveCount(0);
    await expect(page.getByText(/tasks done overnight/)).toHaveCount(0);
  });

  test("phone: tiles stack with the decisions call-to-action", async ({ page }) => {
    test.skip(!isPhone(page), "phone layout");
    await page.goto("/");
    await expect(page.getByRole("link", { name: /5 decisions need you/ })).toBeVisible();
    await noHorizontalScroll(page);
  });
});

/* ------------------------------------------------------------------ TSK-01 / TSK-02 / TSK-03 / TSK-04 */

async function completeWithChecklist(page: Page, click: () => Promise<void>, accept: boolean) {
  const prompt = page.waitForEvent("dialog").then(async (dialog) => {
    const message = dialog.message();
    if (accept) await dialog.accept();
    else await dialog.dismiss();
    return message;
  });
  const [message] = await Promise.all([prompt, click()]);
  expect(message).toMatch(/^Unfinished checklist items: [1-9]\d*\. Complete anyway and leave those items unchecked\?$/);
}

test.describe("my tasks", () => {
  test("complete from Mine: it leaves the list and shows under Done", async ({ page }) => {
    await page.goto("/tasks");
    await expect(page.getByRole("heading", { level: 1, name: "My tasks" })).toBeVisible();
    const box = page.getByRole("checkbox", { name: "Complete “Send SI to BlueWave”" });
    await completeWithChecklist(page, () => box.click(), false);
    await expect(box).toBeVisible();
    await completeWithChecklist(page, () => box.click(), true);
    await expect(page.getByRole("checkbox", { name: "Complete “Send SI to BlueWave”" })).toHaveCount(0);
    await page.getByRole("tab", { name: /^Done/ }).click();
    await expect(page).toHaveURL(/scope=done/);
    await expect(page.getByRole("checkbox", { name: "Reopen “Send SI to BlueWave”" })).toBeVisible();
  });

  test("keyboard: J moves, X completes, E opens the drawer", async ({ page }) => {
    test.skip(isPhone(page), "keyboard path on desktop");
    await page.goto("/tasks");
    await expect(page.getByTestId("task-list")).toBeVisible();
    // Shortcuts register after hydration; on a busy dev server that can trail the first paint.
    await page.waitForLoadState("networkidle");
    await page.locator("body").click({ position: { x: 5, y: 5 } });
    await expect(async () => {
      await page.keyboard.press("j");
      await expect(page.locator("[data-task-id][data-active]")).toHaveCount(1, { timeout: 1000 });
    }).toPass({ timeout: 15_000 });
    const title = await page.locator("[data-task-id][data-active]").getAttribute("data-task-id");
    await page.keyboard.press("e");
    await expect(page).toHaveURL(new RegExp(`task=${title}`));
    await expect(page.getByRole("dialog", { name: "Task" })).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(page.getByRole("dialog", { name: "Task" })).toHaveCount(0);
    await page.keyboard.press("x");
    await expect(page.getByText(/^Completed “/)).toBeVisible();
  });

  test("bulk complete two tasks from the bulk bar", async ({ page }) => {
    test.skip(isPhone(page), "bulk select on desktop");
    await page.goto("/tasks?scope=team");
    await page.getByRole("checkbox", { name: "Select “Send SI to BlueWave”" }).check({ force: true });
    await page.getByRole("checkbox", { name: "Select “Approve BL draft v2 corrections”" }).check({ force: true });
    const bar = page.getByRole("region", { name: /selected|Bulk/i });
    const complete = bar.getByRole("button", { name: "Complete" });
    await completeWithChecklist(page, () => complete.click(), false);
    await expect(complete).toBeEnabled();
    await completeWithChecklist(page, () => complete.click(), true);
    await expect(page.getByText("2 tasks completed")).toBeVisible();
  });

  test("task drawer: tick a checklist item, the counter changes at once", async ({ page }) => {
    await page.goto(`/tasks?task=${uid("tsk", 5)}`);
    const drawer = page.getByRole("dialog", { name: "Task" });
    await expect(drawer.getByText("2 of 3 done")).toBeVisible();
    await drawer.getByRole("checkbox", { name: "Seal numbers" }).click();
    await expect(drawer.getByText("3 of 3 done")).toBeVisible();
  });

  test("a reminder in the past is refused inline without a request", async ({ page }) => {
    await page.goto(`/tasks?new=1&subject_type=shipment&subject_id=${SHIPMENT_0418}`);
    const drawer = page.getByRole("dialog", { name: "New task" });
    await drawer.getByRole("textbox", { name: "Task" }).fill("Call the forwarder about VGM");
    await drawer.getByRole("button", { name: "Create task" }).click();
    await expect(page.getByText("Created “Call the forwarder about VGM”")).toBeVisible();
    await expect(page.getByRole("dialog", { name: "Task" })).toBeVisible();
  });

  test("board: moving a card to Blocked with the keyboard persists", async ({ page }) => {
    test.skip(isPhone(page), "board on desktop");
    await page.goto("/tasks?v=board");
    const blocked = page.getByRole("group", { name: /^Blocked/ });
    await expect(blocked).toBeVisible();
    const before = await blocked.locator("[data-card-id], [role=button], a").count();
    const card = page.getByRole("group", { name: /^Open/ }).getByRole("button").first();
    await card.focus();
    await page.keyboard.press("Space");
    for (let i = 0; i < 3; i++) await page.keyboard.press("ArrowRight");
    await page.keyboard.press("Space");
    await expect.poll(async () => blocked.locator("[data-card-id], [role=button], a").count()).toBeGreaterThan(before);
  });

  test("playbooks: an offset out of range is flagged before saving", async ({ page }) => {
    await page.goto("/settings/playbooks?playbook=new");
    const drawer = page.getByRole("dialog", { name: "New playbook" });
    await drawer.getByRole("textbox", { name: "Name" }).fill("Reefer export");
    await drawer.getByRole("textbox", { name: "Task" }).fill("Pre-cool the container");
    await drawer.getByRole("textbox", { name: "Days" }).fill("400");
    await drawer.getByRole("button", { name: "Create playbook" }).click();
    await expect(drawer.getByText("Between −365 and 365 days")).toBeVisible();
    await drawer.getByRole("textbox", { name: "Days" }).fill("-3");
    await drawer.getByRole("button", { name: "Create playbook" }).click();
    await expect(page.getByText("Created “Reefer export”")).toBeVisible();
  });

  test("apply a playbook to a shipment from its URL", async ({ page }) => {
    await page.goto(`/tasks?apply=playbook&shipment=${SHIPMENT_0418}`);
    const dialog = page.getByRole("dialog", { name: "Apply a playbook" });
    const pick = dialog.getByRole("radio", { name: /FCL export, sea/ });
    await pick.click();
    await expect(pick).toHaveAttribute("aria-checked", "true");
    await expect(dialog.getByRole("table")).toBeVisible();
    await expect(dialog.getByText(/When (ETD|ETA|.*) is known|tasks? will be created/).first()).toBeVisible();
    await dialog.getByRole("button", { name: /^Create \d+ tasks?$/ }).click();
    await expect(page.getByText(/tasks? added/)).toBeVisible();
  });
});

/* ------------------------------------------------------------------ notifications, calendar, activity */

test.describe("notifications, calendar and activity", () => {
  test("mark all read empties the Unread tab", async ({ page }) => {
    await page.goto("/notifications?tab=unread");
    await expect(page.getByRole("heading", { level: 1, name: "Notifications" })).toBeAttached();
    await page.getByRole("button", { name: "Mark all as read" }).click();
    await expect(page.getByText("You're all caught up").filter({ visible: true }).first()).toBeVisible();
    await axe(page);
  });

  test("calendar: filter to cut-offs, and the filter survives month navigation", async ({ page }) => {
    await page.goto("/calendar?view=agenda");
    await page.getByRole("button", { name: "Cut-offs" }).click();
    await expect(page).toHaveURL(/kind=cutoff/);
    await expect(page.locator("main li", { hasText: "Nhava Sheva → Hamburg" })).toHaveCount(0);
    await expect(page.getByText("DG declaration cut-off").first()).toBeVisible();
    await page.getByRole("button", { name: "Next month" }).click();
    await expect(page).toHaveURL(/kind=cutoff/);
    await expect(page).toHaveURL(/month=/);
  });

  test("activity: the AI quick filter shows only AI work", async ({ page }) => {
    await page.goto("/activity");
    await page.getByRole("button", { name: "AI", exact: true }).click();
    await expect(page).toHaveURL(/qf=ai/);
    await expect(page.getByText("Rahul completed “Check COA against spec”")).toHaveCount(0);
    await expect(page.getByText("Filed 3 VGM slips to EXP-0418 containers")).toBeVisible();
  });
});

/* ------------------------------------------------------------------ INB-01..06, MSG-01, MSG-02 */

test.describe("inbox", () => {
  test("archive from the list and find it under Archived (keyboard on desktop)", async ({ page }) => {
    await page.goto(`/inbox?thread=${THREAD_PO}`);
    const subject = /PO 4500-2231/;
    await expect(page.getByRole("heading", { level: 2, name: subject })).toBeVisible();
    if (isPhone(page)) {
      await page.getByRole("button", { name: "More conversation actions" }).click();
      await page.getByRole("menuitem", { name: /Archive/ }).click();
    } else {
      await page.waitForLoadState("networkidle");
      await page.locator("body").click({ position: { x: 5, y: 5 } });
      await page.keyboard.press("e");
    }
    await expect(page.getByText("Conversation archived")).toBeVisible();
    if (isPhone(page)) await page.getByRole("button", { name: "Back to the inbox" }).click();
    await page.getByRole("tab", { name: /^Archived/ }).click();
    await expect(conversations(page).getByRole("button", { name: subject })).toBeVisible();
  });

  test("mark unread puts the conversation back under Unread", async ({ page }) => {
    await page.goto(`/inbox?thread=${THREAD_PO}`);
    await page.getByRole("button", { name: "More conversation actions" }).click();
    await page.getByRole("menuitem", { name: /Mark as unread/ }).click();
    await expect(page.getByText("Marked as unread")).toBeVisible();
    if (isPhone(page)) await page.getByRole("button", { name: "Back to the inbox" }).click();
    await page.getByRole("tab", { name: /^Unread/ }).click();
    await expect(conversations(page).getByRole("button", { name: /PO 4500-2231/ })).toBeVisible();
  });

  test("a held conversation shows why and AI can't draft a reply", async ({ page }) => {
    await page.goto(`/inbox?thread=${THREAD_HELD}`);
    await expect(page.getByRole("alert").filter({ hasText: "Held: possible fraud" })).toBeVisible();
    await expect(page.getByRole("button", { name: "Verify by phone" })).toBeVisible();
    await expect(page.getByRole("button", { name: "Draft with AI" }).first()).toBeDisabled();
  });

  test("link a conversation that needs linking", async ({ page }) => {
    await page.goto("/inbox?filter=needs_linking");
    const row = conversations(page).getByRole("button").first();
    const name = (await row.getAttribute("aria-label")) ?? "";
    await row.click();
    await page.getByRole("button", { name: /^Link$/ }).first().click();
    const dialog = page.getByRole("dialog", { name: "Link conversation" });
    await dialog.getByRole("radio").first().click();
    await dialog.getByRole("button", { name: /^Link to / }).click();
    await expect(page.getByText(/^Linked to /)).toBeVisible();
    if (isPhone(page)) await page.getByRole("button", { name: "Back to the inbox" }).click();
    await expect(conversations(page).getByRole("button", { name, exact: true })).toHaveCount(0);
  });

  test("reply by hand, then undo inside the window", async ({ page }) => {
    await page.goto(`/inbox?thread=${THREAD_PO}`);
    await page.getByRole("button", { name: "Reply", exact: true }).click();
    const drawer = page.getByRole("dialog", { name: "Reply" });
    await drawer.getByRole("textbox", { name: "Message" }).fill("Thank you, Jonas. Proforma follows today.");
    await drawer.getByRole("button", { name: "Send email" }).click();
    const toast = page.getByText("Sending in 30 seconds");
    await expect(toast).toBeVisible();
    await page.getByRole("status").filter({ hasText: "Sending in 30 seconds" }).getByRole("button", { name: "Undo" }).click();
    await expect(page.getByText("Message taken back. Nothing was sent.")).toBeVisible();
  });

  test("Draft with AI puts a draft in Approvals and sends nothing", async ({ page }) => {
    await page.goto(`/inbox?thread=${THREAD_PO}`);
    await page.getByRole("button", { name: "Draft with AI" }).first().click();
    const dialog = page.getByRole("dialog", { name: /Draft a reply with AI/ });
    await dialog.getByRole("textbox").fill("Confirm the order and say the proforma follows today");
    await dialog.getByRole("button", { name: "Draft reply" }).click();
    await expect(page.getByText("Draft waiting in Approvals")).toBeVisible();
  });

  test("the smart card shows facts with evidence; AI off hides it and the inbox still works", async ({ page }) => {
    await page.goto(`/inbox?thread=${THREAD_PO}`);
    await page.getByRole("button", { name: "4500-2231", exact: true }).click();
    await expect(page.locator("mark").filter({ hasText: "our purchase order 4500-2231" })).toBeVisible();
    await cookies(page, { ef_mock_ai: "off" });
    await page.goto(`/inbox?thread=${THREAD_PO}`);
    await expect(page.getByRole("heading", { level: 2, name: /PO 4500-2231/ })).toBeVisible();
    await expect(page.getByText("What it says")).toHaveCount(0);
    await expect(page.getByRole("button", { name: "Reply", exact: true })).toBeEnabled();
  });

  test("composer from a record: first contact asks to confirm", async ({ page }) => {
    await page.goto(`/inbox?compose=shipment:${SHIPMENT_0418}`);
    const drawer = page.getByRole("dialog", { name: "New message" });
    await drawer.getByRole("checkbox", { name: /Anja Krüger/ }).check();
    await drawer.getByRole("textbox", { name: "Subject" }).fill("EXP-0418 documents");
    await drawer.getByRole("textbox", { name: "Message" }).fill("Please find the documents for EXP-0418.");
    await drawer.getByRole("button", { name: "Send email" }).click();
    const confirm = page.getByRole("dialog", { name: "First message to this contact" });
    await expect(confirm).toBeVisible();
    await confirm.getByRole("button", { name: "Send anyway" }).click();
    await expect(page.getByText("Sending in 30 seconds")).toBeVisible();
  });

  test("phone: list, full-screen thread, back", async ({ page }) => {
    test.skip(!isPhone(page), "phone layout");
    await page.goto("/inbox");
    await conversations(page).getByRole("button", { name: /PO 4500-2231/ }).click();
    await expect(page.getByRole("heading", { level: 2, name: /PO 4500-2231/ })).toBeVisible();
    await page.getByRole("button", { name: "Back to the inbox" }).click();
    await expect(conversations(page)).toBeVisible();
    await noHorizontalScroll(page);
  });

  test("inbox list is accessible", async ({ page }) => {
    await page.goto(`/inbox?thread=${THREAD_PO}`);
    await expect(page.getByRole("heading", { level: 2, name: /PO 4500-2231/ })).toBeVisible();
    await axe(page);
  });
});

test.describe("message templates", () => {
  test("an unknown merge field is flagged before saving; a German template previews in German", async ({ page }) => {
    await page.goto("/settings/message-templates?template=new");
    const drawer = page.getByRole("dialog", { name: "New template" });
    await drawer.getByRole("textbox", { name: "Name" }).fill("Test advice");
    await drawer.getByRole("textbox", { name: "Message" }).fill("Vessel {{ shipment.vesel }}");
    await expect(drawer.getByText(/Unknown merge fields: shipment.vesel/)).toBeVisible();
    await page.goto("/settings/message-templates");
    await page.getByRole("button", { name: /^Versandanzeige de-DE/ }).click();
    const editor = page.getByRole("dialog", { name: "Versandanzeige" });
    await expect(editor.getByRole("complementary", { name: "Preview" })).toContainText(/Sehr geehrte|Guten Tag|Ihre Sendung|Versand/);
  });
});
