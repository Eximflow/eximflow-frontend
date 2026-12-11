import { opKey } from "@/lib/api/core/ops";
import type { GovFileRecordType } from "./types";

/** `["gov-files", "list_gov_file_kinds", {query}]`: one domain, so a write refreshes every list. */
export const govFileKeys = {
  all: ["gov-files"] as const,
  kinds: (recordType: GovFileRecordType) => opKey("list_gov_file_kinds", { query: { record_type: recordType } }),
  runs: (kindCode?: string) => opKey("list_gov_file_runs", { query: { kind_code: kindCode } }),
};
