/**
 * Stable synthetic identifiers for the shipments demo, shared with the other modules' mocks so links land:
 * - shipments use the sales fixtures' scheme (`sid("sh", n)`, SO fulfilment links EXP-0418 → sh 1),
 * - parties use the parties fixtures' scheme (`uid("party:<key>")`, Demo Chemie, Demo Pharma…),
 * - people are the demo workspace members (lib/auth/demo.ts).
 */

/** `sid("sh", 3)` → "sh000000-0000-4000-8000-000000000003" (the sales fixtures' scheme). */
export function sid(kind: string, n: number): string {
  const head = (kind + "0000000").slice(0, 8);
  return `${head}-0000-4000-8000-${String(n).padStart(12, "0")}`;
}

function hash32(s: string, seed: number): number {
  let h = (0x811c9dc5 ^ seed) >>> 0;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return h >>> 0;
}

/** Deterministic UUID (v4 layout) from a seed: the same function as the parties fixtures, so party ids match. */
export function uid(seed: string): string {
  const hex = [0, 1, 2, 3].map((i) => hash32(seed, Math.imul(i + 1, 0x9e3779b9)).toString(16).padStart(8, "0")).join("");
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-4${hex.slice(13, 16)}-${"89ab"[parseInt(hex[16], 16) % 4]}${hex.slice(17, 20)}-${hex.slice(20, 32)}`;
}

export const partyId = (key: string) => uid(`party:${key}`);
export const shipmentId = (n: number) => sid("sh", n);

let fresh = 0;
/** A fresh id for records created in the demo (deterministic within a session, unique across resets). */
export function newId(prefix = "shp"): string {
  fresh += 1;
  return uid(`${prefix}:new:${fresh}:${Date.now()}`);
}

/** ISO 6346 check digit for a container's owner code + serial ("MSCU123456" → 3). */
export function iso6346CheckDigit(prefix10: string): number {
  const letters: Record<string, number> = {};
  let v = 10;
  for (const ch of "ABCDEFGHIJKLMNOPQRSTUVWXYZ") {
    if (v % 11 === 0) v += 1;
    letters[ch] = v;
    v += 1;
  }
  let sum = 0;
  [...prefix10.toUpperCase()].forEach((ch, i) => {
    const n = /\d/.test(ch) ? Number(ch) : letters[ch];
    sum += n * 2 ** i;
  });
  return (sum % 11) % 10;
}

/** A container number that passes the ISO 6346 check ("OMLU 482113 4" without spaces). */
export function containerNo(owner: string, serial: number): string {
  const p = `${owner.toUpperCase().slice(0, 3)}U${String(serial).padStart(6, "0")}`;
  return `${p}${iso6346CheckDigit(p)}`;
}
