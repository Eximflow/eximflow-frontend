"use client";

/** TanStack Query hooks for realisation, inward remittances, certificates and requests (RLS-01…05). */
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { opKey } from "@/lib/api/core/ops";
import { documentsKeys } from "@/lib/api/documents/keys";
import { useCursorList } from "@/lib/api/core/pagination";
import { patchQueries, useMoneyMutation } from "@/lib/api/payments/query";
import type {
  Certificate,
  CertificateImportResult,
  CertificatePage,
  CertificateQuery,
  Realisation,
  RealisationPage,
  RealisationQuery,
  RealisationRequest,
  RealisationRequestCreate,
  RealisationRequestQuery,
  RealisationRequestSend,
  RealisationRequestUpdate,
  Remittance,
  RemittanceAllocate,
  RemittanceCreate,
  RemittanceDetail,
  RemittancePage,
  RemittanceQuery,
  StageRecord,
} from "./api";
// --- #353 countdown (imports)
import type { ExportProceedsDetail, ExportProceedsPage, ExportProceedsQuery, ExportProceedsRow } from "./api";
// --- end #353
// --- bank view (#488) (imports)
import { ApiError } from "@/lib/api/core/errors";
import type { ProceedsBankConfirmation, ProceedsBankConfirmationWrite } from "./api";
// --- end bank view
import { proceedsApi } from "./mock";

export const proceedsKeys = {
  realisations: (q: RealisationQuery) => [...opKey("list_realisations", { query: q }), "infinite"] as const,
  remittances: (q: RemittanceQuery) => [...opKey("list_irms", { query: q }), "infinite"] as const,
  remittance: (id: string) => opKey("get_irm", { path: { irm_id: id } }),
  certificates: (q: CertificateQuery) => [...opKey("list_ebrcs", { query: q }), "infinite"] as const,
  requests: () => ["money", "realisation-requests"] as const,
};

/** RLS-01. */
export function useRealisations(query: RealisationQuery = {}, opts: { enabled?: boolean } = {}) {
  return useCursorList<Realisation, RealisationPage>({ queryKey: proceedsKeys.realisations(query), fetchPage: (cursor) => proceedsApi.realisations({ ...query, cursor }), enabled: opts.enabled });
}

/** Record the next stage; the row's pips move at once and roll back if refused. */
export function useRecordRealisationStage() {
  return useMoneyMutation<{ id: string; version?: number; body: StageRecord }, Realisation>({
    mutationFn: ({ id, body, version }) => proceedsApi.recordStage(id, body, version),
    affects: ["realisation"],
    optimistic: (qc, { id, body }) =>
      patchQueries<{ pages: RealisationPage[] }>(qc, ["realisations"], (d) =>
        d && Array.isArray(d.pages)
          ? {
              ...d,
              pages: d.pages.map((pg) => ({
                ...pg,
                items: pg.items.map((r) =>
                  r.id === id ? { ...r, current_stage: body.stage, stages: r.stages.map((s) => (s.code === body.stage ? { ...s, done: true, reference: body.reference ?? null } : s)) } : r,
                ),
              })),
            }
          : d,
      ),
  });
}

/** RLS-02. */
export function useRemittances(query: RemittanceQuery = {}, opts: { enabled?: boolean } = {}) {
  return useCursorList<Remittance, RemittancePage>({ queryKey: proceedsKeys.remittances(query), fetchPage: (cursor) => proceedsApi.remittances({ ...query, cursor }), enabled: opts.enabled });
}

export function useRemittance(id: string | null | undefined) {
  return useQuery({ queryKey: proceedsKeys.remittance(id ?? ""), queryFn: () => proceedsApi.remittance(id as string), enabled: !!id });
}

export function useCreateRemittance() {
  return useMoneyMutation<RemittanceCreate, RemittanceDetail>({
    mutationFn: (body, idempotencyKey) => proceedsApi.createRemittance(body, { idempotencyKey }),
    affects: ["remittance"],
    idempotent: true,
    onSuccess: (qc, r) => qc.setQueryData(proceedsKeys.remittance(r.id), r),
  });
}

/** RLS-03. */
export function useAllocateRemittance() {
  return useMoneyMutation<{ id: string; version: number; body: RemittanceAllocate }, RemittanceDetail>({
    mutationFn: ({ id, version, body }, idempotencyKey) => proceedsApi.allocateRemittance(id, body, version, { idempotencyKey }),
    affects: ["remittance"],
    idempotent: true,
    onSuccess: (qc, r) => qc.setQueryData(proceedsKeys.remittance(r.id), r),
  });
}

export function useUndoRemittanceAllocation() {
  return useMoneyMutation<{ id: string; allocationId: string; version: number; reason?: string | null }, RemittanceDetail>({
    mutationFn: ({ id, allocationId, version, reason }) => proceedsApi.undoRemittanceAllocation(id, allocationId, version, reason),
    affects: ["remittance"],
    optimistic: (qc, { id, allocationId }) => patchQueries<RemittanceDetail>(qc, proceedsKeys.remittance(id), (r) => ({ ...r, allocations: r.allocations.filter((a) => a.id !== allocationId) })),
    onSuccess: (qc, r) => qc.setQueryData(proceedsKeys.remittance(r.id), r),
  });
}

