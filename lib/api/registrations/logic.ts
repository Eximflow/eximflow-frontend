/**
 * Company registrations (SET-03, ONB-01): IEC, GSTIN, AD codes, LUT, RCMC, AEO in India; EIN, TRN, VAT,
 * EORI and the rest elsewhere. Types and validation come from the country pack (`GET /registration-types`);
 * the checks below mirror the packs' validators (`app/packs/*`) so forms answer before the server does.
 * The server stays the authority: an unknown country falls back to "format accepted, server decides".
 */
import type { Schema } from "@/lib/api/core/typed";
import { tSetup } from "@/lib/api/setup/copy";

export type Registration = Schema<"RegistrationRead">;
/** `is_primary` has a backend default (false), so callers may leave it out. */
export type RegistrationCreate = Omit<Schema<"RegistrationCreate">, "is_primary"> & { is_primary?: boolean };
export type RegistrationUpdate = Schema<"RegistrationUpdate">;
export type RegistrationType = Schema<"RegistrationTypeRead">;
export type RegistrationTypes = Schema<"RegistrationTypes">;
export type RegistrationStatus = Schema<"RegistrationStatus">;

/** Days before expiry a registration counts as "expiring" (backend `EXPIRING_WITHIN_DAYS`). */
export const EXPIRING_WITHIN_DAYS = 30;

const ALNUM36 = "0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZ";

/** Luhn over an alphabet (mod 10 for digits, mod 36 for GSTIN), check character last. */
export function luhnValid(value: string, alphabet = "0123456789"): boolean {
  const n = alphabet.length;
  let factor = 1;
  let sum = 0;
  for (let i = value.length - 1; i >= 0; i--) {
    const cp = alphabet.indexOf(value[i]);
    if (cp < 0) return false;
    let addend = factor * cp;
    factor = factor === 2 ? 1 : 2;
    addend = Math.floor(addend / n) + (addend % n);
    sum += addend;
  }
  return sum % n === 0;
}

/** The check character a GSTIN body (first 14 characters) needs. */
export function gstinCheckChar(body14: string): string {
  let factor = 2;
  let sum = 0;
  for (let i = body14.length - 1; i >= 0; i--) {
    const d = ALNUM36.indexOf(body14[i]) * factor;
    factor = factor === 2 ? 1 : 2;
    sum += Math.floor(d / 36) + (d % 36);
  }
  return ALNUM36[(36 - (sum % 36)) % 36];
}

/** Backend `normalize_tax_id`: strip spaces, dashes, dots and slashes; Arabic-Indic digits to ASCII; upper-case. */
export function normalizeTaxId(raw: string): string {
  return raw
    .replace(/[０-９]/g, (d) => String(d.charCodeAt(0) - 0xff10))
    .replace(/[٠-٩]/g, (d) => String(d.charCodeAt(0) - 0x660))
    .replace(/[۰-۹]/g, (d) => String(d.charCodeAt(0) - 0x6f0))
    .replace(/[\s\-./]+/g, "")
    .toUpperCase();
}

export type IdCheck = { ok: true; value: string; warning?: string } | { ok: false; message: string; code: "required" | "format" | "prefix" | "checksum" };

interface Rule {
  name: string;
  hint: string;
  pattern: RegExp;
  checksum?: (v: string) => boolean;
  /** Unofficial algorithms only warn. */
  checksumWarns?: boolean;
  badPrefix?: (v: string) => string | null;
  /** Keep spacing (free text registrations). */
  freeText?: boolean;
}

const PAN = "[A-Z]{3}[PCHFATBLJG][A-Z](?!0000)\\d{4}[A-Z]";
const GST_STATES = new Set([...Array.from({ length: 38 }, (_, i) => String(i + 1).padStart(2, "0")), "97"]);

const FREE = (name: string, hint: string): Rule => ({ name, hint, pattern: /^.{1,64}$/, freeText: true });

