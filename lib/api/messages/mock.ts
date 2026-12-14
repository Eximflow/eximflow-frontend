/**
 * Messages in mock mode: in-memory templates, outbox, communication log and interactions that enforce the
 * backend's rules (app/services/message_service.py, message_template_service.py, approval_service.py undo,
 * interaction_service.py). Mutations change module state, so the UI reacts; `resetMessagesMock()` for tests.
 */
import { callOp, etagFor, mockError, mockResponse, type Subject, type SubjectType } from "@/lib/api/core";
import { badRequest, byNewest, checkIfMatch, conflict, emitMock, invalid, memberById, mockSession, newUid, notFound, pageOf, requirePermission } from "@/lib/api/operations/mock-kit";
import { chainSources, outOfDateDocumentIds, type StaleSource } from "@/lib/api/documents/mock-out-of-date";
import { documentsStaleSource } from "@/lib/api/documents/mock/state";
import type { MessagesApi, WriteOpts } from "./api";
import { INTERACTION_EDIT_DAYS, MAX_ATTACHMENT_BYTES, MAX_SCHEDULE_DAYS, MERGE_CATALOGUE, SUBJECT_GROUPS, WHATSAPP_CAPTION_MAX, WHATSAPP_MEDIA, hasMissingMarker, renderTemplate, statusAt, syntaxError, undoUntil, unknownFields, type MergeValues } from "./logic";
import { baseValues, documentsSeed, interactionsSeed, partiesSeed, receivedSeed, sentSeed, subjectsSeed, templatesSeed, type SeedContact, type SeedDocument, type SeedParty, type SeedSubject } from "./seed";
import type {
  AttachmentOption,
  CommunicationEntry,
  Interaction,
  MergeFieldGroup,
  MessageCreate,
  MessageTemplate,
  OutboundMessage,
  OutboundStatus,
  RecipientOption,
  TemplateRender,
} from "./types";

const STATUS_LABEL: Record<OutboundStatus, string> = { scheduled: "Scheduled", queued: "Waiting to send", sending: "Sending", sent: "Sent", failed: "Not sent", cancelled: "Undone" };
const archivedError = () => mockError(409, "This log was removed. Nothing about it can change.", { code: "interaction_archived" }, "Conflict");
const KIND_LABEL: Record<Interaction["kind"], string> = { call: "Call", meeting: "Meeting", visit: "Visit", email: "Email", whatsapp: "WhatsApp", follow_up: "Follow-up", note: "Note" };
const PURPOSE_LABEL: Record<MessageTemplate["purpose"], string> = {
  quote_cover: "Quotation cover",
  si_to_forwarder: "Shipping instructions to forwarder",
  shipment_advice: "Shipment advice",
  payment_reminder: "Payment reminder",
  document_cover: "Documents cover",
  general: "General",
};
const SUBJECT_LABEL: Partial<Record<SubjectType, string>> = { shipment: "shipments", sales_order: "sales orders", quotation: "quotations", invoice: "invoices", party: "parties", letter_of_credit: "letters of credit", document: "documents", message_thread: "conversations" };

interface State {
  parties: SeedParty[];
  subjects: SeedSubject[];
  documents: SeedDocument[];
  templates: MessageTemplate[];
  sent: OutboundMessage[];
  received: { about: string; entry: CommunicationEntry }[];
  interactions: Interaction[];
  idempotent: Map<string, string>;
}

function seed(): State {
  return {
    parties: partiesSeed(),
    subjects: subjectsSeed(),
    documents: documentsSeed(),
    templates: templatesSeed(),
    sent: sentSeed(),
    received: receivedSeed(),
    interactions: interactionsSeed(),
    idempotent: new Map(),
  };
}

let state: State = seed();

/** This mock's documents for the send-time out-of-date rule (#551), then the documents mock's generated rows. */
function ownStaleSource(): StaleSource {
  const own: StaleSource = {
    fact: (id) => {
      const d = state.documents.find((x) => x.id === id);
      return d?.generated ? { ...d.generated, is_current: d.is_current } : undefined;
    },
    setItems: (id) => state.documents.find((x) => x.id === id)?.set_item_ids ?? [],
  };
  return chainSources(own, documentsStaleSource);
}

