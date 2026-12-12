/**
 * Inbox in mock mode: in-memory conversations that follow the backend's rules (inbox_service.py,
 * inbox_actions_service.py, inbox_ai_service.py): filters, If-Match on PATCH, link = exactly one target,
 * held conversations can't get AI drafts, manual replies go through the Messages outbox (undo window), risky or
 * unstored attachments can't be filed. `resetInboxMock()` for tests.
 */
import { mockResponse } from "@/lib/api/core";
import { aiDisabled, byNewest, checkIfMatch, conflict, emitMock, invalid, memberById, mockSession, newUid, notFound, pageOf, requirePermission } from "@/lib/api/operations/mock-kit";
import { mockParty, mockReplyContact, mockSend, registerMockSubject } from "@/lib/api/messages/mock";
import { subjectsSeed } from "@/lib/api/messages/seed";
import type { MessageCreate } from "@/lib/api/messages/types";
import type { InboxApi } from "./api";
import { applyLink, applyThreadUpdate, linkBodyError, matchesFilter, replySubject, summaryOf } from "./logic";
import { OUR_DOMAINS, linkTargetsSeed, threadsSeed, type SeedThread } from "./seed";
import type { DocumentRead, InboxAttachment, ProposalOutcome, ThreadDetail } from "./types";

let threads: SeedThread[] = threadsSeed();
let saved = new Map<string, DocumentRead>();

export function resetInboxMock(): void {
  threads = threadsSeed();
  saved = new Map();
}

/** Read-only view for other mock domains (Home counts open promises and unread conversations). */
export function mockThreads(): SeedThread[] {
  return structuredClone(threads);
}

function find(id: string): SeedThread {
  const t = threads.find((x) => x.detail.id === id);
  if (!t) throw notFound("We couldn't find that conversation.");
  return t;
}

function put(next: SeedThread): void {
  threads = threads.map((t) => (t.detail.id === next.detail.id ? next : t));
}

function findMessage(messageId: string): { thread: SeedThread; index: number } {
  for (const thread of threads) {
    const index = thread.detail.messages.findIndex((m) => m.id === messageId);
    if (index >= 0) return { thread, index };
  }
  throw notFound("We couldn't find that message.");
}

/** Make the conversation a record Messages can send from (merge fields: party and its linked shipment). */
function registerThreadSubject(d: ThreadDetail): void {
  const party = d.party_id ? mockParty(d.party_id) : undefined;
  const shipment = subjectsSeed().find((s) => s.id === d.shipment_id);
  registerMockSubject({
    type: "message_thread",
    id: d.id,
    label: d.subject ?? "Conversation",
    party_id: d.party_id,
    values: {
      party: party ? { name: party.name, country: party.country } : {},
      ...(shipment?.values.shipment ? { shipment: shipment.values.shipment } : {}),
    },
  });
}

function approvalFor(d: ThreadDetail, body: string, instruction: string): ProposalOutcome {
  const party = d.party_id ? mockParty(d.party_id) : undefined;
  const contact = d.party_id ? mockReplyContact(d.party_id, d.messages.find((m) => m.direction === "inbound")?.from_address, d.channel) : undefined;
  const now = new Date().toISOString();
  const id = newUid("apr");
  return {
    route: "require_approval",
    route_reason: contact?.written_before ? "always_ask" : "first_contact",
    outbox_item_id: null,
    undo_until: null,
    approval: {
      id,
      action_type: "send_message",
      action_label: "Send message",
      automation: "smart_inbox",
      automation_name: "Smart inbox",
      ai_run_id: newUid("run"),
      channel: d.channel === "a2a" ? null : d.channel === "whatsapp_member" ? "whatsapp" : d.channel,
      confidence: "0.87",
      created_at: now,
      decided_at: null,
      decided_by: null,
      decided_by_policy: false,
      edit_diff: null,
      expires_at: null,
      final_payload: null,
      money: null,
      never_automatic: false,
      outbox_item_id: null,
      payload: { subject: d.channel === "email" ? replySubject(d.subject) : null, body },
      reasoning: { trigger: "You asked AI to draft a reply", reasoning: "Drafted by AI from your instruction and the conversation", instruction },
      recipient: {
        party_id: d.party_id,
        party_name: party?.name ?? null,
        contacts: contact ? [{ id: contact.id, name: contact.name }] : [],
        first_contact: !contact?.written_before,
        recipient_class: "customer",
        effective_class: contact?.written_before ? "customer" : "new_recipient",
        class_label: contact?.written_before ? "Customer" : "New recipient",
      },
      reject_reason: null,
      risk_flags: contact?.written_before ? [] : ["first_contact"],
      risk_labels: contact?.written_before ? [] : ["First message to this contact"],
      route_reason_label: contact?.written_before ? "Always ask for this kind of message" : "First message to this contact",
      scan_findings: [],
      status: "pending",
      status_label: "Waiting for you",
      route: "require_approval",
      route_reason: contact?.written_before ? "always_ask" : "first_contact",
      sent_by_person: false,
      subject_type: "message_thread",
      subject_id: d.id,
      summary: `Reply to ${party?.name ?? "the sender"}`,
      target_system: null,
      version: 1,
    },
  };
}