/** Registration and tax-id rules per country pack (code → rule). EU member states share the EU pack. */
const RULES: Record<string, Record<string, Rule>> = {
  IN: {
    GSTIN: {
      name: "GSTIN",
      hint: "2-digit state code, PAN, entity number, Z, check character",
      pattern: new RegExp(`^\\d{2}${PAN}[1-9A-Z]Z[0-9A-Z]$`),
      badPrefix: (v) => (GST_STATES.has(v.slice(0, 2)) ? null : v.slice(0, 2)),
      checksum: (v) => luhnValid(v, ALNUM36),
    },
    IEC: { name: "IEC", hint: "the firm's PAN", pattern: new RegExp(`^(?:${PAN}|\\d{10})$`) },
    PAN: { name: "PAN", hint: "5 letters, 4 digits, 1 letter", pattern: new RegExp(`^${PAN}$`) },
    AD_CODE: { name: "AD code", hint: "14 digits", pattern: /^\d{14}$/ },
    LUT: { name: "LUT ARN", hint: "15 characters, starting with two letters", pattern: /^[A-Z]{2}[0-9A-Z]{13}$/ },
    RCMC: FREE("RCMC", "as issued by the export promotion council"),
    AEO: FREE("AEO certificate", "certificate number as issued by CBIC"),
  },
  US: { EIN: { name: "EIN", hint: "9 digits", pattern: /^\d{9}$/ } },
  AE: { TRN: { name: "TRN", hint: "15 digits", pattern: /^\d{15}$/ } },
  KE: { PIN: { name: "KRA PIN", hint: "A or P + 9 digits + 1 letter", pattern: /^[AP]\d{9}[A-Z]$/ } },
  VN: { MST: { name: "Tax code", hint: "10 or 13 digits", pattern: /^\d{2}(?!0000000)\d{8}(?:(?!000)\d{3})?$/ } },
  CN: { USCC: { name: "USCC", hint: "18 characters", pattern: /^[0-9A-HJ-NPQRTUWXY]{2}\d{6}[0-9A-HJ-NPQRTUWXY]{10}$/ } },
  JP: { CORPORATE_NUMBER: { name: "Corporate Number", hint: "13 digits", pattern: /^\d{13}$/ } },
  ZA: { VAT: { name: "VAT number", hint: "10 digits starting with 4", pattern: /^4\d{9}$/ } },
  MA: { ICE: { name: "ICE", hint: "15 digits", pattern: /^\d{15}$/ } },
  EU: {
    VAT: { name: "VAT number", hint: "country prefix + national number", pattern: /^(?:AT|BE|BG|CY|CZ|DE|DK|EE|EL|ES|FI|FR|HR|HU|IE|IT|LT|LU|LV|MT|NL|PL|PT|RO|SE|SI|SK|XI)[0-9A-Z]{2,13}$/ },
    EORI: { name: "EORI number", hint: "EU country code + up to 15 letters or digits", pattern: /^[A-Z]{2}[0-9A-Z]{1,15}$/ },
  },
};

export const EU_MEMBERS = new Set(["AT", "BE", "BG", "CY", "CZ", "DE", "DK", "EE", "ES", "FI", "FR", "GR", "HR", "HU", "IE", "IT", "LT", "LU", "LV", "MT", "NL", "PL", "PT", "RO", "SE", "SI", "SK"]);

/** The pack a country resolves to: EU members → "EU", known packs → themselves, others → "_global". */
export function packFor(country: string): string {
  const c = country.toUpperCase();
  if (EU_MEMBERS.has(c)) return "EU";
  return c in RULES ? c : "_global";
}

/**
 * Check one registration number for a country and type. Unknown types/countries accept free text up to
 * 64 characters (the backend's generic RegistrationType), so the server has the last word.
 */
