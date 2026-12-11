/** Messages over the real API: typed client, real paths from openapi.json. */
import { api, callOp, type Schema } from "@/lib/api/core";
import type { MessagesApi } from "./api";
import type { AttachmentOption, RecipientOption } from "./types";

type DocumentRead = Schema<"DocumentRead">;
type ContactRead = Schema<"ContactRead">;

export function recipientFromContact(c: ContactRead): RecipientOption {
  // First contact and the WhatsApp window aren't on the contact: the API answers 409 `first_contact_unconfirmed`
  // or `whatsapp_window_closed` on send, and the composer asks then.
  return { id: c.id, name: c.name, role: c.title, email: c.email, whatsapp: c.whatsapp, firstContact: false, lastWhatsAppAt: null };
}

export function attachmentFromDocument(d: DocumentRead): AttachmentOption {
  return {
    id: d.id,
    name: d.doc_number ? `${d.document_type_code} ${d.doc_number}` : d.original_filename,
    filename: d.original_filename,
    mimeType: d.mime_type,
    sizeBytes: d.size_bytes,
    archived: !!d.archived_at,
    current: d.is_current,
  };
}

/** Which `GET /documents` filter a record kind maps to (documents hang off shipments and orders). */
const DOCUMENT_FILTER: Partial<Record<string, "shipment_id" | "sales_order_id" | "purchase_order_id">> = {
  shipment: "shipment_id",
  sales_order: "sales_order_id",
  purchase_order: "purchase_order_id",
};

export const messagesHttp: MessagesApi = {
  listTemplates: (q, signal) => api.get("/message-templates", { query: q, signal }),
  getTemplate: (id, signal) => api.get("/message-templates/{message_template_id}", { path: { message_template_id: id }, signal }),
  createTemplate: (body, opts) => api.post("/message-templates", { body, idempotencyKey: opts?.idempotencyKey, signal: opts?.signal }),
  updateTemplate: (id, body, ifMatch) => api.patch("/message-templates/{message_template_id}", { path: { message_template_id: id }, body, ifMatch }),
  archiveTemplate: async (id, ifMatch) => {
    await api.delete("/message-templates/{message_template_id}", { path: { message_template_id: id }, ifMatch });
  },
  mergeFields: (signal) => api.get("/message-templates/merge-fields", { signal }),
  renderTemplate: (id, body) => api.post("/message-templates/{message_template_id}/render", { path: { message_template_id: id }, body, idempotencyKey: false }),

  send: (body, opts) => api.post("/messages", { body, idempotencyKey: opts?.idempotencyKey, signal: opts?.signal }),
  undo: (outboxItemId) => api.post("/outbox/{outbox_item_id}/undo", { path: { outbox_item_id: outboxItemId } }),
  communicationLog: (q, signal) => api.get("/messages", { query: q, signal }),

  listInteractions: (q, signal) => api.get("/interactions", { query: q, signal }),
  logInteraction: (body, opts) => api.post("/interactions", { body, idempotencyKey: opts?.idempotencyKey, signal: opts?.signal }),
  getInteraction: (id, signal) => api.get("/interactions/{interaction_id}", { path: { interaction_id: id }, signal }),
  updateInteraction: (id, body, ifMatch) => api.patch("/interactions/{interaction_id}", { path: { interaction_id: id }, body, ifMatch }),
  archiveInteraction: async (id, ifMatch) => {
    await api.delete("/interactions/{interaction_id}", { path: { interaction_id: id }, ifMatch });
  },

  party: async (partyId, signal) => {
    const p = await api.get("/parties/{party_id}", { path: { party_id: partyId }, signal });
    return { id: p.id, name: p.display_name ?? p.legal_name, country: p.country ?? null, language: p.language ?? null };
  },
  recordParty: async (subject, signal) => {
    switch (subject.type) {
      case "party":
        return subject.id;
      case "shipment":
        return (await callOp("get_shipment", { path: { shipment_id: subject.id }, signal })).customer_id ?? null;
      case "sales_order":
        return (await callOp("get_sales_order", { path: { sales_order_id: subject.id }, signal })).customer_id ?? null;
      case "quotation":
        return (await callOp("get_quotation", { path: { quotation_id: subject.id }, signal })).customer_id ?? null;
      case "invoice":
        return (await callOp("get_invoice", { path: { invoice_id: subject.id }, signal })).customer_id ?? null;
      case "purchase_order":
        return (await callOp("get_purchase_order", { path: { purchase_order_id: subject.id }, signal })).supplier_id ?? null;
      default:
        return null;
    }
  },
  recipients: async (partyId, signal) => (await api.get("/parties/{party_id}/contacts", { path: { party_id: partyId }, signal })).filter((c) => !c.archived_at).map(recipientFromContact),
  attachments: async (subject, signal) => {
    const key = DOCUMENT_FILTER[subject.type];
    if (!key) return [];
    const page = await api.get("/documents", { query: { [key]: subject.id, limit: 200 }, signal });
    return page.items.filter((d) => !d.archived_at && d.is_current).map(attachmentFromDocument);
  },
};
