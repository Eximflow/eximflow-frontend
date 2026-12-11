/**
 * Purser (AI-01 page and the ⌘J assist panel tab): conversations, streamed answers, citations as record chips,
 * drafts that wait in Approvals or open as forms, suggested prompts per page.
 *
 * The pre-contract module the current screen still uses lives in `./legacy` (F0 stand-in until stage 2).
 */
export type * from "./types";
export * from "./logic";
export { purserApi, httpPurser, mockPurser, type PurserApi } from "./api";
export * from "./hooks";
export { resetPurserMock, mockConversations, chunkText } from "./mock";
export { planAnswer, scenarioFor, SCENARIOS } from "./fixtures";
export * from "./access";
export * from "./languages";
