/** DOC-15 Legalisation: types straight from the contract, plus the inputs the screens build. */
import type { Schema } from "@/lib/api/core/typed";

export type LegalisationJob = Schema<"LegalisationJobRead">;
export type LegalisationStepRow = Schema<"LegalisationStepRead">;
export type LegalisationDocument = Schema<"LegalisationDocumentRead">;
export type LegalisationStepKind = Schema<"LegalisationStep">;
export type LegalisationStepIn = Schema<"LegalisationStepIn">;
export type LegalisationCreate = Schema<"LegalisationCreate">;
export type LegalisationUpdate = Schema<"LegalisationUpdate">;
export type LegalisationStepUpdate = Schema<"LegalisationStepUpdate">;
export type JobStatus = Schema<"JobStatus">;
export type StepStatus = Schema<"StepStatus">;
export type Money = Schema<"MoneyRead">;

export const STEP_KINDS: readonly LegalisationStepKind[] = ["chamber_of_commerce", "ministry_of_foreign_affairs", "embassy", "consulate", "apostille", "notary", "other"];
export const JOB_STATUSES: readonly JobStatus[] = ["pending", "in_progress", "done", "blocked"];
export const STEP_STATUSES: readonly StepStatus[] = ["pending", "submitted", "done", "rejected"];

/** Error codes the screen words in its own copy. */
export const LEGALISATION_ERROR_CODES = ["legalisation_document_foreign", "step_transition_invalid", "steps_locked", "reason_required", "legalisation_steps_required", "step_dates_invalid", "legalisation_fee", "fee_precision", "step_out_of_order", "step_reopen_blocked"] as const;
export type LegalisationErrorCode = (typeof LEGALISATION_ERROR_CODES)[number];

export interface WriteOpts {
  idempotencyKey?: string;
}
