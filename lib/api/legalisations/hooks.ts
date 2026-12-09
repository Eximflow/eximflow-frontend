"use client";

/**
 * TanStack Query hooks for DOC-15 Legalisation. Writes to a job (and to its steps) send the job's `version` as
 * If-Match; a 412 means someone saved first (offer a reload). The server answers the whole job, which replaces
 * the cached row.
 */
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { etagFor } from "@/lib/api/core/etag";
import { useIdempotencyKey } from "@/lib/api/core/mutations";
import { legalisationKeys } from "./keys";
import { legalisationsApi } from "./adapter";
import type { LegalisationCreate, LegalisationJob, LegalisationStepUpdate, LegalisationUpdate } from "./types";

export function useLegalisations(shipmentId: string, opts: { enabled?: boolean } = {}) {
  return useQuery({ queryKey: legalisationKeys.list(shipmentId), queryFn: ({ signal }) => legalisationsApi().list(shipmentId, { signal }), enabled: !!shipmentId && opts.enabled !== false });
}

function useReplaceJob(shipmentId: string) {
  const qc = useQueryClient();
  return (job: LegalisationJob) => {
    qc.setQueryData<LegalisationJob[]>(legalisationKeys.list(shipmentId), (rows) => (rows ? rows.map((r) => (r.id === job.id ? job : r)) : rows));
  };
}

export function useCreateLegalisation(shipmentId: string) {
  const qc = useQueryClient();
  const idem = useIdempotencyKey();
  return useMutation({
    mutationFn: (body: LegalisationCreate) => legalisationsApi().create(shipmentId, body, { idempotencyKey: idem.key() }),
    onSuccess: (job) => {
      idem.reset();
      qc.setQueryData<LegalisationJob[]>(legalisationKeys.list(shipmentId), (rows) => [job, ...(rows ?? []).filter((r) => r.id !== job.id)]);
    },
  });
}

/** Note, needed-by, documents and (while all pending) the step list. */
export function useUpdateLegalisation(shipmentId: string) {
  const replace = useReplaceJob(shipmentId);
  return useMutation({
    mutationFn: ({ job, patch }: { job: Pick<LegalisationJob, "id" | "version">; patch: LegalisationUpdate }) => legalisationsApi().update(shipmentId, job.id, patch, etagFor(job.version)),
    onSuccess: replace,
  });
}

/** Submit, finish or reject one step: If-Match is the JOB's version. */
export function useUpdateLegalisationStep(shipmentId: string) {
  const replace = useReplaceJob(shipmentId);
  return useMutation({
    mutationFn: ({ job, stepId, patch }: { job: Pick<LegalisationJob, "id" | "version">; stepId: string; patch: LegalisationStepUpdate }) => legalisationsApi().updateStep(shipmentId, job.id, stepId, patch, etagFor(job.version)),
    onSuccess: replace,
  });
}

export function useArchiveLegalisation(shipmentId: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (job: Pick<LegalisationJob, "id" | "version">) => legalisationsApi().archive(shipmentId, job.id, etagFor(job.version)),
    onSuccess: (_v, job) => {
      qc.setQueryData<LegalisationJob[]>(legalisationKeys.list(shipmentId), (rows) => rows?.filter((r) => r.id !== job.id));
    },
  });
}
