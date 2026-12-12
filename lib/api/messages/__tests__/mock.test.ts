import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ApiError, etagFor } from "@/lib/api/core";
import { mockSession } from "@/lib/api/operations/mock-kit";
import { messagesApi, resetMessagesMock } from "..";
import { ATTACHMENT_KEYS } from "@/lib/api/documents/__tests__/attachment-keys";
import { setMockDocumentGenerated } from "../mock";
import { PARTY, SUBJECT, partiesSeed, templatesSeed } from "../seed";
import { uid } from "@/lib/api/operations/mock-kit";
import type { InteractionCreate, MessageCreate, MessageTemplateCreate } from "../types";

const parties = partiesSeed();
const contact = (pid: string, i = 0) => parties.find((p) => p.id === pid)!.contacts[i];
const newTemplate = (o: Partial<MessageTemplateCreate> & Pick<MessageTemplateCreate, "name" | "body_template">): MessageTemplateCreate => ({ channel: "email", locale: "en", purpose: "general", ...o });
const interaction = (o: Omit<InteractionCreate, "direction" | "create_task"> & Partial<Pick<InteractionCreate, "direction" | "create_task">>): InteractionCreate => ({ direction: "outbound", create_task: false, ...o });
const tpl = (name: string) => templatesSeed().find((t) => t.name === name)!;

async function rejects(p: Promise<unknown>): Promise<ApiError> {
  try {
    await p;
  } catch (e) {
    return e as ApiError;
  }
  throw new Error("expected a rejection");
}

const email = (over: Partial<MessageCreate> = {}): MessageCreate => ({
  subject_type: "shipment",
  subject_id: SUBJECT.exp0418,
  channel: "email",
  party_id: PARTY.rhein,
  contact_ids: [contact(PARTY.rhein).id],
  subject: "Booking update",
  body: "Dear Jonas, booking confirmed.",
  confirm_first_contact: false,
  ...over,
});

beforeEach(() => {
  resetMessagesMock();
  mockSession.reset();
});
afterEach(() => {
  vi.useRealTimers();
  mockSession.reset();
});

