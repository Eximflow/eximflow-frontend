import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { ApiError, etagFor } from "@/lib/api/core";
import { MOCK_MEMBERS, mockSession } from "@/lib/api/operations/mock-kit";
import { messagesApi, resetMessagesMock } from "@/lib/api/messages";
import {
  applyThreadUpdate,
  confidentCandidate,
  counterpart,
  draftBlocker,
  inboxApi,
  isArchived,
  isUnread,
  lastInboundAt,
  linkBodyError,
  matchesFilter,
  openPromisesDue,
  promiseView,
  replyBlocker,
  replySubject,
  resetInboxMock,
  riskTone,
  smartCard,
  sortRiskFlags,
  toRowView,
  topRisk,
  lastInboundId,
  whatsAppWindowClosesAt,
  whatsAppWindowOpen,
} from "..";
import { ORDER_ID, SHIPMENT_ID, threadsSeed } from "../seed";
import type { Commitment, ThreadSummary } from "../types";

const T = (n: number) => threadsSeed()[n - 1];
const me = MOCK_MEMBERS[0];

async function rejects(p: Promise<unknown>): Promise<ApiError> {
  try {
    await p;
  } catch (e) {
    return e as ApiError;
  }
  throw new Error("expected a rejection");
}

beforeEach(() => {
  resetInboxMock();
  resetMessagesMock();
  mockSession.reset();
});
afterEach(() => mockSession.reset());

describe("lastInboundId", () => {
  const msg = (id: string, direction: "inbound" | "outbound", sent_at: string | null) => ({ id, direction, sent_at });
  it("is the newest inbound message, ignoring newer outbound and null dates", () => {
    const d = { messages: [msg("a", "inbound", "2026-12-01T09:00:00Z"), msg("b", "inbound", "2026-12-02T09:00:00Z"), msg("c", "outbound", "2026-12-03T09:00:00Z"), msg("d", "inbound", null)] };
    expect(lastInboundId(d as never)).toBe("b");
    expect(lastInboundId({ messages: [msg("c", "outbound", "2026-12-03T09:00:00Z")] } as never)).toBeNull();
  });
});

