/**
 * The mocks' send-time "out of date" rule, copied from the backend (#551; BE repositories/messaging.py
 * `out_of_date_documents`, message_service.py `_out_of_date_ids`, and core/compose_constants.py `reissuable`).
 * One helper for the four send mocks (messages, quotations, shipping instructions, shipment ops) and the document-set send.
 *
 * Rule: an attached document is out of date when its generated document is issued, current and itself flagged
 * out of date (`reissuable`); a merged document-set file counts, with each of its out-of-date items, when any item is.
 * Drafts, superseded versions and uploaded documents (no generated row) never count.
 * Pure: a mock supplies what it knows through a `StaleSource` (the documents mock's own is `documentsStaleSource`).
 */

/** What a mock knows of one document's generated row. */
export interface StaleFact {
  status: string;
  out_of_date: boolean;
  is_current: boolean;
}

export interface StaleSource {
  /** The generated row of a document, or undefined for an uploaded (non-generated) one. */
  fact(documentId: string): StaleFact | undefined;
  /** The document ids of the items merged into this document-set file ([] when it is not one). */
  setItems(mergedDocumentId: string): string[];
}

/** `reissuable` (BE #1045): issued, current and flagged. */
export function reissuable(f: StaleFact | undefined): boolean {
  return !!f && f.out_of_date && f.status === "issued" && f.is_current;
}

/** Several sources in order: the first fact found wins; set items add up. */
export function chainSources(...sources: StaleSource[]): StaleSource {
  return {
    fact: (id) => sources.reduce<StaleFact | undefined>((found, s) => found ?? s.fact(id), undefined),
    setItems: (id) => [...new Set(sources.flatMap((s) => s.setItems(id)))],
  };
}

/**
 * The attached documents that are out of date now (in attachment order), then the items behind an attached merged file
 * (sorted by id), as `message_service._out_of_date_ids` returns them. This is the approval payload's `out_of_date_document_ids`.
 */
export function outOfDateDocumentIds(attached: readonly string[], source: StaleSource): string[] {
  const flagged = new Set<string>();
  for (const id of attached) if (reissuable(source.fact(id))) flagged.add(id);
  for (const merged of attached) {
    for (const item of source.setItems(merged)) {
      if (reissuable(source.fact(item))) {
        flagged.add(merged);
        flagged.add(item);
      }
    }
  }
  const own = attached.filter((id) => flagged.has(id));
  const rest = [...flagged].filter((id) => !attached.includes(id)).sort();
  return [...own, ...rest];
}