/** Test hook (#551): make a seeded document a generated one (issued, flagged out of date or not), or a merged set file. */
export function setMockDocumentGenerated(id: string, generated: { status: string; out_of_date: boolean } | undefined, setItemIds?: string[]): void {
  const d = state.documents.find((x) => x.id === id);
  if (!d) throw new Error(`no seeded document ${id}`);
  d.generated = generated;
  d.set_item_ids = setItemIds;
}

export function resetMessagesMock(): void {
  state = seed();
}

/* ------------------------------------------------------------------ hooks for other mock domains (inbox replies) */

/** Another mock domain (Inbox) registers a record messages can be sent from, e.g. a conversation. */
export function registerMockSubject(s: SeedSubject): void {
  state.subjects = [...state.subjects.filter((x) => x.id !== s.id), s];
}

export function mockParty(id: string): SeedParty | undefined {
  return state.parties.find((p) => p.id === id);
}

/** A party's contact who wrote from `address` (email or WhatsApp number), else the first one reachable on the channel. */
export function mockReplyContact(partyId: string, address: string | null | undefined, channel: "email" | "whatsapp" | "whatsapp_member" | "a2a"): SeedContact | undefined {
  const p = mockParty(partyId);
  if (!p) return undefined;
  // An outside AI agent (a2a) is not a person: no contact to reply to.
  if (channel === "a2a") return undefined;
  const on = (c: SeedContact) => (channel === "email" ? c.email : c.whatsapp);
  const a = address?.toLowerCase();
  return p.contacts.find((c) => a && on(c)?.toLowerCase() === a) ?? p.contacts.find((c) => !!on(c));
}

/** Every message sent from a record (Inbox shows a thread's own replies). */
export function mockSentFor(subjectId: string): OutboundMessage[] {
  return state.sent.filter((m) => m.subject_id === subjectId).map(withStatus);
}

/* ------------------------------------------------------------------ helpers */

function withStatus(m: OutboundMessage): OutboundMessage {
  const status = statusAt(m);
  const sent_at = status === "sent" ? (m.sent_at ?? (m.send_at && m.send_at > (m.undo_until ?? "") ? m.send_at : m.undo_until)) : m.sent_at;
  return { ...m, status, status_label: STATUS_LABEL[status], sent_at: sent_at ?? null };
}

function subjectOf(type: SubjectType, id: string): SeedSubject {
  const s = state.subjects.find((x) => x.id === id && x.type === type);
  if (!s) throw notFound("We couldn't find that record.");
  return s;
}

function templateOf(id: string): MessageTemplate {
  const t = state.templates.find((x) => x.id === id);
  if (!t) throw notFound("Message template not found.");
  return t;
}

function mergeValues(s: SeedSubject, contact: SeedContact | undefined): MergeValues {
  const me = memberById(mockSession.meId);
  const values: MergeValues = { ...baseValues(me?.name ?? "Asha Mehta", me?.email ?? "asha@meridian-exports.example"), contact: { name: contact?.name ?? null } };
  for (const group of SUBJECT_GROUPS[s.type] ?? []) {
    const v = s.values[group];
    if (v && typeof v === "object") values[group] = v;
  }
  return values;
}

function render(t: MessageTemplate, s: SeedSubject, contact: SeedContact | undefined): TemplateRender {
  if (t.subject_type && t.subject_type !== s.type) {
    throw invalid(`This template is for ${SUBJECT_LABEL[t.subject_type] ?? t.subject_type}.`, { code: "wrong_subject", field: "subject_type" });
  }
  const values = mergeValues(s, contact);
  const body = renderTemplate(t.body_template, values);
  const subject = t.subject_template ? renderTemplate(t.subject_template, values) : null;
  let whatsapp_template: TemplateRender["whatsapp_template"] = null;
  const missing = new Set([...body.missing, ...(subject?.missing ?? [])]);
  if (t.whatsapp_template_name && t.whatsapp_language) {
    const parameters = t.whatsapp_parameters.map((name) => {
      const [g, f] = name.split(".");
      const group = values[g];
      const v = group && typeof group === "object" ? group[f] : null;
      if (v == null || v === "") {
        missing.add(name);
        return `[missing: ${name}]`;
      }
      return v;
    });
    whatsapp_template = { name: t.whatsapp_template_name, language: t.whatsapp_language, parameters };
  }
  return { template_id: t.id, channel: t.channel, subject: subject?.text ?? null, body: body.text, missing: [...missing].sort(), whatsapp_template };
}

