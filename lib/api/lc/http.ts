/** Letters of credit over the typed operations (real paths and schema types from openapi.json). */
import { etagFor } from "@/lib/api/core/etag";
import { callOp } from "@/lib/api/core/ops";
import type { LettersOfCreditApi } from "./api";
import type { LCApplicationSubmitted } from "./types";

const path = (letter_of_credit_id: string) => ({ letter_of_credit_id });

export const lcHttp: LettersOfCreditApi = {
  list: (query) => callOp("list_letters_of_credit", { query }),
  get: (id) => callOp("get_letter_of_credit", { path: path(id) }),
  create: (body, opts) => callOp("create_letter_of_credit", { body: { ...body, status: body.status ?? "received" }, idempotencyKey: opts?.idempotencyKey }),
  update: (id, body, version) => callOp("update_letter_of_credit", { path: path(id), body, ifMatch: etagFor(version) }),
  transition: (id, body, version) => callOp("transition_letter_of_credit", { path: path(id), body, ifMatch: etagFor(version) }),
  amendments: (id) => callOp("list_lc_amendments", { path: path(id) }),
  addAmendment: (id, body, opts) => callOp("add_lc_amendment", { path: path(id), body, idempotencyKey: opts?.idempotencyKey }),
  acceptAmendment: (id, amendment_id, note) => callOp("accept_lc_amendment", { path: { letter_of_credit_id: id, amendment_id }, body: note ? { note } : null }),
  rejectAmendment: (id, amendment_id, note) => callOp("reject_lc_amendment", { path: { letter_of_credit_id: id, amendment_id }, body: note ? { note } : null }),
  scrutiny: (id) => callOp("get_lc_scrutiny", { path: path(id) }),
  saveScrutiny: (id, body, version) => callOp("put_lc_scrutiny", { path: path(id), body, ifMatch: etagFor(version) }),
  link: (id, body, opts) => callOp("link_letter_of_credit", { path: path(id), body, idempotencyKey: opts?.idempotencyKey }),
  unlink: async (id, link_id) => {
    await callOp("unlink_letter_of_credit", { path: { letter_of_credit_id: id, link_id } });
  },
  utilisation: (id) => callOp("get_lc_utilisation", { path: path(id) }),
  applyFromPurchaseOrder: (purchase_order_id, body, opts) => callOp("create_import_lc_from_po", { path: { purchase_order_id }, body, idempotencyKey: opts?.idempotencyKey }),
  // `applied` answers 202 with the approval, which `callOp` returns as the body.
  submitApplication: async (id, version) => (await callOp("transition_letter_of_credit", { path: path(id), body: { to: "applied" }, ifMatch: etagFor(version) })) as unknown as LCApplicationSubmitted,
  presentationsReceived: (id) => callOp("list_lc_presentations_received", { path: path(id) }),
  recordPresentationReceived: (id, body, opts) => callOp("create_lc_presentation_received", { path: path(id), body, idempotencyKey: opts?.idempotencyKey }),
  decidePresentationReceived: (presentation_id, body, version) => callOp("decide_lc_presentation_received", { path: { presentation_id }, body, ifMatch: etagFor(version) }),
  makePresentationPayable: (presentation_id, due_date, version) => callOp("set_lc_presentation_payable", { path: { presentation_id }, body: { due_date }, ifMatch: etagFor(version) }),
};
