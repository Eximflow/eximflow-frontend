import type { LoadWarningCode } from "./types";

/** Warnings that stop the load (over); every other code is a caution. */
export const BLOCKING_WARNINGS: readonly LoadWarningCode[] = ["over_payload", "over_volume"];

export const warningTone = (code: LoadWarningCode): "block" | "warn" => (BLOCKING_WARNINGS.includes(code) ? "block" : "warn");

/** A utilisation percentage from the API ("95.74") as a 0-1 ratio for a bar; null when there is no capacity. */
export function pctToRatio(pct: string | null | undefined): number | null {
  if (pct === null || pct === undefined || pct === "") return null;
  const n = Number(pct);
  return Number.isFinite(n) ? n / 100 : null;
}
