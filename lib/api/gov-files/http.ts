import { callOp } from "@/lib/api/core/ops";
import type { GovFileRecordType } from "./types";

/** The four operations (backend #339). In mock mode `callOp` answers from `./mock`. */
export const govFilesApi = {
  kinds: (recordType: GovFileRecordType, opts: { signal?: AbortSignal } = {}) => callOp("list_gov_file_kinds", { query: { record_type: recordType }, signal: opts.signal }),
  generate: (kindCode: string, recordIds: string[]) => callOp("generate_gov_file", { body: { kind_code: kindCode, record_ids: recordIds } }),
  /** Multipart: the portal's response file, read by the server only. */
  importResponse: (kindCode: string, file: Blob & { name?: string }) => {
    const form = new FormData();
    form.append("kind_code", kindCode);
    form.append("file", file, file.name ?? "response");
    return callOp("import_gov_file", { form });
  },
  runs: (query: { kind_code?: string; cursor?: string; limit?: number } = {}) => callOp("list_gov_file_runs", { query }),
};
