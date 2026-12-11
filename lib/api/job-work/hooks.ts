"use client";

/** TanStack Query hooks for job work (JW-01, JW-02). Writes refresh the lists and the order they changed. */
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { domainKey, opKey } from "@/lib/api/core/ops";
import { useCursorList } from "@/lib/api/core/pagination";
import { useIdempotencyKey } from "@/lib/api/core/mutations";
import { jobWorkApi } from "./api";
import "./mock";
import type { JobWorkCreate, JobWorkIssueCreate, JobWorkOrder, JobWorkPage, JobWorkQuery, JobWorkReceiptCreate, JobWorkTransitionTarget, JobWorkUpdate } from "./types";

export const jobWorkKeys = {
  all: domainKey("job-work-orders"),
  list: (q: JobWorkQuery = {}) => [...opKey("list_job_work_orders", { query: q }), "infinite"] as const,
  detail: (id: string) => opKey("get_job_work_order", { path: { order_id: id } }),
};

export function useJobWorkOrders(query: JobWorkQuery = {}) {
  return useCursorList<JobWorkOrder, JobWorkPage>({ queryKey: jobWorkKeys.list(query), fetchPage: (cursor, signal) => jobWorkApi.page({ ...query, cursor }, signal) });
}

/** One order read fresh (its version feeds If-Match). */
export function useJobWorkOrder(id: string | null | undefined) {
  return useQuery({ queryKey: jobWorkKeys.detail(id ?? ""), queryFn: ({ signal }) => jobWorkApi.get(id!, signal), enabled: !!id });
}

function useWrite<V>(fn: (v: V, idempotencyKey: string) => Promise<JobWorkOrder>, id?: string) {
  const client = useQueryClient();
  const idem = useIdempotencyKey();
  return useMutation({
    mutationFn: (v: V) => fn(v, idem.key()),
    onSuccess: (order) => {
      idem.reset();
      client.setQueryData(jobWorkKeys.detail(order.id), order);
    },
    // A failed or stale write may have changed the server's copy: refresh the order and the lists either way.
    onSettled: () => Promise.all([client.invalidateQueries({ queryKey: jobWorkKeys.all }), id ? client.invalidateQueries({ queryKey: jobWorkKeys.detail(id) }) : undefined]),
  });
}

export const useCreateJobWork = () => useWrite((b: JobWorkCreate, key) => jobWorkApi.create(b, { idempotencyKey: key }));
export const useUpdateJobWork = (id: string) => useWrite((v: { body: JobWorkUpdate; version: number }) => jobWorkApi.update(id, v.body, v.version), id);
export const useIssueMaterial = (id: string) => useWrite((v: { body: JobWorkIssueCreate; version: number }, key) => jobWorkApi.issue(id, v.body, v.version, { idempotencyKey: key }), id);
export const useReceiveJobWork = (id: string) => useWrite((v: { body: JobWorkReceiptCreate; version: number }, key) => jobWorkApi.receive(id, v.body, v.version, { idempotencyKey: key }), id);
export const useTransitionJobWork = (id: string) => useWrite((v: { to: JobWorkTransitionTarget; reason: string | null; version: number }) => jobWorkApi.transition(id, v.to, v.reason, v.version), id);
export const useLinkJobWorkBill = (id: string) => useWrite((v: { vendorBillId: string; version: number }) => jobWorkApi.linkBill(id, v.vendorBillId, v.version), id);
export const useUnlinkJobWorkBill = (id: string) => useWrite((v: { vendorBillId: string; version: number }) => jobWorkApi.unlinkBill(id, v.vendorBillId, v.version), id);
