"use client";

// Bank account form (SET-04, ONB-02): fields follow the bank's country (IBAN first, the local routing code, AD code in India).
import { ROUTING_TYPES, usesIban, validateBankAccountForm, type BankAccount, type BankAccountCreate, type BankAccountKind } from "@/lib/api/bank-accounts";
import type { FieldSpec, FormValues } from "@/components/patterns";
import { CountryPicker, CurrencyPicker, PartyPicker } from "@/components/ui";
import { ApiError } from "@/lib/api/core/errors"; // #367
import { fieldError, str, throwIfErrors, useSettingsT } from "../kit";

const KINDS: BankAccountKind[] = ["current", "savings", "foreign_currency", "eefc", "other"];

export function useBankFields({ bankParty = true }: { bankParty?: boolean } = {}): FieldSpec[] { // #367: onboarding passes false (no bank picker there)
  const { t, tx } = useSettingsT();
  const country = (v: FormValues) => String(v.country ?? "");
  const fields: FieldSpec[] = [
    { name: "label", label: t("bank.fields.label"), type: "text", required: true, placeholder: t("bank.placeholders.label"), help: t("bank.help.label"), span: 2 },
    {
      name: "country",
      label: t("bank.fields.country"),
      type: "custom",
      required: true,
      render: (p) => <CountryPicker id={p.id} value={p.value} onChange={(v) => p.onChange(v)} invalid={p.invalid} disabled={p.disabled} />,
    },
    {
      name: "currency",
      label: t("bank.fields.currency"),
      type: "custom",
      required: true,
      render: (p) => <CurrencyPicker id={p.id} value={p.value} onChange={(v) => p.onChange(v)} invalid={p.invalid} disabled={p.disabled} />,
    },
    { name: "bank_name", label: t("bank.fields.bankName"), type: "text", required: true, placeholder: t("bank.placeholders.bankName") },
    { name: "account_holder", label: t("bank.fields.holder"), type: "text", required: true, help: t("bank.help.holder") },
    { name: "iban", label: t("bank.fields.iban"), type: "text", required: false, hidden: (v) => !usesIban(country(v)), help: t("bank.help.iban") },
    { name: "account_number", label: t("bank.fields.accountNumber"), type: "text", hidden: (v) => usesIban(country(v)) },
    { name: "swift_bic", label: t("bank.fields.swift"), type: "text", help: t("bank.help.swift") },
    {
      name: "routing_code",
      label: t("bank.fields.routing"),
      type: "text",
      hidden: (v) => !ROUTING_TYPES[country(v)],
      help: t("bank.help.routing"),
    },
    { name: "ad_code", label: t("bank.fields.adCode"), type: "text", hidden: (v) => country(v) !== "IN", help: t("bank.help.adCode") },
    { name: "kind", label: t("bank.fields.kind"), type: "select", options: KINDS.map((k) => ({ value: k, label: tx(`bank.kinds.${k}`) })) },
    { name: "bank_address", label: t("bank.fields.bankAddress"), type: "textarea", span: 2, section: t("bank.sections.more") },
    { name: "intermediary_bank", label: t("bank.fields.intermediaryBank"), type: "text", section: t("bank.sections.more") },
    { name: "intermediary_swift", label: t("bank.fields.intermediarySwift"), type: "text", section: t("bank.sections.more") },
    { name: "is_default", label: t("bank.fields.isDefault"), type: "checkbox", span: 2, help: t("bank.help.isDefault") },
  ];
  // --- #367 bank advice chase
  if (!bankParty) return fields;
  const party: FieldSpec = {
    name: "bank_party_id",
    label: t("bank.fields.bankParty"),
    type: "custom",
    span: 2,
    section: t("bank.sections.more"),
    help: t("bank.help.bankParty"),
    render: (p) => <PartyPicker id={p.id} role="bank" value={p.value} onChange={(v) => p.onChange(v)} invalid={p.invalid} disabled={p.disabled} />,
  };
  fields.splice(fields.findIndex((f) => f.name === "is_default"), 0, party);
  return fields;
  // --- end #367
}

export function bankInitial(a: BankAccount | null, defaults: { country: string; currency: string }): FormValues {
  if (!a) return { country: defaults.country, currency: defaults.currency, kind: "current", is_default: false };
  return {
    label: a.label,
    country: a.country,
    currency: a.currency,
    bank_name: a.bank_name,
    account_holder: a.account_holder,
    iban: a.masked ? "" : (a.iban ?? ""),
    account_number: a.masked ? "" : (a.account_number ?? ""),
    swift_bic: a.swift_bic ?? "",
    routing_code: a.routing_code ?? "",
    ad_code: a.ad_code ?? "",
    kind: a.kind,
    bank_address: a.bank_address ?? "",
    intermediary_bank: a.intermediary_bank ?? "",
    intermediary_swift: a.intermediary_swift ?? "",
    is_default: a.is_default,
    bank_party_id: a.bank_party_id ?? "", // #367
  };
}

/** Form values → create body, checked with the backend's rules (IBAN mod-97, BIC country, IFSC, ABA). */
export function bankBody(v: FormValues): BankAccountCreate {
  const country = str(v.country);
  const iban = usesIban(country) ? str(v.iban) || null : null;
  const body: BankAccountCreate = {
    label: str(v.label),
    country,
    currency: str(v.currency),
    bank_name: str(v.bank_name),
    account_holder: str(v.account_holder),
    iban,
    account_number: iban ? null : str(v.account_number) || null,
    swift_bic: str(v.swift_bic) || null,
    routing_type: ROUTING_TYPES[country]?.type ?? null,
    routing_code: ROUTING_TYPES[country] ? str(v.routing_code) || null : null,
    ad_code: country === "IN" ? str(v.ad_code) || null : null,
    kind: ((str(v.kind) || "current") as BankAccountKind),
    bank_address: str(v.bank_address) || null,
    intermediary_bank: str(v.intermediary_bank) || null,
    intermediary_swift: str(v.intermediary_swift) || null,
    is_default: v.is_default === true,
  };
  // --- #367 bank advice chase: sent only when a bank is chosen (an edit clears it with an explicit null, see `bankPartyPatch`)
  if (str(v.bank_party_id)) body.bank_party_id = str(v.bank_party_id);
  // --- end #367
  throwIfErrors(validateBankAccountForm(body));
  return body;
}

// --- #367 bank advice chase
/** On edit: the bank link as the patch needs it. Nothing when unchanged, the id when chosen, `null` when cleared. */
export function bankPartyPatch(v: FormValues, current: BankAccount): { bank_party_id?: string | null } {
  const next = str(v.bank_party_id) || null;
  return next === (current.bank_party_id ?? null) ? {} : { bank_party_id: next };
}

/** The two 422s of the bank link, shown on the field ("Choose a party with the Bank role."). Other errors pass through. */
export function bankPartyError(err: unknown, message: string): unknown {
  const code = err instanceof ApiError ? err.code : undefined;
  return code === "bank_party_not_found" || code === "bank_party_role" ? fieldError("bank_party_id", message) : err;
}
// --- end #367
