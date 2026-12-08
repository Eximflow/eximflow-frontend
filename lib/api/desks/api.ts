import type { CallOpts, PageOpts, WriteOpts } from "@/lib/api/autonomy/shared";
import type { DeskAccuracyOverview, DeskCase, DeskCaseFilters, DeskCasePage, DeskKey, DeskRead, DeskTurn, DeskTurnPage, FeatureMode, NextSteps } from "./types";

/** Desks (plan §6.5, AI-10/AI-11). Only `accuracy` is mock-only (see types.ts). */
export interface DesksApi {
  /** Mock-only: accuracy of the desk planners and the jobs they use (the backend measures neither as desks yet). */
  accuracy(opts?: CallOpts): Promise<DeskAccuracyOverview>;
  desks(opts?: CallOpts): Promise<DeskRead[]>;
  setMode(desk: DeskKey, mode: FeatureMode): Promise<void>;
  cases(filters?: DeskCaseFilters, opts?: PageOpts): Promise<DeskCasePage>;
  getCase(id: string, opts?: CallOpts): Promise<DeskCase>;
  caseTurns(caseId: string, opts?: PageOpts): Promise<DeskTurnPage>;
  deskTurns(desk: DeskKey, opts?: PageOpts): Promise<DeskTurnPage>;
  pause(caseId: string, opts?: WriteOpts): Promise<DeskCase>;
  resume(caseId: string, opts?: WriteOpts): Promise<DeskCase>;
  wake(caseId: string): Promise<DeskTurn>;
  /** The deterministic "Next steps" of a shipment, invoice or enquiry. */
  nextSteps(subjectType: "shipment" | "invoice" | "requirement", subjectId: string, desk?: DeskKey | null, opts?: CallOpts): Promise<NextSteps>;
}