function checkTemplateSources(subject: string | null | undefined, body: string | null | undefined, params: readonly string[]) {
  for (const src of [subject, body]) {
    const err = src ? syntaxError(src) : null;
    if (err) throw invalid(`The template can't be used: ${err}`, { code: "syntax" });
  }
  const unknown = unknownFields(subject, body);
  const badParams = params.filter((p) => {
    const [g, f] = p.split(".");
    return !MERGE_CATALOGUE[g]?.includes(f);
  });
  const all = [...new Set([...unknown, ...badParams])].sort();
  if (all.length) throw invalid(`These merge fields don't exist: ${all.join(", ")}.`, { code: "unknown_fields", fields: all });
}

function nameTaken(name: string, except?: string): boolean {
  return state.templates.some((t) => !t.archived_at && t.id !== except && t.name.trim().toLowerCase() === name.trim().toLowerCase());
}

function sentToEntry(m: OutboundMessage): CommunicationEntry {
  const s = withStatus(m);
  return {
    id: s.id,
    at: s.sent_at ?? s.created_at,
    channel: s.channel,
    direction: "outbound",
    party_id: s.party_id,
    contacts: s.contacts,
    subject: s.subject,
    preview: s.body.replace(/\s+/g, " ").slice(0, 280),
    attachment_count: s.attachments.length,
    outbox_item_id: s.outbox_item_id,
    sent_by: s.sent_by,
    status: s.status,
    status_label: s.status_label,
    thread_id: s.thread_id,
  };
}

/* ------------------------------------------------------------------ send (MSG-01), shared with Inbox replies */

