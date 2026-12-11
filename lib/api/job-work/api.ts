/** Job work over the typed operations (`callOp`): the real API in http mode, `./mock` handlers in mock mode. */
import { callOp } from "@/lib/api/core/ops";
import { etagFor } from "@/lib/api/core/etag";
import { registerPartiesMockOps } from "@/lib/api/parties/mock/register";
import { DEFAULT_PAGE_SIZE } from "@/lib/api/core/pagination";
import type { JobWorkCreate, JobWorkIssueCreate, JobWorkOrder, JobWorkPage, JobWorkQuery, JobWorkReceiptCreate, JobWorkTransitionTarget, JobWorkUpdate, WriteOptions } from "./types";

export const jobWorkApi = {
  page: (query: JobWorkQuery = {}, signal?: AbortSignal): Promise<JobWorkPage> => callOp("list_job_work_orders", { query: { ...query, limit: query.limit ?? DEFAULT_PAGE_SIZE }, signal }),
  get: (id: string, signal?: AbortSignal): Promise<JobWorkOrder> => callOp("get_job_work_order", { path: { order_id: id }, signal }),
  create: (body: JobWorkCreate, opts?: WriteOptions): Promise<JobWorkOrder> => callOp("create_job_work_order", { body, idempotencyKey: opts?.idempotencyKey }),
  /** Draft only; `version` is the order's (If-Match). */
  update: (id: string, body: JobWorkUpdate, version: number): Promise<JobWorkOrder> => callOp("update_job_work_order", { path: { order_id: id }, body, ifMatch: etagFor(version) }),
  issue: (id: string, body: JobWorkIssueCreate, version: number, opts?: WriteOptions): Promise<JobWorkOrder> =>
    callOp("add_job_work_issue", { path: { order_id: id }, body, ifMatch: etagFor(version), idempotencyKey: opts?.idempotencyKey }),
  receive: (id: string, body: JobWorkReceiptCreate, version: number, opts?: WriteOptions): Promise<JobWorkOrder> =>
    callOp("add_job_work_receipt", { path: { order_id: id }, body, ifMatch: etagFor(version), idempotencyKey: opts?.idempotencyKey }),
  transition: (id: string, to: JobWorkTransitionTarget, reason: string | null, version: number): Promise<JobWorkOrder> =>
    callOp("transition_job_work_order", { path: { order_id: id }, body: { to, reason }, ifMatch: etagFor(version), idempotencyKey: false }),
  linkBill: (id: string, vendorBillId: string, version: number): Promise<JobWorkOrder> =>
    callOp("link_job_work_bill", { path: { order_id: id }, body: { vendor_bill_id: vendorBillId }, ifMatch: etagFor(version), idempotencyKey: false }),
  unlinkBill: (id: string, vendorBillId: string, version: number): Promise<JobWorkOrder> =>
    callOp("unlink_job_work_bill", { path: { order_id: id, vendor_bill_id: vendorBillId }, ifMatch: etagFor(version) }),
};

/** Job workers are suppliers: the filter's options, searched by name. */
export async function searchJobWorkers(q: string): Promise<{ value: string; label: string; hint?: string }[]> {
  registerPartiesMockOps();
  const page = await callOp("list_parties", { query: { q: q.trim() || undefined, role: "supplier", limit: 25 } });
  const items = "items" in page ? page.items : [];
  return items.map((p) => ({ value: p.id, label: p.display_name ?? p.legal_name, hint: p.country ?? undefined }));
}
