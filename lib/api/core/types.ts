/** Money is a decimal string + ISO 4217 code, never a float (CLAUDE.md rule 8). */
export interface Money {
  amount: string;
  currency: string;
}

/** Quantities always carry a unit. */
export interface Quantity {
  value: string;
  unit: string;
}

/** Cursor-paginated list, as returned by every list endpoint. */
export interface Page<T> {
  items: T[];
  next_cursor: string | null;
}

/** `group_by` responses for List/Board layouts: groups with counts and sums, rows inside. */
export interface Group<T> {
  key: string;
  label: string;
  count: number;
  sum?: Money;
  items: T[];
}

export interface Grouped<T> {
  groups: Group<T>[];
  total: number;
}

/** Severity scale shared by findings, risks and deadlines. Colour = meaning only. */
export type Tone = "block" | "warn" | "ok" | "info" | "neutral";

/** Evidence for any AI output that became data (CLAUDE.md rule 5). */
export interface Evidence {
  document_id?: string;
  page?: number;
  bbox?: [number, number, number, number];
  quote?: string;
  source_label: string;
  /** False when the quote was read from a scanned image and not found in the document's text. */
  verified?: boolean;
}

export interface AiMeta {
  confidence: number;
  model?: string;
  prompt_version?: string;
}
