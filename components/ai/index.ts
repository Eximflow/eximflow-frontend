/** AI primitives (plan §6.1–6.3): mark, labels, confidence, evidence, suggestions, drafts, activity, approvals. */
export { AiMark, AiLabel, Confidence, LOW_CONFIDENCE } from "./mark";
export { EvidenceLink, ExplainPopover, evidenceHref, type Explanation } from "./evidence";
export { SuggestionField, SuggestionMeta, type AiSuggestion, type SuggestionFieldProps, type SuggestionState } from "./suggestion";
export { DraftWithAiButton, DraftReviewDialog, type DraftWithAiButtonProps } from "./draft";
export { AiActivityItem, ApprovalCard, AutonomyBadge, type AiActivity, type ActivityKind, type ActivityOutcome, type ApprovalCardProps, type AutonomyLevel, type RiskFlag } from "./activity";
export { useAiDraft, registerDraftFixture, createAiDraft, type AiDraft, type DraftField, type DraftRequest } from "@/lib/api/ai-drafts";
export { useFormDraft, FormDraftButton, type UseFormDraftOptions, type FormDraftButtonProps } from "./form-draft";
