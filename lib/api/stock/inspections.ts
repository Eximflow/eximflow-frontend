/**
 * Pure helpers for quality-check records in the mock: one result row per spec parameter (empty until a result is
 * entered), the counts and the list row. The judging itself is `./judge` (the backend's rules).
 */
import type { Schema } from "@/lib/api/core/typed";
import { INSPECTION_OUTCOME_LABELS, INSPECTION_STATUS_LABELS, RESULT_OUTCOME_LABELS, RESULT_REASONS, inspectionOutcomeOf, judgeResult } from "./judge";
import { limitText } from "./logic";
import type { Inspection, InspectionResultIn, InspectionResultRead, InspectionSummary } from "./types";

type Parameter = Schema<"SpecParameterRead">;
type Counts = Schema<"ResultCounts">;

/** The parameter with no result yet (`result: null`). */
export function blankResult(p: Parameter): InspectionResultRead {
  return {
    spec_parameter_id: p.id, parameter: p.name, method: p.method, unit: p.unit, specification: limitText(p), required: p.required,
    result_id: null, result: null, result_unit: null, value: null, outcome: null, outcome_label: null, reason: null, reason_label: null,
    source: null, document_id: null, document_field_id: null, needs_review: false, reviewed_at: null, reviewed_by: null, remarks: null,
  };
}

/** One entered result, judged. `result: null` removes it. A value a person types is `manual`; `remarks` stay unless sent. */
export function withResult(row: InspectionResultRead, p: Parameter, input: InspectionResultIn, now: string, actor: string | null): InspectionResultRead {
  if (input.result === null || input.result === undefined) return blankResult(p);
  const text = input.result.trim();
  const j = judgeResult(p, text, input.unit ?? null);
  const changed = row.result !== text || (row.result_unit ?? null) !== (input.unit ?? null);
  const review = row.needs_review && !(input.confirmed || changed);
  return {
    ...row,
    result_id: row.result_id ?? `res_${p.id}`,
    result: text,
    result_unit: input.unit ?? null,
    value: j.value,
    outcome: j.outcome,
    outcome_label: RESULT_OUTCOME_LABELS[j.outcome],
    reason: j.reason,
    reason_label: j.reason ? (RESULT_REASONS[j.reason] ?? null) : null,
    source: row.source === "ai" ? "manual" : (row.source ?? "manual"),
    needs_review: review,
    reviewed_at: row.needs_review && !review ? now : row.reviewed_at,
    reviewed_by: row.needs_review && !review ? actor : row.reviewed_by,
    remarks: input.remarks !== undefined ? input.remarks : row.remarks,
  };
}

export function countsOf(results: readonly InspectionResultRead[]): Counts {
  const n = (o: string) => results.filter((r) => r.outcome === o).length;
  return { parameters: results.length, passed: n("pass"), failed: n("fail"), reported: n("reported"), not_evaluated: n("not_evaluated"), missing: results.filter((r) => r.required && r.result === null).length, needs_review: results.filter((r) => r.needs_review).length };
}

/** The inspection's outcome from its result rows. */
export function outcomeOf(results: readonly InspectionResultRead[]) {
  const outcomes = new Map(results.filter((r) => r.outcome).map((r) => [r.spec_parameter_id, r.outcome!] as const));
  return inspectionOutcomeOf(results.map((r) => ({ id: r.spec_parameter_id, required: r.required })), outcomes);
}

export function withOutcome<T extends Inspection>(i: T): T {
  const outcome = outcomeOf(i.results);
  return { ...i, outcome, outcome_label: INSPECTION_OUTCOME_LABELS[outcome], status_label: INSPECTION_STATUS_LABELS[i.status], counts: countsOf(i.results) };
}

export function summaryOf(i: Inspection): InspectionSummary {
  return {
    id: i.id, ref: i.ref, product_id: i.product_id, product_sku: i.product_sku, product_name: i.product_name, spec_id: i.spec_id, spec_grade: i.spec_grade, spec_revision: i.spec_revision,
    inspection_type: i.inspection_type, results_source: i.results_source, status: i.status, status_label: i.status_label, outcome: i.outcome, outcome_label: i.outcome_label, disposition: i.disposition,
    inspected_on: i.inspected_on, batch_number: i.batch_number, purchase_order_id: i.purchase_order_id, shipment_id: i.shipment_id, lot_id: i.lot_id, goods_receipt_id: i.goods_receipt_id,
    counts: i.counts, version: i.version, created_at: i.created_at,
  };
}