/** RLS-04 certificates tab. */
export function useCertificates(query: CertificateQuery = {}, opts: { enabled?: boolean } = {}) {
  return useCursorList<Certificate, CertificatePage>({ queryKey: proceedsKeys.certificates(query), fetchPage: (cursor) => proceedsApi.certificates({ ...query, cursor }), enabled: opts.enabled });
}

export function useImportCertificates() {
  return useMoneyMutation<{ file: File | Blob }, CertificateImportResult>({
    mutationFn: ({ file }, idempotencyKey) => proceedsApi.importCertificates(file, { idempotencyKey }),
    affects: ["certificate"],
    idempotent: true,
  });
}

/** RLS-05. */
export function useRealisationRequests(query: RealisationRequestQuery = {}, opts: { enabled?: boolean } = {}) {
  return useQuery({ queryKey: [...proceedsKeys.requests(), query] as const, queryFn: () => proceedsApi.requests(query), enabled: opts.enabled });
}

export function useCreateRealisationRequest() {
  return useMoneyMutation<RealisationRequestCreate, RealisationRequest>({
    mutationFn: (body, idempotencyKey) => proceedsApi.createRequest(body, { idempotencyKey }),
    affects: ["realisation_request"],
    idempotent: true,
  });
}

/** Record a status or the bank's decision; an approval moves deadlines or credits invoices, so the records refetch. */
export function useUpdateRealisationRequest() {
  return useMoneyMutation<{ id: string; version: number; body: RealisationRequestUpdate }, RealisationRequest>({
    mutationFn: ({ id, body, version }) => proceedsApi.updateRequest(id, body, version),
    affects: ["realisation_request", "realisation"],
  });
}

export function useDraftRealisationRequestLetter() {
  return useMoneyMutation<{ id: string }, RealisationRequest>({
    mutationFn: ({ id }) => proceedsApi.draftRequestLetter(id),
    affects: ["realisation_request"],
    // The letter is a new document (version) in the documents module.
    onSuccess: (qc) => void qc.invalidateQueries({ queryKey: documentsKeys.all }),
  });
}

export function useSendRealisationRequest() {
  return useMoneyMutation<{ id: string; version: number; body: RealisationRequestSend }, RealisationRequest>({
    mutationFn: ({ id, body, version }) => proceedsApi.sendRequest(id, body, version),
    affects: ["realisation_request"],
    // The send creates a pending approval: the queue and the nav counts change.
    onSuccess: (qc) => {
      void qc.invalidateQueries({ queryKey: ["approvals"] });
      void qc.invalidateQueries({ queryKey: ["me", "nav-counts"] });
    },
  });
}

// --- #353 countdown
export const countdownKeys = {
  list: (q: ExportProceedsQuery) => [...opKey("list_export_proceeds", { query: q }), "infinite"] as const,
  detail: (id: string) => opKey("get_export_proceeds", { path: { declaration_id: id } }),
};

/** RLS-01 Countdown: open shipping bills in the server's order; `first` carries the band totals and callouts. */
export function useExportProceeds(query: ExportProceedsQuery = {}, opts: { enabled?: boolean } = {}) {
  return useCursorList<ExportProceedsRow, ExportProceedsPage>({ queryKey: countdownKeys.list(query), fetchPage: (cursor) => proceedsApi.exportProceeds({ ...query, cursor }), enabled: opts.enabled });
}

export function useExportProceedsDetail(id: string | null | undefined) {
  return useQuery<ExportProceedsDetail>({ queryKey: countdownKeys.detail(id ?? ""), queryFn: () => proceedsApi.exportProceedsDetail(id as string), enabled: !!id });
}
// --- end #353

// --- bank view (#488)
export const bankViewKeys = {
  one: (id: string) => opKey("get_proceeds_bank_confirmation", { path: { declaration_id: id } }),
};

/** The bank's view recorded for one bill; `null` when nothing is recorded yet (the API's 404 `bank_confirmation_not_found`). */
export function useBankConfirmation(id: string | null | undefined, opts: { enabled?: boolean } = {}) {
  return useQuery<ProceedsBankConfirmation | null>({
    queryKey: bankViewKeys.one(id ?? ""),
    queryFn: () =>
      proceedsApi.bankConfirmation(id as string).catch((e: unknown) => {
        if (e instanceof ApiError && e.status === 404 && e.code === "bank_confirmation_not_found") return null;
        throw e;
      }),
    enabled: !!id && opts.enabled !== false,
    retry: false,
  });
}

/** Record or replace the bank's view; `version` is the recorded one (sent as If-Match), none for the first answer. The list and detail refresh. */
export function usePutBankConfirmation() {
  const qc = useQueryClient();
  return useMutation<ProceedsBankConfirmation, unknown, { id: string; version?: number; body: ProceedsBankConfirmationWrite }>({
    mutationFn: ({ id, body, version }) => proceedsApi.putBankConfirmation(id, body, version),
    onSuccess: (r, { id }) => {
      qc.setQueryData(bankViewKeys.one(id), r);
      void qc.invalidateQueries({ queryKey: opKey("list_export_proceeds") });
      void qc.invalidateQueries({ queryKey: opKey("get_export_proceeds") });
    },
  });
}
// --- end bank view
