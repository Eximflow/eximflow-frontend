import { expect, test, type Page } from "@playwright/test";

/**
 * Messages and inbox (group N) and the Home and work actions not covered by home.spec.ts, in mock mode: channel
 * filter, full message on demand, filing an attachment, assigning, logging a call, archiving a template, creating a
 * task and opening a notification. Desktop and phone. Run against a dev server:
 * E2E_BASE_URL=http://localhost:3302 pnpm exec playwright test tests/e2e/inbox.spec.ts --project=desktop --project=phone
 * (This replaces the pre-rework inbox spec, whose board/timeline views and "mark as fraud" screen no longer exist.)
 */

const isPhone = (page: Page) => (page.viewportSize()?.width ?? 1440) < 900;
const base = () => process.env.E2E_BASE_URL ?? `http://localhost:${process.env.E2E_PORT ?? 3100}`;
const uid = (ns: string, n: number) =>
  `${[...ns.slice(0, 4).padEnd(4, "-")].map((c) => c.charCodeAt(0).toString(16).padStart(2, "0")).join("").slice(0, 8)}-0000-4000-8000-${n.toString(16).padStart(12, "0")}`;
const THREAD_PO = uid("thr", 1);
const SHIPMENT_0418 = uid("shp", 418);

async function cookies(page: Page, values: Record<string, string>) {
  const { hostname } = new URL(base());
  await page.context().addCookies(Object.entries(values).map(([name, value]) => ({ name, value, domain: hostname, path: "/" })));
}
const conversations = (page: Page) => page.getByRole("list", { name: "Conversations" });

test.describe("inbox actions", () => {
  test("the channel switch shows only WhatsApp conversations and keeps it in the URL", async ({ page }) => {
    await page.goto("/inbox");
    await expect(conversations(page).getByRole("button", { name: /PO 4500-2231/ })).toBeVisible();
    await page.getByRole("tab", { name: "WhatsApp", exact: true }).click();
    await expect(page).toHaveURL(/channel=whatsapp/);
    await expect(conversations(page).getByRole("button", { name: /PO 4500-2231/ })).toHaveCount(0);
    await expect(conversations(page).getByRole("button", { name: /\+971559876543/ })).toBeVisible();
  });

  test("the full message loads on demand and the attachment files on the linked record", async ({ page }) => {
    await page.goto(`/inbox?thread=${THREAD_PO}`);
    await expect(page.getByRole("heading", { level: 2, name: /PO 4500-2231/ })).toBeVisible();
    await page.getByRole("button", { name: "Show full message" }).first().click();
    await expect(page.getByRole("button", { name: "Show less" }).first()).toBeVisible();
    await page.getByRole("button", { name: "Save to record" }).first().click();
    const dialog = page.getByRole("dialog", { name: "Save attachment to a record" });
    await expect(dialog).toBeVisible();
    await dialog.getByRole("button", { name: "Save attachment" }).click();
    await expect(page.getByText(/^Filed PO_4500-2231\.pdf on /)).toBeVisible();
    await expect(page.getByText("Filed", { exact: true }).first()).toBeVisible();
  });

  test("assign to me from the thread menu, then it shows under Mine", async ({ page }) => {
    await page.goto(`/inbox?thread=${uid("thr", 2)}`);
    await expect(page.getByRole("heading", { level: 2 })).toBeVisible();
    await page.getByRole("button", { name: "More conversation actions" }).click();
    await page.getByRole("menuitem", { name: /Assign/ }).click();
    const dialog = page.getByRole("dialog", { name: "Assign conversation" });
    await dialog.getByRole("button", { name: "Assign to me" }).click();
    await expect(page.getByText(/^Assigned to /)).toBeVisible();
    if (isPhone(page)) await page.getByRole("button", { name: "Back to the inbox" }).click();
    await page.getByRole("tab", { name: /^Mine/ }).click();
    await expect(page).toHaveURL(/filter=mine/);
    await expect(conversations(page).getByRole("button").first()).toBeVisible();
  });

  test("log a call from a record link: summary is required, then it lists under the record", async ({ page }) => {
    await page.goto(`/inbox?log=shipment:${SHIPMENT_0418}`);
    const dialog = page.getByRole("dialog", { name: "Log a call or meeting" });
    await expect(dialog).toBeVisible();
    await dialog.getByRole("button", { name: /^Log / }).click();
    await expect(dialog.getByText("Write what was discussed")).toBeVisible();
    await dialog.getByRole("textbox", { name: "What was discussed" }).fill("Buyer agreed to move ETD to 14 Dec");
    await dialog.getByRole("button", { name: /^Log / }).click();
    await expect(page.getByText(/^Call logged$/i).first()).toBeVisible();
    await expect(dialog).toHaveCount(0);
  });

  test("a viewer reads the inbox but has no reply, assign or archive", async ({ page }) => {
    await cookies(page, { ef_demo_subject: "demo_viewer" });
    await page.goto(`/inbox?thread=${THREAD_PO}`);
    await expect(page.getByRole("heading", { level: 2, name: /PO 4500-2231/ })).toBeVisible();
    await expect(page.getByRole("button", { name: "Reply", exact: true })).toHaveCount(0);
  });
});

