/**
 * Documents and templates (Group I): received and generated documents, versions, the data editor, finalise/revise,
 * field review with evidence and AI reading, the document check and consistency view, required documents, templates
 * and buyer variants, document sets and courier dispatches.
 *
 *   import { useDocument, useFinalizeDocument, documentsApi, type DocumentRead } from "@/lib/api/documents";
 *   import { canFinalize, evidenceBoxes, pickTemplate } from "@/lib/api/documents/logic";
 *
 * The pre-contract layer the current Documents screens still use lives in `./legacy` until stage 2 replaces them.
 */
export type * from "./types";
export type { DocumentsApi, WriteOpts, ListOpts, ReadOpts } from "./api";
export { documentsApi } from "./adapter";
export { httpDocumentsApi } from "./http";
export { mockDocumentsApi } from "./mock/adapter";
export { resetDocumentsMock, settleMockExtractions, MOCK_IDS as DOCUMENTS_MOCK_IDS } from "./mock/state";
export { documentsKeys, documentEventKeys, invalidateForDocumentEvent, registerDocumentsStream, type DocumentPart, type DocumentStreamEvent } from "./keys";
export * from "./hooks";
export { recordsApi, type RecordKind, type RecordBrief, type PartyBrief, type PartyRole, type ContactBrief } from "./records";
export * from "./records-hooks";
export * from "./template-sample";
