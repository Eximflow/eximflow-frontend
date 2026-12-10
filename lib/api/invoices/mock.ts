/**
 * Invoices mock adapter: the interface over the shared money mock database, plus the typed-operation handlers
 * (`defineMockOp`) so any screen calling `useOp("list_invoices")` gets the same data in mock mode. A drafted
 * reminder is resolved when Approvals approves or rejects it (mock stream `approval.approved|rejected`).
 */
import { defineMockOp } from "@/lib/api/core/ops";
import { subscribeMockStream } from "@/lib/api/stream/mock";
import { mocked, switchable } from "@/lib/api/payments/adapter";
import * as m from "@/lib/api/payments/mock";
import type { InvoicesApi } from "./api";
import { invoicesHttp } from "./http";
import { mockFinalizeCheck, mockPutEInvoice, mockSetTaxCode, mockTaxTreatments, overlayTax } from "./tax";
import type { InvoiceCreate, InvoiceFinalize, InvoiceUpdate } from "./api";

// Tax treatment + e-invoice reference (BM-132): the stored choice rides on top of the shared money mock.
const taxGet = (id: string) => overlayTax(m.getInvoice(id));
const taxCreate = (body: InvoiceCreate) => {
  const inv = m.createInvoice(body);
  mockSetTaxCode(inv.id, body.tax_treatment_code);
  return overlayTax(inv);
};
const taxUpdate = (id: string, body: InvoiceUpdate, version?: string | number | null) => {
  const { tax_treatment_code, ...rest } = body;
  const out = m.updateInvoice(id, rest, version);
  mockSetTaxCode(id, tax_treatment_code);
  return overlayTax(out);
};
const taxFinalize = (id: string, body: InvoiceFinalize | null, version?: string | number | null) => {
  mockFinalizeCheck(m.getInvoice(id));
  return overlayTax(m.finalizeInvoice(id, body, version));
};

export const invoicesMock: InvoicesApi = {
  list: (q) => mocked(() => m.listInvoices(q)),
  board: (q) => mocked(() => m.boardInvoices(q)),
  get: (id) => mocked(() => taxGet(id)),
  create: (body) => mocked(() => taxCreate(body)),
  update: (id, body, version) => mocked(() => taxUpdate(id, body, version)),
  finalize: (id, body, version) => mocked(() => taxFinalize(id, body, version)),
  cancel: (id, reason, version) => mocked(() => m.transitionInvoice(id, { to: "cancelled", reason }, version)),
  notes: (id, q) => mocked(() => m.listNotes(id, q)),
  createNote: (id, body) => mocked(() => m.createNote(id, body)),
  updateNote: (id, noteId, body, version) => mocked(() => m.updateNote(id, noteId, body, version)),
  draftReminder: (id) => mocked(() => m.draftReminder(id)),
  reminders: (q) => mocked(() => m.listReminders(q)),
};

export const invoicesApi: InvoicesApi = switchable({ mock: invoicesMock, http: invoicesHttp });

let registered = false;

/** Typed-operation handlers for mock mode (idempotent). */
export function registerInvoiceMockOps(): void {
  if (registered) return;
  registered = true;
  defineMockOp("list_invoices", ({ query }) => mocked(() => (query?.group_by ? m.boardInvoices({ ...query, group_by: query.group_by }) : m.listInvoices(query ?? {}))));
  defineMockOp("get_invoice", ({ path }) => mocked(() => taxGet(path!.invoice_id)));
  defineMockOp("create_invoice", ({ body }) => mocked(() => taxCreate(body!)));
  defineMockOp("update_invoice", ({ path, body, ifMatch }) => mocked(() => taxUpdate(path!.invoice_id, body!, ifMatch)));
  defineMockOp("finalize_invoice", ({ path, body, ifMatch }) => mocked(() => taxFinalize(path!.invoice_id, body ?? null, ifMatch)));
  defineMockOp("list_invoice_tax_treatments", () => mocked(() => mockTaxTreatments()));
  defineMockOp("put_invoice_e_invoice", ({ path, body }) => mocked(() => mockPutEInvoice(taxGet(path!.invoice_id), body!)));
  defineMockOp("transition_invoice", ({ path, body, ifMatch }) => mocked(() => m.transitionInvoice(path!.invoice_id, body!, ifMatch)));
  defineMockOp("list_invoice_notes", ({ path, query }) => mocked(() => m.listNotes(path!.invoice_id, query)));
  defineMockOp("create_invoice_note", ({ path, body }) => mocked(() => m.createNote(path!.invoice_id, body!)));
  defineMockOp("update_invoice_note", ({ path, body, ifMatch }) => mocked(() => m.updateNote(path!.invoice_id, path!.note_id, body!, ifMatch)));
  defineMockOp("draft_reminder", ({ path }) => mocked(() => m.draftReminder(path!.invoice_id)));
  defineMockOp("list_reminders", ({ query }) => mocked(() => m.listReminders(query)));
  // Approvals decides drafted reminders; the outbox "sends" on approve.
  subscribeMockStream((e) => {
    if (e.type !== "approval.approved" && e.type !== "approval.rejected") return;
    const id = (e.payload.approval_id as string | undefined) ?? e.subject_id ?? null;
    if (id) m.resolveReminderApproval(id, e.type === "approval.approved" ? "approved" : "rejected");
  });
}
