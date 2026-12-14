/** Quotations over the typed operations (real paths and schema types from openapi.json). */
import { apiErrorFrom } from "@/lib/api/core/errors";
import { callOp } from "@/lib/api/core/ops";
import { etagFor } from "@/lib/api/core/etag";
import type { QuotationBoard, QuotationPage } from "@/lib/api/sales/types";
import type { QuotationsApi } from "./api";

const ifMatch = (version?: number) => (version === undefined ? undefined : etagFor(version));
const path = (quotation_id: string) => ({ quotation_id });

/** The quotation was refused after its message was queued, and calling the message back failed: it is still queued. */
export class MessageStillQueuedError extends Error {
  constructor(
    readonly outboxItemId: string,
    readonly refusal: unknown,
  ) {
    super("The quotation could not be sent and its message is still queued.");
    this.name = "MessageStillQueuedError";
  }
}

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
  // The backend refuses a first message to a contact until it is confirmed (409 first_contact_unconfirmed), and
  // there is no single send operation (the transition only marks it sent, `_send`). So the message goes first: a
  // refused message leaves the quotation as it was. If the transition is then refused, the queued message is
  // called back (outbox undo) so nothing leaves for a quotation that isn't sent. Why not transition first: that is
  // what left a quotation "sent" with no message when the message was refused. The cost of this order: the checks
  // in `_send` (pricing, validity, margin floor) run after the message exists, so a refusal leaves a queued then
  // cancelled outbox item and its approval in the audit trail; the dialog's readiness check keeps that rare.
  send: async (id, version, message, opts) => {
    if (!message) return { quotation: await callOp("transition_quotation", { path: path(id), body: { to: "sent" }, ifMatch: etagFor(version) }), message: null };
    const current = await callOp("get_quotation", { path: path(id) });
    if (current.version !== version) {
      throw apiErrorFrom({ status: 412, title: "The quotation changed. Reload it before sending." });
    }
    // Approve & send includes the PDF. Run the normal document checks and permissions
    // before queuing mail. First-contact confirmation reuses the issued version.
    const document = current.document ?? await callOp("generate_document", {
      body: { type: "QUOTATION", quotation_id: id, ai_assist: false },
    });
    if (document.status === "rejected" || document.status === "superseded") {
      throw apiErrorFrom({ status: 409, title: "Prepare a new quotation PDF before sending." });
    }
    if (document.status !== "issued") {
      const result = await callOp("finalize_document", { path: { document_id: document.document_id }, body: {} });
      if (result.generated_document?.status !== "issued") {
        throw apiErrorFrom({ status: 409, title: "The quotation PDF could not be issued." });
      }
    }
    const sent = await callOp("send_message", {
      body: {
        channel: message.channel,
        contact_ids: message.contact_ids,
        party_id: current.customer_id,
        subject_type: "quotation",
        subject_id: current.id,
        subject: message.subject ?? null,
        body: message.body ?? null,
        document_ids: [...new Set([document.document_id, ...(message.document_ids ?? [])])],
        template_id: message.template_id ?? null,
        send_at: message.send_at ?? null,
        confirm_first_contact: message.confirm_first_contact ?? false,
      },
      idempotencyKey: opts?.idempotencyKey,
    });
    try {
      const quotation = await callOp("transition_quotation", { path: path(id), body: { to: "sent" }, ifMatch: etagFor(version) });
      return { quotation, message: sent };
    } catch (err) {
      if (sent.outbox_item_id) {
        try {
          await callOp("undo", { path: { outbox_item_id: sent.outbox_item_id } });
        } catch {
          // The message is still live: keep the key (a retry replays it rather than sending a second message) and say so.
          throw new MessageStillQueuedError(sent.outbox_item_id, err);
        }
      }
      // The idempotency key now maps to a cancelled item: a retry must not replay it.
      opts?.onMessageCalledBack?.();
      throw err;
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
