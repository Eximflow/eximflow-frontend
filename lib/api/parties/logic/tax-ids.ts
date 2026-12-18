/**
 * Party registrations (tax and trade ids) per country pack — the client mirror of the backend's
 * `validate_tax_ids` (party_service.py, ADR 0078) so the PackForm can check an id as it is typed.
 *
 * - The party's country picks the pack. EU member states share the EU pack (VAT + EORI); a country without a
 *   deep pack uses the global pack, which has no typed ids and keeps any id as written.
 * - `TAX` and `OTHER` are untyped ids and are kept as written (normalised) in every country.
 * - Check digits: published algorithms are errors; community ones (UNOFFICIAL) are warnings. Where this table
 *   only checks the shape the backend still runs its full check and answers 422 with the same codes.
 *
 * Display names: screens prefer the loaded pack (`useCountryPack(code).data.tax_ids`, lib/api/me) and fall back to
 * this table; the API sends no shapes or check digits, so hints and validators live only here.
 */
import type { TaxId, TaxIdRead } from "../types";
import { iso7064Mod11_10, luhnValid, mod97, weightedSum, ALNUM36 } from "./checksums";

/** A stored tax id as the API reads it back when nothing assessed it: the backend's defaults (unverified, no check). */
export const unassessedTaxId = (t: TaxId): TaxIdRead => ({ ...t, status: "unverified", check: "none" });

export type ChecksumStatus = "verified" | "unofficial" | "none";

export type TaxIdIssueCode =
  | "tax_id_required"
  | "tax_id_format"
  | "tax_id_prefix"
  | "tax_id_checksum"
  | "tax_id_type_unknown"
  | "tax_id_duplicate";

export interface TaxIdResult {
  ok: boolean;
  /** The normalised value to store (e.g. "DE811204556", "27AAPFU0939F1ZV"). */
  value: string | null;
  code?: TaxIdIssueCode;
  /** A check digit that failed on an UNOFFICIAL algorithm: saved, but worth a second look. */
  warning?: "tax_id_checksum";
  params?: Record<string, string>;
}

export interface TaxIdType {
  code: string;
  name: string;
  hint: string;
  holder: "business" | "individual" | "any";
  checksum: ChecksumStatus;
  /** Printed on trade documents (invoices, packing lists) next to the party's name. */
  onTradeDocuments: boolean;
  validate: (raw: string, country: string) => TaxIdResult;
}

export const UNTYPED_TAX_IDS = ["TAX", "OTHER"] as const;

/** Strip spaces, dashes, dots and slashes; full-width digits to ASCII; upper-case (backend `normalize_tax_id`). */
export function normalizeTaxId(raw: string): string {
  return raw
    .replace(/[０-９]/g, (d) => String(d.charCodeAt(0) - 0xff10))
    .replace(/[٠-٩]/g, (d) => String(d.charCodeAt(0) - 0x660))
    .replace(/[۰-۹]/g, (d) => String(d.charCodeAt(0) - 0x6f0))
    .replace(/[\s\-./]+/g, "")
    .toUpperCase();
}

interface CheckSpec {
  name: string;
  hint: string;
  pattern: RegExp;
  checksum?: (v: string) => boolean;
  checksumStatus?: ChecksumStatus;
  badPrefix?: (v: string) => string | null;
  normalize?: (raw: string) => string;
}

/** Shared flow: normalise → required → pattern → issued prefix → check digit (backend `check_tax_id`). */
export function checkTaxId(raw: string, spec: CheckSpec): TaxIdResult {
  const value = (spec.normalize ?? normalizeTaxId)(raw);
  if (!value) return { ok: false, value: null, code: "tax_id_required", params: { name: spec.name } };
  if (!new RegExp(`^(?:${spec.pattern.source})$`).test(value)) return { ok: false, value: null, code: "tax_id_format", params: { name: spec.name, hint: spec.hint } };
  const prefix = spec.badPrefix?.(value) ?? null;
  if (prefix !== null) return { ok: false, value, code: "tax_id_prefix", params: { name: spec.name, prefix } };
  if (spec.checksum && !spec.checksum(value)) {
    if (spec.checksumStatus === "unofficial") return { ok: true, value, warning: "tax_id_checksum", params: { name: spec.name } };
    return { ok: false, value, code: "tax_id_checksum", params: { name: spec.name } };
  }
  return { ok: true, value };
}

