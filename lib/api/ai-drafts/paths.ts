/** Path helpers for draft forms (a port of `app/ai/drafts/checks.py`). No React, no registrations. */

/** Read `a.0.b` from nested values: object keys and list positions. Flat keys work too. */
export function lookupPath(obj: unknown, path: string): unknown {
  let cur: unknown = obj;
  for (const part of path.split(".")) {
    if (cur === null || cur === undefined) return undefined;
    if (Array.isArray(cur)) {
      if (!/^\d+$/.test(part)) return undefined;
      cur = cur[Number(part)];
    } else if (typeof cur === "object") cur = (cur as Record<string, unknown>)[part];
    else return undefined;
  }
  return cur;
}

/** The backend's "filled": not null, a non-blank string, a non-empty list or object, any number or boolean. */
export function isFilledValue(v: unknown): boolean {
  if (v === null || v === undefined) return false;
  if (typeof v === "string") return v.trim().length > 0;
  if (Array.isArray(v)) return v.length > 0;
  if (typeof v === "object") return Object.keys(v as object).length > 0;
  return true;
}

export function isFilled(obj: unknown, path: string): boolean {
  return isFilledValue(lookupPath(obj, path));
}