/** `POST /messages`, checks in the backend's order. `thread` makes it a reply in that conversation. */
export function mockSend(body: MessageCreate, opts: WriteOpts = {}, thread?: { id: string }): OutboundMessage {
  requirePermission("approvals:decide");
  requirePermission("trade:write");
  if (opts.idempotencyKey && state.idempotent.has(opts.idempotencyKey)) {
    const again = state.sent.find((m) => m.id === state.idempotent.get(opts.idempotencyKey!));
    if (again) return withStatus(again);
  }
  const subject = subjectOf(body.subject_type, body.subject_id);
  const party = state.parties.find((p) => p.id === body.party_id);
  if (!party || !party.active) throw invalid("We couldn't find that party.", { code: "recipient_not_found", field: "party_id" });
  if (body.channel === "whatsapp" && body.contact_ids.length !== 1) throw invalid("A WhatsApp message goes to one contact at a time.", { field: "contact_ids" });
  if (!body.contact_ids.length) throw invalid("Choose who gets the message.", { field: "contact_ids" });
  const contacts = body.contact_ids.map((id) => {
    const c = party.contacts.find((x) => x.id === id);
    if (!c) throw invalid(`That contact isn't one of ${party.name}'s contacts.`, { code: "recipient_not_found", field: "contact_ids", contact_id: id });
    const address = body.channel === "email" ? c.email : c.whatsapp;
    if (!address) throw invalid(`${c.name} has no ${body.channel === "email" ? "email address" : "WhatsApp number"} in your contacts.`, { code: "recipient_no_address", contact_id: c.id });
    return c;
  });
  const now = Date.now();
  if (body.send_at) {
    const at = Date.parse(body.send_at);
    if (at <= now) throw invalid("Choose a time in the future.", { field: "send_at" });
    if (at > now + MAX_SCHEDULE_DAYS * 86_400_000) throw invalid(`Messages can be scheduled up to ${MAX_SCHEDULE_DAYS} days ahead.`, { field: "send_at" });
  }
  let template: MessageTemplate | null = null;
  if (body.template_id) {
    template = templateOf(body.template_id);
    if (template.archived_at) throw conflict("This record is archived. Restore it to change it.", { code: "subject_archived" });
    if (template.channel !== body.channel) throw invalid(`This template is for ${template.channel} messages.`, { field: "template_id" });
  }
  const rendered = template ? render(template, subject, contacts[0]) : null;
  const text = body.body ?? rendered?.body ?? null;
  // A field sent as undefined is not sent (JSON drops it), like the backend's `model_fields_set`.
  const subjectLine = body.subject !== undefined ? body.subject : (rendered?.subject ?? null);
  if (!text) throw invalid("Write the message or choose a template.", { field: "body" });
  const missing = new Set<string>(rendered && body.body == null ? rendered.missing : []);
  if (hasMissingMarker(text) && (!rendered || body.body != null)) missing.add("body");
  if (hasMissingMarker(subjectLine)) missing.add("subject");
  if (missing.size) {
    const fields = [...missing].sort();
    throw invalid(`The message still needs: ${fields.join(", ")}.`, { code: "missing_merge_fields", fields });
  }
  const docIds = body.document_ids ?? [];
  let whatsappTemplateName: string | null = null;
  if (body.channel === "whatsapp") {
    if (docIds.length > 1) throw invalid("A WhatsApp message carries one file. Send the others by email.", { code: "whatsapp_one_file", field: "document_ids" });
    if (subjectLine) throw invalid("WhatsApp messages have no subject.", { field: "subject" });
    const c = contacts[0];
    const open = c.last_whatsapp_ms !== null && c.last_whatsapp_ms >= -24 * 3_600_000;
    if (!open) {
      if (docIds.length) throw conflict(`${c.name} hasn't written to you on WhatsApp in the last 24 hours, so files can't be sent there now. Send them by email.`, { code: "whatsapp_window_closed" });
      if (!rendered?.whatsapp_template) throw conflict(`${c.name} hasn't written to you on WhatsApp in the last 24 hours. Use a message template that WhatsApp has approved.`, { code: "whatsapp_window_closed" });
      whatsappTemplateName = rendered.whatsapp_template.name;
    }
  }
  const docs = docIds.map((id) => {
    const d = state.documents.find((x) => x.id === id);
    if (!d) throw invalid("We couldn't find one of the attached documents.", { field: "document_ids", document_id: id });
    if (d.archived) throw conflict(`${d.name} is archived and can't be sent.`, { code: "attachment_archived", document_id: d.id });
    if (!d.is_current) throw conflict(`${d.name} has a newer version. Attach the latest one.`, { code: "attachment_superseded", document_id: d.id });
    return d;
  });
  if (docs.reduce((n, d) => n + d.size_bytes, 0) > MAX_ATTACHMENT_BYTES) throw invalid(`The attachments are larger than ${MAX_ATTACHMENT_BYTES / 2 ** 20} MB in total.`, { field: "document_ids" });
  if (body.channel === "whatsapp" && docs.length) {
    const d = docs[0];
    const limit = WHATSAPP_MEDIA[d.mime_type];
    if (limit === undefined) throw invalid(`WhatsApp takes PDF, Word, Excel and PowerPoint files and JPEG or PNG images. Send ${d.name} by email.`, { code: "whatsapp_file_type", field: "document_ids" });
    if (d.size_bytes > limit) throw invalid(`${d.name} is too large for WhatsApp (${Math.floor(limit / 10 ** 6)} MB at most).`, { code: "whatsapp_file_too_large", field: "document_ids" });
    if (text.length > WHATSAPP_CAPTION_MAX) throw invalid(`With a file, a WhatsApp message is at most ${WHATSAPP_CAPTION_MAX.toLocaleString("en")} characters.`, { code: "whatsapp_caption_too_long", field: "body" });
  }
  const newcomers = contacts.filter((c) => !c.written_before);
  if (newcomers.length && !body.confirm_first_contact) {
    throw conflict(`This is the first message to ${newcomers.map((c) => c.name).join(", ")}. Confirm that you want to write to them.`, {
      code: "first_contact_unconfirmed",
      contacts: newcomers.map((c) => ({ id: c.id, name: c.name })),
    });
  }
  for (const c of contacts) c.written_before = true;
  const created = new Date(now).toISOString();
  const staleIds = outOfDateDocumentIds(docs.map((d) => d.id), ownStaleSource());
  const scheduled = !!body.send_at && Date.parse(body.send_at) > now;
  const message: OutboundMessage = {
    id: newUid("out"),
    approval_id: newUid("apr"),
    outbox_item_id: newUid("obx"),
    subject_type: body.subject_type,
    subject_id: body.subject_id,
    channel: body.channel,
    party_id: party.id,
    party_name: party.name,
    contacts: contacts.map((c) => ({ id: c.id, name: c.name })),
    subject: body.channel === "email" ? subjectLine : null,
    body: text,
    attachments: docs.map((d) => ({ document_id: d.id, document_type_code: d.document_type_code, filename: d.filename, out_of_date: staleIds.includes(d.id) })),
    template_id: template?.id ?? null,
    whatsapp_template_name: whatsappTemplateName,
    thread_id: thread?.id ?? null,
    created_at: created,
    send_at: body.send_at ?? null,
    sent_at: null,
    sent_by: mockSession.meId,
    status: scheduled ? "scheduled" : "queued",
    status_label: STATUS_LABEL[scheduled ? "scheduled" : "queued"],
    undo_until: undoUntil(now, body.send_at),
    error: null,
  };
  state.sent = [message, ...state.sent];
  if (opts.idempotencyKey) state.idempotent.set(opts.idempotencyKey, message.id);
  emitMock("message.queued", body.subject_type, body.subject_id, { message_id: message.id, outbox_item_id: message.outbox_item_id });
  return structuredClone(message);
}

