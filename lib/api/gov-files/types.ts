/** Government files (BM-180): types straight from the contract. */
import type { Schema } from "@/lib/api/core/typed";

export type GovFileKind = Schema<"GovFileKindRead">;
export type GovFileRun = Schema<"GovFileRunRead">;
export type GovFileRow = Schema<"GovFileRowRead">;
export type GovFileRecordType = Schema<"GovFileRecordType">;
export type GovFileOutcome = Schema<"GovFileOutcome">;
export type GovFileDirection = Schema<"GovFileDirection">;

/** The most records one file can hold (the contract's `record_ids` limit). */
export const GOV_FILE_MAX_RECORDS = 100;
export const GOV_FILE_OUTCOMES: readonly GovFileOutcome[] = ["applied", "already_recorded", "conflict", "not_found", "invalid"];

/** One record the 422 `gov_file_inputs_incomplete` names, with what it lacks. */
export interface IncompleteRecord {
  record_id: string;
  record_ref: string | null;
  /** Field paths in the file's own vocabulary ("lines[].hs_code"). */
  missing: string[];
  message: string | null;
  code: string | null;
}
