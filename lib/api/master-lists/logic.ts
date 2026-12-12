/**
 * Master lists (SET-10): checks for the workspace's own units, package types and places.
 * Checks return problem codes; screens translate them (`lists.master.problems.<code>`) and the mock
 * server answers with the English copy in `PROBLEM_COPY`.
 */
import { isApiError } from "@/lib/api/core/errors";
import type { MasterEntry, MasterEntryInput, MasterListKind, PlaceKind, UnitKind } from "./api";

export const MASTER_KINDS: MasterListKind[] = ["units", "package_types", "ports"];
export const UNIT_KINDS: UnitKind[] = ["weight", "volume", "length", "area", "count", "packaging"];
export const PLACE_KINDS: PlaceKind[] = ["icd", "cfs", "terminal", "warehouse", "border"];

export type MasterProblem =
  | "code_required"
  | "code_format"
  | "package_code_format"
  | "package_code_too_long"
  | "port_code_format"
  | "port_code_country"
  | "code_standard"
  | "name_required"
  | "unit_kind_required"
  | "base_required"
  | "base_kind"
  | "factor_positive"
  | "dimension_positive"
  | "country_required"
  | "place_kind_required"
  | "nearest_port_format";

export const PROBLEM_COPY: Record<MasterProblem, string> = {
  code_required: "Enter a code.",
  code_format: "Use 2 to 6 capital letters or digits.",
  package_code_format: "Use 2 to 8 capital letters, digits, _ or -, starting with a letter or digit.",
  package_code_too_long: "A package type code can be at most 8 characters.",
  port_code_format: "Use five characters: the country code and three letters or digits 2–9.",
  port_code_country: "The code starts with the place's country code.",
  code_standard: "That code is in the standard list already. Pick it there, or choose another code.",
  name_required: "Give it a name.",
  unit_kind_required: "Choose what the unit measures.",
  base_required: "Choose the standard unit it converts to.",
  base_kind: "Convert to a standard unit of the same kind.",
  factor_positive: "Enter a number above zero.",
  dimension_positive: "Enter a number above zero, or leave it empty.",
  country_required: "Choose the country.",
  place_kind_required: "Choose what kind of place it is.",
  nearest_port_format: "Use the port's UN/LOCODE, like INNSA.",
};

// custom package types and places
/** The longest code a record can hold for a package type (the package columns are 8 characters). */
export const PACKAGE_CODE_MAX = 8;
const PACKAGE_CODE_CHARS = /^[A-Z0-9][A-Z0-9_-]+$/;

/** A package-type entry whose code is too long for packing, cargo and packing-list rows (older entries had up to 16). */
export function packageCodeTooLong(code: string): boolean {
  return code.length > PACKAGE_CODE_MAX;
}

/** What the server says when a unit, package type or place is still used by records (409 `in_use`). */
export interface InUse {
  /** How many records use it. */
  count: number;
  /** Guarded fields that the change touched (edit only; empty on archive). */
  fields: string[];
  /** The server's own sentence, with the count in it. */
  detail: string;
}

export function inUseOf(err: unknown): InUse | null {
  if (!isApiError(err, "conflict") || err.code !== "in_use") return null;
  const d = err.problem.details ?? {};
  const count = typeof d.count === "number" ? d.count : Number(d.count ?? 0) || 0;
  const fields = Array.isArray(d.fields) ? d.fields.filter((f): f is string => typeof f === "string") : [];
  return { count, fields, detail: err.problem.detail ?? err.message };
}

/** True when a 422 carries the server's `package_type_code_too_long` on the code. */
export function isCodeTooLongError(err: unknown): boolean {
  return isApiError(err, "validation") && (err.problem.errors ?? []).some((i) => i.type === "package_type_code_too_long");
}

/** A create/edit body as the form or the mock holds it: any field may be absent or null. */
export type MasterDraft = { [K in keyof MasterEntryInput]?: MasterEntryInput[K] | null };

const POSITIVE = /^(?:0|[1-9]\d{0,11})(?:\.\d{1,6})?$/;
const isPositive = (v: string) => POSITIVE.test(v) && /[1-9]/.test(v);

/** Uppercase code without spaces, as the server stores it. */
export function normaliseCode(code: string): string {
  return code.replace(/\s+/g, "").toUpperCase();
}