/** First validator that passes cleanly; else a warning-only pass; else a failure past the format stage; else the first. */
function firstValid(raw: string, country: string, ...validators: ((raw: string, country: string) => TaxIdResult)[]): TaxIdResult {
  const results = validators.map((v) => v(raw, country));
  return (
    results.find((r) => r.ok && !r.warning) ??
    results.find((r) => r.ok) ??
    results.find((r) => r.code === "tax_id_prefix" || r.code === "tax_id_checksum") ??
    results[0]
  );
}

const type = (
  code: string,
  name: string,
  hint: string,
  validate: TaxIdType["validate"],
  opts: Partial<Pick<TaxIdType, "holder" | "checksum" | "onTradeDocuments">> = {},
): TaxIdType => ({ code, name, hint, validate, holder: opts.holder ?? "business", checksum: opts.checksum ?? "none", onTradeDocuments: opts.onTradeDocuments ?? true });

/* ---------------- India ---------------- */

const PAN_HOLDERS = "PCHFATBLJG";
const PAN_BODY = `[A-Z]{3}[${PAN_HOLDERS}][A-Z](?!0000)\\d{4}[A-Z]`;
const GST_STATES = new Set([...Array.from({ length: 38 }, (_, i) => String(i + 1).padStart(2, "0")), "97"]);

export const validatePan = (raw: string) => checkTaxId(raw, { name: "PAN", hint: "5 letters, 4 digits, 1 letter", pattern: new RegExp(PAN_BODY) });
export const validateGstin = (raw: string) =>
  checkTaxId(raw, {
    name: "GSTIN",
    hint: "2-digit state code, PAN, entity number, Z, check character",
    pattern: new RegExp(`\\d{2}${PAN_BODY}[1-9A-Z]Z[0-9A-Z]`),
    badPrefix: (v) => (GST_STATES.has(v.slice(0, 2)) ? null : v.slice(0, 2)),
    checksum: (v) => luhnValid(v, ALNUM36),
    checksumStatus: "verified",
  });
const panIec = (raw: string) => checkTaxId(raw, { name: "IEC", hint: "the firm's PAN", pattern: new RegExp(PAN_BODY) });
const legacyIec = (raw: string) => checkTaxId(raw, { name: "IEC", hint: "the firm's PAN", pattern: /\d{10}/ });
export const validateIec = (raw: string, country = "IN") => firstValid(raw, country, panIec, legacyIec);

/* ---------------- United States ---------------- */

const EIN_PREFIXES = new Set(
  [[1, 6], [10, 16], [20, 27], [30, 48], [50, 68], [71, 77], [80, 88], [90, 95], [98, 99]].flatMap(([lo, hi]) =>
    Array.from({ length: hi - lo + 1 }, (_, i) => String(lo + i).padStart(2, "0")),
  ),
);
export const validateEin = (raw: string) =>
  checkTaxId(raw, { name: "EIN", hint: "9 digits, like 12-3456789", pattern: /\d{9}/, badPrefix: (v) => (EIN_PREFIXES.has(v.slice(0, 2)) ? null : v.slice(0, 2)) });

/* ---------------- Vietnam, China, Japan (published or community check digits) ---------------- */

export function mstCheckDigitOk(v: string): boolean {
  return 10 - (weightedSum(v.slice(0, 9), [31, 29, 23, 19, 17, 13, 7, 5, 3]) % 11) === Number(v[9]);
}
const mst = (raw: string) =>
  checkTaxId(raw, { name: "Tax code (MST)", hint: "10 digits, or 10 + 3 for a branch", pattern: /\d{2}(?!0000000)\d{8}(?:(?!000)\d{3})?/, checksum: mstCheckDigitOk, checksumStatus: "unofficial" });
const vnPersonal = (raw: string) => checkTaxId(raw, { name: "Tax code (MST)", hint: "12-digit personal ID", pattern: /\d{12}/ });
export const validateMst = (raw: string, country = "VN") => firstValid(raw, country, mst, vnPersonal);

