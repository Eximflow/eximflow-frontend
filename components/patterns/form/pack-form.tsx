"use client";

// PackForm (plan §7): renders a country pack's field schema — labels, validation, help and the pack's own terms —
// so a new country needs data, not code. Registrations (IEC, EORI, EIN…) and tax ids (GSTIN, VAT, TRN…).
import { useMemo, useState } from "react";
import { cn } from "@/lib/cn";
import { useCountryPack, useRegistrationTypes } from "@/lib/api/me";
import { checkRegistrationNumber } from "@/lib/api/registrations/logic";
import { packCodeFor, registrationFields, taxIdFields, type PackField } from "@/lib/packs";
import { usePatternsT, type PatternsT } from "../i18n";
import { ErrorPanel, FormSkeleton } from "../states/states";
import { RecordForm, useForm, type FieldSpec, type FormValues } from "./form";

export type PackSection = "registrations" | "tax_ids";

/** A pack field plus the format check the pack declares (or a known one for common ids). */
export interface PackFieldSchema extends PackField {
  pattern?: string;
}

/**
 * Formats of common trade and tax identifiers, keyed by the pack's code. Packs may send their own `pattern`;
 * these cover the ones the API doesn't carry yet. Synthetic examples only.
 */
export const KNOWN_FORMATS: Record<string, string> = {
  IEC: "^[A-Z0-9]{10}$",
  GSTIN: "^\\d{2}[A-Z]{5}\\d{4}[A-Z][1-9A-Z]Z[0-9A-Z]$",
  PAN: "^[A-Z]{5}\\d{4}[A-Z]$",
  AD_CODE: "^\\d{14}$",
  EIN: "^\\d{2}-?\\d{7}$",
  EORI: "^[A-Z]{2}[A-Z0-9]{1,15}$",
  VAT: "^[A-Z]{2}[A-Z0-9]{2,13}$",
  TRN: "^\\d{15}$",
  KRA_PIN: "^[AP]\\d{9}[A-Z]$",
  PIN: "^[AP]\\d{9}[A-Z]$",
  CPF: "^\\d{3}\\.?\\d{3}\\.?\\d{3}-?\\d{2}$",
  VKN: "^\\d{10}$",
  DDA: "^\\d{7}$",
  MST: "^\\d{10}(-\\d{3})?$",
  CNPJ: "^\\d{2}\\.?\\d{3}\\.?\\d{3}/?\\d{4}-?\\d{2}$",
  USCC: "^[0-9A-HJ-NPQRTUWXY]{2}\\d{6}[0-9A-HJ-NPQRTUWXY]{10}$",
  RFC: "^[A-ZÑ&]{3,4}\\d{6}[A-Z0-9]{3}$",
};

function matches(pattern: string, value: string): boolean {
  try {
    return new RegExp(pattern).test(value);
  } catch {
    return true;
  }
}

/** Turn pack fields into form fields: labels from the pack, hint as help, format checks, multiple → one per line. */
export function packFields(fields: readonly PackFieldSchema[], t: PatternsT): FieldSpec[] {
  return fields.map((f) => {
    const isExpiry = f.key.endsWith(".expires_on");
    const pattern = f.pattern ?? KNOWN_FORMATS[f.key];
    const label = isExpiry ? t("pack.expiresOn", { name: f.label }) : f.label;
    const base: FieldSpec = {
      name: f.key,
      label,
      type: f.kind === "date" ? "date" : f.multiple ? "textarea" : "text",
      required: f.required,
      help: [f.hint, f.multiple ? t("pack.onePerLine") : "", f.onTradeDocuments ? t("pack.onDocuments") : ""].filter(Boolean).join(" · ") || undefined,
      autoComplete: "off",
      span: f.multiple ? 2 : 1,
      section: isExpiry ? undefined : undefined,
    };
    if (f.key === "GSTIN") base.validateOnChange = (value) => value.trim().split(/\n+/).some((v) => v.trim().length === 15);
    if (pattern && f.kind !== "date")
      base.validate = (value) => {
        const entries = f.multiple ? value.split(/\n+/).map((x) => x.trim()).filter(Boolean) : [value.trim()];
        const bad = entries.find((e) => !matches(pattern, e.toUpperCase().replace(/\s+/g, "")));
        if (bad) return t("pack.format", { field: f.label, hint: f.hint || f.label, value: bad });
        if (f.key === "GSTIN") {
          for (const entry of entries) {
            if (!entry) continue;
            const check = checkRegistrationNumber("IN", f.key, entry);
            if (!check.ok) return check.message;
          }
        }
        return null;
      };
    return base;
  });
}

