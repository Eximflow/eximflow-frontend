/**
 * Mock adapter for shipping instructions: the pre-filled draft (always following the shipment's cargo,
 * containers and booking), saving corrections with the SI's own version (412 when stale), drafting the SI
 * document, and sending it with the backend's checks: a forwarder (409 no_forwarder), a contact on the channel
 * (409 no_forwarder_contact), a drafted document (409 si_not_drafted), this shipment's current SI (422
 * si_document_wrong), first contact confirmed (409 first_contact_unconfirmed). The send is the person's
 * approval; the outbox keeps a 30-second undo window.
 */
import { defineMockOp, hasMockOp } from "@/lib/api/core/ops";
import { etagFor, versionOf } from "@/lib/api/core/etag";
import { mockError } from "@/lib/api/core/mock";
import { mockDelay as delay } from "@/lib/api/shipment-ops/adapter";
import { actorId, conflict, invalid, requirePermission, unprocessable } from "@/lib/api/shipment-ops/errors";
import { shipmentContext, type OpsShipment } from "@/lib/api/shipment-ops/context";
import { newId } from "@/lib/api/shipment-ops/ids";
import { PARTIES } from "@/lib/api/shipment-ops/fixtures";
import { outOfDateDocumentIds } from "@/lib/api/documents/mock-out-of-date";
import { containersRead, currentDocument, draftDocument, generatedDocumentRead, opsOf, staleSourceOf, type OpsData } from "@/lib/api/shipment-ops/state";
import { emitMockStreamEvent } from "@/lib/api/stream/mock";
import type { Schema } from "@/lib/api/core/typed";
import { currentBooking } from "@/lib/api/bookings/logic";
import { applySiWrite, buildSiPrefill, defaultSubject, editedFields, refreshSi } from "./logic";
import type { ShippingInstructionsApi } from "./api";
import type { OutboundMessage, ShippingInstructions, ShippingInstructionsWrite } from "./types";

const UNDO_WINDOW_MS = 30_000;

/** outbox item → shipment, so the undo op (which only names the outbox item) finds the message. */
const outboxShipment = new Map<string, string>();

/**
 * Undo a queued SI send inside its window (the messages domain's `undo` op, POST /outbox/{id}/undo): the message
 * is withdrawn and the SI goes back to drafted.
 */
export async function undoSiSend(outboxItemId: string): Promise<Schema<"UndoResult">> {
  await delay();
  const shipmentId = outboxShipment.get(outboxItemId);
  if (!shipmentId) throw mockError(404, "This message is no longer in the outbox.", undefined, "Not found");
  const d = opsOf(shipmentId);
  const msg = d.messages.find((m) => m.outbox_item_id === outboxItemId);
  if (!msg) throw mockError(404, "This message is no longer in the outbox.", undefined, "Not found");
  if (msg.undo_until && new Date(msg.undo_until).getTime() < Date.now()) throw conflict("undo_window_passed", "It has already been sent; the undo window has passed.");
  d.messages = d.messages.filter((m) => m !== msg);
  if (d.si && d.si.sent_message_id === msg.id) d.si = { ...d.si, status: "drafted", sent_message_id: null, sent_at: null };
  outboxShipment.delete(outboxItemId);
  emitMockStreamEvent({ type: "message.undone", subject_type: "shipment", subject_id: shipmentId, payload: { message_id: msg.id } });
  return {
    approval_id: msg.approval_id,
    approval_status: "cancelled",
    outbox_item: { id: outboxItemId, approval_id: msg.approval_id, attempts: 0, kind: "message", last_error: null, next_attempt_at: new Date().toISOString(), not_before: msg.send_at, provider_message_id: null, sent_at: null, status: "cancelled" },
  };
}

/** Contacts EximFlow has written to before (first contact needs confirming). Seeded with the usual forwarders. */
const contacted = new Set<string>();
function seedContacted() {
  contacted.clear();
  for (const p of [PARTIES.bluewave, PARTIES.coastline, PARTIES.bayofbengal]) contacted.add(p.contacts[0].id);
}
seedContacted();

export function resetSiMock(): void {
  seedContacted();
}

function prefillOf(s: OpsShipment, d: OpsData) {
  return buildSiPrefill({ shipment: s, booking: currentBooking(d.bookings), containers: containersRead(d) });
}

/** The SI as GET answers it now (created from the pre-fill the first time). */
export function siRead(shipmentId: string): ShippingInstructions {
  const s = shipmentContext(shipmentId);
  const d = opsOf(s.id);
  const prefill = prefillOf(s, d);
  if (!d.si) {
    const doc = currentDocument(d, "SI");
    const sent = d.messages.find((m) => m.attachments.some((a) => a.document_type_code === "SI"));
    d.si = {
      ...prefill,
      version: 1,
      status: sent ? "sent" : doc ? "drafted" : "draft",
      edited_fields: [],
      master_values: {},
      document_id: doc?.document_id ?? null,
      generated_document_id: doc?.generated_document_id ?? null,
      doc_number: doc?.doc_number ?? null,
      drafted_version: doc ? 1 : null,
      sent_message_id: sent?.id ?? null,
      sent_at: sent?.sent_at ?? null,
      updated_at: doc?.created_at ?? new Date().toISOString(),
    };
  }
  d.si = refreshSi(d.si, prefill);
  const master = Object.fromEntries(d.si.edited_fields.map((k) => [k, ((prefill as unknown as Record<string, string | number | null>)[k] ?? null)]));
  return structuredClone({ ...d.si, master_values: master });
}