describe("sending from a record (mock adapter)", () => {
  it("queues the message with an undo window, logs it, and is idempotent per key", async () => {
    const m = await messagesApi.send(email(), { idempotencyKey: "k1" });
    expect(m).toMatchObject({ status: "queued", status_label: "Waiting to send", party_name: "Rhein Chemie Handel GmbH", subject: "Booking update" });
    expect(Date.parse(m.undo_until!) - Date.parse(m.created_at)).toBeGreaterThanOrEqual(29_000);
    expect((await messagesApi.send(email(), { idempotencyKey: "k1" })).id).toBe(m.id);
    const log = await messagesApi.communicationLog({ subject_type: "shipment", subject_id: SUBJECT.exp0418 });
    expect(log.items[0]).toMatchObject({ id: m.id, direction: "outbound", status: "queued" });
    expect(log.items.some((e) => e.direction === "inbound")).toBe(true);
  });

  it("takes it back inside the undo window, not after", async () => {
    const m = await messagesApi.send(email());
    const undone = await messagesApi.undo(m.outbox_item_id);
    expect(undone).toMatchObject({ approval_status: "cancelled", outbox_item: { status: "cancelled" } });
    expect((await rejects(messagesApi.undo(m.outbox_item_id))).kind).toBe("conflict");
    const later = await messagesApi.send(email());
    vi.useFakeTimers({ now: Date.now() + 60_000 });
    expect((await rejects(messagesApi.undo(later.outbox_item_id))).kind).toBe("conflict");
    const log = await messagesApi.communicationLog({ subject_type: "shipment", subject_id: SUBJECT.exp0418 });
    expect(log.items.find((e) => e.id === later.id)?.status).toBe("sent");
    expect((await rejects(messagesApi.undo("missing"))).kind).toBe("not_found");
  });

  it("asks to confirm a first contact, then sends", async () => {
    const ap = contact(PARTY.rhein, 1);
    const err = await rejects(messagesApi.send(email({ contact_ids: [ap.id] })));
    expect(err.code).toBe("first_contact_unconfirmed");
    expect(err.problem.details?.contacts).toEqual([{ id: ap.id, name: ap.name }]);
    expect((await messagesApi.send(email({ contact_ids: [ap.id], confirm_first_contact: true }))).status).toBe("queued");
    expect((await messagesApi.send(email({ contact_ids: [ap.id] }))).status).toBe("queued");
  });

  it("takes recipients from master data only", async () => {
    expect((await rejects(messagesApi.send(email({ contact_ids: [contact(PARTY.savannah).id] })))).code).toBe("recipient_not_found");
    expect((await rejects(messagesApi.send(email({ party_id: PARTY.dormant, contact_ids: [contact(PARTY.dormant).id] })))).code).toBe("recipient_not_found");
    expect((await rejects(messagesApi.send(email({ channel: "whatsapp", subject: undefined, contact_ids: [contact(PARTY.rhein).id] })))).code).toBe("recipient_no_address");
  });

  it("fills a template from the record and refuses missing merge fields", async () => {
    const advice = tpl("Shipment advice");
    const m = await messagesApi.send(email({ subject: undefined, body: undefined, template_id: advice.id }));
    expect(m.subject).toBe("Shipment advice · EXP-0418");
    expect(m.body).toContain("Hamburg Express 047W");
    const err = await rejects(messagesApi.send(email({ subject_id: SUBJECT.exp0421, party_id: PARTY.savannah, contact_ids: [contact(PARTY.savannah).id], subject: undefined, body: undefined, template_id: advice.id })));
    expect(err.code).toBe("missing_merge_fields");
    expect(err.problem.details?.fields).toEqual(expect.arrayContaining(["shipment.vessel", "shipment.etd"]));
    expect((await rejects(messagesApi.send(email({ template_id: tpl("Payment reminder").id })))).code).toBe("wrong_subject");
    expect((await rejects(messagesApi.send(email({ template_id: tpl("Old reminder").id })))).kind).toBe("archived");
    expect((await rejects(messagesApi.send(email({ template_id: tpl("Quick update (WhatsApp)").id })))).kind).toBe("validation");
  });

  it("follows WhatsApp's window: free text inside, approved template outside, no files outside", async () => {
    const omar = contact(PARTY.alSafa);
    const wa = (over: Partial<MessageCreate>): MessageCreate => ({ subject_type: "shipment", subject_id: SUBJECT.exp0402, channel: "whatsapp", party_id: PARTY.alSafa, contact_ids: [omar.id], body: "Hi Omar", confirm_first_contact: false, ...over });
    expect((await messagesApi.send(wa({}))).channel).toBe("whatsapp");
    expect((await rejects(messagesApi.send(wa({ subject: "x" })))).kind).toBe("validation");
    expect((await rejects(messagesApi.send(wa({ document_ids: [uid("doc", 6)] })))).code).toBe("whatsapp_file_too_large");

    const marcus = contact(PARTY.savannah);
    const inv = (over: Partial<MessageCreate>): MessageCreate => ({ subject_type: "invoice", subject_id: SUBJECT.inv0362, channel: "whatsapp", party_id: PARTY.savannah, contact_ids: [marcus.id], confirm_first_contact: false, ...over });
    expect((await rejects(messagesApi.send(inv({ body: "Please pay" })))).code).toBe("whatsapp_window_closed");
    const viaTemplate = await messagesApi.send(inv({ template_id: tpl("Payment reminder (WhatsApp)").id }));
    expect(viaTemplate.whatsapp_template_name).toBe("payment_reminder_v2");
    expect((await rejects(messagesApi.send(inv({ template_id: tpl("Payment reminder (WhatsApp)").id, document_ids: [uid("doc", 11)] })))).code).toBe("whatsapp_window_closed");
  });

  it("checks attachments and the schedule", async () => {
    expect((await rejects(messagesApi.send(email({ document_ids: [uid("doc", 3)] })))).code).toBe("attachment_superseded");
    expect((await rejects(messagesApi.send(email({ subject_id: SUBJECT.exp0397, party_id: PARTY.porto, contact_ids: [contact(PARTY.porto).id], document_ids: [uid("doc", 9)] })))).code).toBe("attachment_archived");
    expect((await rejects(messagesApi.send(email({ document_ids: ["missing"] })))).kind).toBe("validation");
    expect((await rejects(messagesApi.send(email({ send_at: new Date(Date.now() - 1000).toISOString() })))).kind).toBe("validation");
    expect((await rejects(messagesApi.send(email({ send_at: new Date(Date.now() + 40 * 86_400_000).toISOString() })))).kind).toBe("validation");
    const later = await messagesApi.send(email({ send_at: new Date(Date.now() + 3_600_000).toISOString(), document_ids: [uid("doc", 1)] }));
    expect(later).toMatchObject({ status: "scheduled", attachments: [{ filename: "CI-26-0418.pdf" }] });
  });

  it("needs approvals:decide to send", async () => {
    mockSession.configure({ permissions: ["trade:read", "trade:write"] });
    expect((await rejects(messagesApi.send(email()))).kind).toBe("forbidden");
  });
});