const USCC_ALPHABET = "0123456789ABCDEFGHJKLMNPQRTUWXY";
export function usccCheckChar(first17: string): string {
  let total = 0;
  let w = 1;
  for (const c of first17) {
    total += USCC_ALPHABET.indexOf(c) * w;
    w = (w * 3) % 31;
  }
  return USCC_ALPHABET[(31 - (total % 31)) % 31];
}
const USCC_C = "[0-9A-HJ-NPQRTUWXY]";
export const validateUscc = (raw: string) =>
  checkTaxId(raw, { name: "Unified Social Credit Code", hint: "18 characters", pattern: new RegExp(`${USCC_C}{2}\\d{6}${USCC_C}{10}`), checksum: (v) => usccCheckChar(v.slice(0, 17)) === v[17], checksumStatus: "verified" });

export function corporateNumberCheckDigit(base12: string): number {
  const total = [...base12].reverse().reduce((sum, d, i) => sum + Number(d) * (i % 2 ? 2 : 1), 0);
  return 9 - (total % 9);
}
export const validateCorporateNumber = (raw: string) =>
  checkTaxId(raw, { name: "Corporate Number", hint: "13 digits", pattern: /[1-9]\d{12}/, checksum: (v) => corporateNumberCheckDigit(v.slice(1)) === Number(v[0]), checksumStatus: "verified" });

/* ---------------- shape-only packs (backend runs any check digit) ---------------- */

const shape = (name: string, hint: string, pattern: RegExp) => (raw: string) => checkTaxId(raw, { name, hint, pattern });

/* ---------------- European Union ---------------- */

export const EU_MEMBER_STATES = ["AT", "BE", "BG", "CY", "CZ", "DE", "DK", "EE", "ES", "FI", "FR", "GR", "HR", "HU", "IE", "IT", "LT", "LU", "LV", "MT", "NL", "PL", "PT", "RO", "SE", "SI", "SK"] as const;
const EU = new Set<string>([...EU_MEMBER_STATES, "XI"]);

const digits = (s: string) => [...s].map(Number);

/** National VAT check digits (input: the number without its prefix). Countries not listed are checked by shape only. */
const VAT_CHECKS: Record<string, { pattern: RegExp; hint: string; check?: (n: string) => boolean }> = {
  AT: { pattern: /U\d{8}/, hint: "ATU + 8 digits" },
  BE: { pattern: /[01]\d{9}/, hint: "BE + 10 digits starting 0 or 1", check: (n) => (Number(n.slice(0, -2)) + Number(n.slice(-2))) % 97 === 0 },
  BG: { pattern: /\d{9,10}/, hint: "BG + 9 or 10 digits" },
  CY: { pattern: /\d{8}[A-Z]/, hint: "CY + 8 digits + 1 letter" },
  CZ: { pattern: /\d{8,10}/, hint: "CZ + 8 to 10 digits" },
  DE: { pattern: /[1-9]\d{8}/, hint: "DE + 9 digits", check: (n) => iso7064Mod11_10(n.slice(0, 8)) === n[8] },
  DK: { pattern: /[1-9]\d{7}/, hint: "DK + 8 digits", check: (n) => weightedSum(n, [2, 7, 6, 5, 4, 3, 2, 1]) % 11 === 0 },
  EE: { pattern: /\d{9}/, hint: "EE + 9 digits" },
  EL: { pattern: /\d{9}/, hint: "EL + 9 digits" },
  ES: { pattern: /[0-9A-Z]\d{7}[0-9A-Z]/, hint: "ES + 9 characters" },
  FI: { pattern: /\d{8}/, hint: "FI + 8 digits", check: (n) => weightedSum(n, [7, 9, 10, 5, 8, 4, 2, 1]) % 11 === 0 },
  FR: { pattern: /[0-9A-HJ-NP-Z]{2}\d{9}/, hint: "FR + 2-character key + 9-digit SIREN" },
  HR: { pattern: /\d{11}/, hint: "HR + 11 digits" },
  HU: { pattern: /\d{8}/, hint: "HU + 8 digits" },
  IE: { pattern: /\d{7}[A-W][A-IW]?|\d[A-Z+*]\d{5}[A-W]/, hint: "IE + 8 or 9 characters" },
  IT: {
    pattern: /\d{11}/,
    hint: "IT + 11 digits",
    check: (n) => {
      const office = n.slice(7, 10);
      if (Number(n.slice(0, 7)) === 0 || !((office >= "001" && office <= "100") || ["120", "121", "888", "999"].includes(office))) return false;
      return luhnValid(n);
    },
  },
  LT: { pattern: /\d{9}|\d{12}/, hint: "LT + 9 or 12 digits" },
  LU: { pattern: /\d{8}/, hint: "LU + 8 digits", check: (n) => Number(n.slice(0, 6)) % 89 === Number(n.slice(6)) },
  LV: { pattern: /\d{11}/, hint: "LV + 11 digits" },
  MT: { pattern: /[1-9]\d{7}/, hint: "MT + 8 digits", check: (n) => weightedSum(n, [3, 4, 6, 7, 8, 9, 10, 1]) % 37 === 0 },
  NL: {
    pattern: /\d{9}B\d{2}/,
    hint: "NL + 9 digits + B + 2 digits",
    check: (n) => {
      if (Number(n.slice(0, 9)) === 0 || Number(n.slice(10)) === 0) return false;
      const d = digits(n.slice(0, 8));
      const bsn = (d.reduce((s, x, i) => s + (9 - i) * x, 0) - Number(n[8])) % 11 === 0;
      return bsn || mod97(`NL${n}`) === 1;
    },
  },
  PL: { pattern: /\d{10}/, hint: "PL + 10 digits", check: (n) => weightedSum(n, [6, 5, 7, 2, 3, 4, 5, 6, 7, -1]) % 11 === 0 },
  PT: { pattern: /[1-9]\d{8}/, hint: "PT + 9 digits", check: (n) => ((11 - (digits(n.slice(0, 8)).reduce((s, x, i) => s + (9 - i) * x, 0) % 11)) % 11) % 10 === Number(n[8]) },
  RO: { pattern: /[1-9]\d{1,9}/, hint: "RO + 2 to 10 digits" },
  SE: { pattern: /\d{10}01/, hint: "SE + 12 digits ending 01", check: (n) => luhnValid(n.slice(0, 10)) },
  SI: { pattern: /[1-9]\d{7}/, hint: "SI + 8 digits" },
  SK: { pattern: /\d{10}/, hint: "SK + 10 digits" },
  XI: { pattern: /\d{9}|\d{12}|GD[0-4]\d{2}|HA[5-9]\d{2}/, hint: "XI + 9 or 12 digits" },
};

