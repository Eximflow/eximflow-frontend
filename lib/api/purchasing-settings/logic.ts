/** Purchasing settings (SET-01 › Purchasing, ADRs 0139-0141): types and the pure form helpers. */
import type { Schema } from "@/lib/api/core/typed";

export type PurchasingSettings = Schema<"PurchasingSettingsRead">;
export type PurchasingSettingsUpdate = Schema<"PurchasingSettingsUpdate">;
export type MatchType = PurchasingSettingsUpdate["default_match_type"];

export const MATCH_TYPES: readonly MatchType[] = ["two_way", "three_way"];
export const PCT_FIELDS = ["price_tolerance_pct", "quantity_tolerance_pct", "amount_tolerance_pct", "over_receipt_pct"] as const;
export type PctField = (typeof PCT_FIELDS)[number];

/** The form's state: every number is the text in its box. */
export interface PurchasingForm {
  price_tolerance_pct: string;
  quantity_tolerance_pct: string;
  amount_tolerance_pct: string;
  over_receipt_pct: string;
  default_match_type: MatchType;
  expiry_alert_days: string;
}

/** "2.5000" -> "2.5", "0.0000" -> "0", "5.0000" -> "5": string work only, never a float. */
export function trimDecimal(v: string): string {
  if (!v.includes(".")) return v;
  const t = v.replace(/0+$/, "").replace(/\.$/, "");
  return t === "" || t === "-" ? "0" : t;
}

export function formOf(s: PurchasingSettings): PurchasingForm {
  return {
    price_tolerance_pct: trimDecimal(s.price_tolerance_pct),
    quantity_tolerance_pct: trimDecimal(s.quantity_tolerance_pct),
    amount_tolerance_pct: trimDecimal(s.amount_tolerance_pct),
    over_receipt_pct: trimDecimal(s.over_receipt_pct),
    // The read type also allows "none" (nothing set yet); the form offers the two real choices and starts on three-way.
    default_match_type: s.default_match_type === "two_way" ? "two_way" : "three_way",
    expiry_alert_days: String(s.expiry_alert_days),
  };
}

/** Fields left blank (the form blocks the save and says which). */
export function blankFields(f: PurchasingForm): (keyof PurchasingForm)[] {
  return (Object.keys(f) as (keyof PurchasingForm)[]).filter((k) => f[k].trim() === "");
}

/** The PUT body: all six fields, percentages as decimal strings, days as an integer. */
export function updateOf(f: PurchasingForm): PurchasingSettingsUpdate {
  return {
    price_tolerance_pct: f.price_tolerance_pct,
    quantity_tolerance_pct: f.quantity_tolerance_pct,
    amount_tolerance_pct: f.amount_tolerance_pct,
    over_receipt_pct: f.over_receipt_pct,
    default_match_type: f.default_match_type,
    expiry_alert_days: Number.parseInt(f.expiry_alert_days, 10),
  };
}
