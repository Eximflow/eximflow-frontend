/**
 * Document sets (DOC-10): the documents of a presentation (to a bank under an LC, to the buyer, to the customs
 * broker) in order, with originals and copies, merged into one PDF and sent through Approvals.
 */
import type { DocumentRead, DocumentSet, DocumentSetItem, DocumentSetItemInput } from "../types";

export const MAX_ORIGINALS = 10;
export const MAX_COPIES = 20;

/** Positions 1..n in the given order. */
export function renumber<T extends Pick<DocumentSetItem, "position">>(items: readonly T[]): T[] {
  return items.map((it, i) => ({ ...it, position: i + 1 }));
}

/** Move the item at `from` to `to` (0-based) and renumber (drag to reorder, or ⌥↑/⌥↓). */
export function moveItem<T extends Pick<DocumentSetItem, "position">>(items: readonly T[], from: number, to: number): T[] {
  if (from === to || from < 0 || from >= items.length) return renumber(items);
  const next = [...items];
  const [it] = next.splice(from, 1);
  next.splice(Math.max(0, Math.min(to, next.length)), 0, it);
  return renumber(next);
}

export type SetItemProblem = "duplicate" | "originals_range" | "copies_range" | "nothing_to_send" | "not_found" | "other_shipment" | "archived" | "not_current";

export interface SetProblems {
  empty: boolean;
  items: { document_id: string; problem: SetItemProblem }[];
}

/**
 * Check the items of a set against the shipment's documents: each once, current and not archived, on this shipment,
 * originals 0–10, copies 0–20 and at least one of them.
 */
export function validateItems(items: readonly DocumentSetItemInput[], docs: readonly Pick<DocumentRead, "id" | "shipment_id" | "archived_at" | "is_current">[], shipmentId: string): SetProblems {
  const seen = new Set<string>();
  const out: SetProblems["items"] = [];
  for (const it of items) {
    const o = it.originals ?? 1;
    const c = it.copies ?? 0;
    const doc = docs.find((d) => d.id === it.document_id);
    let p: SetItemProblem | null = null;
    if (seen.has(it.document_id)) p = "duplicate";
    else if (!doc) p = "not_found";
    else if (doc.archived_at) p = "archived";
    else if (!doc.is_current) p = "not_current";
    else if (doc.shipment_id !== shipmentId) p = "other_shipment";
    else if (!Number.isInteger(o) || o < 0 || o > MAX_ORIGINALS) p = "originals_range";
    else if (!Number.isInteger(c) || c < 0 || c > MAX_COPIES) p = "copies_range";
    else if (o + c === 0) p = "nothing_to_send";
    seen.add(it.document_id);
    if (p) out.push({ document_id: it.document_id, problem: p });
  }
  return { empty: items.length === 0, items: out };
}

export function hasProblems(p: SetProblems): boolean {
  return p.empty || p.items.length > 0;
}

/** Physical copies do not multiply PDF pages. A missing page count makes the source total unknown. */
export function setTotals(items: readonly Pick<DocumentSetItem, "originals" | "copies" | "page_count">[]): { documents: number; originals: number; copies: number; pages: number | null } {
  let originals = 0;
  let copies = 0;
  let pages: number | null = 0;
  for (const item of items) {
    originals += item.originals;
    copies += item.copies;
    pages = pages == null || item.page_count == null ? null : pages + item.page_count;
  }
  return { documents: items.length, originals, copies, pages };
}

/** Documents that must be finalised before the set can be merged (a bank presents only final documents). */
export function notFinal(items: readonly Pick<DocumentSetItem, "document_id" | "final">[]): string[] {
  return items.filter((i) => !i.final).map((i) => i.document_id);
}

/**
 * LC presentation coverage: which of the LC's required document types the set carries, and which are missing.
 * `required` is the LC's list of type codes (46A, mapped by the LC module).
 */
export function lcCoverage(items: readonly Pick<DocumentSetItem, "document_type_code">[], required: readonly string[]): { covered: string[]; missing: string[]; extra: string[] } {
  const have = new Set(items.map((i) => i.document_type_code));
  const need = new Set(required);
  return { covered: required.filter((c) => have.has(c)), missing: required.filter((c) => !have.has(c)), extra: [...have].filter((c) => !need.has(c)) };
}

/** The order a bank expects by default: draft/bill of exchange, invoice, transport document, packing list, origin, insurance, the rest. */
export const PRESENTATION_ORDER: readonly string[] = ["LC_COVER", "DRAFT", "CI", "BL", "AWB", "BL_DRAFT", "PL", "COO", "COO_PREF", "INS", "BC", "COA", "INSP", "PHYTO", "HEALTH", "FUMIG", "DGD"];

export function suggestedOrder<T extends Pick<DocumentSetItem, "document_type_code" | "position">>(items: readonly T[]): T[] {
  const rank = (c: string) => {
    const i = PRESENTATION_ORDER.indexOf(c);
    return i < 0 ? PRESENTATION_ORDER.length : i;
  };
  return renumber([...items].sort((a, b) => rank(a.document_type_code) - rank(b.document_type_code) || a.position - b.position));
}

/** What a person may do with a set now. Sending always goes through Approvals (never direct). */
export function setActions(s: Pick<DocumentSet, "status" | "archived_at" | "items">): { edit: boolean; merge: boolean; send: boolean; archive: boolean } {
  if (s.archived_at) return { edit: false, merge: false, send: false, archive: false };
  const final = notFinal(s.items).length === 0 && s.items.length > 0;
  return {
    edit: s.status === "draft" || s.status === "merged",
    merge: (s.status === "draft" || s.status === "merged") && final,
    send: s.status === "merged",
    archive: s.status !== "awaiting_approval",
  };
}
