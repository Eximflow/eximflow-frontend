import { callOp } from "@/lib/api/core/ops";
import type { CommissionsApi } from "./types";

export const commissionsHttp: CommissionsApi = {
  list: (query) => callOp("list_commission_agreements", { query }),
  get: (id) => callOp("get_commission_agreement", { path: { agreement_id: id } }),
  create: (body, opts) => callOp("create_commission_agreement", { body, idempotencyKey: opts?.idempotencyKey }),
  update: (id, body, ifMatch) => callOp("update_commission_agreement", { path: { agreement_id: id }, body, ifMatch }),
  archive: async (id, ifMatch) => {
    await callOp("archive_commission_agreement", { path: { agreement_id: id }, ifMatch });
  },
  listAccruals: (query) => callOp("list_commission_accruals", { query }),
  summary: (query) => callOp("commission_summary", { query }),
  settle: (accrualIds, opts) => callOp("settle_commissions", { body: { accrual_ids: accrualIds }, idempotencyKey: opts?.idempotencyKey }),
  setOrderAgent: (salesOrderId, body, ifMatch) => callOp("set_sales_order_agent", { path: { sales_order_id: salesOrderId }, body, ifMatch }),
};
