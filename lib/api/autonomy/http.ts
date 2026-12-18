/** Autonomy over HTTP: the typed client for what openapi.json publishes. */
import { etagFor } from "@/lib/api/core/etag";
import { api } from "@/lib/api/core/typed";
import { callOp } from "@/lib/api/core/ops";
import type { AutonomyApi } from "./api";
import type { Policy } from "./types";

export const httpAutonomyApi: AutonomyApi = {
  setPolicy: async (key, body, version) => (await api.put("/automations/{key}/policy", { path: { key }, body, ifMatch: version == null ? undefined : etagFor(version) })) as Policy,
  suggestions: (opts = {}) => api.get("/automations/suggestions", { signal: opts.signal }),
  readiness: (key, opts = {}) => callOp("get_automation_readiness", { path: { key }, signal: opts.signal }),
  accuracy: (opts = {}) => callOp("get_accuracy", { signal: opts.signal }),
  samples: (job, filters = {}, opts = {}) =>
    callOp("list_accuracy_samples", {
      path: { job },
      query: { verdict: filters.verdict, critical: filters.critical, reviewed: filters.reviewed, cursor: opts.cursor, limit: opts.limit },
      signal: opts.signal,
    }),
  reviewSample: (id, body) => callOp("review_accuracy_sample", { path: { sample_id: id }, body }),
  settings: (opts = {}) => callOp("get_ai_settings", { signal: opts.signal }),
  saveSettings: (body, opts) => callOp("put_ai_settings", { body, ifMatch: opts.ifMatch }),
};