describe("message templates (mock adapter)", () => {
  it("lists live templates by purpose and channel; archived ones need records:archived", async () => {
    const all = await messagesApi.listTemplates();
    expect(all.items.every((t) => !t.archived_at)).toBe(true);
    const reminders = await messagesApi.listTemplates({ purpose: "payment_reminder", channel: "email" });
    expect(reminders.items.map((t) => t.name)).toEqual(["Lembrete de pagamento", "Payment reminder"]);
    expect((await messagesApi.listTemplates({ include_archived: true })).items.some((t) => t.archived_at)).toBe(true);
    mockSession.configure({ permissions: ["trade:read"] });
    expect((await rejects(messagesApi.listTemplates({ include_archived: true }))).kind).toBe("forbidden");
  });

  it("creates, edits with If-Match and archives, with the backend's checks", async () => {
    const t = await messagesApi.createTemplate(newTemplate({ name: "Arrival notice", purpose: "shipment_advice", body_template: "{{ shipment.ref }} arrives {{ shipment.eta }}", subject_template: "Arrival · {{ shipment.ref }}" }));
    expect(t).toMatchObject({ channel: "email", locale: "en", purpose_label: "Shipment advice", version: 1 });
    expect((await rejects(messagesApi.createTemplate(newTemplate({ name: "arrival NOTICE", body_template: "x" })))).code).toBe("name_taken");
    expect((await rejects(messagesApi.createTemplate(newTemplate({ name: "Bad", body_template: "{{ shipment.colour }}" })))).code).toBe("unknown_fields");
    expect((await rejects(messagesApi.createTemplate(newTemplate({ name: "Bad2", body_template: "{% if party.name %}x" })))).code).toBe("syntax");
    expect((await rejects(messagesApi.createTemplate(newTemplate({ name: "Bad3", channel: "whatsapp", body_template: "x", subject_template: "s" })))).kind).toBe("validation");
    expect((await rejects(messagesApi.createTemplate(newTemplate({ name: "Bad4", body_template: "x", whatsapp_template_name: "only_name" })))).kind).toBe("validation");

    const edited = await messagesApi.updateTemplate(t.id, { description: "For buyers" }, etagFor(1));
    expect(edited.version).toBe(2);
    expect((await messagesApi.updateTemplate(t.id, { description: "For buyers" }, etagFor(2))).version).toBe(2);
    expect((await rejects(messagesApi.updateTemplate(t.id, { name: "Y" }, etagFor(1)))).kind).toBe("precondition_failed");
    expect((await rejects(messagesApi.updateTemplate(t.id, { name: null }, etagFor(2)))).kind).toBe("validation");
    await messagesApi.archiveTemplate(t.id, etagFor(2));
    expect((await rejects(messagesApi.updateTemplate(t.id, { name: "Z" }, etagFor(3)))).kind).toBe("archived");

    mockSession.configure({ permissions: ["trade:read", "trade:write"] });
    expect((await rejects(messagesApi.createTemplate(newTemplate({ name: "No rights", body_template: "x" })))).kind).toBe("forbidden");
  });

  it("renders a template for a record and contact, listing what's missing", async () => {
    const r = await messagesApi.renderTemplate(tpl("SI to forwarder").id, { subject_type: "shipment", subject_id: SUBJECT.exp0421 });
    expect(r.subject).toBe("SI · EXP-0421 · booking [missing: shipment.booking_number]");
    expect(r.missing).toEqual(["shipment.booking_number", "shipment.containers"]);
    expect(r.body).not.toContain("Vessel:");
    const wa = await messagesApi.renderTemplate(tpl("Payment reminder (WhatsApp)").id, { subject_type: "invoice", subject_id: SUBJECT.inv0362, contact_id: contact(PARTY.savannah).id });
    expect(wa.whatsapp_template).toEqual({ name: "payment_reminder_v2", language: "en", parameters: ["Marcus Hill", "INV-26-0362", "21,400.00"] });
    expect((await messagesApi.mergeFields()).find((g) => g.group === "shipment")?.fields).toContain("vessel");
  });
});

