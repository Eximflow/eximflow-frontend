/**
 * AI activity and runs (plan §6.6): the runs list, run detail, and every record's AI activity feed.
 * Served by list_ai_runs, get_ai_run and list_ai_activity (see types.ts).
 */
export type * from "./types";
export { activityFromRun, activityPage } from "./activity";
export type { AiRunsApi } from "./api";
export { aiRunsApi } from "./adapter";
export { httpAiRunsApi } from "./http";
export { mockAiRunsApi } from "./mock/adapter";
export { resetAiRunsMock, outcomeFromApproval } from "./mock/state";
export { aiRunsKeys, registerAiRunsStream } from "./keys";
export * from "./logic";
export * from "./hooks";