export function vatPrefix(iso2: string): string {
  return iso2 === "GR" ? "EL" : iso2;
}

/** EU VAT number, stored with its VIES prefix ("DE…", "EL…"). The prefix may be left out when the country is known. */
export function validateVat(raw: string, memberState?: string): TaxIdResult {
  const value = normalizeTaxId(raw);
  if (!value) return { ok: false, value: null, code: "tax_id_required", params: { name: "VAT number" } };
  let prefix: string | null = null;
  let number = value;
  if (memberState) {
    prefix = vatPrefix(memberState.toUpperCase());
    const rule = VAT_CHECKS[prefix];
    if (!rule) return { ok: false, value: null, code: "tax_id_format", params: { name: "VAT number", hint: "country prefix + number" } };
    for (const p of new Set([prefix, memberState.toUpperCase()])) {
      if (value.startsWith(p) && new RegExp(`^(?:${rule.pattern.source})$`).test(value.slice(p.length))) {
        number = value.slice(p.length);
        break;
      }
    }
  } else {
    const head = value.slice(0, 2) === "GR" ? "EL" : value.slice(0, 2);
    if (!VAT_CHECKS[head]) return { ok: false, value: null, code: "tax_id_format", params: { name: "VAT number", hint: "country prefix + number" } };
    prefix = head;
    number = value.slice(2);
  }
  const rule = VAT_CHECKS[prefix];
  const result = checkTaxId(number, { name: `${prefix} VAT number`, hint: rule.hint, pattern: rule.pattern, checksum: rule.check, checksumStatus: "verified" });
  return result.value === null ? result : { ...result, value: `${prefix}${result.value}` };
}

const EORI_COUNTRIES = new Set<string>([...EU_MEMBER_STATES, "XI"]);
export function validateEori(raw: string, memberState?: string): TaxIdResult {
  const expected = memberState?.toUpperCase();
  return checkTaxId(raw, {
    name: "EORI number",
    hint: "country code + up to 15 letters or digits",
    pattern: /[A-Z]{2}[0-9A-Z]{1,15}/,
    badPrefix: (v) => (!EORI_COUNTRIES.has(v.slice(0, 2)) || (expected !== undefined && v.slice(0, 2) !== expected) ? v.slice(0, 2) : null),
  });
}

/* ---------------- United Kingdom, Brazil, Türkiye ---------------- */