describe("inbox rules (pure)", () => {
  const t = (over: Partial<ThreadSummary>): ThreadSummary => ({ ...T(1).detail, ...over });

  it("reads archived and unread the backend's way (a newer message brings an archived thread back)", () => {
    expect(isArchived(t({ archived_at: "2026-12-02T10:00:00Z", last_message_at: "2026-12-02T09:00:00Z" }))).toBe(true);
    expect(isArchived(t({ archived_at: "2026-12-02T10:00:00Z", last_message_at: "2026-12-02T11:00:00Z" }))).toBe(false);
    expect(isUnread(t({ read_at: null, last_message_at: "2026-12-02T09:00:00Z" }))).toBe(true);
    expect(isUnread(t({ read_at: "2026-12-02T10:00:00Z", last_message_at: "2026-12-02T09:00:00Z" }))).toBe(false);
    expect(isUnread(t({ last_message_at: null }))).toBe(false);
  });

  it("matches the list filters", () => {
    const base = t({ archived_at: null, read_at: null, assigned_to: me.id, link_status: "needs_linking", risk_flags: ["urgency_pressure"], channel: "email" });
    expect(matchesFilter(base, "all")).toBe(true);
    expect(matchesFilter(base, "needs_linking")).toBe(true);
    expect(matchesFilter(base, "risk")).toBe(true);
    expect(matchesFilter(base, "mine", me.id)).toBe(true);
    expect(matchesFilter(base, "mine", "someone")).toBe(false);
    expect(matchesFilter(base, "unread")).toBe(true);
    expect(matchesFilter(base, "all", undefined, "whatsapp")).toBe(false);
    const archived = { ...base, archived_at: "2999-01-01T00:00:00Z" };
    expect(matchesFilter(archived, "all")).toBe(false);
    expect(matchesFilter(archived, "archived")).toBe(true);
  });

  it("applies PATCH like the server: only changes bump the version", () => {
    // After the fixture's last message (fixtures are relative to the real clock), so reading clears unread.
    const now = new Date(Date.now() + 60_000).toISOString();
    const base = t({ read_at: null, version: 3, assigned_to: null });
    const { next, changed } = applyThreadUpdate(base, { read: true, assigned_to: me.id }, now);
    expect(changed).toEqual(["assigned_to", "read_at"]);
    expect(next).toMatchObject({ read_at: now, unread: false, assigned_to: me.id, assigned_at: now, version: 4 });
    expect(applyThreadUpdate(next, { read: true }, now).changed).toEqual([]);
    const archived = applyThreadUpdate(next, { archived: true }, now).next;
    expect(archived.archived).toBe(true);
  });

  it("ranks fraud signals and builds rows", () => {
    expect(topRisk(["urgency_pressure", "lookalike_domain", "bank_detail_change"])).toBe("bank_detail_change");
    expect(sortRiskFlags(["urgency_pressure", "prompt_injection", "urgency_pressure"])).toEqual(["prompt_injection", "urgency_pressure"]);
    expect(riskTone("urgency_pressure")).toBe("warn");
    expect(riskTone("lookalike_domain")).toBe("block");
    const row = toRowView(T(5).detail);
    expect(row).toMatchObject({ held: true, risk: { flag: "bank_detail_change", tone: "block" }, link: "needs_linking", from: "financeiro@portosantos-bombas.example" });
    expect(counterpart({ participants: ["asha@demo-exports.example", "x@buyer.example"], subject: null })).toBe("x@buyer.example");
  });

  it("guards links, replies and AI drafts", () => {
    expect(linkBodyError({ shipment_id: "a", ignore: false })).toBeNull();
    expect(linkBodyError({ ignore: true })).toBeNull();
    expect(linkBodyError({ shipment_id: "a", order_id: "b", ignore: false })).not.toBeNull();
    expect(linkBodyError({ ignore: false })).not.toBeNull();
    expect(replySubject("PO 1")).toBe("Re: PO 1");
    expect(replySubject("RE: PO 1")).toBe("RE: PO 1");
    expect(replySubject(null)).toBeNull();
    const can = { tradeWrite: true, decide: true };
    expect(replyBlocker(T(1).detail, can)).toBeNull();
    expect(replyBlocker(T(9).detail, can)).toBe("no_party");
    expect(replyBlocker(T(1).detail, { ...can, decide: false })).toBe("no_permission");
    expect(draftBlocker(T(5).detail, { tradeWrite: true, aiOn: true })).toBe("held");
    expect(draftBlocker(T(15).detail, { tradeWrite: true, aiOn: true })).toBe("no_party");
    expect(draftBlocker(T(1).detail, { tradeWrite: true, aiOn: false })).toBe("ai_off");
    expect(draftBlocker(T(1).detail, { tradeWrite: true, aiOn: true })).toBeNull();
  });

  it("knows WhatsApp's 24-hour window", () => {
    const now = Date.parse("2026-12-02T12:00:00Z");
    expect(whatsAppWindowOpen("2026-12-02T01:00:00Z", now)).toBe(true);
    expect(whatsAppWindowOpen("2026-12-01T11:00:00Z", now)).toBe(false);
    expect(whatsAppWindowOpen(null, now)).toBe(false);
    expect(whatsAppWindowClosesAt("2026-12-02T01:00:00Z", now)).toBe("2026-12-03T01:00:00.000Z");
    const t4 = T(4).detail;
    expect(lastInboundAt(t4)).toBe(t4.messages[1].sent_at);
  });
});

describe("smart inbox card (pure)", () => {
  it("flattens the latest analysis: verified facts, unverified ones to check, low confidence, promises", () => {
    const card = smartCard(T(3).analysis!);
    expect(card.intent).toBe("bl_draft");
    expect(card.confidence).toBeCloseTo(0.89);
    expect(card.lowConfidence).toBe(false);
    expect(card.facts.map((f) => f.kind)).toEqual(["booking_number", "deadline"]);
    expect(card.unverifiedFacts.map((f) => f.kind)).toEqual(["containers"]);
    expect(smartCard(T(14).analysis!).lowConfidence).toBe(true);
    expect(smartCard(T(4).analysis!).translated).toBe(true);
    const promises = smartCard(T(4).analysis!).promises;
    expect(promises[0].status).toBe("open");
    expect(promises[promises.length - 1].status).toBe("fulfilled");
  });

  it("marks late promises and counts open ones due", () => {
    const base: Commitment = T(2).analysis!.commitments[0];
    const now = Date.parse(base.due_at) + 1000;
    expect(promiseView(base, now)).toMatchObject({ late: true, status: "overdue", tone: "block" });
    expect(promiseView(base, now - 2000)).toMatchObject({ late: false, status: "open" });
    expect(openPromisesDue([base, { ...base, status: "fulfilled" }], now)).toBe(1);
  });

  it("offers one-click linking only when one candidate clearly wins", () => {
    expect(confidentCandidate(T(1).analysis!)?.target_id).toBe(ORDER_ID.so0231);
    expect(confidentCandidate(T(16).analysis!)).toBeNull();
    expect(confidentCandidate(T(6).analysis!)).toBeNull();
  });
});

