/** Quotations over the typed operations (real paths and schema types from openapi.json). */
import { callOp } from "@/lib/api/core/ops";
import { etagFor } from "@/lib/api/core/etag";
import type { QuotationBoard, QuotationPage } from "@/lib/api/sales/types";
import type { QuotationsApi } from "./api";

const ifMatch = (version?: number) => (version === undefined ? undefined : etagFor(version));
const path = (quotation_id: string) => ({ quotation_id });

export const quotationsHttp: QuotationsApi = {
  list: async (query) => (await callOp("list_quotations", { query })) as QuotationPage,
  board: async (query) => (await callOp("list_quotations", { query })) as QuotationBoard,
  get: (id) => callOp("get_quotation", { path: path(id) }),
  create: (body, opts) => callOp("create_quotation", { body, idempotencyKey: opts?.idempotencyKey }),
  update: (id, body, version) => callOp("update_quotation", { path: path(id), body, ifMatch: etagFor(version) }),
  archive: async (id, version) => {
    await callOp("delete_quotation", { path: path(id), ifMatch: etagFor(version) });
  },
  restore: (id) => callOp("restore_quotation", { path: path(id) }),
  transition: (id, body, version) => callOp("transition_quotation", { path: path(id), body, ifMatch: ifMatch(version) }),
  send: async (id, version, message, opts) => {
    const quotation = await callOp("transition_quotation", { path: path(id), body: { to: "sent" }, ifMatch: etagFor(version) });
    if (!message) return { quotation, message: null, messageError: null };
    try {
      const sent = await callOp("send_message", {
        body: {
          channel: message.channel,
          contact_ids: message.contact_ids,
          party_id: quotation.customer_id,
          subject_type: "quotation",
          subject_id: quotation.id,
          subject: message.subject ?? null,
          body: message.body ?? null,
          document_ids: message.document_ids ?? (quotation.document ? [quotation.document.document_id] : []),
          template_id: message.template_id ?? null,
          send_at: message.send_at ?? null,
          confirm_first_contact: message.confirm_first_contact ?? false,
        },
        idempotencyKey: opts?.idempotencyKey,
      });
      return { quotation, message: sent, messageError: null };
    } catch (err) {
      return { quotation, message: null, messageError: err };
    }
  },
  reject: (id, body, version) => callOp("reject_quotation", { path: path(id), body, ifMatch: ifMatch(version) }),
  revise: (id, body, version, opts) => callOp("revise_quotation", { path: path(id), body, ifMatch: ifMatch(version), idempotencyKey: opts?.idempotencyKey }),
  accept: (id, body, version, opts) => callOp("accept_quotation", { path: path(id), body, ifMatch: ifMatch(version), idempotencyKey: opts?.idempotencyKey }),
  versions: (id) => callOp("list_quotation_versions", { path: path(id) }),
  decideMargin: (id, body, version) => callOp("decide_margin_approval", { path: path(id), body, ifMatch: ifMatch(version) }),
  recordResponse: (id, body, opts) => callOp("record_quotation_response", { path: path(id), body, idempotencyKey: opts?.idempotencyKey }),
  costSheet: (id) => callOp("get_cost_sheet", { path: path(id) }),
  saveCostSheet: (id, body, sheetVersion) => callOp("put_cost_sheet", { path: path(id), body, ifMatch: etagFor(sheetVersion) }),
  incentiveRates: (id) => callOp("list_quotation_incentive_rates", { path: path(id) }),
  calculate: (body) => callOp("calculate_costing", { body, idempotencyKey: false }),
  lookupPrice: (query) => callOp("lookup_price", { query }),
};
