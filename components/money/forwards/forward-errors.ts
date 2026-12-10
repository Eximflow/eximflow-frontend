"use client";

// Backend (and mock) refusals for forward contracts, placed on the field they are about.
import { useCallback } from "react";
import { ApiError, fieldErrorsOf, problemCode } from "@/lib/api/core/errors";
import { useErrorText } from "@/lib/i18n/errors";
import { useMoneyT } from "../shared";

/** Error code (the API's, and the mock's older spelling) to the form field it belongs to. */
const FIELD_OF_CODE: Record<string, string> = {
  exceeds_forward_balance: "amount",
  forward_exceeds_balance: "amount",
  exceeds_payment: "amount",
  payment_currency_mismatch: "payment_id",
  forward_payment_currency: "payment_id",
  forward_rollover_date: "to_maturity",
  forward_maturity_before_booking: "maturity_date",
  cancel_reason_required: "reason",
  rollover_date: "to_maturity",
  fx_contract_dates: "maturity_date",
  fx_contract_currencies: "quote",
  fx_contract_utilise_date: "utilised_on",
  fx_contract_cancel_date: "cancelled_on",
  fx_same_currency: "quote",
  amount_precision: "amount",
};

/** Codes with a catalogue sentence for when the server sends none. */
const CATALOGUED = new Set(["exceeds_forward_balance", "payment_currency_mismatch", "exceeds_payment"]);

export interface ForwardFormErrors {
  /** Field id (the request's field name) to message. */
  fields: Record<string, string>;
  /** Everything that is not about one field. */
  general: string | null;
}

/** `fields` for what belongs to an input, `general` for the rest. `known` lists the field ids this form has. */
export function useForwardErrors(): (err: unknown, known: readonly string[]) => ForwardFormErrors {
  const t = useMoneyT();
  const errorText = useErrorText();
  return useCallback(
    (err, known) => {
      const fields: Record<string, string> = {};
      let general: string | null = null;
      if (err instanceof ApiError) {
        const code = problemCode(err.problem);
        const field = code ? FIELD_OF_CODE[code] : undefined;
        const text = err.problem.detail || (code && CATALOGUED.has(code) ? t(`forward.errors.${code as "exceeds_forward_balance"}`) : null);
        if (field && known.includes(field) && text) fields[field] = text;
        else if (field && text) general = text;
        for (const [name, msg] of Object.entries(fieldErrorsOf(err.problem))) {
          if (known.includes(name)) fields[name] ??= msg;
          else general ??= msg;
        }
        if (!Object.keys(fields).length && !general) general = errorText(err);
      } else {
        general = errorText(err);
      }
      return { fields, general };
    },
    [t, errorText],
  );
}
