/** Quotations (QUO-01…QUO-09): interface, adapters, hooks and pure logic. */
export type * from "./api";
export { quotationsApi, quotationsMock, registerQuotationMockOps, responseOutcome } from "./mock";
export { quotationsHttp, MessageStillQueuedError } from "./http";
export * from "./hooks";
export * from "./logic";
export { applyDraft, draftConfidence, requestAiDraft, type AiDraft, type AiDraftField, type QuotationDraftPayload } from "@/lib/api/sales/ai-drafts";
