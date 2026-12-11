"use client";

/**
 * CUS-03 the field-by-field check of a broker's checklist (backend #647): the comparison is deterministic backend
 * code (ADR 0720, no AI call). One finding per checklist field or item line, with both values, a result and the
 * person's decision; version N also says what changed since N-1.
 *
 * The generated operation ids are the expected ones: `compare_customs_checklist`, `get_customs_checklist_comparison`,
 * `decide_customs_checklist_finding` (`decide_customs_checklist` stays as is, and answers 409
 * `checklist_blocking_differences` for an approve while a blocking difference is open).
 */
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { etagFor } from "@/lib/api/core/etag";
import { callOp, opKey } from "@/lib/api/core/ops";
import type { Schema } from "@/lib/api/core/typed";
import { customsKeys } from "./hooks";

export type ChecklistComparison = Schema<"ChecklistComparisonRead">;
export type ChecklistComparisonSummary = Schema<"ChecklistComparisonSummary">;
export type ChecklistFinding = Schema<"ChecklistFindingRead">;
export type FindingDecisionIn = Schema<"FindingDecisionIn">;
export type FindingDecision = Schema<"FindingDecision">;
export type CheckResult = Schema<"CheckResult">;
export type RoundStatus = Schema<"RoundStatus">;

export const CHECK_RESULTS: readonly CheckResult[] = ["blocking", "check", "match", "not_read", "no_reference"];
export const ROUND_STATUSES: readonly RoundStatus[] = ["fixed", "still_open", "changed_unasked"];

const path = (shipment_id: string, version_no: number) => ({ shipment_id, version_no });

/** The comparison of one checklist version (`compared_at: null` and no findings until it has been compared). */
export function getChecklistComparison(shipmentId: string, versionNo: number): Promise<ChecklistComparison> {
  return callOp("get_customs_checklist_comparison", { path: path(shipmentId, versionNo) });
}

/** Compare the version with our records now (only the latest, undecided version). */
export function runChecklistComparison(shipmentId: string, versionNo: number): Promise<ChecklistComparison> {
  return callOp("compare_customs_checklist", { path: path(shipmentId, versionNo) });
}

/** Decide one blocking or worth-a-check finding; `If-Match` is the finding's version. */
export function decideChecklistFinding(shipmentId: string, versionNo: number, finding: Pick<ChecklistFinding, "id" | "version">, body: FindingDecisionIn): Promise<ChecklistFinding> {
  return callOp("decide_customs_checklist_finding", { path: { ...path(shipmentId, versionNo), finding_id: finding.id }, body, ifMatch: etagFor(finding.version) });
}

export const checklistCheckKeys = {
  comparison: (shipmentId: string, versionNo: number) => opKey("get_customs_checklist_comparison", { path: path(shipmentId, versionNo) }),
};

/** The comparison (read). The key is under `["shipments"]`, so the customs stream events refresh it too. */
export function useChecklistComparison(shipmentId: string, versionNo: number, opts: { enabled?: boolean } = {}) {
  return useQuery({ queryKey: checklistCheckKeys.comparison(shipmentId, versionNo), queryFn: () => getChecklistComparison(shipmentId, versionNo), enabled: opts.enabled ?? true });
}

/** "Compare" and "Compare again": the answer replaces the cached comparison. */
export function useCompareChecklist(shipmentId: string, versionNo: number) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: () => runChecklistComparison(shipmentId, versionNo),
    onSuccess: (c) => qc.setQueryData(checklistCheckKeys.comparison(shipmentId, versionNo), c),
  });
}

/** Decide a finding; the comparison (summary, suggested corrections) and the job are read again afterwards. */
export function useDecideFinding(shipmentId: string, versionNo: number) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ finding, body }: { finding: Pick<ChecklistFinding, "id" | "version">; body: FindingDecisionIn }) => decideChecklistFinding(shipmentId, versionNo, finding, body),
    onSettled: () => Promise.all([qc.invalidateQueries({ queryKey: checklistCheckKeys.comparison(shipmentId, versionNo) }), qc.invalidateQueries({ queryKey: customsKeys.job(shipmentId) })]),
  });
}

/** Read the comparison again (after a typed value was saved, or after a 412). */
export function useRefreshComparison(shipmentId: string, versionNo: number) {
  const qc = useQueryClient();
  return () => qc.invalidateQueries({ queryKey: checklistCheckKeys.comparison(shipmentId, versionNo) });
}
