import { test, type Page } from "@playwright/test";
import path from "node:path";
import { aiOff, api, expect, expectToast, signIn, uniq, type E2eApi } from "./support";

/**
 * Write paths for the collaboration surfaces on the real backend (kushalninjatech/eximflow-frontend#72): the approvals
 * queue (approve, edit-and-approve, reject), tasks with a checklist, comments with an @mention, files on a party and
 * an inbox thread linked to a shipment. Every action goes through the UI; `api()` arranges the data a test needs and
 * checks that the backend holds what the UI showed. AI is off for the workspace while this file runs.
 *
 * Rules asserted here were read from the backend: approvals decide = approvals:decide (router `DECIDE`), a message
 * approval takes only `body`/`subject`/`attachments` edits and ends `edited_and_approved` with `final_payload` and
 * `edit_diff`, a reject needs a reason, a pending approval can be decided once (409 after); comments and tasks write
 * = trade:write, a mention notifies the mentioned member (`mention` notification on the record, never the author);
 * a thread links to exactly one shipment or order (`POST /inbox/threads/{id}/link`), opening it marks it read after
 * two seconds; `GET /me/nav-counts` counts pending approvals, unread conversations and my open tasks.
 *
 * Fresh approvals: the seed leaves pending items in every tab, but deciding one would use it up for the next run, so
 * each test drafts its own payment reminder (`POST /invoices/{id}/reminders`, which lands in Approvals like every
 * message) and decides that.
 *
 * The needs-linking thread in ac5 requires a fresh seed. Reminder approvals arrange their own buyer and invoices.
 */

const owner = api("meridian", "owner");
const ops = api("meridian", "ops");
const finance = api("meridian", "finance");

interface Me {
  user_id: string;
  full_name: string;
}
interface ApprovalRow {
  id: string;
  status: string;
  summary: string;
  payload: { body?: string; subject?: string | null };
  final_payload: { body?: string } | null;
  edit_diff: Record<string, unknown> | null;
  reject_reason: string | null;
  decided_by: string | null;
  decided_at: string | null;
  outbox_item_id: string | null;
}
interface Task {
  id: string;
  title: string;
  status: string;
  assignee_user_id: string | null;
  checklist: { label: string; done: boolean }[];
  checklist_done: number;
  checklist_total: number;
  completed_at: string | null;
}
interface Thread {
  id: string;
  subject: string | null;
  link_status: string;
  shipment_id: string | null;
  unread: boolean;
  held: boolean;
}

async function read<T>(who: E2eApi, route: string, query?: Record<string, unknown>): Promise<T> {
  const res = await who.raw<T>("GET", route, { query });
  expect(res.status, `GET ${route}: ${JSON.stringify(res.body).slice(0, 300)}`).toBe(200);
  return res.body;
}

const approvalOf = (id: string) => read<ApprovalRow>(owner, `/approvals/${id}`);

/** Pending approvals ahead of the queue: drafts `count` payment reminders for open invoices and returns them. */
async function freshApprovals(count: number): Promise<ApprovalRow[]> {
  // A reminder consumes eligibility for the day. Create isolated invoices so repeating the test is safe.
  const customer = await owner.post("/parties", {
    body: { legal_name: uniq("Approvals buyer"), country: "US", roles: ["customer"], default_currency: "USD" },
  });
  await owner.post("/parties/{party_id}/contacts", {
    path: { party_id: customer.id },
    body: { name: "QA Receivables", email: "collections@approvals.example", is_primary: true },
  });
  const products = await owner.get("/products", { query: { q: "ENG-FLG-150" } });
  const product = ("items" in products ? products.items : []).find((p) => p.sku === "ENG-FLG-150");
  if (!product) throw new Error("Missing demo flange product");
  const order = await owner.post("/orders/sales-orders", {
    body: {
      insurance_cover_pct: "110", trade_direction: "export", trade_flow: "direct",
      customer_id: customer.id, currency: "USD", incoterm: "FOB", incoterm_place: "Mundra",
      payment_method: "open_account", customer_po_number: uniq("PO"),
      lines: [{ product_id: product.id, description: product.name, quantity: "100", unit: "NAR", unit_price: "18.60", discount_pct: "0", packing: "pallets" }],
    },
  });
  await owner.post("/orders/sales-orders/{sales_order_id}/transitions", {
    path: { sales_order_id: order.id }, body: { to: "confirmed" },
  });
  const made: ApprovalRow[] = [];
  const today = new Date().toISOString().slice(0, 10);
  for (let i = 0; i < count; i++) {
    const invoice = await owner.post("/invoices", {
      body: { sales_order_id: order.id, amount: "100.00", kind: "commercial", issue_date: today, due_date: today, draft: false },
    });
    const res = await owner.raw<{ approval_id: string }>("POST", `/invoices/${invoice.id}/reminders`);
    expect(res.status, "create reminder for a new invoice").toBe(201);
    const approval = await approvalOf(res.body.approval_id);
    expect(approval.status).toBe("pending");
    made.push(approval);
  }
  expect(made.length).toBe(count);
  return made;
}