/** The form fields for a country and section, from the pack metadata. */
export function usePackSchema(country: string | null | undefined, section: PackSection, opts: { required?: string[] } = {}) {
  const t = usePatternsT();
  const regs = useRegistrationTypes(section === "registrations" ? country : null);
  const pack = useCountryPack(section === "tax_ids" && country ? packCodeFor(country) : null);
  const raw: PackFieldSchema[] = useMemo(() => {
    if (section === "registrations") return regs.data ? registrationFields(regs.data.types, { required: opts.required }) : [];
    return pack.data ? taxIdFields(pack.data).map((f) => ({ ...f, required: opts.required?.includes(f.key) ?? false })) : [];
  }, [section, regs.data, pack.data, opts.required]);
  const q = section === "registrations" ? regs : pack;
  return {
    raw,
    fields: useMemo(() => packFields(raw, t), [raw, t]),
    isLoading: !!country && q.isLoading,
    error: q.error,
    refetch: q.refetch,
    packCode: packCodeFor(country),
  };
}

export interface PackFormProps {
  country: string;
  section: PackSection;
  initial?: FormValues;
  /** Codes that must be filled (the workspace's own policy, e.g. IEC for Indian exporters). */
  required?: string[];
  onSave?: (values: FormValues) => Promise<unknown>;
  saveLabel?: string;
  readOnly?: boolean;
  className?: string;
}

function PackFormInner({ fields, initial, onSave, saveLabel, readOnly }: { fields: FieldSpec[]; initial: FormValues; onSave?: PackFormProps["onSave"]; saveLabel?: string; readOnly?: boolean }) {
  const t = usePatternsT();
  const form = useForm(fields, initial);
  const [busy, setBusy] = useState(false);
  const [summary, setSummary] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);
  return (
    <form noValidate
      className="flex flex-col gap-5"
      onSubmit={async (e) => {
        e.preventDefault();
        setSummary(null);
        setSaved(false);
        if (!onSave || !form.validateAll()) return;
        setBusy(true);
        try {
          const sent = form.values;
          await onSave(normalise(sent));
          // The save's refetch may settle late: only what was sent is saved, what was typed since stays unsaved.
          form.markSaved(sent);
          setSaved(true);
        } catch (err) {
          setSummary(form.applyServerErrors(err));
        } finally {
          setBusy(false);
        }
      }}
    >
      <RecordForm fields={fields} form={form} disabled={busy || readOnly} summary={summary} />
      {onSave && !readOnly && (
        <div className="flex items-center justify-end gap-3">
          {saved && !form.dirty && (
            <span role="status" className="text-[12.5px] text-ok-ink">
              {t("common.saved")}
            </span>
          )}
          <button type="submit" disabled={busy || !form.dirty} className="h-9 rounded-control bg-ink px-3.5 text-[13px] font-medium text-on-ink disabled:opacity-50 touch:h-11">
            {busy ? t("common.saving") : (saveLabel ?? t("pack.save"))}
          </button>
        </div>
      )}
    </form>
  );
}

/** Identifiers are stored upper-case without spaces (what customs and banks expect). */
function normalise(values: FormValues): FormValues {
  const out: FormValues = {};
  for (const [k, v] of Object.entries(values)) out[k] = typeof v === "string" && !k.endsWith(".expires_on") ? v.trim().toUpperCase().replace(/[ \t]+/g, "") : v;
  return out;
}

/**
 * Renders a pack's fields for one country:
 *   <PackForm country={company.country} section="registrations" required={["IEC"]} initial={values} onSave={save} />
 */
export function PackForm({ country, section, initial = {}, required, onSave, saveLabel, readOnly, className }: PackFormProps) {
  const t = usePatternsT();
  const schema = usePackSchema(country, section, { required });
  return (
    <div data-screen="PACK-FORM" className={cn("flex flex-col gap-4", className)}>
      {schema.error ? (
        <ErrorPanel error={schema.error} onRetry={() => schema.refetch()} compact />
      ) : schema.isLoading ? (
        <FormSkeleton fields={4} />
      ) : schema.fields.length === 0 ? (
        <p className="m-0 rounded-control bg-subtle px-3 py-3 text-[13px] text-ink-3">{t("pack.nothing", { country })}</p>
      ) : (
        // Re-mount per country so values and errors don't leak between packs.
        <PackFormInner key={`${country}:${section}`} fields={schema.fields} initial={initial} onSave={onSave} saveLabel={saveLabel} readOnly={readOnly} />
      )}
    </div>
  );
}