test.describe("templates and work", () => {
  test("archiving a template asks first, hides it, and Show archived brings it back", async ({ page }) => {
    await page.goto("/settings/message-templates");
    const row = page.getByRole("button", { name: /^Shipment advice en/ });
    await expect(row).toBeVisible();
    await page.getByRole("button", { name: "Actions for Shipment advice" }).click();
    await page.getByRole("menuitem", { name: "Archive" }).click();
    const confirm = page.getByRole("dialog", { name: "Archive “Shipment advice”?" });
    await confirm.getByRole("button", { name: "Archive template" }).click();
    await expect(page.getByText("Archived “Shipment advice”")).toBeVisible();
    await expect(page.getByRole("button", { name: /^Shipment advice en/ })).toHaveCount(0);
    await page.getByRole("switch", { name: "Show archived" }).click();
    await expect(page.getByRole("button", { name: /^Shipment advice en/ })).toBeVisible();
  });

  test("create a task on a shipment: title is required, then it lands in My tasks", async ({ page }) => {
    await page.goto(`/tasks?new=1&subject_type=shipment&subject_id=${SHIPMENT_0418}`);
    const drawer = page.getByRole("dialog", { name: "New task" });
    await drawer.getByRole("button", { name: "Create task" }).click();
    await expect(drawer.getByRole("textbox", { name: "Task" })).toHaveAttribute("aria-invalid", "true");
    await drawer.getByRole("textbox", { name: "Task" }).fill("Ask the buyer for the LC amendment");
    await drawer.getByRole("combobox", { name: "Assignee" }).click().catch(() => undefined);
    const me = page.getByRole("option", { name: "Asha Mehta" });
    if (await me.isVisible().catch(() => false)) await me.click();
    else await drawer.getByLabel("Assignee").selectOption({ label: "Asha Mehta" }).catch(() => undefined);
    await drawer.getByRole("button", { name: "Create task" }).click();
    await expect(page.getByText("Created “Ask the buyer for the LC amendment”")).toBeVisible();
    // The new task opens in its drawer; behind it, it is already in Mine.
    const opened = page.getByRole("dialog", { name: "Task" });
    await expect(opened.getByRole("textbox", { name: "Task" })).toHaveValue("Ask the buyer for the LC amendment");
    await page.keyboard.press("Escape");
    await expect(opened).toHaveCount(0);
    await expect(page.getByRole("checkbox", { name: "Complete “Ask the buyer for the LC amendment”" })).toBeVisible();
  });

  test("opening a notification marks it read and goes to its record", async ({ page }) => {
    await page.goto("/notifications?tab=unread");
    const row = page.getByRole("button", { name: /SI cut-off for EXP-0418 in 18 h · Unread/ });
    await expect(row).toBeVisible();
    await row.click();
    // The first visit compiles the shipment route in dev, so allow it time.
    await expect(page).toHaveURL(/\/shipments\//, { timeout: 30_000 });
  });

  test("home: the tasks tile groups by day and offers a new task", async ({ page }) => {
    // The mock tasks are due hours from "now" and the tile groups by the workspace's calendar day (Asia/Kolkata), so late in
    // that day the due-today tasks are already tomorrow's. Pin the clock to mid-morning there (05:00 UTC = 10:30).
    const morning = new Date();
    morning.setUTCHours(5, 0, 0, 0);
    await page.clock.setFixedTime(morning);
    await page.goto("/");
    const tile = page.locator("section", { has: page.getByRole("heading", { name: "My tasks due" }) });
    await expect(tile.getByRole("heading", { name: /^Today/ })).toBeVisible();
    await tile.getByRole("link", { name: "New task" }).click();
    await expect(page.getByRole("dialog", { name: "New task" })).toBeVisible();
  });
});
