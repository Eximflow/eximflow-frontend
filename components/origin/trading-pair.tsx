"use client";

// ORG-01 trading pair: the exporting and importing country, when the agreement came into force for each, the valid-from
// date and the price basis the agreement measures value on. Shared by the new-worksheet dialog and the worksheet header.
import { useMemo } from "react";
import { Callout, CountryPicker, DateInput, Segmented, countryName } from "@/components/ui";
import { formatDate } from "@/lib/format";
import { useT } from "@/lib/i18n";
import { acceptedBases, editionLabel, inForceFrom, minValidFrom, missingPartyField, needsPair, notInForce, pairCountries, trimDecimal, type OriginAgreement, type PairField, type PriceBasis, type TradingPair } from "@/lib/api/origin";
import type { OriginErrorField } from "./shared";

const day = (d: string) => formatDate(d, { day: "numeric", month: "short", year: "numeric" }, "UTC");

/** The messages the form shows on its fields (a refusal from the server, or a missing country the client caught). */
export type PairErrors = Partial<Record<OriginErrorField, string>>;

/** Why the pair can't be saved yet, if it can't: a missing country, or a country the agreement isn't in force for. */
export function usePairBlock(agreement: OriginAgreement | undefined, pair: TradingPair): { missing: PairField | null; notInForce: { field: PairField; country: string } | null; blocked: boolean } {
  return useMemo(() => {
    if (!agreement) return { missing: null, notInForce: null, blocked: false };
    const missing = missingPartyField(agreement, pair);
    const off = notInForce(agreement, pair);
    return { missing, notInForce: off, blocked: !!missing || !!off };
  }, [agreement, pair]);
}

/** An info line on the agreement choice: the product rules are written in an older HS edition. */
export function EditionNote({ agreement }: { agreement: OriginAgreement | undefined }) {
  const t = useT("products");
  if (!agreement || agreement.hs_edition === "HS2022") return null;
  return (
    <Callout tone="info">
      <span data-testid="origin-edition-note">{t("origin.edition.note", { agreement: agreement.name, edition: editionLabel(agreement.hs_edition) })}</span>
    </Callout>
  );
}

export interface TradingPairFieldsProps {
  agreement: OriginAgreement | undefined;
  pair: TradingPair;
  onPair: (pair: TradingPair) => void;
  validFrom: string | null;
  onValidFrom: (day: string | null) => void;
  disabled?: boolean;
  /** Show the "choose both countries" sentence now (the dialog waits for the first attempt). */
  showRequired: boolean;
  errors?: PairErrors;
  /** The header always has a date: no "optional" marker. */
  validFromRequired?: boolean;
}

/** Exporting and importing country (the agreement's parties), "In force from" per country, and the valid-from date. */
export function TradingPairFields({ agreement, pair, onPair, validFrom, onValidFrom, disabled, showRequired, errors = {}, validFromRequired }: TradingPairFieldsProps) {
  const t = useT("products");
  const block = usePairBlock(agreement, pair);
  const only = useMemo(() => pairCountries(agreement), [agreement]);
  const min = agreement ? minValidFrom(agreement, pair) : undefined;
  const required = (field: PairField) => (showRequired && block.missing === field && agreement ? t("origin.errors.origin_trading_parties_required", { agreement: agreement.name }) : undefined);
  const placeholder = agreement ? t("origin.pair.choose") : t("origin.pair.chooseAgreement");
  const optional = !!agreement && !needsPair(agreement);
  const lines = agreement ? ([pair.exporting, pair.importing].filter(Boolean) as string[]).filter((c, i, all) => all.indexOf(c) === i).map((c) => ({ country: c, since: inForceFrom(agreement, c) })) : [];
  return (
    <div className="flex flex-col gap-3">
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <CountryPicker label={t("origin.pair.exporting")} value={pair.exporting} onChange={(v) => onPair({ ...pair, exporting: v })} only={only} disabled={disabled || !agreement} placeholder={placeholder} optional={optional} error={errors.exporting_country ?? required("exporting_country")} />
        <CountryPicker label={t("origin.pair.importing")} value={pair.importing} onChange={(v) => onPair({ ...pair, importing: v })} only={only} disabled={disabled || !agreement} placeholder={placeholder} optional={optional} error={errors.importing_country ?? required("importing_country")} />
      </div>
      {agreement &&
        lines.map(({ country, since }) =>
          since === null ? (
            <Callout key={country} tone="block">
              <span data-testid="origin-not-in-force">{t("origin.pair.notInForce", { agreement: agreement.name, country: countryName(country) })}</span>
            </Callout>
          ) : (
            <p key={country} className="m-0 text-[12.5px] text-ink-3" data-testid="origin-in-force">
              {t("origin.pair.inForce", { country: countryName(country), date: day(since) })}
            </p>
          ),
        )}
      <DateInput label={t("origin.pair.validFrom")} value={validFrom} onChange={onValidFrom} min={min} disabled={disabled} optional={!validFromRequired} error={errors.valid_from} />
    </div>
  );
}

export interface BasisFieldProps {
  agreement: OriginAgreement | undefined;
  basis: PriceBasis;
  onBasis: (basis: PriceBasis) => void;
  disabled?: boolean;
  /** "Price basis changed to ex-works for {agreement}." after the agreement changed. */
  changedNote?: string | null;
}

/** The price basis the agreement measures value on: only accepted bases, with what that means for the price. */
export function BasisField({ agreement, basis, onBasis, disabled, changedNote }: BasisFieldProps) {
  const t = useT("products");
  const bases = acceptedBases(agreement);
  const only = agreement && bases.length === 1 ? bases[0] : null;
  const uplift = agreement && bases.includes("FOB") && Number(agreement.fob_rvc_uplift_pct) > 0 ? agreement.fob_rvc_uplift_pct : null;
  return (
    <div className="flex min-w-0 flex-col gap-1.5">
      <Segmented label={t("origin.fields.basis")} value={basis} onChange={(v) => !disabled && onBasis(v)} items={bases.map((b) => ({ key: b, label: t(`origin.basis.${b}`), disabled }))} />
      {agreement && only && (
        <p className="m-0 text-[12.5px] text-ink-3" data-testid="origin-basis-hint">
          {t("origin.pair.basisOnly", { agreement: agreement.name, basis: t(`origin.pair.basisWord.${only}`) })}
        </p>
      )}
      {uplift && (
        <p className="m-0 text-[12.5px] text-ink-3" data-testid="origin-basis-hint">
          {t("origin.pair.fobUplift", { pct: trimDecimal(uplift) })}
        </p>
      )}
      {changedNote && (
        <p className="m-0 text-[12.5px] text-ink-3" role="status" data-testid="origin-basis-changed">
          {changedNote}
        </p>
      )}
    </div>
  );
}
