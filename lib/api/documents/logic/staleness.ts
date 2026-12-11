/**
 * Out-of-date documents (#229): which issued documents have source data that changed after issue, and what changed
 * in words. Pure: the list rows and the banner share these. The API sends paths only, never values.
 */
import type { GeneratedDocument } from "../types";

/** The words a locale supplies for a changed path (see `documents.outOfDate.fields.*` in the catalogue). */
export interface FieldWords {
  /** A segment's catalogue word ("consignee_lines" → "consignee"), or null when the catalogue has none. */
  field(segment: string): string | null;
  /** "Line 2". */
  line(n: number): string;
  /** "Line 2 · quantity". */
  lineField(n: number, field: string): string;
  /** For capitalising the first word of a top-level label (default: the runtime's). */
  locale?: string;
}

/** The most paths the banner lists before "+N more". */
export const OUT_OF_DATE_VISIBLE = 6;

const IS_INDEX = /^\d+$/;

const upperFirst = (s: string, locale?: string) => (s ? s.charAt(0).toLocaleUpperCase(locale) + s.slice(1) : s);

/** One path in words: `master.consignee_lines.0` → "Consignee"; `master.lines.1.quantity` → "Line 2 · quantity". */
export function changedFieldLabel(path: string, words: FieldWords): string {
  const segments = path.split(".").filter(Boolean);
  if (segments[0] === "master") segments.shift();
  const word = (segment: string) => words.field(segment) ?? segment.replace(/_/g, " ");
  const label = (parts: string[]) => parts.map(word).join(" · ");
  if (segments[0] === "lines" && segments.length > 1 && IS_INDEX.test(segments[1])) {
    const n = Number(segments[1]) + 1;
    const rest = segments.slice(2).filter((s) => !IS_INDEX.test(s));
    return rest.length ? words.lineField(n, label(rest)) : words.line(n);
  }
  // List positions are dropped everywhere else ("consignee_lines.0" is the consignee, whichever line changed).
  const named = segments.filter((s) => !IS_INDEX.test(s));
  return upperFirst(label(named.length ? named : [path]), words.locale);
}

/** Every path in words, once each, in the order the API sent them. */
export function changedFieldLabels(paths: readonly string[], words: FieldWords): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const p of paths) {
    const l = changedFieldLabel(p, words);
    if (l && !seen.has(l)) {
      seen.add(l);
      out.push(l);
    }
  }
  return out;
}

/** The out-of-date documents by *document* id (`DocumentRead.id`): a row is out of date when its id is in the map. */
export function outOfDateMap(items: readonly GeneratedDocument[] | null | undefined): Map<string, GeneratedDocument> {
  const map = new Map<string, GeneratedDocument>();
  for (const g of items ?? []) if (g.out_of_date) map.set(g.document_id, g);
  return map;
}

/** Document types the backend refuses to reissue (`reissue_not_supported`): no Reissue button for them. */
export const REISSUE_NOT_SUPPORTED: ReadonlySet<string> = new Set(["LABELS", "REALISATION_REQUEST"]);
