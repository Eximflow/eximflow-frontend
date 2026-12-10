/** Autonomy in mock mode: the in-memory state behind the same interface as http. */
import { runMock } from "../shared";
import type { AutonomyApi } from "../api";
import * as s from "./state";

export const mockAutonomyApi: AutonomyApi = {
  setPolicy: (key, body) => runMock(() => s.putPolicy(key, body)),
  suggestions: () => runMock(() => s.listSuggestions()),
  readiness: (key) => runMock(() => s.readiness(key)),
  accuracy: () => runMock(() => s.accuracyOverview()),
  samples: (job, filters = {}, opts = {}) => runMock(() => s.listSamples(job, filters, opts.cursor, opts.limit)),
  reviewSample: (id, body) => runMock(() => s.reviewSample(id, body)),
  settings: () => runMock(() => s.getSettings()),
  saveSettings: (body, opts) => runMock(() => s.putSettings(body, opts.ifMatch)),
};
