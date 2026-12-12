import type { Tone } from "@/lib/api/core/types";
import type { LCStatus, PresentationReceivedStatus } from "@/lib/api/lc";
import type { BankSubmissionStatus, Bucket } from "@/lib/api/bank-submissions";

/** Colour = meaning: review states want attention, accepted and utilised are good, ended ones are quiet. */
export const LC_TONE: Record<LCStatus, Tone> = {
  application_draft: "neutral",
  applied: "info",
  issued: "ok",
  draft_received: "warn",
  received: "warn",
  under_review: "info",
  amendment_requested: "warn",
  accepted: "ok",
  utilized: "ok",
  expired: "neutral",
  closed: "neutral",
  cancelled: "neutral",
};

export const BILL_TONE: Record<BankSubmissionStatus, Tone> = {
  draft: "neutral",
  submitted: "info",
  forwarded: "info",
  accepted: "warn",
  settled: "ok",
  refused: "block",
  cancelled: "neutral",
};

export const BUCKET_TONE: Record<Bucket, Tone> = { draft: "neutral", with_bank: "info", accepted: "warn", overdue: "block", settled: "ok", closed: "neutral" };

/** Document type codes the MT700 parser and the documents module use. */
export const DOC_TYPES = ["CI", "PL", "BL", "AWB", "COO", "COO_PREF", "INS", "INSP", "COA", "PHYTO", "FUMIG", "HEALTH", "HALAL", "DGD", "SDS", "DRAFT", "BC", "SHIPPING_ADVICE", "OTHER"] as const;
export type DocType = (typeof DOC_TYPES)[number];
export const isDocType = (code: string): code is DocType => (DOC_TYPES as readonly string[]).includes(code);

/** Presentations received under an import LC: a decision is waiting (warn), accepted ones are good, refused ones block. */
export const PRESENTATION_TONE: Record<PresentationReceivedStatus, Tone> = {
  received: "warn",
  under_review: "info",
  accepted: "ok",
  refused: "block",
  payable: "info",
  paid: "ok",
  cancelled: "neutral",
};