/** UK VAT: 9 digits, weights 8…2 plus the last two digits ≡ 0 or −55 (mod 97); 12-digit branch numbers check the first 9. */
function gbVatCheck(n: string): boolean {
  const d = n.slice(0, 9);
  const total = [...d.slice(0, 7)].reduce((s, x, i) => s + Number(x) * (8 - i), 0) + Number(d.slice(7, 9));
  return total % 97 === 0 || (total + 55) % 97 === 0;
}
export const validateGbVat = (raw: string) => {
  const r = checkTaxId(normalizeTaxId(raw).replace(/^GB/, ""), { name: "UK VAT number", hint: "GB + 9 digits", pattern: /\d{9}(?:\d{3})?|GD[0-4]\d{2}|HA[5-9]\d{2}/, checksum: (v) => !/^\d/.test(v) || gbVatCheck(v), checksumStatus: "verified" });
  return r.value === null ? r : { ...r, value: `GB${r.value}` };
};
export const validateGbEori = (raw: string) =>
  checkTaxId(raw, { name: "EORI number", hint: "GB or XI + 12 digits", pattern: /(?:GB|XI)\d{12}(?:\d{3})?/, badPrefix: (v) => (["GB", "XI"].includes(v.slice(0, 2)) ? null : v.slice(0, 2)) });

/** Brazilian CNPJ/CPF check digits: Σ digit × weight mod 11; < 2 → 0, else 11 − r. */
function brCheck(body: string, weights: readonly number[]): number {
  const r = weightedSum(body, weights) % 11;
  return r < 2 ? 0 : 11 - r;
}
const CNPJ_W1 = [5, 4, 3, 2, 9, 8, 7, 6, 5, 4, 3, 2];
const CNPJ_W2 = [6, 5, 4, 3, 2, 9, 8, 7, 6, 5, 4, 3, 2];
export const validateCnpj = (raw: string) =>
  checkTaxId(raw, {
    name: "CNPJ",
    hint: "14 digits, e.g. 11.222.333/0001-81",
    pattern: /\d{14}/,
    checksum: (v) => !/^(\d)\1+$/.test(v) && brCheck(v.slice(0, 12), CNPJ_W1) === Number(v[12]) && brCheck(v.slice(0, 13), CNPJ_W2) === Number(v[13]),
    checksumStatus: "verified",
  });
export const validateCpf = (raw: string) =>
  checkTaxId(raw, {
    name: "CPF",
    hint: "11 digits, e.g. 123.456.789-09",
    pattern: /\d{11}/,
    checksum: (v) => !/^(\d)\1+$/.test(v) && brCheck(v.slice(0, 9), [10, 9, 8, 7, 6, 5, 4, 3, 2]) === Number(v[9]) && brCheck(v.slice(0, 10), [11, 10, 9, 8, 7, 6, 5, 4, 3, 2]) === Number(v[10]),
    checksumStatus: "verified",
  });

/** Turkish VKN (vergi kimlik numarası): community check digit, so a mismatch is a warning. */
export function vknCheckDigit(first9: string): number {
  let sum = 0;
  for (let i = 0; i < 9; i++) {
    const tmp = (Number(first9[i]) + 9 - i) % 10;
    if (tmp === 0) continue;
    const v = (tmp * 2 ** (9 - i)) % 9;
    sum += v === 0 ? 9 : v;
  }
  return (10 - (sum % 10)) % 10;
}
export const validateVkn = (raw: string) =>
  checkTaxId(raw, { name: "VKN", hint: "10 digits", pattern: /\d{10}/, checksum: (v) => vknCheckDigit(v.slice(0, 9)) === Number(v[9]), checksumStatus: "unofficial" });

/* ---------------- the table ---------------- */

