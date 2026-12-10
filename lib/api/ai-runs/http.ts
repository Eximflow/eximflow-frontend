import { api } from "@/lib/api/core/typed";
import type { AiRunsApi } from "./api";
import { activityPage } from "./activity";
import type { AiRunDetail, AiRunPage } from "./types";

/** AI runs over HTTP: `list_ai_runs`, `get_ai_run` and `list_ai_activity` (backend #40). */
export const httpAiRunsApi: AiRunsApi = {
  list: async (f = {}, opts = {}) =>
    (await api.get("/ai/runs", {
      query: {
        desk: f.desk ?? undefined,
        job: f.job ?? undefined,
        outcome: f.outcome ?? undefined,
        status: f.status ?? undefined,
        mode: f.mode ?? undefined,
        subject_type: f.subject_type ?? undefined,
        subject_id: f.subject_id ?? undefined,
        cursor: opts.cursor,
        limit: opts.limit,
      },
      signal: opts.signal,
    })) as AiRunPage,
  get: async (id, opts = {}) => (await api.get("/ai/runs/{ai_run_id}", { path: { ai_run_id: id }, signal: opts.signal })) as AiRunDetail,
  activity: async (type, id, opts = {}) =>
    activityPage((await api.get("/ai/activity", { query: { subject_type: type, subject_id: id, cursor: opts.cursor, limit: opts.limit }, signal: opts.signal })) as AiRunPage),
};
