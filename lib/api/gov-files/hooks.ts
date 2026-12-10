"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { govFileKeys } from "./keys";
import { govFilesApi } from "./http";
import type { GovFileRecordType } from "./types";

/** What the workspace's packs offer for this record type. Empty = no government-file actions at all. */
export function useGovFileKinds(recordType: GovFileRecordType, opts: { enabled?: boolean } = {}) {
  return useQuery({ queryKey: govFileKeys.kinds(recordType), queryFn: ({ signal }) => govFilesApi.kinds(recordType, { signal }), enabled: opts.enabled !== false, staleTime: 5 * 60_000 });
}

export function useGovFileRuns(kindCode?: string) {
  return useQuery({ queryKey: govFileKeys.runs(kindCode), queryFn: () => govFilesApi.runs({ kind_code: kindCode, limit: 50 }) });
}

export function useGenerateGovFile() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ kindCode, recordIds }: { kindCode: string; recordIds: string[] }) => govFilesApi.generate(kindCode, recordIds),
    onSuccess: () => void qc.invalidateQueries({ queryKey: govFileKeys.runs() }),
  });
}

/** Reading the response records references on invoices, so their reads and lists refresh. */
export function useImportGovFile() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ kindCode, file }: { kindCode: string; file: Blob & { name?: string } }) => govFilesApi.importResponse(kindCode, file),
    onSuccess: (run) => {
      void qc.invalidateQueries({ queryKey: govFileKeys.runs() });
      if (run.applied_count > 0) {
        void qc.invalidateQueries({ queryKey: ["invoices"] });
        void qc.invalidateQueries({ queryKey: ["payments"] });
      }
    },
  });
}
