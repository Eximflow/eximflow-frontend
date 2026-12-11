/**
 * Indirect-tax rate on a line (backend `Percent`): a decimal string from 0 to 100 with at most 4 decimals.
 * Blank/null means "not stated"; "0" is a stated zero rate. Shared by shipment and sales order lines.
 */

/** A rate the backend accepts. */
export function isTaxRate(v: string): boolean {
  const m = /^(\d{1,3})(?:\.(\d{1,4}))?$/.exec(v.trim());
  if (!m) return false;
  const whole = Number(m[1]);
  return whole < 100 || (whole === 100 && !/[1-9]/.test(m[2] ?? ""));
}

/** Display text: "18%", "5.5%", "0%", or null when not stated. Trailing zeros are trimmed. */
export function taxRateText(v: string | null | undefined): string | null {
  if (v === null || v === undefined || v === "") return null;
  const m = /^(\d+)(?:\.(\d*))?$/.exec(v.trim());
  if (!m) return null;
  const frac = (m[2] ?? "").replace(/0+$/, "");
  return `${Number(m[1])}${frac ? `.${frac}` : ""}%`;
}
