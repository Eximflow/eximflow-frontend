/** Commission agreement form rules (mirrors the server's checks) and mapping of the server's codes onto fields. */
import { ApiError, apiErrorFrom } from "@/lib/api/core/errors";
import { formatMoney } from "@/lib/format";
import { add, cmp, isDecimal, isNegative, minorUnits, round, trimDecimal } from "@/lib/api/setup/decimal";
import { isRateBasis, type CommissionAccrual, type CommissionBasis } from "./types";

export type AgreementIssueCode =
  | "name_required"
  | "valid_from_required"
  | "dates_order"
  | "rate_required"
  | "rate_range"
  | "amount_required"
  | "amount_range"
  | "currency_required"
  | "country_invalid";

export interface AgreementIssue {
  field: string;
  code: AgreementIssueCode;
}

export interface AgreementValues {
  name: string;
  basis: CommissionBasis | "";
  rate_pct: string;
  amount: string;
  currency: string;
  valid_from: string;
  valid_to: string;
  scope_countries: string[];
}

/** What is wrong before anything is sent; the server checks the same things again. */
export function validateAgreement(v: AgreementValues): AgreementIssue[] {
  const out: AgreementIssue[] = [];
  if (!v.name.trim()) out.push({ field: "name", code: "name_required" });
  if (!v.valid_from) out.push({ field: "valid_from", code: "valid_from_required" });
  else if (v.valid_to && v.valid_to < v.valid_from) out.push({ field: "valid_to", code: "dates_order" });
  if (v.basis && isRateBasis(v.basis)) {
    if (!v.rate_pct.trim()) out.push({ field: "rate_pct", code: "rate_required" });
    else if (!isDecimal(v.rate_pct) || cmp(v.rate_pct, 0) <= 0 || cmp(v.rate_pct, 100) > 0) out.push({ field: "rate_pct", code: "rate_range" });
  } else if (v.basis) {
    if (!v.amount.trim()) out.push({ field: "amount", code: "amount_required" });
    else if (!isDecimal(v.amount) || cmp(v.amount, 0) <= 0) out.push({ field: "amount", code: "amount_range" });
    if (!v.currency) out.push({ field: "currency", code: "currency_required" });
  }
  if (v.scope_countries.some((c) => !/^[A-Za-z]{2}$/.test(c))) out.push({ field: "scope_countries", code: "country_invalid" });
  return out;
}

/** Fields the server's 422 codes belong to (`basis_fields_invalid` depends on the basis chosen). */
export function fieldForCode(code: string | undefined, basis: CommissionBasis | ""): string | null {
  switch (code) {
    case "basis_fields_invalid":
      return basis && isRateBasis(basis) ? "rate_pct" : "amount";
    case "amount_precision":
      return "amount";
    case "currency_invalid":
      return "currency";
    case "agreement_dates":
      return "valid_to";
    case "scope_buyer_invalid":
      return "scope_buyer_ids";
    case "scope_country_invalid":
      return "scope_countries";
    case "party_role_mismatch":
    case "agent_not_found":
      return "agent_id";
    default:
      return null;
  }
}

/**
 * The server answers these 422s with a code and a message but no field path. Put them on the field so the form
 * shows them there; everything else passes through unchanged.
 */
export function withFieldError(err: unknown, basis: CommissionBasis | ""): unknown {
  if (!(err instanceof ApiError) || err.kind !== "validation") return err;
  const field = fieldForCode(err.code, basis);
  if (!field || Object.keys(err.fieldErrors).length) return err;
  return apiErrorFrom({ ...err.problem, errors: [{ loc: ["body", field], msg: err.message, type: err.code ?? "invalid" }] });
}

/**
 * The value a term is shown as: the rate without trailing zeros ("2.5000" -> "2.5" %), a per-order amount at its
 * currency's minor units, a per-unit amount without trailing zeros but with at least two decimals ("0.0150" -> "0.015").
 * Null when the terms are hidden from this role.
 */