describe("inbox (mock adapter)", () => {
  it("lists by filter and channel, newest first, and pages", async () => {
    const all = await inboxApi.listThreads();
    expect(all.items.some((t) => t.archived)).toBe(false);
    expect(all.items.every((t, i, a) => i === 0 || a[i - 1].updated_at >= t.updated_at)).toBe(true);
    expect((await inboxApi.listThreads({ filter: "needs_linking" })).items.every((t) => t.link_status === "needs_linking")).toBe(true);
    expect((await inboxApi.listThreads({ filter: "risk" })).items.every((t) => t.risk_flags.length > 0)).toBe(true);
    expect((await inboxApi.listThreads({ filter: "archived" })).items.map((t) => t.subject)).toEqual(["Booking confirmation 26MUN-118204"]);
    expect((await inboxApi.listThreads({ channel: "whatsapp" })).items.every((t) => t.channel === "whatsapp")).toBe(true);
    const page = await inboxApi.listThreads({ limit: 4 });
    expect(page.items).toHaveLength(4);
    expect(page.next_cursor).toBe("4");
    const assignee = MOCK_MEMBERS[1];
    mockSession.configure({ meId: assignee.id });
    expect((await inboxApi.listThreads({ filter: "mine" })).items.every((t) => t.assigned_to === assignee.id)).toBe(true);
  });

  it("opens a thread with messages, bodies and risk details", async () => {
    const id = T(5).detail.id;
    const d = await inboxApi.getThread(id);
    expect(d.risk_details.map((r) => r.flag)).toEqual(["lookalike_domain", "bank_detail_change", "urgency_pressure"]);
    const body = await inboxApi.messageBody(d.messages[0].id);
    expect(body.text).toContain("IBAN");
    expect((await rejects(inboxApi.getThread("missing"))).kind).toBe("not_found");
  });

  it("marks read, assigns and archives with If-Match; refuses non-members and stale versions", async () => {
    const t = T(1).detail;
    expect((await rejects(inboxApi.updateThread(t.id, { read: true }, ""))).kind).toBe("precondition_required");
    const read = await inboxApi.updateThread(t.id, { read: true }, etagFor(1));
    expect(read).toMatchObject({ unread: false, version: 2 });
    expect((await rejects(inboxApi.updateThread(t.id, { archived: true }, etagFor(1)))).kind).toBe("precondition_failed");
    const viewer = MOCK_MEMBERS.find((m) => !m.can_trade);
    if (viewer) expect((await rejects(inboxApi.updateThread(t.id, { assigned_to: viewer.id }, etagFor(2)))).code).toBe("assignee_not_member");
    expect((await rejects(inboxApi.updateThread(t.id, { assigned_to: "00000000-0000-4000-8000-000000000000" }, etagFor(2)))).code).toBe("assignee_not_member");
    const archived = await inboxApi.updateThread(t.id, { archived: true, assigned_to: MOCK_MEMBERS[1].id }, etagFor(2));
    expect(archived).toMatchObject({ archived: true, assigned_to: MOCK_MEMBERS[1].id, version: 3 });
    expect((await inboxApi.listThreads()).items.some((x) => x.id === t.id)).toBe(false);
    expect((await inboxApi.listThreads({ filter: "archived" })).items.some((x) => x.id === t.id)).toBe(true);
  });

  it("links to exactly one existing shipment or order, or ignores", async () => {
    const id = T(6).detail.id;
    expect((await rejects(inboxApi.linkThread(id, { shipment_id: SHIPMENT_ID.exp0418, order_id: ORDER_ID.so0231, ignore: false }))).kind).toBe("validation");
    expect((await rejects(inboxApi.linkThread(id, { shipment_id: "00000000-0000-4000-8000-000000000000", ignore: false }))).code).toBe("link_target_missing");
    const linked = await inboxApi.linkThread(id, { order_id: ORDER_ID.so0244, ignore: false });
    expect(linked).toMatchObject({ link_status: "linked", order_id: ORDER_ID.so0244, shipment_id: null });
    expect((await inboxApi.analysis(id)).link_status).toBe("linked");
    const ignored = await inboxApi.linkThread(id, { ignore: true });
    expect(ignored).toMatchObject({ link_status: "ignored", order_id: null });
    expect((await inboxApi.linkTargets("demo textile")).map((x) => x.label)).toEqual(["EXP-0409"]);
  });

  it("serves the smart-inbox card only with the feature on, and 404 before AI read it", async () => {
    expect((await inboxApi.analysis(T(1).detail.id)).latest?.intent).toBe("purchase_order");
    expect((await rejects(inboxApi.analysis(T(17).detail.id))).kind).toBe("not_found");
    mockSession.configure({ ai: [] });
    expect((await rejects(inboxApi.analysis(T(1).detail.id))).kind).toBe("ai_disabled");
  });

  it("drafts AI replies into Approvals, never for held or unlinked conversations", async () => {
    const out = await inboxApi.draftReply(T(1).detail.id, { instruction: "confirm the PO and promise the proforma tomorrow" });
    expect(out).toMatchObject({ route: "require_approval", approval: { status: "pending", action_type: "send_message", automation: "smart_inbox" } });
    expect(String(out.approval.payload.body)).toContain("Confirm the PO and promise the proforma tomorrow.");
    expect(out.approval.payload.subject).toBe(`Re: ${T(1).detail.subject}`);
    expect((await rejects(inboxApi.draftReply(T(5).detail.id, { instruction: "pay" }))).status).toBe(409);
    expect((await rejects(inboxApi.draftReply(T(9).detail.id, { instruction: "x" }))).status).toBe(409);
    expect((await rejects(inboxApi.draftReply(T(1).detail.id, { instruction: " " }))).kind).toBe("validation");
    mockSession.configure({ ai: [] });
    expect((await rejects(inboxApi.draftReply(T(1).detail.id, { instruction: "x" }))).kind).toBe("ai_disabled");
  });

  it("replies by hand through the outbox to the sender's contact, and marks the thread read", async () => {
    const id = T(1).detail.id;
    const m = await inboxApi.reply(id, { body: "Thank you, confirmed.", confirm_first_contact: false }, { idempotencyKey: "r1" });
    expect(m).toMatchObject({ status: "queued", subject: `Re: ${T(1).detail.subject}`, thread_id: id, subject_type: "message_thread", contacts: [{ name: "Jonas Becker" }] });
    expect((await inboxApi.getThread(id)).unread).toBe(false);
    const log = await messagesApi.communicationLog({ subject_type: "message_thread", subject_id: id });
    expect(log.items[0].id).toBe(m.id);
    expect((await rejects(inboxApi.reply(T(9).detail.id, { body: "x", confirm_first_contact: false }))).code).toBe("no_party");
    const first = await rejects(inboxApi.reply(T(6).detail.id, { body: "Price follows", confirm_first_contact: false }));
    expect(first.code).toBe("first_contact_unconfirmed");
    expect((await inboxApi.reply(T(6).detail.id, { body: "Price follows", confirm_first_contact: true })).status).toBe("queued");
  });

  it("files attachments on a record, but never risky or unstored ones", async () => {
    const thread = T(10).detail;
    const [coa, macro] = thread.messages[0].attachments;
    const doc = await inboxApi.saveAttachment(thread.messages[0].id, coa.id, { subject_type: "shipment", subject_id: SHIPMENT_ID.exp0415, document_type_code: "coa" });
    expect(doc).toMatchObject({ original_filename: "COA_PCM-2611.pdf", shipment_id: SHIPMENT_ID.exp0415, received_via_message_id: thread.messages[0].id });
    expect((await inboxApi.getThread(thread.id)).messages[0].attachments[0].document_id).toBe(doc.id);
    expect((await inboxApi.saveAttachment(thread.messages[0].id, coa.id, { subject_type: "shipment", subject_id: SHIPMENT_ID.exp0415, document_type_code: "coa" })).id).toBe(doc.id);
    expect((await rejects(inboxApi.saveAttachment(thread.messages[0].id, macro.id, { subject_type: "shipment", subject_id: SHIPMENT_ID.exp0415 }))).code).toBe("attachment_risky");
    expect((await rejects(inboxApi.saveAttachment(thread.messages[0].id, coa.id, { subject_type: "shipment", subject_id: "00000000-0000-4000-8000-000000000000" }))).kind).toBe("not_found");
    mockSession.configure({ permissions: ["trade:read"] });
    expect((await rejects(inboxApi.saveAttachment(thread.messages[0].id, coa.id, { subject_type: "shipment", subject_id: SHIPMENT_ID.exp0415 }))).kind).toBe("forbidden");
  });
});
