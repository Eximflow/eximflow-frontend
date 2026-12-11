import type { Schema } from "@/lib/api/core/typed";

/** One onboarding import batch (IMX-05): files, proposal counts, the AI switch for this batch. */
export type OnboardingImport = Schema<"OnboardingImportRead">;
export type OnboardingFile = Schema<"OnboardingFileRead">;
export type OnboardingUploadResult = Schema<"OnboardingUploadResult">;
/** An uploaded file that got no row (an empty one). */
export type SkippedFile = Schema<"SkippedFile">;
export type FileReason = Schema<"FileReason">;
export type FileStatus = Schema<"FileStatus">;
export type SourceKind = Schema<"SourceKind">;
export type FileCounts = Schema<"FileCounts">;
export type ProposalCounts = Schema<"ProposalCounts">;
export type ProposalKind = Schema<"ProposalKind">;

export const FILE_REASONS: readonly FileReason[] = [
  "ai_off",
  "budget_reached",
  "no_text",
  "render_failed",
  "too_large",
  "too_many_pages",
  "unsupported_type",
  "virus_found",
  "empty",
  "spreadsheet_kind_unclear",
  "spreadsheet_unreadable",
  "tally_unreadable",
  "read_failed",
  "not_supported_yet",
] as const;

export const PROPOSAL_KINDS: readonly ProposalKind[] = ["party", "product", "company_registration", "company_bank_account", "numbering_series"] as const;

/** The file types the picker offers; other files are still sent so the person sees why they can't be read. */
export const ACCEPTED_TYPES = ".pdf,.png,.jpg,.jpeg,.tif,.tiff,.xlsx,.csv,.xml";
/** Files per upload request (backend limit) and per batch. */
export const FILES_PER_REQUEST = 20;
export const MAX_FILES_PER_BATCH = 200;
/** While files are being read, the batch and its files are fetched this often. */
export const POLL_MS = 3000;
