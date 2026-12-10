/** The origin-worksheets domain's interface (ORG-01). */
import type { WriteOptions } from "@/lib/api/products/api";
import type { OriginAgreement, OriginWorksheet, OriginWorksheetCreate, OriginWorksheetPage, OriginWorksheetQuery, OriginWorksheetUpdate } from "./types";

export type { WriteOptions };

export interface OriginApi {
  agreements(signal?: AbortSignal): Promise<OriginAgreement[]>;
  list(productId: string, query?: OriginWorksheetQuery, signal?: AbortSignal): Promise<OriginWorksheetPage>;
  get(id: string, signal?: AbortSignal): Promise<OriginWorksheet>;
  /** 422 origin_agreement_unknown / origin_input_currency_mismatch. */
  create(productId: string, body: OriginWorksheetCreate, opts?: WriteOptions): Promise<OriginWorksheet>;
  /** Recomputes the result. On a confirmed worksheet it archives that one and answers with the new revision (`supersedes_id`). */
  update(id: string, body: OriginWorksheetUpdate, version: number): Promise<OriginWorksheet>;
  /** Locks a passing worksheet (409 origin_worksheet_not_passing / origin_worksheet_confirmed). */
  confirm(id: string, version: number): Promise<OriginWorksheet>;
}
