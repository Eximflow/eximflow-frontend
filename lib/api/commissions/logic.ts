/** Commission agreement form rules (mirrors the server's checks) and mapping of the server's codes onto fields. */
import { ApiError, apiErrorFrom } from "@/lib/api/core/errors";
import { formatMoney } from "@/lib/format";
import { cmp, isDecimal, minorUnits, round, trimDecimal } from "@/lib/api/setup/decimal";
import { isRateBasis, type CommissionBasis } from "./types";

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