/** Field → problem for one entry. `standard` holds the codes of the standard list for that kind (units: code → unit kind). */
export function masterEntryProblems(kind: MasterListKind, v: MasterDraft, standard: { codes?: ReadonlySet<string>; unitKinds?: ReadonlyMap<string, UnitKind> } = {}): Partial<Record<keyof MasterEntryInput, MasterProblem>> {
  const e: Partial<Record<keyof MasterEntryInput, MasterProblem>> = {};
  const code = normaliseCode(v.code ?? "");
  if (!code) e.code = "code_required";
  else if (kind === "ports") {
    if (!/^[A-Z]{2}[A-Z2-9]{3}$/.test(code)) e.code = "port_code_format";
    else if (v.country_code && code.slice(0, 2) !== v.country_code.toUpperCase()) e.code = "port_code_country";
  } else if (kind === "package_types") {
    // custom package types and places
    if (!PACKAGE_CODE_CHARS.test(code)) e.code = "package_code_format";
    else if (code.length > PACKAGE_CODE_MAX) e.code = "package_code_too_long";
  } else if (!/^[A-Z0-9]{2,6}$/.test(code)) e.code = "code_format";
  if (!e.code && standard.codes?.has(code)) e.code = "code_standard";
  if (!v.name?.trim()) e.name = "name_required";

  if (kind === "units") {
    if (!v.unit_kind) e.unit_kind = "unit_kind_required";
    if (!v.base_code) e.base_code = "base_required";
    else if (v.unit_kind && standard.unitKinds && standard.unitKinds.get(v.base_code) !== v.unit_kind) e.base_code = "base_kind";
    if (!v.factor_to_base || !isPositive(String(v.factor_to_base).trim())) e.factor_to_base = "factor_positive";
  }
  if (kind === "package_types") {
    for (const f of ["length_cm", "width_cm", "height_cm", "tare_kg"] as const) {
      const x = v[f] == null ? undefined : String(v[f]).trim();
      if (x && !isPositive(x)) e[f] = "dimension_positive";
    }
  }
  if (kind === "ports") {
    if (!/^[A-Z]{2}$/.test(v.country_code ?? "")) e.country_code = "country_required";
    if (!v.place_kind) e.place_kind = "place_kind_required";
    if (v.nearest_port && !/^[A-Z]{2}[A-Z2-9]{3}$/.test(v.nearest_port)) e.nearest_port = "nearest_port_format";
  }
  return e;
}

/** "1 BG25 = 25 kg" — what a custom unit means in its standard base. */
export function unitEquation(entry: Pick<MasterEntry, "code" | "factor_to_base" | "base_code">, baseSymbol?: string | null): string | null {
  if (!entry.factor_to_base || !entry.base_code) return null;
  return `1 ${entry.code} = ${trimZeros(entry.factor_to_base)} ${baseSymbol || entry.base_code}`;
}

/** "120 × 80 × 14.4 cm" or null when no size is stored. */
export function packageSize(entry: Pick<MasterEntry, "length_cm" | "width_cm" | "height_cm">): string | null {
  const dims = [entry.length_cm, entry.width_cm, entry.height_cm];
  if (dims.some((d) => !d)) return null;
  return `${dims.map((d) => trimZeros(d!)).join(" × ")} cm`;
}

/** Outer volume in m³ to 3 decimals, from the size in cm (exact integer arithmetic on 0.01 cm steps). */
export function packageVolumeM3(entry: Pick<MasterEntry, "length_cm" | "width_cm" | "height_cm">): string | null {
  const dims = [entry.length_cm, entry.width_cm, entry.height_cm];
  if (dims.some((d) => !d || !isPositive(d))) return null;
  // Each dimension in hundredths of a cm → product in 1e-6 cm³; 1 m³ = 1e6 cm³ → 1e12 units.
  const hundredths = dims.map((d) => {
    const [i, f = ""] = d!.split(".");
    return BigInt(i) * BigInt(100) + BigInt((f + "00").slice(0, 2));
  });
  const units = hundredths.reduce((a, b) => a * b, BigInt(1));
  const milli = (units + BigInt(500_000_000)) / BigInt(1_000_000_000); // round to 0.001 m³
  const whole = milli / BigInt(1000);
  const frac = (milli % BigInt(1000)).toString().padStart(3, "0");
  return `${whole}.${frac}`;
}

export function trimZeros(v: string): string {
  return v.includes(".") ? v.replace(/\.?0+$/, "") : v;
}

/** Entries matching a search across code, name and notes. */
export function matchesEntry(e: MasterEntry, q: string): boolean {
  const s = q.trim().toLowerCase();
  if (!s) return true;
  return [e.code, e.name, e.notes, e.nearest_port, e.country_code, e.symbol].some((x) => x?.toLowerCase().includes(s));
}

/**
 * The text for the Code field when the server refuses a create/edit because of the code (409):
 * `code_is_standard` shows the catalogue text (`standardText`), `code_taken` the server's own detail.
 * Any other error gives `undefined`: the caller rethrows it.
 */
export function codeConflictMessage(err: unknown, standardText: string): string | undefined {
  if (!isApiError(err, "conflict")) return undefined;
  if (err.code === "code_is_standard") return standardText;
  if (err.code === "code_taken") return err.message;
  return undefined;
}
