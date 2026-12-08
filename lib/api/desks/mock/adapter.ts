import { runMock } from "@/lib/api/autonomy/shared";
import type { DesksApi } from "../api";
import { deskAccuracyOverview } from "./accuracy";
import * as s from "./state";

export const mockDesksApi: DesksApi = {
  accuracy: () => runMock(() => deskAccuracyOverview()),
  desks: () => runMock(() => s.listDesks()),
  setMode: async (desk, mode) => {
    await runMock(() => s.setDeskMode(desk, mode));
  },
  cases: (f = {}, opts = {}) => runMock(() => s.listCases(f, opts.cursor, opts.limit)),
  getCase: (id) => runMock(() => s.getCase(id)),
  caseTurns: (id, opts = {}) => runMock(() => s.listTurns({ case_id: id }, opts.cursor, opts.limit)),
  deskTurns: (desk, opts = {}) => runMock(() => s.listTurns({ desk }, opts.cursor, opts.limit)),
  pause: (id, opts = {}) => runMock(() => s.pauseCase(id, opts.ifMatch)),
  resume: (id, opts = {}) => runMock(() => s.resumeCase(id, opts.ifMatch)),
  wake: (id) => runMock(() => s.wakeCase(id)),
  nextSteps: (type, id, desk) => runMock(() => s.nextSteps(type, id, desk)),
};