async function openApproval(page: Page, id: string): Promise<void> {
  await signIn(page, { workspace: "meridian", person: "owner" });
  await page.goto(`/approvals?id=${id}`);
  await expect(page.locator(`[data-approval="${id}"]`)).toBeVisible({ timeout: 30_000 });
}

/** The first open shipment of the demo seed (closed and cancelled ones take no new work). */
async function aShipment(): Promise<{ id: string; ref: string }> {
  const page = await read<{ items: { id: string; ref: string; status: string }[] }>(owner, "/shipments", { limit: 50 });
  const open = page.items.find((s) => s.status === "open");
  expect(open, "an open seeded shipment").toBeTruthy();
  return open!;
}

let restoreAi: () => Promise<void>;
test.beforeAll(async () => {
  restoreAi = await aiOff("meridian");
});
test.afterAll(async () => {
  await restoreAi?.();
});

test.describe("approvals", () => {
  test("ac1 approve, edit-and-approve and reject each move the item out of pending", async ({ page }) => {
    test.setTimeout(240_000);
    const [asIs, toEdit, toReject] = await freshApprovals(3);
    const me = await read<Me>(owner, "/me");

    await test.step("approve as it is", async () => {
      await openApproval(page, asIs.id);
      await page.getByTestId("approve").click();
      await expect.poll(async () => (await approvalOf(asIs.id)).status).toBe("approved");
      await expect(page.locator(`[data-approval-row="${asIs.id}"]`)).toHaveCount(0);
      const saved = await approvalOf(asIs.id);
      expect(saved.decided_by).toBe(me.user_id);
      expect(saved.decided_at).not.toBeNull();
      expect(saved.outbox_item_id, "an approved message waits in the outbox").not.toBeNull();
      expect(saved.edit_diff).toBeNull();
    });

    await test.step("edit the message, then approve", async () => {
      const original = toEdit.payload.body ?? "";
      expect(original, "a reminder has a body to edit").not.toBe("");
      const edited = `${original}\n\nPlease tell us if anything here is unclear.`;
      await openApproval(page, toEdit.id);
      await page.getByRole("button", { name: /^Edit( |$)/ }).click();
      await page.locator("#approval-edit-body").fill(edited);
      await page.getByTestId("approve").click();
      await expect.poll(async () => (await approvalOf(toEdit.id)).status).toBe("edited_and_approved");
      await expect(page.locator(`[data-approval-row="${toEdit.id}"]`)).toHaveCount(0);
      const saved = await approvalOf(toEdit.id);
      expect(saved.final_payload?.body).toBe(edited);
      expect(saved.payload.body, "the proposal keeps the original words").toBe(original);
      expect(saved.edit_diff, "the editor's change is recorded").not.toBeNull();
      expect(saved.decided_by).toBe(me.user_id);
    });

    await test.step("reject with a reason", async () => {
      const reason = uniq("Wrong amount");
      await openApproval(page, toReject.id);
      await page.getByRole("button", { name: /^Reject( |$)/ }).click();
      const dialog = page.getByRole("dialog", { name: "Reject this suggestion" });
      await dialog.getByLabel(/Why are you rejecting it/).fill(reason);
      await dialog.getByRole("button", { name: /^Reject suggestion/ }).click();
      await expect.poll(async () => (await approvalOf(toReject.id)).status).toBe("rejected");
      await expect(page.locator(`[data-approval-row="${toReject.id}"]`)).toHaveCount(0);
      const saved = await approvalOf(toReject.id);
      expect(saved.reject_reason).toBe(reason);
      expect(saved.decided_by).toBe(me.user_id);
    });

    // A decided approval cannot be decided again.
    const again = await owner.raw("POST", `/approvals/${asIs.id}/approve`, { body: { allow_similar: false } });
    expect(again.status, "a decided approval answers 409").toBe(409);
  });

  test("ac6 the approvals counter drops by one after a decision", async ({ page }) => {
    test.setTimeout(120_000);
    const [item] = await freshApprovals(1);
    await openApproval(page, item.id);
    // With AI off the sidebar hides its AI group, so the counter to watch is the top bar's: the same GET /me/nav-counts.
    const counter = page.locator('a[href="/approvals"][aria-label*="waiting for you" i]');
    const count = async () => Number(/^\d+/.exec((await counter.getAttribute("aria-label")) ?? "")?.[0] ?? 0);
    const before = (await read<{ approvals: number }>(owner, "/me/nav-counts")).approvals;
    expect(before).toBeGreaterThan(0);
    await expect.poll(count).toBe(before);

    await page.getByTestId("approve").click();
    await expect.poll(async () => (await approvalOf(item.id)).status).toBe("approved");
    await expect.poll(count).toBe(before - 1);
    expect((await read<{ approvals: number }>(owner, "/me/nav-counts")).approvals).toBe(before - 1);
  });
});

