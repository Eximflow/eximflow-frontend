"use client";

// INS-01 error copy: the backend's stable `code` for each refusal gets its own sentence; a 412 (someone saved
// first) offers a reload; anything else falls back to the shared error text.
import { useCallback } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { apiErrorFrom, isApiError } from "@/lib/api/core/errors";
import { useT } from "@/lib/i18n";
import { useErrorText } from "@/lib/i18n/errors";
import { riskKeys } from "@/lib/api/risk";

export const INSURANCE_ERROR_CODES = [
  "policy_terms_mismatch",
  "policy_currency_mismatch",
  "policy_no_taken",
  "policy_in_use",
  "declaration_exists",
  "policy_not_marine",
  "policy_not_valid_on_date",
  "freight_required",
  "declaration_currency_mismatch",
  "certificate_no_required",
  "declaration_transition_invalid",
] as const;
export type InsuranceErrorCode = (typeof INSURANCE_ERROR_CODES)[number];

const KNOWN = new Set<string>(INSURANCE_ERROR_CODES);

export function insuranceErrorCode(err: unknown): InsuranceErrorCode | null {
  return isApiError(err) && err.code && KNOWN.has(err.code) ? (err.code as InsuranceErrorCode) : null;
}

/** `text(err)` for any thrown value, `stale(err)` for a 412, `reload()` to refetch policies and declarations. */
export function useInsuranceError() {
  const t = useT("risk");
  const errorText = useErrorText();
  const qc = useQueryClient();
  const text = useCallback(
    (err: unknown) => {
      const code = insuranceErrorCode(err);
      return code ? t(`insurance.errors.${code}`) : errorText(err);
    },
    [t, errorText],
  );
  const stale = useCallback((err: unknown) => isApiError(err, "precondition_failed"), []);
  const reload = useCallback(() => Promise.all([qc.invalidateQueries({ queryKey: riskKeys.policies }), qc.invalidateQueries({ queryKey: riskKeys.declarations })]), [qc]);
  /** The same error with our sentence as its detail (status unchanged), for dialogs that print the detail themselves. */
  const present = useCallback((err: unknown) => (isApiError(err) && insuranceErrorCode(err) ? apiErrorFrom({ ...err.problem, detail: text(err) }) : err), [text]);
  return { text, stale, reload, present };
}