/** What the AI would write for an instruction (the backend drafts with the model). Short on WhatsApp. */
export function mockDraftBody(d: ThreadDetail, instruction: string, signer: string): string {
  const inbound = [...d.messages].reverse().find((m) => m.direction === "inbound");
  const first = inbound?.from_name?.split(/[\s·]/)[0] ?? null;
  const core = instruction.trim().replace(/\s+/g, " ");
  const sentence = core ? core[0].toUpperCase() + core.slice(1) + (/[.!?]$/.test(core) ? "" : ".") : "Thank you for your message. We will come back to you shortly.";
  if (d.channel === "whatsapp" || d.channel === "whatsapp_member") return `${first ? `Hi ${first}, ` : ""}${sentence}`;
  return `${first ? `Dear ${first},` : "Hello,"}\n\n${sentence}\n\nBest regards,\n${signer}\nMeridian Exports`;
}

export const inboxMock: InboxApi = {
  listThreads: async (q = {}) => {
    requirePermission("trade:read");
    const list = threads
      .map((t) => summaryOf(t.detail))
      .filter((t) => matchesFilter(t, q.filter ?? "all", mockSession.meId, q.channel))
      .sort(byNewest((t) => t.updated_at));
    return mockResponse(pageOf(list, q.cursor, q.limit));
  },
  getThread: async (id) => {
    requirePermission("trade:read");
    return mockResponse(find(id).detail);
  },
  updateThread: async (id, body, ifMatch) => {
    requirePermission("trade:write");
    const t = find(id);
    checkIfMatch(ifMatch, t.detail.version ?? 1);
    if (body.assigned_to) {
      const m = memberById(body.assigned_to);
      if (!m || !m.can_trade) throw invalid("Assign the conversation to an active member who can see it.", { code: "assignee_not_member", field: "assigned_to" });
    }
    const { next } = applyThreadUpdate(t.detail, body, new Date().toISOString());
    put({ ...t, detail: next });
    if (next.version !== t.detail.version) emitMock("inbox.thread_updated", "message_thread", id);
    return mockResponse(summaryOf(next));
  },
  linkThread: async (id, body) => {
    requirePermission("trade:read");
    const t = find(id);
    const err = linkBodyError(body);
    if (err) throw invalid(err, { field: "body" });
    if (!body.ignore) {
      const targets = linkTargetsSeed();
      const ok = (kind: "shipment" | "order", tid: string | null | undefined) => !tid || targets.some((x) => x.kind === kind && x.id === tid);
      if (!ok("shipment", body.shipment_id) || !ok("order", body.order_id)) throw invalid("We couldn't find that shipment or order in your workspace.", { code: "link_target_missing" });
    }
    const next = applyLink(t.detail, body, new Date().toISOString());
    const analysis = t.analysis ? { ...t.analysis, link_status: next.link_status, shipment_id: next.shipment_id, order_id: next.order_id } : null;
    put({ ...t, detail: next, analysis });
    emitMock("inbox.thread_linked", "message_thread", id, { link_status: next.link_status });
    return mockResponse(summaryOf(next));
  },
  analysis: async (id) => {
    requirePermission("trade:read");
    if (!mockSession.aiOn("smart_inbox")) throw aiDisabled("smart_inbox");
    const t = find(id);
    if (!t.analysis) throw notFound("This conversation hasn't been read by AI yet.");
    return mockResponse(t.analysis);
  },
  draftReply: async (id, body) => {
    requirePermission("trade:write");
    if (!mockSession.aiOn("smart_inbox")) throw aiDisabled("smart_inbox");
    const t = find(id);
    if (!body.instruction?.trim() || body.instruction.length > 1000) throw invalid("Say what the reply should do (up to 1,000 characters).", { field: "instruction" });
    if (t.detail.held) throw conflict("This conversation is held for review. Release it before drafting replies.");
    if (!t.detail.party_id) throw conflict("Link this conversation to a customer or supplier before drafting replies.");
    const sender = t.detail.messages.find((m) => m.direction === "inbound")?.from_address;
    if (!mockReplyContact(t.detail.party_id, sender, t.detail.channel)) throw conflict("No contact on record for this sender: add one to draft replies");
    const me = memberById(mockSession.meId);
    emitMock("approval.created", "message_thread", id);
    return mockResponse(approvalFor(t.detail, mockDraftBody(t.detail, body.instruction, me?.name ?? "Asha Mehta"), body.instruction));
  },
  reply: async (id, body, opts) => {
    requirePermission("trade:write");
    const t = find(id);
    const d = t.detail;
    if (!d.party_id) throw conflict("Link this conversation to a party first, so the reply goes to its contacts.", { code: "no_party" });
    const channel = d.channel === "whatsapp" || d.channel === "whatsapp_member" ? "whatsapp" : "email";
    let contactIds = body.contact_ids ?? [];
    if (!contactIds.length) {
      const sender = d.messages.find((m) => m.direction === "inbound")?.from_address;
      const contact = mockReplyContact(d.party_id, sender, channel);
      if (!contact) {
        throw conflict(`None of ${mockParty(d.party_id)?.name ?? "the party"}'s contacts can be reached on ${channel === "email" ? "Email" : "WhatsApp"}.`, { code: "no_recipient" });
      }
      contactIds = [contact.id];
    }
    registerThreadSubject(d);
    const subject = body.subject !== undefined ? body.subject : !body.template_id && channel === "email" ? replySubject(d.subject) : undefined;
    const message: MessageCreate = {
      subject_type: "message_thread",
      subject_id: d.id,
      channel,
      party_id: d.party_id,
      contact_ids: contactIds,
      template_id: body.template_id ?? null,
      body: body.body ?? null,
      document_ids: body.document_ids ?? [],
      send_at: body.send_at ?? null,
      confirm_first_contact: body.confirm_first_contact ?? false,
      ...(subject !== undefined ? { subject } : {}),
    };
    const sent = mockSend(message, opts, { id: d.id });
    if (d.unread) {
      const now = new Date().toISOString();
      put({ ...t, detail: { ...d, read_at: now, unread: false, version: (d.version ?? 1) + 1 } });
    }
    return mockResponse(sent);
  },
  messageBody: async (messageId) => {
    requirePermission("trade:read");
    const { thread } = findMessage(messageId);
    return mockResponse({ message_id: messageId, text: thread.bodies[messageId] ?? "" });
  },
  saveAttachment: async (messageId, attachmentId, body) => {
    requirePermission("documents:write");
    const { thread, index } = findMessage(messageId);
    const msg = thread.detail.messages[index];
    const att = msg.attachments.find((a) => a.id === attachmentId);
    if (!att) throw notFound("We couldn't find that attachment.");
    if (att.risk_reason) throw conflict("This attachment was held as possibly harmful, so it can't be filed.", { code: "attachment_risky" });
    if (!att.stored) throw conflict("This attachment wasn't stored, so it can't be filed.", { code: "attachment_not_stored" });
    const known = [...linkTargetsSeed().map((x) => x.id), ...subjectsSeed().map((s) => s.id), ...(mockParty(body.subject_id) ? [body.subject_id] : [])];
    if (!known.includes(body.subject_id)) throw notFound("We couldn't find that record.");
    const key = `${attachmentId}:${body.subject_type}:${body.subject_id}`;
    const existing = saved.get(key);
    if (existing) return mockResponse(existing);
    const now = new Date().toISOString();
    const docId = newUid("doc");
    const doc: DocumentRead = {
      signed: false,
      id: docId,
      lineage_id: docId,
      document_type_code: body.document_type_code ?? "other",
      original_filename: att.filename,
      mime_type: att.mime_type ?? "application/octet-stream",
      size_bytes: att.size_bytes ?? 0,
      sha256: "0".repeat(64),
      page_count: null,
      has_text_layer: null,
      doc_number: null,
      issued_on: null,
      issuer_name: null,
      issuer_party_id: null,
      source: "received",
      status: "in_review",
      render_status: "ready",
      render_error: null,
      rendered_at: null,
      received_at: msg.sent_at,
      received_via_message_id: messageId,
      shipment_id: body.subject_type === "shipment" ? body.subject_id : null,
      sales_order_id: body.subject_type === "sales_order" ? body.subject_id : null,
      purchase_order_id: body.subject_type === "purchase_order" ? body.subject_id : null,
      is_current: true,
      supersedes_id: null,
      archived_at: null,
      created_at: now,
      created_by: mockSession.meId,
      updated_at: now,
      version: 1,
      row_version: 1,
    };
    saved.set(key, doc);
    const attachments: InboxAttachment[] = msg.attachments.map((a) => (a.id === attachmentId ? { ...a, document_id: docId } : a));
    const messages = thread.detail.messages.map((m, i) => (i === index ? { ...m, attachments } : m));
    put({ ...thread, detail: { ...thread.detail, messages } });
    emitMock("inbox.attachment_saved", "message_thread", thread.detail.id, { document_id: docId });
    return mockResponse(doc);
  },
  linkTargets: async (q) => {
    const needle = q.trim().toLowerCase();
    return mockResponse(linkTargetsSeed().filter((x) => !needle || `${x.label} ${x.line}`.toLowerCase().includes(needle)));
  },
};

export { OUR_DOMAINS };
