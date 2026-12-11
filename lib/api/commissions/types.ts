/** Sales agents (AGT-01, BM-43): commission agreements on the agent's party record and the agent on a sales order. */
import type { Schema } from "@/lib/api/core/typed";

export type CommissionAgreement = Schema<"CommissionAgreementRead">;
export type CommissionAgreementCreate = Schema<"CommissionAgreementCreate">;
export type CommissionAgreementUpdate = Schema<"CommissionAgreementUpdate">;
export type CommissionAgreementPage = Schema<"Page_CommissionAgreementRead_">;
export type CommissionBasis = Schema<"CommissionBasis">;
export type CommissionEarnedOn = Schema<"CommissionEarnedOn">;
export type CommissionAgreementStatus = Schema<"CommissionAgreementStatus">;
export type CommissionWarning = Schema<"CommissionWarning">;
export type CommissionAccrual = Schema<"CommissionAccrualRead">;
export type CommissionAccrualPage = Schema<"Page_CommissionAccrualRead_">;
export type CommissionAccrualStatus = Schema<"CommissionAccrualStatus">;
export type CommissionSummaryRow = Schema<"CommissionSummaryRow">;
export type CommissionSettleResult = Schema<"CommissionSettleResult">;
export type SalesOrderAgentRead = Schema<"SalesOrderAgentRead">;
export type SalesOrderAgentSet = Schema<"SalesOrderAgentSet">;

/** The agreement an ambiguous 409 offers (`details.candidates`). */
export interface AgreementCandidate {
  id: string;
  name: string;
  valid_from: string;
  valid_to: string | null;
}

export const COMMISSION_BASES: readonly CommissionBasis[] = ["fob_value", "invoice_value", "fixed_per_unit", "fixed_per_order"];
export const EARNED_ON: readonly CommissionEarnedOn[] = ["payment_received", "invoice_finalised"];
export const AGREEMENT_STATUSES: readonly CommissionAgreementStatus[] = ["active", "suspended", "ended"];

/** A percentage of the order's FOB or invoice value (a rate), against a fixed amount (and currency). */
export const isRateBasis = (basis: CommissionBasis): boolean => basis === "fob_value" || basis === "invoice_value";

/** Rates and amounts come back null and `costs_visible` false for roles that don't see costs and margins. */
export const termsHidden = (a: Pick<CommissionAgreement, "costs_visible" | "hidden_fields">): boolean => !a.costs_visible || (a.hidden_fields ?? []).some((f) => f === "cost" || f === "margin");

export interface AgreementListQuery {
  agent_id?: string | null;
  status?: CommissionAgreementStatus[] | null;
  cursor?: string | null;
  limit?: number | null;
}

export const ACCRUAL_STATUSES: readonly CommissionAccrualStatus[] = ["accrued", "in_settlement", "settled", "reversed"];

export interface AccrualListQuery {
  agent_id?: string | null;
  status?: CommissionAccrualStatus | null;
  sales_order_id?: string | null;
  cursor?: string | null;
  limit?: number | null;
}

/** Commission agreements and the order's agent. Writes need `master:write` and cost visibility (403 `costs_hidden`). */
export interface CommissionsApi {
  list(query?: AgreementListQuery): Promise<CommissionAgreementPage>;
  get(id: string): Promise<CommissionAgreement>;
  create(body: CommissionAgreementCreate, opts?: { idempotencyKey?: string }): Promise<CommissionAgreement>;
  /** `ifMatch` = `etagOf(agreement)`; 412 when someone saved first. */
  update(id: string, body: CommissionAgreementUpdate, ifMatch: string): Promise<CommissionAgreement>;
  /** 409 `agreement_in_use` while an open order uses it. */
  archive(id: string, ifMatch: string): Promise<void>;
  /** Set (or with `agent_id: null` remove) the order's agent. 409 `agreement_ambiguous` carries `details.candidates`. */
  setOrderAgent(salesOrderId: string, body: SalesOrderAgentSet, ifMatch: string): Promise<SalesOrderAgentRead>;
  /** COM-01 (#144): what sales representatives earned, newest first. Needs `finance:read`; amounts are null without cost visibility. */
  listAccruals(query?: AccrualListQuery): Promise<CommissionAccrualPage>;
  /** What each representative is owed, per currency. */
  summary(query?: { agent_id?: string | null }): Promise<CommissionSummaryRow[]>;
  /**
   * One drafted payment out for owed items of one representative and one currency. Needs `finance:write`; 403 `costs_hidden`,
   * 404 `accrual_not_found`, 409 `accrual_not_settleable`, 422 `agent_mismatch` / `currency_mismatch` / `settlement_not_positive`.
   */
  settle(accrualIds: string[], opts?: { idempotencyKey?: string }): Promise<CommissionSettleResult>;
}

/** The candidates of a 409 `agreement_ambiguous`, defensively read. */
export function candidatesOf(details: Record<string, unknown> | null | undefined): AgreementCandidate[] {
  const raw = details?.candidates;
  if (!Array.isArray(raw)) return [];
  return raw
    .filter((c): c is Record<string, unknown> => !!c && typeof c === "object" && typeof (c as { id?: unknown }).id === "string")
    .map((c) => ({ id: String(c.id), name: String(c.name ?? ""), valid_from: String(c.valid_from ?? ""), valid_to: typeof c.valid_to === "string" ? c.valid_to : null }));
}
