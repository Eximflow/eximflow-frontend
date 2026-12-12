import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { etagFor, setApiMode } from "@/lib/api/core";
import { inboxApi } from "@/lib/api/inbox";
import { messagesApi } from "@/lib/api/messages";
import { notificationsApi, operationsApi, tasksApi } from "..";

interface Call {
  url: string;
  method: string;
  headers: Headers;
  body: unknown;
}

function stubFetch(respond: (url: string) => unknown = () => ({ items: [], next_cursor: null })) {
  const calls: Call[] = [];
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string, init: RequestInit) => {
      calls.push({ url, method: init.method ?? "GET", headers: new Headers(init.headers), body: init.body ? JSON.parse(String(init.body)) : undefined });
      const body = respond(url);
      return new Response(body === undefined ? null : JSON.stringify(body), { status: body === undefined ? 204 : 200, headers: { "Content-Type": "application/json" } });
    }),
  );
  return calls;
}

const path = (c: Call) => {
  const u = new URL(c.url);
  return `${c.method} ${u.pathname.replace(/^\/api\/v1/, "")}${u.search}`;
};

beforeEach(() => setApiMode("http"));
afterEach(() => {
  setApiMode(null);
  vi.unstubAllGlobals();
});

describe("http adapters call the real endpoints", () => {
  it("operations home, activity and the MOCK calendar/playbook paths", async () => {
    const calls = stubFetch();
    await operationsApi.summary({ limit: 5 });
    await operationsApi.activity({ subject_type: "shipment", subject_id: "s1", limit: 20 });
    await operationsApi.calendar({ from: "2026-12-01T00:00:00Z", to: "2027-01-01T00:00:00Z", kinds: ["cutoff", "eta"] });
    await operationsApi.applyPlaybook("s1", "p1", { idempotencyKey: "k" });
    expect(calls.map(path)).toEqual([
      "GET /operations/summary?limit=5",
      "GET /activity?subject_type=shipment&subject_id=s1&limit=20",
      "GET /calendar?from=2026-12-01T00%3A00%3A00Z&to=2027-01-01T00%3A00%3A00Z&kind=cutoff&kind=eta",
      "POST /shipments/s1/playbooks/p1/apply",
    ]);
    expect(calls[3].headers.get("Idempotency-Key")).toBe("k");
  });

  it("tasks with If-Match on writes and repeated status filters", async () => {
    const calls = stubFetch(() => ({ id: "t1" }));
    await tasksApi.list({ assignee: "me", status: ["open", "blocked"], open: true });
    await tasksApi.update("t1", { status: "done" }, etagFor(4));
    await tasksApi.updateItem("t1", "c1", { done: true }, etagFor(5));
    await tasksApi.restore("t1");
    expect(calls.map(path)).toEqual(["GET /tasks?assignee=me&status=open&status=blocked&open=true", "PATCH /tasks/t1", "PATCH /tasks/t1/checklist-items/c1", "POST /tasks/t1/restore"]);
    expect(calls[1].headers.get("If-Match")).toBe('W/"4"');
    expect(calls[1].body).toEqual({ status: "done" });
  });

  it("notifications", async () => {
    const calls = stubFetch(() => ({ items: [], unread_count: 0, marked: 0 }));
    await notificationsApi.list({ unread: true });
    await notificationsApi.markRead("n1");
    await notificationsApi.markAllRead();
    expect(calls.map(path)).toEqual(["GET /notifications?unread=true", "POST /notifications/n1/read", "POST /notifications/read-all"]);
    expect(calls[1].headers.get("Idempotency-Key")).toBeNull();
  });

  it("inbox: list, patch with If-Match, link, analysis, AI draft, manual reply, attachment, link targets", async () => {
    const calls = stubFetch((url) => (url.includes("/shipments") || url.includes("/sales-orders") ? { items: [{ id: "x", ref: "EXP-1", customer_name: "Buyer", pol: "INNSA", pod: "DEHAM" }], next_cursor: null } : {}));
    await inboxApi.listThreads({ filter: "needs_linking", channel: "email" });
    await inboxApi.updateThread("t1", { read: true }, etagFor(2));
    await inboxApi.linkThread("t1", { shipment_id: "s1", ignore: false });
    await inboxApi.analysis("t1");
    await inboxApi.draftReply("t1", { instruction: "confirm" }, { idempotencyKey: "d1" });
    await inboxApi.reply("t1", { body: "Thanks", confirm_first_contact: false }, { idempotencyKey: "r1" });
    await inboxApi.messageBody("m1");
    await inboxApi.saveAttachment("m1", "a1", { subject_type: "shipment", subject_id: "s1" });
    const targets = await inboxApi.linkTargets("exp");
    expect(calls.map(path)).toEqual([
      "GET /inbox/threads?filter=needs_linking&channel=email",
      "PATCH /inbox/threads/t1",
      "POST /inbox/threads/t1/link",
      "GET /inbox/threads/t1/analysis",
      "POST /inbox/threads/t1/draft-reply",
      "POST /inbox/threads/t1/replies",
      "GET /inbox/messages/m1/body",
      "POST /inbox/messages/m1/attachments/a1/save",
      "GET /shipments?q=exp&limit=10",
      "GET /orders/sales-orders?q=exp&limit=10",
    ]);
    expect(calls[1].headers.get("If-Match")).toBe('W/"2"');
    expect(calls[5].headers.get("Idempotency-Key")).toBe("r1");
    expect(targets[0]).toEqual({ kind: "shipment", id: "x", label: "EXP-1", line: "Buyer · INNSA → DEHAM" });
  });

  it("messages: templates, render, send, undo, log, interactions, recipients and attachments", async () => {
    const calls = stubFetch((url) => (url.includes("/contacts") ? [{ id: "c1", name: "Jonas", title: "Buyer", email: "j@x.example", whatsapp: null, archived_at: null }] : { items: [], next_cursor: null }));
    await messagesApi.listTemplates({ purpose: "payment_reminder" });
    await messagesApi.updateTemplate("m1", { name: "X" }, etagFor(3));
    await messagesApi.archiveTemplate("m1", etagFor(4));
    await messagesApi.renderTemplate("m1", { subject_type: "shipment", subject_id: "s1" });
    await messagesApi.send({ subject_type: "shipment", subject_id: "s1", channel: "email", party_id: "p1", contact_ids: ["c1"], body: "Hi", confirm_first_contact: false }, { idempotencyKey: "s1" });
    await messagesApi.undo("o1");
    await messagesApi.communicationLog({ subject_type: "shipment", subject_id: "s1" });
    await messagesApi.logInteraction({ subject_type: "party", subject_id: "p1", kind: "call", direction: "outbound", create_task: false, summary: "x", occurred_at: "2026-12-02T00:00:00Z" });
    const recipients = await messagesApi.recipients("p1");
    await messagesApi.attachments({ type: "shipment", id: "s1" });
    expect(calls.map(path)).toEqual([
      "GET /message-templates?purpose=payment_reminder",
      "PATCH /message-templates/m1",
      "DELETE /message-templates/m1",
      "POST /message-templates/m1/render",
      "POST /messages",
      "POST /outbox/o1/undo",
      "GET /messages?subject_type=shipment&subject_id=s1",
      "POST /interactions",
      "GET /parties/p1/contacts",
      "GET /documents?shipment_id=s1&limit=200",
    ]);
    expect(calls[2].headers.get("If-Match")).toBe('W/"4"');
    expect(calls[3].headers.get("Idempotency-Key")).toBeNull();
    expect(recipients).toEqual([{ id: "c1", name: "Jonas", role: "Buyer", email: "j@x.example", whatsapp: null, firstContact: false, lastWhatsAppAt: null }]);
    expect(await messagesApi.attachments({ type: "party", id: "p1" })).toEqual([]);
  });
});