export function checkRegistrationNumber(country: string, typeCode: string, raw: string): IdCheck {
  const rule = RULES[packFor(country)]?.[typeCode.toUpperCase()] ?? FREE(typeCode, "as issued");
  const value = rule.freeText ? raw.trim().replace(/\s+/g, " ") : normalizeTaxId(raw);
  if (!value) return { ok: false, code: "required", message: tSetup("logic.registrations.required", { name: rule.name }) };
  if (!rule.pattern.test(value)) return { ok: false, code: "format", message: tSetup("logic.registrations.format", { name: rule.name, hint: rule.hint }) };
  const prefix = rule.badPrefix?.(value);
  if (prefix) return { ok: false, code: "prefix", message: tSetup("logic.registrations.prefix", { prefix, name: rule.name }) };
  if (rule.checksum && !rule.checksum(value)) {
    if (rule.checksumWarns) return { ok: true, value, warning: tSetup("logic.registrations.checksum_warn", { name: rule.name }) };
    return { ok: false, code: "checksum", message: tSetup("logic.registrations.checksum", { name: rule.name }) };
  }
  return { ok: true, value };
}

/** India: the PAN inside a GSTIN, and whether IEC and GSTIN belong to the same entity (a cross-check hint). */
export function gstinPan(gstin: string): string {
  return gstin.slice(2, 12);
}

export function iecMatchesGstin(iec: string, gstin: string): boolean {
  return /^\d{10}$/.test(iec) || gstinPan(normalizeTaxId(gstin)) === normalizeTaxId(iec);
}

function daysBetween(fromIso: string, toIso: string): number {
  return Math.round((Date.parse(`${toIso}T00:00:00Z`) - Date.parse(`${fromIso}T00:00:00Z`)) / 86_400_000);
}

/** Backend `registration_status`. `today` is a YYYY-MM-DD in the workspace time zone. */
export function registrationStatus(validFrom: string | null | undefined, validTo: string | null | undefined, today: string): { status: RegistrationStatus; days: number | null } {
  const days = validTo ? daysBetween(today, validTo) : null;
  if (validFrom && validFrom > today) return { status: "not_yet_valid", days };
  if (days !== null && days < 0) return { status: "expired", days };
  if (days !== null && days <= EXPIRING_WITHIN_DAYS) return { status: "expiring", days };
  return { status: "active", days };
}

/** Tone for the status label: colour = meaning (expired blocks, expiring warns). */
export function registrationTone(status: RegistrationStatus): "block" | "warn" | "ok" | "neutral" {
  return status === "expired" ? "block" : status === "expiring" ? "warn" : status === "active" ? "ok" : "neutral";
}

/** Form check before sending: type known, number valid, expiry present when the type expires, dates in order. */
export function validateRegistrationForm(v: Partial<RegistrationCreate>, type: RegistrationType | undefined, country: string): Record<string, string> {
  const errors: Record<string, string> = {};
  if (!v.type_code) errors.type_code = tSetup("logic.registrations.type");
  if (!v.number?.trim()) errors.number = tSetup("logic.registrations.number");
  else if (v.type_code) {
    const r = checkRegistrationNumber(country, v.type_code, v.number);
    if (!r.ok) errors.number = r.message;
  }
  if (type?.expires && !v.valid_to) errors.valid_to = tSetup("logic.registrations.expiry", { name: type.name });
  if (v.valid_from && v.valid_to && v.valid_to < v.valid_from) errors.valid_to = tSetup("logic.registrations.dates");
  return errors;
}

/** Types a company can still add: single types already held drop out; multiple ones stay. */
export function addableTypes(types: readonly RegistrationType[], held: readonly Registration[]): RegistrationType[] {
  const live = held.filter((r) => !r.archived_at);
  return types.filter((t) => t.multiple || !live.some((r) => r.type_code === t.code));
}

/** Registrations needing attention, soonest first (expired, then expiring). */
export function needsAttention(rows: readonly Registration[]): Registration[] {
  return rows
    .filter((r) => !r.archived_at && (r.status === "expired" || r.status === "expiring"))
    .sort((a, b) => (a.days_to_expiry ?? 0) - (b.days_to_expiry ?? 0));
}

/** The ids printed as the seller's on trade documents (PI, invoice). */
export function printedOnDocuments(rows: readonly Registration[]): Registration[] {
  return rows.filter((r) => !r.archived_at && r.print_on_documents && r.status !== "expired");
}
