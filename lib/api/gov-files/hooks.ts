"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { qk } from "@/lib/api/core/keys";
import { govFileKeys } from "./keys";
import { govFilesApi } from "./http";
import type { GovFileRecordType } from "./types";

/** What the workspace's packs offer for this record type. Empty = no government-file actions at all. */
export function useGovFileKinds(recordType: GovFileRecordType, opts: { enabled?: boolean } = {}) {
  return useQuery({ queryKey: govFileKeys.kinds(recordType), queryFn: ({ signal }) => govFilesApi.kinds(recordType, { signal }), enabled: opts.enabled !== false, staleTime: 5 * 60_000 });
}

export function useGenerateGovFile() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ kindCode, recordIds }: { kindCode: string; recordIds: string[] }) => govFilesApi.generate(kindCode, recordIds),
    // The file is stored as a document linked to each record: its documents and Files panel refresh.
    onSuccess: (run) => {
      void qc.invalidateQueries({ queryKey: govFileKeys.runs() });
      void qc.invalidateQueries({ queryKey: ["documents"] });
      for (const id of run.record_ids) void qc.invalidateQueries({ queryKey: qk.sub("files", { type: run.record_type, id }) });
    },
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
