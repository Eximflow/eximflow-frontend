/**
 * Exchange rates (FX-01): rates by pair, day and source; conversion and rate lookup in exact decimals,
 * mirroring the backend (`services/payments/matching.find_rate`, rates quantised to 8 places, ADR 0102).
 */
import type { Schema } from "@/lib/api/core/typed";
import type { Defaulted } from "@/lib/api/setup/adapter";
import { cmp, div, isDecimal, minorUnits, mul, round, sub } from "@/lib/api/setup/decimal";
import { tSetup } from "@/lib/api/setup/copy";

export type FxRate = Schema<"FxRateRead">;
export type FxRateCreate = Defaulted<Schema<"FxRateCreate">, "source">;
export type FxRateUpdate = Schema<"FxRateUpdate">;
export type FxRateSource = Schema<"FxRateSource">;

export const SOURCE_LABELS: Record<FxRateSource, string> = { manual: "Entered by hand", bank: "Bank rate", reference: "Reference rate" };

/** How old a rate may be and still price a payment (backend `fx_max_age_days`). */
export const FX_MAX_AGE_DAYS = 7;
/** Rates are stored to 8 decimal places. */
export const RATE_DECIMALS = 8;

export function normaliseRate(rate: string | number): string {
  return round(rate, RATE_DECIMALS);
}

/** `amount` in the base currency → quote currency at `rate`, rounded to the quote currency's minor units. */
export function convert(amount: string, rate: string, quoteCurrency: string): string {
  return mul(amount, rate, minorUnits(quoteCurrency));
}

/** 1 / rate at 8 places (USD/INR 83.33 → INR/USD 0.01200048). */
export function inverse(rate: string): string {
  return div("1", rate, RATE_DECIMALS);
}

/** Cross rate through a common currency: A/C = A/B × B/C. */
export function cross(ab: string, bc: string): string {
  return mul(ab, bc, RATE_DECIMALS);
}

function daysBetween(a: string, b: string): number {
  return Math.round((Date.parse(`${b}T00:00:00Z`) - Date.parse(`${a}T00:00:00Z`)) / 86_400_000);
}

export interface FoundRate {
  base: string;
  quote: string;
  rate: string;
  rate_date: string;
  source_id: string;
  inverted: boolean;
}

/**
 * The most recent live rate base→quote on or before `on`, at most `maxAgeDays` old; an inverse rate is used
 * as 1/rate when no direct one exists. Null when nothing fits (the screen offers "Record a rate").
 */
export function findRate(rates: readonly FxRate[], base: string, quote: string, on: string, maxAgeDays = FX_MAX_AGE_DAYS): FoundRate | null {
  const ok = (r: FxRate) => !r.archived_at && r.rate_date <= on && daysBetween(r.rate_date, on) <= maxAgeDays && cmp(r.rate, 0) > 0;
  const latest = (xs: FxRate[]) => xs.sort((a, b) => b.rate_date.localeCompare(a.rate_date))[0];
  const direct = latest(rates.filter((r) => ok(r) && r.base === base && r.quote === quote));
  if (direct) return { base, quote, rate: direct.rate, rate_date: direct.rate_date, source_id: direct.id, inverted: false };
  const inv = latest(rates.filter((r) => ok(r) && r.base === quote && r.quote === base));
  if (inv) return { base, quote, rate: inverse(inv.rate), rate_date: inv.rate_date, source_id: inv.id, inverted: true };
  return null;
}

/** Percentage change from the previous rate of the same pair and source (a typo check on entry). */
export function changePct(previous: string, next: string): string {
  return mul(div(sub(next, previous), previous, 10), "100", 2);
}

/** Warn when a new rate moves more than `limitPct` from the last one (likely a typo, e.g. 8.333 for 83.33). */
export function suspiciousJump(rates: readonly FxRate[], input: Pick<FxRate, "base" | "quote" | "rate_date"> & { rate: string; source?: FxRateSource }, limitPct = "10"): string | null {
  const prev = rates
    .filter((r) => !r.archived_at && r.base === input.base && r.quote === input.quote && r.rate_date < input.rate_date && (!input.source || r.source === input.source))
    .sort((a, b) => b.rate_date.localeCompare(a.rate_date))[0];
  if (!prev || !isDecimal(input.rate)) return null;
  const pct = changePct(prev.rate, input.rate);
  const abs = pct.startsWith("-") ? pct.slice(1) : pct;
  return cmp(abs, limitPct) > 0 ? tSetup("logic.fx.jump", { pct: String(pct), date: prev.rate_date, rate: prev.rate }) : null;
}

export function validateRateForm(v: Partial<FxRateCreate>): Record<string, string> {
  const e: Record<string, string> = {};
  if (!v.base) e.base = tSetup("logic.fx.base");
  if (!v.quote) e.quote = tSetup("logic.fx.quote");
  if (v.base && v.quote && v.base === v.quote) e.quote = tSetup("logic.fx.same");
  if (v.rate === undefined || v.rate === "" || !isDecimal(v.rate)) e.rate = tSetup("logic.fx.rate");
  else if (cmp(v.rate, 0) <= 0) e.rate = tSetup("logic.fx.rate_positive", { pair: [v.base, v.quote].filter(Boolean).join("/") });
  if (!v.rate_date) e.rate_date = tSetup("logic.fx.date");
  return e;
}

/** Latest live rate per pair (the FX-01 summary strip). */
export function latestByPair(rates: readonly FxRate[]): FxRate[] {
  const out = new Map<string, FxRate>();
  for (const r of rates) {
    if (r.archived_at) continue;
    const k = `${r.base}/${r.quote}`;
    const cur = out.get(k);
    if (!cur || r.rate_date > cur.rate_date) out.set(k, r);
  }
  return [...out.values()].sort((a, b) => `${a.base}/${a.quote}`.localeCompare(`${b.base}/${b.quote}`));
}

/** Parse pasted rows "2026-11-28, USD, INR, 83.33" (CSV or tabs) for "Import rates". */
export function parseRateRows(text: string): { rows: FxRateCreate[]; errors: { line: number; message: string }[] } {
  const rows: FxRateCreate[] = [];
  const errors: { line: number; message: string }[] = [];
  const seen = new Set<string>();
  text.split(/\r?\n/).forEach((line, i) => {
    const t = line.trim();
    if (!t || /^date\b/i.test(t)) return;
    const [date, base, quote, rate] = t.split(/[,\t;]/).map((c) => c.trim());
    const row = { rate_date: date, base: base?.toUpperCase(), quote: quote?.toUpperCase(), rate, source: "manual" as const };
    const e = validateRateForm(row);
    const day = new Date(date + "T00:00:00Z");
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) e.rate_date = tSetup("logic.fx.date_format");
    else if (!(day.getUTCFullYear() > 0) || day.toISOString().slice(0, 10) !== date) {
      e.rate_date = tSetup("logic.fx.invalid_day");
    }
    const key = [date, row.base, row.quote].join("/");
    if (seen.has(key)) e.duplicate = tSetup("logic.fx.repeat_day");
    const first = Object.values(e)[0];
    if (first) errors.push({ line: i + 1, message: first });
    else {
      seen.add(key);
      rows.push({ ...row, rate: normaliseRate(rate) });
    }
  });
  return { rows, errors };
}