/** The backend's content rules (si_draft_service): a bad field answers 422 `si_field_invalid {field}`. */
function checkWrite(w: ShippingInstructionsWrite) {
  const bad = (field: string, msg: string) => unprocessable("si_field_invalid", msg, { field });
  if (w.transport_document_type && !["BL", "AWB", "CMR", "CIM"].includes(w.transport_document_type)) throw bad("transport_document_type", "Input should be 'BL', 'AWB', 'CMR' or 'CIM'");
  if (w.bl_form && !["order", "straight", "sea_waybill"].includes(w.bl_form)) throw bad("bl_form", "Input should be 'order', 'straight' or 'sea_waybill'");
  for (const k of ["originals_count", "copies_count"] as const) {
    const n = w[k];
    if (n !== null && n !== undefined && (!Number.isInteger(n) || n < 0 || n > 9)) throw bad(k, "Use a whole number from 0 to 9.");
  }
  for (const k of ["shipper", "consignee"] as const) if (k in w && !w[k]?.trim()) throw invalid([{ field: k, msg: "String should have at least 1 character" }]);
  for (const [k, max] of [["shipper", 1000], ["consignee", 1000], ["notify", 1000], ["also_notify", 1000], ["shipping_marks", 1000], ["lc_clauses", 4000], ["special_instructions", 2000], ["freight_payable_at", 200], ["place_of_receipt", 200], ["place_of_delivery", 200]] as const) {
    const v = w[k];
    if (typeof v === "string" && v.length > max) throw bad(k, `Keep this to ${max} characters or fewer.`);
  }
}

function message(d: OpsData, s: OpsShipment, si: ShippingInstructions, forwarder: NonNullable<OpsShipment["forwarder"]>, contacts: { id: string; name: string }[], body: { channel?: "email" | "whatsapp"; subject?: string | null; body?: string | null; send_at?: string | null; template_id?: string | null }): OutboundMessage {
  const now = Date.now();
  const sendAt = body.send_at && new Date(body.send_at).getTime() > now ? body.send_at : null;
  const channel = body.channel ?? "email";
  return {
    id: newId("message"),
    approval_id: newId("approval"),
    outbox_item_id: newId("outbox"),
    channel,
    party_id: forwarder.id,
    party_name: forwarder.name,
    contacts,
    subject: body.template_id ? null : (body.subject ?? (channel === "email" ? defaultSubject(s.ref, si.booking_number) : null)),
    body: body.body ?? `Dear ${forwarder.name},\n\nPlease find attached the shipping instructions for ${s.ref}${si.booking_number ? ` (booking ${si.booking_number})` : ""}. Kindly confirm receipt and share the draft bill of lading.\n\nRegards`,
    attachments: [{ document_id: si.document_id!, document_type_code: "SI", filename: `${(si.doc_number ?? "SI").replace(/\//g, "-")}.pdf`, out_of_date: outOfDateDocumentIds([si.document_id!], staleSourceOf(d)).includes(si.document_id!) }],
    template_id: body.template_id ?? null,
    whatsapp_template_name: null,
    send_at: sendAt,
    sent_at: null,
    sent_by: actorId(),
    status: sendAt ? "scheduled" : "queued",
    status_label: sendAt ? "Scheduled" : "Sending after the undo window",
    error: null,
    subject_type: "shipment",
    subject_id: s.id,
    thread_id: null,
    created_at: new Date(now).toISOString(),
    undo_until: new Date((sendAt ? new Date(sendAt).getTime() : now) + UNDO_WINDOW_MS).toISOString(),
  };
}