/* ------------------------------------------------------------------ adapter */

export const messagesMock: MessagesApi = {
  listTemplates: async (q = {}) => {
    if (q.include_archived) requirePermission("records:archived");
    const list = state.templates
      .filter((t) => q.include_archived || !t.archived_at)
      .filter((t) => !q.purpose || t.purpose === q.purpose)
      .filter((t) => !q.channel || t.channel === q.channel)
      .filter((t) => !q.subject_type || !t.subject_type || t.subject_type === q.subject_type)
      .sort((a, b) => a.name.localeCompare(b.name));
    return mockResponse(pageOf(list, q.cursor, q.limit));
  },
  getTemplate: async (id) => mockResponse(templateOf(id)),
  createTemplate: async (body) => {
    requirePermission("settings:manage");
    const channel = body.channel ?? "email";
    if (channel === "whatsapp" && body.subject_template) throw invalid("Only email templates have a subject.", { field: "subject_template" });
    if (!body.whatsapp_template_name !== !body.whatsapp_language) throw invalid("Give the WhatsApp template's language too.", { field: "whatsapp_language" });
    checkTemplateSources(body.subject_template, body.body_template, body.whatsapp_parameters ?? []);
    if (nameTaken(body.name)) throw conflict("Another message template already has this name.", { code: "name_taken" });
    const now = new Date().toISOString();
    const purpose = body.purpose ?? "general";
    const t: MessageTemplate = {
      id: newUid("mtp"),
      name: body.name,
      purpose,
      purpose_label: PURPOSE_LABEL[purpose],
      channel,
      locale: body.locale ?? "en",
      subject_type: body.subject_type ?? null,
      description: body.description ?? null,
      subject_template: body.subject_template ?? null,
      body_template: body.body_template,
      whatsapp_template_name: body.whatsapp_template_name ?? null,
      whatsapp_language: body.whatsapp_language ?? null,
      whatsapp_parameters: body.whatsapp_parameters ?? [],
      archived_at: null,
      created_at: now,
      updated_at: now,
      version: 1,
    };
    state.templates = [...state.templates, t];
    emitMock("message_template.created", null, null, { id: t.id });
    return mockResponse(t);
  },
  updateTemplate: async (id, body, ifMatch) => {
    requirePermission("settings:manage");
    const row = templateOf(id);
    if (row.archived_at) throw conflict("This record is archived. Restore it to change it.", { code: "subject_archived" });
    checkIfMatch(ifMatch, row.version);
    for (const f of ["name", "body_template"] as const) {
      if (f in body && body[f] == null) throw invalid(`The template can't be used: ${f} can't be empty`, { field: f });
    }
    const wanted: Partial<MessageTemplate> = {};
    for (const [k, v] of Object.entries(body) as [keyof typeof body, unknown][]) {
      (wanted as Record<string, unknown>)[k] = k === "whatsapp_parameters" && v == null ? [] : v;
    }
    const after = { ...row, ...wanted };
    if (row.channel === "whatsapp" && after.subject_template) throw invalid("Only email templates have a subject.", { field: "subject_template" });
    if (!after.whatsapp_template_name !== !after.whatsapp_language) throw invalid("Give the WhatsApp template's language too.", { field: "whatsapp_language" });
    checkTemplateSources(after.subject_template, after.body_template, after.whatsapp_parameters);
    if (wanted.name && nameTaken(wanted.name, row.id)) throw conflict("Another message template already has this name.", { code: "name_taken" });
    const changed = Object.keys(wanted).some((k) => JSON.stringify(row[k as keyof MessageTemplate]) !== JSON.stringify(after[k as keyof MessageTemplate]));
    if (!changed) return mockResponse(row);
    const next = { ...after, version: row.version + 1, updated_at: new Date().toISOString() };
    state.templates = state.templates.map((t) => (t.id === id ? next : t));
    emitMock("message_template.updated", null, null, { id });
    return mockResponse(next);
  },
  archiveTemplate: async (id, ifMatch) => {
    requirePermission("settings:manage");
    const row = templateOf(id);
    if (row.archived_at) throw conflict("This record is archived. Restore it to change it.", { code: "subject_archived" });
    checkIfMatch(ifMatch, row.version);
    const now = new Date().toISOString();
    state.templates = state.templates.map((t) => (t.id === id ? { ...t, archived_at: now, version: t.version + 1, updated_at: now } : t));
    emitMock("message_template.archived", null, null, { id });
    await mockResponse(null);
  },
  mergeFields: async () => mockResponse(Object.entries(MERGE_CATALOGUE).map(([group, fields]): MergeFieldGroup => ({ group, fields: [...fields] }))),
  renderTemplate: async (id, body) => {
    const t = templateOf(id);
    const s = subjectOf(body.subject_type, body.subject_id);
    let contact: SeedContact | undefined;
    if (body.contact_id) {
      contact = state.parties.flatMap((p) => p.contacts).find((c) => c.id === body.contact_id);
      if (!contact) throw invalid("That contact isn't one of the party's contacts.", { field: "contact_id" });
    }
    return mockResponse(render(t, s, contact));
  },

  send: async (body, opts) => mockResponse(mockSend(body, opts)),
  undo: async (outboxItemId) => {
    requirePermission("approvals:decide");
    const m = state.sent.find((x) => x.outbox_item_id === outboxItemId);
    if (!m) throw notFound("Nothing to undo.");
    const live = withStatus(m);
    if ((live.status !== "queued" && live.status !== "scheduled") || !m.undo_until || Date.parse(m.undo_until) <= Date.now()) {
      throw conflict("Too late to undo: it has already been sent or the undo window has closed.");
    }
    state.sent = state.sent.map((x) => (x.id === m.id ? { ...x, status: "cancelled", status_label: STATUS_LABEL.cancelled } : x));
    emitMock("approval.undone", m.subject_type, m.subject_id, { outbox_item_id: outboxItemId });
    return mockResponse({
      outbox_item: { id: outboxItemId, approval_id: m.approval_id, attempts: 0, kind: "send_message", last_error: null, next_attempt_at: m.undo_until, not_before: m.undo_until, provider_message_id: null, sent_at: null, status: "cancelled" },
      approval_id: m.approval_id,
      approval_status: "cancelled",
    });
  },
  communicationLog: async (q) => {
    if (q.subject_type === "task") throw badRequest("The communication log covers records, not tasks.");
    const sent = state.sent.filter((m) => m.subject_id === q.subject_id || (q.subject_type === "party" && m.party_id === q.subject_id)).map(sentToEntry);
    if (q.subject_type === "shipment") {
      const { shipmentMessages } = await import("@/lib/api/shipment-ops/state");
      sent.push(...shipmentMessages(q.subject_id).map(sentToEntry));
    }
    const received = state.received.filter((r) => r.about === q.subject_id || (q.subject_type === "party" && r.entry.party_id === q.subject_id)).map((r) => r.entry);
    const all = [...sent, ...received].sort(byNewest((e) => e.at));
    return mockResponse(pageOf(all, q.cursor, q.limit));
  },

  listInteractions: async (q) => {
    if (q.include_archived) requirePermission("records:archived");
    const who = q.created_by === "me" ? mockSession.meId : q.created_by;
    const day = (iso: string) => iso.slice(0, 10);
    const list = state.interactions
      .filter((i) => (!q.subject_type || i.subject_type === q.subject_type) && (!q.subject_id || i.subject_id === q.subject_id))
      .filter((i) => (!who || i.created_by === who) && (!q.kind?.length || q.kind.includes(i.kind)) && (!q.contact_id || i.contact_id === q.contact_id))
      .filter((i) => (!q.from || day(i.occurred_at) >= q.from) && (!q.to || day(i.occurred_at) <= q.to))
      .filter((i) => q.include_archived || !i.archived_at)
      .sort(byNewest((i) => i.occurred_at));
    return mockResponse(pageOf(list, q.cursor, q.limit));
  },
  getInteraction: async (id) => {
    const row = state.interactions.find((i) => i.id === id);
    if (!row) throw notFound("We couldn't find that call or meeting.");
    return mockResponse(row);
  },
  updateInteraction: async (id, body, ifMatch) => {
    requirePermission("trade:write");
    const row = state.interactions.find((i) => i.id === id);
    if (!row) throw notFound("We couldn't find that call or meeting.");
    if (row.created_by !== mockSession.meId) throw mockError(403, "Only the person who logged this can change it.", { code: "interaction_not_author" }, "Forbidden");
    if (row.archived_at) throw archivedError();
    if (Date.now() - Date.parse(row.created_at) > INTERACTION_EDIT_DAYS * 86_400_000) throw mockError(409, "This can only be edited for 7 days after it was logged.", { code: "interaction_edit_window_closed" }, "Conflict");
    checkIfMatch(ifMatch, row.version);
    if (body.summary !== undefined && !body.summary?.trim()) throw invalid("Write what was discussed.", { field: "summary" });
    if (body.occurred_at && Date.parse(body.occurred_at) > Date.now() + 86_400_000) throw badRequest("An interaction can't be logged more than a day ahead.");
    if (body.duration_minutes != null && (body.duration_minutes < 0 || body.duration_minutes > 1440)) throw invalid("Duration is 0 to 1,440 minutes.", { field: "duration_minutes" });
    const next: Interaction = { ...row, ...Object.fromEntries(Object.entries(body).filter(([, v]) => v !== undefined)), summary: body.summary?.trim() || row.summary, version: row.version + 1 };
    state.interactions = state.interactions.map((i) => (i.id === id ? next : i));
    if (row.task_id && body.next_step_at && body.next_step_at !== row.next_step_at) {
      // The backend moves the follow-up task's due date with the next step (while the task is open).
      try {
        const task = await callOp("get_task", { path: { task_id: row.task_id } });
        if (!["done", "cancelled"].includes(task.status)) await callOp("update_task", { path: { task_id: row.task_id }, body: { due_at: body.next_step_at }, ifMatch: etagFor(task.version) });
      } catch {
        /* a task that is gone or closed stays as it is */
      }
    }
    return mockResponse(next);
  },
  archiveInteraction: async (id, ifMatch) => {
    const row = state.interactions.find((i) => i.id === id);
    if (!row) throw notFound("We couldn't find that call or meeting.");
    if (row.created_by !== mockSession.meId && !mockSession.can("settings:manage")) throw mockError(403, "Only the person who logged this or a settings manager can archive it.", { code: "interaction_not_author" }, "Forbidden");
    if (row.archived_at) throw archivedError();
    checkIfMatch(ifMatch, row.version);
    const now = new Date().toISOString();
    state.interactions = state.interactions.map((i) => (i.id === id ? { ...i, archived_at: now, version: i.version + 1 } : i));
    emitMock("interaction.archived", row.subject_type, row.subject_id, { id });
    await mockResponse(null);
  },
  logInteraction: async (body) => {
    requirePermission("trade:write");
    if (!body.summary?.trim()) throw invalid("Write what was discussed.", { field: "summary" });
    if (Date.parse(body.occurred_at) > Date.now() + 86_400_000) throw badRequest("An interaction can't be logged more than a day ahead.");
    if (body.duration_minutes != null && (body.duration_minutes < 0 || body.duration_minutes > 1440)) throw invalid("Duration is 0 to 1,440 minutes.", { field: "duration_minutes" });
    if (body.contact_id && !state.parties.some((p) => p.contacts.some((c) => c.id === body.contact_id))) throw badRequest("We couldn't find that contact.");
    if (body.create_task && !body.next_step_at) throw mockError(422, "Pick a date for the next step to create a follow-up task.", { code: "next_step_at_required" }, "Unprocessable");
    let taskId: string | null = null;
    if (body.create_task && body.next_step_at) {
      const task = await callOp("create_task", { body: { subject_type: body.subject_type, subject_id: body.subject_id, title: body.next_step?.trim() || `Follow up: ${KIND_LABEL[body.kind]}`, assignee_user_id: mockSession.meId, due_at: body.next_step_at, priority: "normal" } });
      taskId = task.id;
    }
    const now = new Date().toISOString();
    const row: Interaction = {
      id: newUid("int"),
      subject_type: body.subject_type,
      subject_id: body.subject_id,
      kind: body.kind,
      kind_label: KIND_LABEL[body.kind],
      direction: body.direction ?? "outbound",
      occurred_at: body.occurred_at,
      summary: body.summary,
      outcome: body.outcome ?? null,
      next_step: body.next_step ?? null,
      next_step_at: body.next_step_at ?? null,
      duration_minutes: body.duration_minutes ?? null,
      contact_id: body.contact_id ?? null,
      created_at: now,
      created_by: mockSession.meId,
      created_by_name: memberById(mockSession.meId)?.name ?? null,
      archived_at: null,
      task_id: taskId,
      version: 1,
    };
    state.interactions = [row, ...state.interactions];
    emitMock("interaction.logged", row.subject_type, row.subject_id, { id: row.id });
    return mockResponse(row);
  },

  party: async (partyId) => {
    const p = state.parties.find((x) => x.id === partyId);
    if (!p) throw notFound("We couldn't find that party.");
    return mockResponse({ id: p.id, name: p.name, country: p.country, language: null });
  },
  recordParty: async (subject) => {
    if (subject.type === "party") return mockResponse(subject.id);
    return mockResponse(state.subjects.find((x) => x.id === subject.id && x.type === subject.type)?.party_id ?? null);
  },
  recipients: async (partyId) => {
    const p = state.parties.find((x) => x.id === partyId);
    if (!p) throw notFound("We couldn't find that party.");
    return mockResponse(
      p.contacts.map(
        (c): RecipientOption => ({
          id: c.id,
          name: c.name,
          role: c.role,
          email: c.email,
          whatsapp: c.whatsapp,
          firstContact: !c.written_before,
          lastWhatsAppAt: c.last_whatsapp_ms === null ? null : new Date(Date.now() + c.last_whatsapp_ms).toISOString(),
        }),
      ),
    );
  },
  attachments: async (subject: Subject) =>
    mockResponse(
      state.documents
        .filter((d) => d.subject_id === subject.id)
        .map((d): AttachmentOption => ({ id: d.id, name: d.name, filename: d.filename, mimeType: d.mime_type, sizeBytes: d.size_bytes, archived: d.archived, current: d.is_current })),
    ),
};
