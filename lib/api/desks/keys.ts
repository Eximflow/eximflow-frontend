/** Query keys for desks, under `["desks"]`; desk and approval events refresh them. */
import { registerStreamInvalidation } from "@/lib/api/stream/registry";
import type { DeskCaseFilters, DeskKey } from "./types";

export const desksKeys = {
  all: ["desks"] as const,
  list: () => ["desks", "list"] as const,
  accuracy: () => ["desks", "accuracy"] as const,
  cases: (f: DeskCaseFilters) => ["desks", "cases", f] as const,
  caseDetail: (id: string) => ["desks", "case", id] as const,
  caseTurns: (id: string) => ["desks", "case", id, "turns"] as const,
  deskTurns: (desk: DeskKey) => ["desks", "turns", desk] as const,
  nextSteps: (subjectType: string, subjectId: string, desk?: DeskKey | null) => ["desks", "next-steps", subjectType, subjectId, desk ?? null] as const,
};

let registered = false;

export function registerDesksStream(): void {
  if (registered) return;
  registered = true;
  registerStreamInvalidation("desk.", () => [desksKeys.all]);
  registerStreamInvalidation("ai_feature.", () => [desksKeys.all]);
}