export function termValue(a: { basis: CommissionBasis; rate_pct: string | null; amount: string | null; currency: string | null }): string | null {
  if (isRateBasis(a.basis)) return a.rate_pct === null ? null : trimDecimal(a.rate_pct);
  if (a.amount === null) return null;
  const currency = a.currency ?? "";
  const decimals = a.basis === "fixed_per_order" ? minorUnits(currency) : Math.max(2, (trimDecimal(a.amount).split(".")[1] ?? "").length);
  return formatMoney({ amount: round(a.amount, decimals), currency }, { decimals });
}

// ---------------------------------------------------------------- COM-01 commissions payable (#144)

/** Why an item exists when it isn't an ordinary earning: commission taken back, or a credit note that changed. */
export type ReversalReason = "credit_note" | "credit_note_changed" | "invoice_cancelled" | "allocation_reversed" | "other";

/**
 * A negative item (a credit note, a cancelled invoice or an undone receipt took commission back) or one marked
 * reversed; a positive credit-note item reads "changed". When amounts are hidden (`amount` null) the sign is unknown,
 * but the backend books `credit_note`, `invoice_cancelled` and `allocation_reversed` items only as negatives, so those
 * events still name their reason. `credit_note_adjusted` can have either sign: nothing is said while it is hidden.
 */
export function reversalReason(a: Pick<CommissionAccrual, "amount" | "status" | "source_event">): ReversalReason | null {
  const e = a.source_event;
  if (a.amount === null) {
    if (e === "credit_note" || e === "invoice_cancelled" || e === "allocation_reversed") return e;
    return a.status === "reversed" ? "other" : null;
  }
  const negative = isNegative(a.amount);
  if (!negative && a.status !== "reversed") return e === "credit_note_adjusted" ? "credit_note_changed" : null;
  if (e === "credit_note" || e === "credit_note_adjusted") return "credit_note";
  if (e === "invoice_cancelled" || e === "allocation_reversed") return e;
  return "other";
}

/**
 * The credit note that took an item back (BE #1032): its number, and where to open it. Credit notes have no screen of
 * their own, they sit on the invoice's Notes tab, so the link goes there. `href` is null when the id or the invoice is
 * unknown or the person can't open invoices (`finance:read`); the whole result is null when the backend names no credit note.
 */
export function reversingNote(
  a: Pick<CommissionAccrual, "invoice_id" | "reversed_by_note_id" | "reversed_by_note_number">,
  canOpen: boolean,
): { number: string; href: string | null } | null {
  const number = a.reversed_by_note_number?.trim();
  if (!number) return null;
  return { number, href: canOpen && a.reversed_by_note_id && a.invoice_id ? `/payments/invoices/${a.invoice_id}?tab=notes` : null };
}

export type SettleBlock = "hidden" | "notOwed" | "representative" | "currency" | "total";

/**
 * Whether a selection can be settled, in the backend's check order (cost visibility, owed only, one representative, one
 * currency, a positive total): the first reason it can't, or null. The server checks the same again (403 `costs_hidden`,
 * 409 `accrual_not_settleable`, 422 `agent_mismatch` / `currency_mismatch` / `settlement_not_positive`).
 */
export function settleBlock(rows: readonly CommissionAccrual[]): SettleBlock | null {
  if (rows.length === 0) return "total";
  if (rows.some((r) => !r.costs_visible || r.amount === null)) return "hidden";
  if (rows.some((r) => r.status !== "accrued")) return "notOwed";
  if (new Set(rows.map((r) => r.agent_id)).size > 1) return "representative";
  if (new Set(rows.map((r) => r.currency)).size > 1) return "currency";
  if (cmp(add(...rows.map((r) => r.amount as string)), 0) <= 0) return "total";
  return null;
}

/** The total of settled items (one currency): what the drafted payment is for. */
export function settleTotal(rows: readonly Pick<CommissionAccrual, "amount">[]): string {
  return add(...rows.map((r) => r.amount ?? "0"));
}