describe("interactions and composer pickers (mock adapter)", () => {
  it("logs a call and lists it newest first; refuses more than a day ahead", async () => {
    const i = await messagesApi.logInteraction(interaction({ subject_type: "party", subject_id: PARTY.nairobi, kind: "call", summary: "Agreed lab report format", occurred_at: new Date().toISOString(), next_step: "Send sample", next_step_at: new Date(Date.now() + 86_400_000).toISOString() }));
    expect(i.kind_label).toBe("Call");
    const list = await messagesApi.listInteractions({ subject_type: "party", subject_id: PARTY.nairobi });
    expect(list.items[0].id).toBe(i.id);
    expect((await rejects(messagesApi.logInteraction(interaction({ subject_type: "party", subject_id: PARTY.nairobi, kind: "note", summary: "x", occurred_at: new Date(Date.now() + 3 * 86_400_000).toISOString() })))).status).toBe(400);
    expect((await rejects(messagesApi.logInteraction(interaction({ subject_type: "party", subject_id: PARTY.nairobi, kind: "note", summary: " ", occurred_at: new Date().toISOString() })))).kind).toBe("validation");
  });

  it("offers the party's contacts with first-contact and WhatsApp-window facts, and the record's documents", async () => {
    const r = await messagesApi.recipients(PARTY.nairobi);
    expect(r[0]).toMatchObject({ name: "Wanjiku Mwangi", firstContact: true });
    expect(Date.parse(r[0].lastWhatsAppAt!)).toBeLessThan(Date.now());
    const docs = await messagesApi.attachments({ type: "shipment", id: SUBJECT.exp0418 });
    expect(docs.map((d) => d.filename)).toContain("CI-26-0418.pdf");
    expect(docs.find((d) => d.filename === "DGD-0418-v1.pdf")?.current).toBe(false);
  });
});

describe("send-time out-of-date attachments (#551)", () => {
  const doc = (n: number) => uid("doc", n);

  it("flags an issued, current, stale generated attachment and nothing else; the shape is AttachmentRef", async () => {
    setMockDocumentGenerated(doc(1), { status: "issued", out_of_date: true });
    setMockDocumentGenerated(doc(2), { status: "issued", out_of_date: false });
    const m = await messagesApi.send(email({ document_ids: [doc(1), doc(2), doc(4)] }));
    expect(m.attachments.map((a) => [a.document_id, a.out_of_date])).toEqual([
      [doc(1), true],
      [doc(2), false],
      [doc(4), false],
    ]);
    for (const a of m.attachments) expect(Object.keys(a).sort()).toEqual(ATTACHMENT_KEYS);
  });

  it("a draft generated document is not out of date; a merged set file is flagged with its stale items", async () => {
    setMockDocumentGenerated(doc(1), { status: "proposed", out_of_date: true });
    expect((await messagesApi.send(email({ document_ids: [doc(1)] }))).attachments[0].out_of_date).toBe(false);
    setMockDocumentGenerated(doc(2), { status: "issued", out_of_date: true });
    setMockDocumentGenerated(doc(4), undefined, [doc(2)]);
    expect((await messagesApi.send(email({ document_ids: [doc(4)] }))).attachments[0].out_of_date).toBe(true);
  });
});