export const mockShippingInstructionsApi: ShippingInstructionsApi = {
  async get(shipmentId) {
    await delay();
    requirePermission("trade:read");
    return siRead(shipmentId);
  },

  async save(shipmentId, body, opts) {
    await delay();
    requirePermission("trade:write");
    const current = siRead(shipmentId);
    if (opts?.ifMatch && versionOf(opts.ifMatch) !== current.version) {
      throw mockError(412, "Someone changed these shipping instructions after you loaded them.", { current_version: current.version }, "The record changed since you loaded it");
    }
    checkWrite(body);
    const s = shipmentContext(shipmentId);
    const d = opsOf(s.id);
    const next = applySiWrite(current, body);
    const changed = editedFields(next, current);
    if (!changed.length) return { data: current, etag: etagFor(current.version) };
    d.si = {
      ...next,
      version: current.version + 1,
      status: "draft",
      edited_fields: editedFields(next, prefillOf(s, d)),
      updated_at: new Date().toISOString(),
    };
    emitMockStreamEvent({ type: "shipment.shipping_instructions_saved", subject_type: "shipment", subject_id: s.id, payload: { fields: changed } });
    return { data: siRead(s.id), etag: etagFor(d.si.version) };
  },

  async draft(shipmentId) {
    await delay();
    requirePermission("documents:write");
    const si = siRead(shipmentId);
    const s = shipmentContext(shipmentId);
    const d = opsOf(s.id);
    const rec = draftDocument(s.id, "SI");
    d.si = { ...si, status: si.status === "sent" && si.drafted_version === si.version ? "sent" : "drafted", document_id: rec.document_id, generated_document_id: rec.generated_document_id, doc_number: rec.doc_number, drafted_version: si.version };
    emitMockStreamEvent({ type: "document.generated", subject_type: "shipment", subject_id: s.id, payload: { document_id: rec.document_id, document_type_code: "SI", approval_id: rec.approval_id } });
    return generatedDocumentRead(s.id, rec);
  },

  async send(shipmentId, body) {
    await delay();
    requirePermission("trade:write", "approvals:decide");
    const s = shipmentContext(shipmentId);
    const d = opsOf(s.id);
    const booking = currentBooking(d.bookings);
    const forwarderId = s.forwarder?.id ?? booking?.forwarder_id ?? null;
    const forwarder = s.forwarder ?? (forwarderId ? Object.values(PARTIES).find((p) => p.id === forwarderId) : null) ?? null;
    if (!forwarder) throw conflict("no_forwarder", "Choose the shipment's forwarder first (or the booking's).");
    const channel = body.channel ?? "email";
    if (body.contact_ids && (body.contact_ids.length < 1 || body.contact_ids.length > 10)) throw invalid([{ field: "contact_ids", msg: "List should have 1 to 10 items" }]);
    let contacts = body.contact_ids ? forwarder.contacts.filter((c) => body.contact_ids!.includes(c.id)) : [];
    if (body.contact_ids && contacts.length !== body.contact_ids.length) throw unprocessable("contact_not_of_party", "Choose contacts of the forwarder.");
    if (!body.contact_ids) {
      const first = forwarder.contacts.find((c) => (channel === "email" ? c.email : c.whatsapp));
      if (!first) throw conflict("no_forwarder_contact", `The forwarder has no contact with ${channel === "email" ? "an email address" : "WhatsApp"}. Add one to the party first.`);
      contacts = [first];
    }
    const si = siRead(s.id);
    if (!si.document_id) throw conflict("si_not_drafted", "Draft the shipping instructions first (documents: SI).");
    if (body.document_id && body.document_id !== si.document_id) throw unprocessable("si_document_wrong", "Attach this shipment's current shipping instructions.");
    const fresh = contacts.filter((c) => !contacted.has(c.id));
    if (fresh.length && !body.confirm_first_contact) {
      throw conflict("first_contact_unconfirmed", `This is the first message to ${fresh.map((c) => c.name).join(", ")}. Confirm the address before sending.`, { contacts: fresh.map((c) => ({ id: c.id, name: c.name })) });
    }
    const msg = message(d, s, si, forwarder, contacts.map((c) => ({ id: c.id, name: c.name })), body);
    contacts.forEach((c) => contacted.add(c.id));
    d.messages.push(msg);
    outboxShipment.set(msg.outbox_item_id, s.id);
    d.si = { ...si, status: "sent", sent_message_id: msg.id, sent_at: msg.send_at ?? msg.created_at };
    emitMockStreamEvent({ type: "message.queued", subject_type: "shipment", subject_id: s.id, payload: { message_id: msg.id, approval_id: msg.approval_id, document_type_code: "SI" } });
    return structuredClone(msg);
  },
};

let registered = false;

export function registerShippingInstructionsMocks(): void {
  if (registered) return;
  registered = true;
  defineMockOp("get_shipping_instructions", ({ path }) => mockShippingInstructionsApi.get(path!.shipment_id));
  defineMockOp("put_shipping_instructions", async ({ path, body, ifMatch }) => (await mockShippingInstructionsApi.save(path!.shipment_id, body!, { ifMatch })).data);
  defineMockOp("send_shipping_instructions", ({ path, body }) => mockShippingInstructionsApi.send(path!.shipment_id, body!));
  // Undo belongs to the messages domain (outbox); serve it here only when nothing else does.
  if (!hasMockOp("undo")) defineMockOp("undo", ({ path }) => undoSiSend(path!.outbox_item_id) as never);
  // Compose belongs to the documents domain; serve SI/DGD drafts here only when nothing else does.
  if (!hasMockOp("generate_document")) {
    defineMockOp("generate_document", async ({ body }) => {
      if (body?.type === "SI" && body.shipment_id) return mockShippingInstructionsApi.draft(body.shipment_id);
      if (body?.type === "DGD" && body.shipment_id) {
        const { mockDgApi } = await import("@/lib/api/dg/mock");
        return (await mockDgApi.finalize(body.shipment_id)).generated;
      }
      throw mockError(501, "This part of EximFlow isn't available in the demo workspace yet.", { code: "mock_missing", operation: "generate_document" }, "Not available in demo");
    });
  }
}
