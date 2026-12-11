"use client";

import { useEffect, useRef } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useInfiniteOp, useOp, useOpMutation } from "@/lib/api/core/hooks";
import { opKey } from "@/lib/api/core/ops";
import { closeInit, uploadInChunks, type ChunkedUpload } from "./api";
import { POLL_MS, type OnboardingImport } from "./types";

const ID = (id: string | null | undefined) => ({ path: { onboarding_import_id: id ?? "" } });

/** Everything under this prefix is the onboarding-imports domain (`["onboarding-imports", …]`). */
export const onboardingImportKeys = {
  all: ["onboarding-imports"] as const,
  detail: (id: string) => opKey("get_onboarding_import", ID(id)),
  files: (id: string) => [...opKey("list_onboarding_files", ID(id)), "infinite"] as const,
};

/** IMX-05 batches, newest first. */
export function useOnboardingImports() {
  return useInfiniteOp("list_onboarding_imports", undefined, { limit: 50 });
}

/** One batch; refetched every 3 s while its files are being read. */
export function useOnboardingImport(id: string | null | undefined) {
  return useOp("get_onboarding_import", ID(id), { enabled: !!id, staleTime: 2000, refetchInterval: (q) => ((q.state.data as OnboardingImport | undefined)?.reading ? POLL_MS : false) });
}

/** The batch's files in upload order; polled while `reading`, and fetched once more when reading stops. */
export function useOnboardingFiles(id: string | null | undefined, reading: boolean) {
  const client = useQueryClient();
  const list = useInfiniteOp("list_onboarding_files", ID(id), { enabled: !!id, limit: 200 });
  const was = useRef(reading);
  useEffect(() => {
    // The batch can say "done" a moment before the last file list was read: one more read settles it.
    if (was.current && !reading && id) void client.invalidateQueries({ queryKey: onboardingImportKeys.files(id) });
    was.current = reading;
  }, [reading, id, client]);
  useEffect(() => {
    if (!reading || !id) return;
    const timer = setInterval(() => void client.invalidateQueries({ queryKey: onboardingImportKeys.files(id) }), POLL_MS);
    return () => clearInterval(timer);
  }, [reading, id, client]);
  return list;
}

export function useCreateOnboardingImport() {
  return useOpMutation("create_onboarding_import", { invalidate: [onboardingImportKeys.all] });
}

/** Finish a batch (`If-Match` = its version). */
export function useCloseOnboardingImport() {
  const close = useOpMutation("close_onboarding_import", { invalidate: [onboardingImportKeys.all] });
  return { ...close, close: (batch: Pick<OnboardingImport, "id" | "version">) => close.mutateAsync(closeInit(batch)) };
}

/** Upload dropped files in requests of 20; the lists refresh after every request. `onProgress` gets how many files are sent so far. */
export function useUploadOnboardingFiles(id: string) {
  const client = useQueryClient();
  const refresh = () => client.invalidateQueries({ queryKey: onboardingImportKeys.all });
  return useMutation<ChunkedUpload, Error, { files: File[]; onProgress?: (sent: number) => void }>({
    mutationFn: ({ files, onProgress }) =>
      uploadInChunks(id, files, (_res, sent) => {
        onProgress?.(sent);
        void refresh();
      }),
    onSettled: refresh,
  });
}
