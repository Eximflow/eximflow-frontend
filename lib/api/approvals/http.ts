/** Approvals over HTTP: the typed client. */
import { api } from "@/lib/api/core/typed";
import type { ApprovalsApi } from "./api";
import type { Approval, ApprovalPage, ReportWrongResult } from "./types";

export const httpApprovalsApi: ApprovalsApi = {
  list: async (filters = {}, opts = {}) =>
    (await api.get("/approvals", {
      query: { status: filters.status ?? "pending", automation: filters.automation ?? undefined, tab: filters.tab ?? "all", cursor: opts.cursor, limit: opts.limit },
      signal: opts.signal,
    })) as ApprovalPage,
  get: async (id, opts = {}) => (await api.get("/approvals/{approval_id}", { path: { approval_id: id }, signal: opts.signal })) as Approval,
  approve: async (id, body, opts = {}) =>
    (await api.post("/approvals/{approval_id}/approve", { path: { approval_id: id }, body, idempotencyKey: opts.idempotencyKey, ifMatch: opts.ifMatch })) as Approval,
  // MOCK: reason_code (AG1.3) is not in RejectRequest, which forbids extra fields, so it isn't sent until it is.
  reject: async (id, body, opts = {}) =>
    (await api.post("/approvals/{approval_id}/reject", {
      path: { approval_id: id },
      body: { reason: body.reason },
      idempotencyKey: opts.idempotencyKey,
      ifMatch: opts.ifMatch,
    })) as Approval,
  undo: (outboxItemId) => api.post("/outbox/{outbox_item_id}/undo", { path: { outbox_item_id: outboxItemId } }),
  reportWrong: async (outboxItemId, reasonCode, note, opts = {}) =>
    (await api.post("/outbox/{outbox_item_id}/report-wrong", {
      path: { outbox_item_id: outboxItemId },
      body: { reason_code: reasonCode, note: note?.trim() || null },
      idempotencyKey: opts.idempotencyKey,
    })) as ReportWrongResult,
  limits: (opts = {}) => api.get("/settings/approval-limits", { signal: opts.signal }),
};
