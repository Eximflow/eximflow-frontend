"use client";

/** Small pieces the origin tab and the worksheet page share (ORG-01). */
import { useMemo } from "react";
import { countryName, Pill } from "@/components/ui";
import { isApiError } from "@/lib/api/core/errors";
import { formatDate } from "@/lib/format";
import { useErrorText } from "@/lib/i18n/errors";
import { getLocaleContext } from "@/lib/locale-context";
import { acceptedBases, editionLabel, minValidFrom, type OriginAgreement, type OriginWorksheet, type PairField, type PriceBasis, type TradingPair } from "@/lib/api/origin";
import { useOriginAgreements } from "@/lib/api/origin/hooks";
import { useLooseT } from "@/components/products/shared";

/** What the error copy needs besides the server's `details` (which names codes and fields, not the values). */
export interface OriginErrorContext {
  agreement?: OriginAgreement;
  /** The product's HS code (the worksheet's own). */
  productHs?: string;
  /** The HS code typed in a bill-of-materials row (0-based, as `details.index`). */
  inputHs?: (index: number) => string | undefined;
  pair?: TradingPair;
}

/** The form field a refusal belongs on, so the message sits next to what to change. */
export type OriginErrorField = PairField | "valid_from";

export interface OriginProblem {
  text: string;
  code: string | null;
  field: OriginErrorField | null;
  /** For `origin_price_basis_not_accepted`: the basis to switch to. */
  useBasis: PriceBasis | null;
}

const detailString = (err: unknown, key: string): string | undefined => {
  const v = isApiError(err) ? err.problem.details?.[key] : undefined;
  return typeof v === "string" ? v : undefined;
};

/** A failed request read for the worksheet: its text (in the person's language), the field it belongs on and the fix. */
export function useOriginProblem(): (err: unknown, ctx?: OriginErrorContext) => OriginProblem {
  const lt = useLooseT("products");
  const generic = useErrorText();
  const agreements = useOriginAgreements();
  return useMemo(
    () => (err: unknown, ctx: OriginErrorContext = {}): OriginProblem => {
      const plain: OriginProblem = { text: generic(err), code: isApiError(err) ? (err.code ?? null) : null, field: null, useBasis: null };
      if (!isApiError(err) || !err.code) return plain;
      const code = err.code;
      const agreement = agreements.data?.find((a) => a.code === detailString(err, "agreement_code")) ?? ctx.agreement;
      const name = agreement?.name ?? detailString(err, "agreement_code");
      const fieldOf = (k: string): PairField | null => {
        const f = detailString(err, k);
        return f === "exporting_country" || f === "importing_country" ? f : null;
      };
      const done = (text: string, field: OriginErrorField | null = null, useBasis: PriceBasis | null = null): OriginProblem => ({ text, code, field, useBasis });
      switch (code) {
        case "origin_price_basis_not_accepted": {
          if (!agreement) break;
          const bases = acceptedBases(agreement);
          const list = new Intl.ListFormat(getLocaleContext().uiLocale, { type: "disjunction" }).format(bases.map((b) => lt(`origin.pair.basisWord.${b}`)));
          return done(lt("origin.errors.origin_price_basis_not_accepted", { agreement: name, accepted: list }), null, bases[0]);
        }
        case "origin_country_not_party": {
          const field = fieldOf("field");
          const country = field && ctx.pair ? (field === "exporting_country" ? ctx.pair.exporting : ctx.pair.importing) : "";
          if (!field || !country) break;
          return done(lt("origin.errors.origin_country_not_party", { country: countryName(country), agreement: name }), field);
        }
        case "origin_trading_parties_required":
          return done(lt("origin.errors.origin_trading_parties_required", { agreement: name }), fieldOf("field"));
        case "origin_party_not_in_force": {
          const country = detailString(err, "country") ?? "";
          const field: PairField | null = ctx.pair?.exporting === country ? "exporting_country" : ctx.pair?.importing === country ? "importing_country" : null;
          return done(lt("origin.errors.origin_party_not_in_force", { agreement: name, country: countryName(country) }), field);
        }
        case "origin_agreement_not_in_force": {
          if (!agreement) break;
          const date = minValidFrom(agreement, ctx.pair ?? { exporting: "", importing: "" });
          return done(lt("origin.errors.origin_agreement_not_in_force_from", { agreement: name, date: formatDate(date, { day: "numeric", month: "short", year: "numeric" }, "UTC") }), "valid_from");
        }
        case "origin_hs_edition_changed": {
          if (!agreement) break;
          const raw = err.problem.details?.index;
          const index = typeof raw === "number" ? raw : null;
          const hs = index === null ? ctx.productHs : ctx.inputHs?.(index);
          if (!hs) break;
          const p = { hs_code: hs, edition: editionLabel(agreement.hs_edition), agreement: name, n: (index ?? 0) + 1 };
          return done(lt(index === null ? "origin.errors.origin_hs_edition_changed" : "origin.errors.origin_hs_edition_changed_input", p));
        }
      }
      if (lt.has(`origin.errors.${code}`)) return { ...plain, text: lt(`origin.errors.${code}`) };
      return plain;
    },
    [lt, generic, agreements.data],
  );
}

/** Text for a failed request: the origin copy for the server's stable code, else the shared error copy. */
export function useOriginErrorText(): (err: unknown, ctx?: OriginErrorContext) => string {
  const problem = useOriginProblem();
  return useMemo(() => (err: unknown, ctx?: OriginErrorContext) => problem(err, ctx).text, [problem]);
}

/** "Qualifies" / "Doesn't qualify", with "Archived" for a replaced version. */
export function WorksheetPill({ worksheet: w }: { worksheet: Pick<OriginWorksheet, "result_status" | "archived_at"> }) {
  const lt = useLooseT("products");
  if (w.archived_at) return <Pill tone="neutral">{lt("origin.status.archived")}</Pill>;
  return <Pill tone={w.result_status === "pass" ? "ok" : "block"}>{lt(`origin.status.${w.result_status}`)}</Pill>;
}