test.describe("tasks, comments, files and the inbox", () => {
  test("ac2 a task assigned to ops, with a checklist, shows in My tasks and then as done", async ({ page }) => {
    test.setTimeout(240_000);
    const shipment = await aShipment();
    const opsMe = await read<Me>(ops, "/me");
    const title = uniq("Confirm VGM");
    const items = ["Check the seal number", "Photograph the container"];

    // The owner creates it on the shipment and hands it to ops.
    await signIn(page, { workspace: "meridian", person: "owner" });
    await page.goto(`/tasks?new=1&subject_type=shipment&subject_id=${shipment.id}`);
    const drawer = page.getByRole("dialog", { name: "New task" });
    await expect(drawer).toBeVisible({ timeout: 30_000 });
    await drawer.getByRole("textbox", { name: "Task", exact: true }).fill(title);
    await drawer.getByRole("combobox", { name: "Assignee" }).click();
    await page.getByRole("option", { name: opsMe.full_name }).click();
    await drawer.getByRole("textbox", { name: /^Checklist/ }).fill(items.join("\n"));
    await drawer.getByRole("button", { name: "Create task", exact: true }).click();
    await expectToast(page, `Created “${title}”`);

    const found = await read<{ items: Task[] }>(owner, "/tasks", { subject_type: "shipment", subject_id: shipment.id, assignee: opsMe.user_id, limit: 100 });
    const task = found.items.find((t) => t.title === title);
    expect(task, "the task is on the shipment, assigned to ops").toBeTruthy();
    expect(task!.assignee_user_id).toBe(opsMe.user_id);
    expect(task!.checklist.map((i) => i.label)).toEqual(items);
    expect(task!.status).toBe("open");

    // Ops finds it in My tasks, ticks the checklist and completes it.
    await signIn(page, { workspace: "meridian", person: "ops" });
    await page.goto("/tasks");
    await expect(page.getByRole("checkbox", { name: `Complete “${title}”` })).toBeVisible({ timeout: 30_000 });
    await page.goto(`/tasks?task=${task!.id}`);
    const opened = page.getByRole("dialog", { name: "Task", exact: true });
    for (const label of items) {
      const box = opened.getByRole("checkbox", { name: label });
      const saved = page.waitForResponse((r) => r.url().includes("/checklist-items/") && r.request().method() !== "GET" && r.ok());
      await box.click();
      await saved;
      await expect(box).toBeChecked();
    }
    await opened.getByRole("button", { name: "Complete task" }).click();
    await expect.poll(async () => (await read<Task>(ops, `/tasks/${task!.id}`)).status).toBe("done");
    const done = await read<Task>(ops, `/tasks/${task!.id}`);
    expect(done.checklist_done).toBe(items.length);
    expect(done.completed_at).not.toBeNull();

    // And it now lists as done.
    await page.goto("/tasks?scope=done");
    await expect(page.getByRole("checkbox", { name: `Reopen “${title}”` })).toBeVisible({ timeout: 30_000 });
  });

  test("ac3 a comment that mentions finance notifies finance", async ({ page }) => {
    test.setTimeout(180_000);
    const shipment = await aShipment();
    const financeMe = await read<Me>(finance, "/me");
    const marker = uniq("Docs check");
    const firstName = financeMe.full_name.split(" ")[0];

    await signIn(page, { workspace: "meridian", person: "ops" });
    await page.goto(`/shipments/${shipment.id}`);
    const box = page.getByRole("textbox", { name: "Write a comment" }).first();
    await expect(box).toBeVisible({ timeout: 30_000 });
    await box.click();
    await page.keyboard.type(`${marker}: @${firstName}`);
    await page.getByRole("option", { name: new RegExp(financeMe.full_name) }).click();
    await page.keyboard.type("please review the invoice figures.");
    await page.getByRole("button", { name: "Post", exact: true }).click();

    type CommentRow = { body: string; mentioned_user_ids: string[] };
    const listed = () => read<{ items: CommentRow[] }>(ops, "/comments", { subject_type: "shipment", subject_id: shipment.id, limit: 200 });
    await expect.poll(async () => (await listed()).items.some((c) => c.body.startsWith(marker))).toBe(true);
    const saved = (await listed()).items.find((c) => c.body.startsWith(marker))!;
    // The posted comment renders with the mention highlighted.
    await expect(page.locator("span.bg-action-tint", { hasText: `@${financeMe.full_name}` })).toBeVisible();
    expect(saved.body).toContain(`@${financeMe.full_name}`);
    expect(saved.mentioned_user_ids).toEqual([financeMe.user_id]);

    const inbox = await read<{ items: { kind: string; subject_type: string | null; subject_id: string | null; title: string; body: string | null }[] }>(finance, "/notifications", { limit: 100 });
    const mention = inbox.items.find((n) => n.kind === "mention" && n.subject_id === shipment.id && `${n.title} ${n.body ?? ""}`.includes(marker));
    expect(mention, "finance has a mention notification on the shipment").toBeTruthy();
    // Nobody is told about their own action.
    const opsInbox = await read<{ items: { kind: string; body: string | null; title: string }[] }>(ops, "/notifications", { limit: 100 });
    expect(opsInbox.items.some((n) => n.kind === "mention" && `${n.title} ${n.body ?? ""}`.includes(marker))).toBe(false);
  });

  /** Uploads note.pdf to a new party through the Files tab and downloads it from the file's menu. */
  async function uploadAndDownload(page: Page) {
    const created = await owner.raw<{ id: string }>("POST", "/parties", { body: { legal_name: uniq("Files Party"), roles: ["customer"], country: "IN" } });
    expect(created.status, JSON.stringify(created.body)).toBe(201);
    const partyId = created.body.id;

    await signIn(page, { workspace: "meridian", person: "owner" });
    await page.goto(`/parties/${partyId}?tab=files`);
    await expect(page.getByRole("tablist", { name: "Record sections" })).toBeVisible({ timeout: 30_000 });
    await page.locator('input[type="file"]').setInputFiles(path.join(process.cwd(), "tests/e2e/http/fixtures/note.pdf"));
    await expectToast(page, "Attached note.pdf");
    await expect(page.getByRole("button", { name: "note.pdf", exact: true })).toBeVisible();

    const files = await read<{ items: { original_filename: string; mime_type: string }[] }>(owner, "/files", { subject_type: "party", subject_id: partyId });
    expect(files.items.map((f) => f.original_filename)).toEqual(["note.pdf"]);
    expect(files.items[0].mime_type).toBe("application/pdf");

    const download = page.waitForEvent("download");
    await page.getByRole("button", { name: "Actions for note.pdf" }).click();
    await page.getByRole("menuitem", { name: "Download" }).click();
    return download;
  }

  test("ac4 a file uploaded to a party shows in its files panel and downloads", async ({ page }) => {
    test.setTimeout(180_000);
    const got = await uploadAndDownload(page);
    expect(got.suggestedFilename()).toBe("note.pdf");
  });

  test("ac4b the downloaded file is the uploaded PDF", async ({ page }) => {
    test.setTimeout(180_000);
    const got = await uploadAndDownload(page);
    const { readFile } = await import("node:fs/promises");
    const original = await readFile(path.join(process.cwd(), "tests/e2e/http/fixtures/note.pdf"));
    const saved = test.info().outputPath("downloaded-note.pdf");
    await got.saveAs(saved);
    expect(await readFile(saved)).toEqual(original);
  });

  test("ac5 linking an inbox thread to a shipment takes it out of Needs linking", async ({ page }) => {
    test.setTimeout(240_000);
    const shipment = await aShipment();
    const waiting = await read<{ items: Thread[] }>(ops, "/inbox/threads", { filter: "needs_linking", limit: 100 });
    const thread = waiting.items.find((t) => t.unread && !t.held);
    expect(thread, "a seeded unread conversation that needs linking").toBeTruthy();
    const inboxBefore = (await read<{ inbox: number }>(ops, "/me/nav-counts")).inbox;

    await signIn(page, { workspace: "meridian", person: "ops" });
    await page.goto(`/inbox?filter=needs_linking&thread=${thread!.id}`);
    await expect(page.locator(`[data-thread-id="${thread!.id}"]`)).toBeVisible({ timeout: 30_000 });
    await page.getByRole("button", { name: "Link", exact: true }).click();
    const dialog = page.getByRole("dialog", { name: "Link conversation" });
    await dialog.getByRole("textbox", { name: "Search shipments and orders" }).fill(shipment.ref);
    await dialog.getByRole("radio", { name: new RegExp(shipment.ref) }).first().click();
    await dialog.getByRole("button", { name: `Link to ${shipment.ref}` }).click();
    await expectToast(page, `Linked to ${shipment.ref}`);

    // It leaves "Needs linking"; the backend holds the link, and opening it marked it read (after two seconds).
    await expect(page.locator(`[data-thread-id="${thread!.id}"]`)).toHaveCount(0);
    await expect.poll(async () => (await read<Thread>(ops, `/inbox/threads/${thread!.id}`)).link_status).toBe("linked");
    const linked = await read<Thread>(ops, `/inbox/threads/${thread!.id}`);
    expect(linked.shipment_id).toBe(shipment.id);
    await expect.poll(async () => (await read<Thread>(ops, `/inbox/threads/${thread!.id}`)).unread, { timeout: 30_000 }).toBe(false);
    const stillWaiting = await read<{ items: Thread[] }>(ops, "/inbox/threads", { filter: "needs_linking", limit: 100 });
    expect(stillWaiting.items.some((t) => t.id === thread!.id)).toBe(false);
    expect((await read<{ inbox: number }>(ops, "/me/nav-counts")).inbox).toBe(inboxBefore - 1);

    // The shipment's communication log shows it.
    await page.goto(`/shipments/${shipment.id}/messages`);
    await expect(page.locator(`a[href="/inbox?thread=${thread!.id}"]`)).toBeVisible({ timeout: 30_000 });
    const log = await read<{ items: { thread_id: string | null }[] }>(ops, "/messages", { subject_type: "shipment", subject_id: shipment.id, limit: 100 });
    expect(log.items.some((m) => m.thread_id === thread!.id)).toBe(true);
  });
});