const TAX_ID_TYPES: Record<string, TaxIdType[]> = {
  IN: [
    type("GSTIN", "GST identification number", "15 characters: state code + PAN + entity + Z + check", validateGstin, { checksum: "verified" }),
    type("IEC", "Importer-Exporter Code", "10 characters, the firm's PAN", validateIec),
    type("PAN", "Permanent Account Number", "5 letters, 4 digits, 1 letter", validatePan, { holder: "any" }),
  ],
  US: [type("EIN", "Employer Identification Number", "9 digits", validateEin)],
  GB: [
    type("VAT", "VAT registration number", "GB + 9 digits", validateGbVat, { checksum: "verified" }),
    type("EORI", "EORI number", "GB + 12 digits", validateGbEori),
  ],
  BR: [
    type("CNPJ", "CNPJ (company tax number)", "14 digits, e.g. 11.222.333/0001-81", validateCnpj, { checksum: "verified" }),
    type("CPF", "CPF (individual tax number)", "11 digits", validateCpf, { holder: "individual", checksum: "verified" }),
  ],
  TR: [type("VKN", "Tax identification number (VKN)", "10 digits", validateVkn, { checksum: "unofficial" })],
  AE: [type("TRN", "Tax Registration Number", "15 digits", shape("TRN", "15 digits", /\d{15}/))],
  VN: [type("MST", "Tax code (Mã số thuế)", "10 or 13 digits; 12 for individuals", validateMst, { holder: "any", checksum: "unofficial" })],
  KE: [type("PIN", "KRA Personal Identification Number", "A or P + 9 digits + 1 letter", shape("KRA PIN", "A or P, 9 digits, 1 letter", /[AP]\d{9}[A-Z]/), { holder: "any" })],
  CN: [type("USCC", "Unified Social Credit Code", "18 characters", validateUscc, { checksum: "verified" })],
  JP: [type("CORPORATE_NUMBER", "Corporate Number", "13 digits", validateCorporateNumber, { checksum: "verified" })],
  BD: [
    type("BIN", "Business Identification Number (VAT)", "13 digits (9 + 4)", shape("BIN", "13 digits (9 + 4)", /\d{9}(?:\d{4})?/)),
    type("ETIN", "e-TIN (taxpayer identification number)", "12 digits", shape("e-TIN", "12 digits", /\d{12}/), { holder: "any" }),
  ],
  CA: [type("BN", "Business Number", "9 digits (+ program account)", shape("BN", "9 digits (+ program account)", /\d{9}(?:[A-Z]{2}\d{4})?/), { checksum: "unofficial" })],
  EG: [type("TRN", "Tax registration number", "9 digits", shape("TRN", "9 digits", /\d{9}/), { holder: "any" })],
  ID: [type("NPWP", "Taxpayer identification number (NPWP)", "16 digits", shape("NPWP", "16 digits", /\d{15,16}/), { holder: "any", checksum: "unofficial" })],
  KR: [type("BRN", "Business registration number", "10 digits", shape("BRN", "10 digits", /\d{3}(?!00)\d{2}(?!0000)\d{4}\d/), { checksum: "unofficial" })],
  MA: [type("ICE", "Identifiant Commun de l'Entreprise", "15 digits", shape("ICE", "15 digits", /\d{15}/), { checksum: "verified" })],
  MX: [type("RFC", "Registro Federal de Contribuyentes", "12 (company) or 13 (individual) characters", shape("RFC", "12 or 13 characters", /[A-Z&Ñ]{3,4}\d{6}[0-9A-Z]{3}/), { holder: "any", checksum: "unofficial" })],
  NG: [type("TAX_ID", "Tax ID (formerly TIN)", "10 to 13 digits", shape("Tax ID", "10 to 13 digits", /\d{10,13}/), { holder: "any" })],
  TH: [type("TIN", "Tax identification number", "13 digits", shape("TIN", "13 digits", /[0-8]\d{12}/), { holder: "any", checksum: "verified" })],
  ZA: [
    type("VAT", "VAT registration number", "10 digits starting with 4", shape("VAT number", "10 digits starting with 4", /4\d{9}/), { checksum: "unofficial" }),
    type("INCOME_TAX", "Income tax reference number", "10 digits", shape("Income tax number", "10 digits", /[01239]\d{9}/), { holder: "any", checksum: "verified" }),
  ],
};

const EU_TYPES: TaxIdType[] = [
  type("VAT", "VAT identification number", "country prefix + national number", (raw, country) => validateVat(raw, country), { holder: "any", checksum: "verified" }),
  type("EORI", "EORI number", "country code + up to 15 letters or digits", (raw, country) => validateEori(raw, country === "GR" ? "GR" : country), { holder: "any" }),
];

/** The pack a country resolves to: its own code, "EU" for member states (and XI), or "_global". */
export function packFor(country: string | null | undefined): string {
  const c = (country ?? "").trim().toUpperCase();
  if (!c) return "_global";
  if (EU.has(c)) return "EU";
  return TAX_ID_TYPES[c] ? c : "_global";
}

