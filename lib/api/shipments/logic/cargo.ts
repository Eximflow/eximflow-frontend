/**
 * Cargo lines (SHP-03c, SHP-05): totals in exact decimals, unit conversions, validation that mirrors the
 * backend (one value currency per shipment, value and currency set together, a packed line can't be removed),
 * and the line view model the grid shows.
 */
import type { ShipmentLine, ShipmentLineCreate, ShipmentLineUpdate } from "../types";
import * as dec from "./decimal";

/* ---------------- units ---------------- */

/** Mass units the API uses (UN/ECE rec. 20 codes and the common short forms). Factor to kilograms. */
export const MASS_TO_KG: Record<string, string> = {
  KGM: "1",
  KG: "1",
  TNE: "1000",
  MT: "1000",
  LBR: "0.45359237",
  LB: "0.45359237",
  GRM: "0.001",
  G: "0.001",
};

/** Volume units, factor to cubic metres. */
export const VOLUME_TO_CBM: Record<string, string> = {
  MTQ: "1",
  CBM: "1",
  M3: "1",
  LTR: "0.001",
  L: "0.001",
  FTQ: "0.028316846592",
  CFT: "0.028316846592",
};

const unitKey = (u: string | null | undefined) => (u ?? "").trim().toUpperCase();

export function isMassUnit(u: string | null | undefined): boolean {
  return unitKey(u) in MASS_TO_KG;
}

export function isVolumeUnit(u: string | null | undefined): boolean {
  return unitKey(u) in VOLUME_TO_CBM;
}

/** Convert a mass between units, exactly (6 decimal places). Null when either unit is unknown. */
export function convertMass(value: string, from: string, to: string, decimals = 6): string | null {
  const f = MASS_TO_KG[unitKey(from)];
  const t = MASS_TO_KG[unitKey(to)];
  if (!f || !t) return null;
  return dec.normalize(dec.div(dec.mul(value, f), t, decimals));
}

export function convertVolume(value: string, from: string, to: string, decimals = 6): string | null {
  const f = VOLUME_TO_CBM[unitKey(from)];
  const t = VOLUME_TO_CBM[unitKey(to)];
  if (!f || !t) return null;
  return dec.normalize(dec.div(dec.mul(value, f), t, decimals));
}

/* ---------------- totals ---------------- */

export interface CargoTotals {
  lines: number;
  packages: number;
  /** Net and gross weight in kg (3 dp), or null when no line states one. */
  net_kg: string | null;
  gross_kg: string | null;
  /** Volume in m³ (3 dp). */
  cbm: string | null;
  /** Value per currency (normally one: the backend refuses mixed currencies). */
  value: { amount: string; currency: string }[];
  /** Quantity per unit ("18.400 MT", "80 drums"). */
  quantities: { value: string; unit: string }[];
  /** Lines whose weight or volume is in a unit we couldn't convert, so the totals leave them out. */
  unconverted: number[];
}

function sumConverted(lines: readonly ShipmentLine[], pick: (l: ShipmentLine) => [string | null, string | null], toBase: (v: string, u: string) => string | null, unconverted: Set<number>): string | null {
  let total: string | null = null;
  for (const l of lines) {
    const [v, u] = pick(l);
    if (v === null || v === undefined) continue;
    const base = toBase(v, u ?? "");
    if (base === null) {
      unconverted.add(l.line_no);
      continue;
    }
    total = dec.add(total ?? "0", base);
  }
  return total === null ? null : dec.round(total, 3);
}

export function cargoTotals(lines: readonly ShipmentLine[]): CargoTotals {
  const unconverted = new Set<number>();
  const quantities = new Map<string, string>();
  for (const l of lines) quantities.set(l.quantity_unit, dec.add(quantities.get(l.quantity_unit) ?? "0", l.quantity));
  return {
    lines: lines.length,
    packages: lines.reduce((n, l) => n + (l.packages_count ?? 0), 0),
    net_kg: sumConverted(lines, (l) => [l.net_weight, l.weight_unit], (v, u) => convertMass(v, u || "KGM", "KGM"), unconverted),
    gross_kg: sumConverted(lines, (l) => [l.gross_weight, l.weight_unit], (v, u) => convertMass(v, u || "KGM", "KGM"), unconverted),
    cbm: sumConverted(lines, (l) => [l.volume, l.volume_unit], (v, u) => convertVolume(v, u || "MTQ", "MTQ"), unconverted),
    value: dec.totalsByCurrency(lines, (l) => ({ amount: l.value_amount, currency: l.value_currency })),
    quantities: [...quantities].map(([unit, value]) => ({ value: dec.normalize(value), unit })),
    unconverted: [...unconverted].sort((a, b) => a - b),
  };
}

/** The shipment's value after a line change: the single currency's total, or null if mixed/none (backend `_refresh_value`). */
export function shipmentValue(lines: readonly ShipmentLine[]): { value_amount: string | null; value_currency: string | null } {
  const totals = dec.totalsByCurrency(lines, (l) => ({ amount: l.value_amount, currency: l.value_currency }));
  return totals.length === 1 ? { value_amount: totals[0].amount, value_currency: totals[0].currency } : { value_amount: null, value_currency: null };
}

