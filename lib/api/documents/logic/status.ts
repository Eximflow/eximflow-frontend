/**
 * Status, tone and grouping for documents (DOC-01 list/board, DOC-05 header, DOC-08 versions). Labels are catalogue
 * keys in `messages/en/documents.json` (`status.<value>`, `generated.<value>`, …) so screens translate them.
 */
import type { Tone } from "@/lib/api/core/types";
import type {
  ComposeDocType,
  DiscrepancyStatus,
  DocumentRead,
  DocumentStatus,
  ExtractionStatus,
  FieldGroup,
  GeneratedStatus,
  RequiredDocStatus,
  Severity,
} from "../types";

export const DOCUMENT_STATUSES: readonly DocumentStatus[] = [
  "not_started",
  "requested",
  "draft",
  "in_review",
  "discrepancy",
  "approved",
  "issued",
  "submitted",
  "accepted",
  "rejected",
  "not_required",
];

export const DOCUMENT_STATUS_TONE: Record<DocumentStatus, Tone> = {
  not_started: "neutral",
  requested: "neutral",
  draft: "neutral",
  in_review: "info",
  discrepancy: "block",
  approved: "ok",
  issued: "ok",
  submitted: "ok",
  accepted: "ok",
  rejected: "block",
  not_required: "neutral",
};

export const GENERATED_STATUS_TONE: Record<GeneratedStatus, Tone> = {
  proposed: "info",
  blocked: "block",
  issued: "ok",
  rejected: "block",
  superseded: "neutral",
};

export const SEVERITY_TONE: Record<Severity, Tone> = { blocking: "block", warning: "warn", info: "info" };
export const SEVERITY_ORDER: Record<Severity, number> = { blocking: 0, warning: 1, info: 2 };

export const DISCREPANCY_STATUS_TONE: Record<DiscrepancyStatus, Tone> = { open: "warn", accepted: "ok", dismissed: "neutral", fixed: "ok" };

export const EXTRACTION_TONE: Record<ExtractionStatus, Tone> = {
  queued: "neutral",
  running: "info",
  succeeded: "ok",
  needs_review: "warn",
  deferred: "neutral",
  failed: "block",
  skipped: "neutral",
};

export const REQUIRED_DOC_TONE: Record<RequiredDocStatus, Tone> = { missing: "block", received: "info", in_review: "warn", approved: "ok", waived: "neutral" };

/** Board columns for DOC-01 (group by status): where a person's attention goes, left to right. */
export type BoardColumn = "to_do" | "in_review" | "discrepancy" | "ready" | "done";

export const BOARD_COLUMNS: readonly BoardColumn[] = ["to_do", "in_review", "discrepancy", "ready", "done"];

export function boardColumn(status: DocumentStatus): BoardColumn {
  switch (status) {
    case "not_started":
    case "requested":
    case "draft":
      return "to_do";
    case "in_review":
      return "in_review";
    case "discrepancy":
    case "rejected":
      return "discrepancy";
    case "approved":
    case "issued":
      return "ready";
    default:
      return "done";
  }
}

/** Order of field groups on the review screen (backend FieldGroup enum order). */
export const FIELD_GROUP_ORDER: readonly FieldGroup[] = [
  "parties",
  "references",
  "commercial",
  "goods",
  "lines",
  "transport",
  "equipment",
  "dangerous_goods",
  "certificate",
  "insurance",
  "letter_of_credit",
  "payment",
  "customs",
];

/** Compose types, in the order the Generate dialog (DOC-03) lists them, with the record they are drafted from. */
export const COMPOSE_TYPES: readonly { type: ComposeDocType; subject: "shipment" | "sales_order" | "quotation" | "purchase_order" }[] = [
  { type: "QUOTATION", subject: "quotation" },
  { type: "PI", subject: "sales_order" },
  { type: "SUPPLIER_PO", subject: "purchase_order" },
  { type: "CI", subject: "shipment" },
  { type: "PL", subject: "shipment" },
  { type: "SI", subject: "shipment" },
  { type: "VGM", subject: "shipment" },
  { type: "COO", subject: "shipment" },
  { type: "DGD", subject: "shipment" },
  // new document types
  { type: "CUSTOMS_INV", subject: "shipment" },
  { type: "SLI", subject: "shipment" },
  { type: "NON_HAZ", subject: "shipment" },
  { type: "NWPD", subject: "shipment" },
  { type: "EVD", subject: "shipment" },
  { type: "CB_AUTH", subject: "shipment" },
  { type: "AD_LETTER", subject: "shipment" },
  // end new document types
  { type: "BC", subject: "shipment" },
  { type: "SHIPPING_ADVICE", subject: "shipment" },
  { type: "CLP", subject: "shipment" },
  { type: "LABELS", subject: "shipment" },
  { type: "INS", subject: "shipment" },
  { type: "LC_COVER", subject: "shipment" },
  { type: "DRAFT", subject: "shipment" },
];

export function composeSubject(type: ComposeDocType): "shipment" | "sales_order" | "quotation" | "purchase_order" {
  return COMPOSE_TYPES.find((c) => c.type === type)?.subject ?? "shipment";
}

/** Types whose PDF can also be exported to Word/Excel (`export_generated_document`). */
export const EXPORTABLE: Partial<Record<ComposeDocType, readonly ("docx" | "xlsx")[]>> = { CI: ["docx", "xlsx"], PL: ["docx", "xlsx"], PI: ["docx", "xlsx"] };

/** Group key for the DOC-01 board / list grouping. */
export type DocumentGroupBy = "status" | "type" | "shipment" | "source";

export function groupKey(doc: DocumentRead, by: DocumentGroupBy): string {
  switch (by) {
    case "status":
      return boardColumn(doc.status);
    case "type":
      return doc.document_type_code;
    case "shipment":
      return doc.shipment_id ?? doc.sales_order_id ?? doc.purchase_order_id ?? "none";
    case "source":
      return doc.source;
  }
}

/** Group documents for the list/board in a stable order (board columns keep their own order). */
export function groupDocuments<T extends DocumentRead>(docs: readonly T[], by: DocumentGroupBy): { key: string; items: T[] }[] {
  const map = new Map<string, T[]>();
  if (by === "status") for (const c of BOARD_COLUMNS) map.set(c, []);
  for (const d of docs) {
    const k = groupKey(d, by);
    if (!map.has(k)) map.set(k, []);
    map.get(k)!.push(d);
  }
  return [...map.entries()].map(([key, items]) => ({ key, items }));
}

/** Human size: "1.2 MB" (the locale formats the number; this picks the unit). */
export function sizeParts(bytes: number): { value: number; unit: "B" | "KB" | "MB" | "GB" } {
  if (bytes < 1024) return { value: bytes, unit: "B" };
  if (bytes < 1024 ** 2) return { value: Math.round((bytes / 1024) * 10) / 10, unit: "KB" };
  if (bytes < 1024 ** 3) return { value: Math.round((bytes / 1024 ** 2) * 10) / 10, unit: "MB" };
  return { value: Math.round((bytes / 1024 ** 3) * 10) / 10, unit: "GB" };
}

/** "CI 2026-0412 v2": the short title chips and tabs use (type code is translated by the screen). */
export function documentTitleParts(doc: Pick<DocumentRead, "document_type_code" | "doc_number" | "version">): { type: string; number: string | null; version: number } {
  return { type: doc.document_type_code, number: doc.doc_number, version: doc.version };
}