/** Typed ids the party's country pack knows, in the pack's order (empty for the global pack). */
export function taxIdTypesFor(country: string | null | undefined): TaxIdType[] {
  const pack = packFor(country);
  if (pack === "EU") return EU_TYPES;
  return TAX_ID_TYPES[pack] ?? [];
}

export function isUntypedTaxId(code: string): boolean {
  return (UNTYPED_TAX_IDS as readonly string[]).includes(code.trim().toUpperCase());
}

/** Check one id for a party in `country`. */
export function validateTaxId(country: string, entry: { type: string; value: string }): TaxIdResult & { type: string } {
  const kind = entry.type.trim().toUpperCase();
  const types = taxIdTypesFor(country);
  if (isUntypedTaxId(kind) || (types.length === 0)) {
    const value = normalizeTaxId(entry.value) || entry.value.trim();
    return value ? { ok: true, value, type: kind } : { ok: false, value: null, code: "tax_id_required", type: kind, params: { name: kind } };
  }
  const t = types.find((x) => x.code === kind);
  if (!t) return { ok: false, value: null, type: kind, code: "tax_id_type_unknown", params: { type: kind, allowed: [...types.map((x) => x.code), ...UNTYPED_TAX_IDS].join(", ") } };
  return { ...t.validate(entry.value, country.toUpperCase()), type: t.code };
}

export interface TaxIdIssue {
  index: number;
  field: "type" | "value";
  code: TaxIdIssueCode;
  params?: Record<string, string>;
}

/**
 * Validate a party's whole list (create, update, or a country change): every id checked by the pack, duplicates
 * of the same type refused. Returns the normalised list to send, the blocking issues and the warnings.
 */
export function validateTaxIds(country: string, entries: readonly { type: string; value: string }[]) {
  const out: { type: string; value: string }[] = [];
  const issues: TaxIdIssue[] = [];
  const warnings: TaxIdIssue[] = [];
  const seen = new Set<string>();
  entries.forEach((entry, index) => {
    const r = validateTaxId(country, entry);
    if (!r.ok || r.value === null) {
      issues.push({ index, field: r.code === "tax_id_type_unknown" ? "type" : "value", code: r.code ?? "tax_id_format", params: r.params });
      return;
    }
    const key = `${r.type}:${r.value}`;
    if (seen.has(key)) {
      issues.push({ index, field: "value", code: "tax_id_duplicate", params: { type: r.type } });
      return;
    }
    seen.add(key);
    if (r.warning) warnings.push({ index, field: "value", code: r.warning, params: r.params });
    out.push({ type: r.type, value: r.value });
  });
  return { taxIds: out, issues, warnings, ok: issues.length === 0 };
}

/** English text for an issue (the catalogue `parties.taxIds.issues.<code>` carries the same with placeholders). */
export function taxIdIssueText(code: TaxIdIssueCode, params: Record<string, string> = {}): string {
  switch (code) {
    case "tax_id_required":
      return `Enter the ${params.name ?? "id"}.`;
    case "tax_id_format":
      return `This ${params.name ?? "id"} doesn't have the right shape (${params.hint ?? "check it"}).`;
    case "tax_id_prefix":
      return `A ${params.name ?? "id"} can't start with ${params.prefix ?? "that"}.`;
    case "tax_id_checksum":
      return `The check digit of this ${params.name ?? "id"} doesn't match. Check for a typo.`;
    case "tax_id_type_unknown":
      return `${params.type ?? "This id"} isn't an id this country uses. Use one of: ${params.allowed ?? "TAX, OTHER"}.`;
    case "tax_id_duplicate":
      return `This ${params.type ?? "id"} is already on the list.`;
  }
}

/** Only ids printed on trade documents, in pack order (invoice header, packing list). */
export function tradeDocumentIds(country: string, taxIds: readonly { type: string; value: string }[]): { type: string; name: string; value: string }[] {
  const types = taxIdTypesFor(country);
  const order = (code: string) => {
    const i = types.findIndex((t) => t.code === code);
    return i === -1 ? types.length : i;
  };
  return [...taxIds]
    .filter((t) => types.find((x) => x.code === t.type)?.onTradeDocuments ?? true)
    .sort((a, b) => order(a.type) - order(b.type))
    .map((t) => ({ type: t.type, name: types.find((x) => x.code === t.type)?.name ?? t.type, value: t.value }));
}