/** Unit value of a line (value ÷ quantity), 4 dp, or null. */
export function unitValue(line: Pick<ShipmentLine, "value_amount" | "quantity">): string | null {
  if (!line.value_amount || dec.isZero(line.quantity)) return null;
  return dec.div(line.value_amount, line.quantity, 4);
}

/* ---------------- validation (mirrors the coordinator) ---------------- */

export type LineIssueCode =
  | "description_required"
  | "quantity_required"
  | "quantity_positive"
  | "unit_required"
  | "value_currency_together"
  | "currency_mismatch"
  | "net_over_gross"
  | "negative"
  | "not_a_number"
  | "hs_code_format"
  | "tax_rate_range";

export interface LineIssue {
  field: string;
  code: LineIssueCode;
  message: string;
  /** For currency_mismatch: the currency the other lines use. */
  currency?: string;
}

type LineInput = ShipmentLineCreate | ShipmentLineUpdate;

const str = (v: unknown): string | null => (v === null || v === undefined || v === "" ? null : String(v));

/**
 * Field issues for a line create/update against the shipment's other lines. `existing` is the line being
 * edited (an update only changes the fields it sends).
 */
export function validateLine(input: LineInput, others: readonly ShipmentLine[], existing?: ShipmentLine): LineIssue[] {
  const issues: LineIssue[] = [];
  const merged = { ...(existing ?? {}), ...Object.fromEntries(Object.entries(input).filter(([, v]) => v !== undefined)) } as Record<string, unknown>;
  const description = str(merged.description);
  if (!description || !description.trim()) issues.push({ field: "description", code: "description_required", message: "Describe the goods." });
  const quantity = str(merged.quantity);
  if (quantity === null) issues.push({ field: "quantity", code: "quantity_required", message: "Enter the quantity." });
  else if (!dec.isDecimal(quantity)) issues.push({ field: "quantity", code: "not_a_number", message: "Enter a number." });
  else if (!dec.gt(quantity, "0")) issues.push({ field: "quantity", code: "quantity_positive", message: "The quantity must be more than zero." });
  if (!str(merged.quantity_unit)) issues.push({ field: "quantity_unit", code: "unit_required", message: "Choose a unit." });
  for (const f of ["net_weight", "gross_weight", "volume", "value_amount"] as const) {
    const v = str(merged[f]);
    if (v === null) continue;
    if (!dec.isDecimal(v)) issues.push({ field: f, code: "not_a_number", message: "Enter a number." });
    else if (dec.isNegative(v)) issues.push({ field: f, code: "negative", message: "This can't be negative." });
  }
  const net = str(merged.net_weight);
  const gross = str(merged.gross_weight);
  if (net && gross && dec.isDecimal(net) && dec.isDecimal(gross) && dec.gt(net, gross)) {
    issues.push({ field: "net_weight", code: "net_over_gross", message: "Net weight is more than the gross weight." });
  }
  const amount = str(merged.value_amount);
  const currency = str(merged.value_currency);
  if ((amount === null) !== (currency === null)) issues.push({ field: amount === null ? "value_amount" : "value_currency", code: "value_currency_together", message: "Set the value and its currency together." });
  if (currency) {
    const clash = others.find((l) => l.id !== existing?.id && l.value_currency && l.value_currency !== currency);
    if (clash) issues.push({ field: "value_currency", code: "currency_mismatch", message: "All cargo lines on a shipment must use the same currency.", currency: clash.value_currency! });
  }
  const hs = str(merged.hs_code);
  if (hs && !/^\d{4}(\.?\d{2}){0,3}$/.test(hs.replace(/\s/g, ""))) issues.push({ field: "hs_code", code: "hs_code_format", message: "An HS code has 6 to 10 digits, like 3204.17 or 32041700." });
  const rate = str(merged.tax_rate_pct);
  if (rate !== null && !isTaxRate(rate)) issues.push({ field: "tax_rate_pct", code: "tax_rate_range", message: "Enter a rate from 0 to 100 with up to 4 decimals." });
  return issues;
}

/** A tax rate the backend accepts: 0 to 100 with at most 4 decimals ("0" is a stated zero rate). */
export function isTaxRate(v: string): boolean {
  if (!/^\d{1,3}(\.\d{1,4})?$/.test(v.trim())) return false;
  return !dec.gt(v, "100");
}

/** Display text for a line's tax rate: "18%", "5.5%", "0%", or null when not stated. */
export function taxRateText(v: string | null | undefined): string | null {
  if (v === null || v === undefined || v === "" || !dec.isDecimal(v)) return null;
  return `${dec.normalize(v)}%`;
}

/** Next line number (backend `next_line_no`). */
export function nextLineNo(lines: readonly Pick<ShipmentLine, "line_no">[]): number {
  return lines.reduce((m, l) => Math.max(m, l.line_no), 0) + 1;
}

/** Decimal input from a form (number or string) as the API's canonical string. */
export function decimalOrNull(v: number | string | null | undefined): string | null {
  if (v === null || v === undefined || v === "") return null;
  return dec.normalize(String(v));
}
