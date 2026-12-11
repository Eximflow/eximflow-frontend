/** INC-04 rules: the order of statuses, counts, the labels of the fields a mismatch can name, and upload error codes. */
import { problemCode, type ApiError } from "@/lib/api/core/errors";
import type { TaxReturnCheckRow, TaxReturnField, TaxReturnMatchStatus } from "./api";

/** Worst first: what holds up the refund leads. */
export const STATUS_ORDER: readonly TaxReturnMatchStatus[] = ["mismatch", "missing_from_return", "not_in_records", "matched", "no_return_uploaded"];

export const STATUS_TONE: Record<TaxReturnMatchStatus, "ok" | "warn" | "block" | "info" | "neutral"> = {
  matched: "ok",
  mismatch: "warn",
  missing_from_return: "block",
  not_in_records: "info",
  no_return_uploaded: "neutral",
};

/** Rows grouped worst-first, each group keeping the order the API gave (stable). */
export function sortRows<R extends Pick<TaxReturnCheckRow, "status">>(rows: readonly R[]): R[] {
  const rank = (s: TaxReturnMatchStatus) => STATUS_ORDER.indexOf(s);
  return rows.map((r, i) => ({ r, i })).sort((a, b) => rank(a.r.status) - rank(b.r.status) || a.i - b.i).map((x) => x.r);
}

export interface MatchCounts {
  matched: number;
  mismatch: number;
  missing_from_return: number;
  not_in_records: number;
}

export function countRows(rows: readonly Pick<TaxReturnCheckRow, "status">[]): MatchCounts {
  const out: MatchCounts = { matched: 0, mismatch: 0, missing_from_return: 0, not_in_records: 0 };
  for (const r of rows) if (r.status in out) out[r.status as keyof MatchCounts] += 1;
  return out;
}

/** The message key (under `igstCheck.field.`) of each field a difference can name. */
export type DiffFieldKey = "declarationNumber" | "declarationDate" | "portCode" | "invoiceNumber" | "invoiceDate" | "taxAmount" | "taxPaid" | "other";
export const DIFF_FIELD_KEYS: Record<TaxReturnField, DiffFieldKey> = {
  declaration_number: "declarationNumber",
  declaration_date: "declarationDate",
  port_code: "portCode",
  invoice_number: "invoiceNumber",
  invoice_date: "invoiceDate",
  tax_amount: "taxAmount",
  tax_paid: "taxPaid",
};

export function diffFieldKey(field: string): DiffFieldKey {
  return DIFF_FIELD_KEYS[field as TaxReturnField] ?? "other";
}

/** Amounts and dates are shown formatted; the rest (numbers, codes) as they came. */
export const AMOUNT_FIELDS: readonly string[] = ["tax_amount"];
export const DATE_FIELDS: readonly string[] = ["declaration_date", "invoice_date"];

/** The shipping bill number of a row: ours, else the one on the GSTR-1 line. */
export const rowDeclarationNumber = (r: TaxReturnCheckRow): string | null => r.declaration_number ?? r.line?.declaration_number ?? null;
export const rowDeclarationDate = (r: TaxReturnCheckRow): string | null => r.declaration_date ?? r.line?.declaration_date ?? null;
export const rowInvoiceNumber = (r: TaxReturnCheckRow): string | null => r.invoice_number ?? r.line?.invoice_number ?? null;

/** IGST on the GSTR-1 side of a row (INR), if the row has a line. */
export const returnIgst = (r: TaxReturnCheckRow): string | null => r.line?.tax_amount ?? null;

/** IGST on our side: the difference's own value when the amounts differ; the same figure when the row matched; else unknown. */
export function ourIgst(r: TaxReturnCheckRow): string | null {
  const d = r.diffs.find((x) => x.field === "tax_amount");
  if (d) return d.our_value;
  return r.status === "matched" ? (r.line?.tax_amount ?? null) : null;
}

/** The workspace month before `today` ("2026-12-12" gives "2026-11"). */
export function previousMonth(today: string): string {
  const y = Number(today.slice(0, 4));
  const m = Number(today.slice(5, 7));
  return m === 1 ? `${y - 1}-12` : `${y}-${String(m - 1).padStart(2, "0")}`;
}

export const isPeriod = (v: string | null | undefined): v is string => !!v && /^\d{4}-(0[1-9]|1[0-2])$/.test(v);

/** A month later (`delta` 1) or earlier (-1). */
export function shiftMonth(period: string, delta: number): string {
  const idx = Number(period.slice(0, 4)) * 12 + (Number(period.slice(5, 7)) - 1) + delta;
  return `${Math.floor(idx / 12)}-${String((idx % 12) + 1).padStart(2, "0")}`;
}

/** The message key (under `igstCheck.error.`) for an upload the API refused, with what fills it; unknown codes have none. */
export type UploadErrorKey = "tooLarge" | "format" | "unreadable" | "unreadableReason" | "kindUnknown" | "taxIdUnknown" | "taxIdAmbiguous";

export function uploadErrorKey(err: unknown): { key: UploadErrorKey; params: { reason: string } } | null {
  const p = (err as ApiError | undefined)?.problem;
  if (!p) return null;
  const code = problemCode(p);
  const reason = typeof p.details?.reason === "string" ? p.details.reason : "";
  switch (code) {
    case "tax_return_too_large":
      return { key: "tooLarge", params: { reason } };
    case "tax_return_format":
      return { key: "format", params: { reason } };
    case "tax_return_unreadable":
      return { key: reason ? "unreadableReason" : "unreadable", params: { reason } };
    case "tax_return_kind_unknown":
      return { key: "kindUnknown", params: { reason } };
    case "tax_return_tax_id_unknown":
      return { key: "taxIdUnknown", params: { reason } };
    case "tax_return_tax_id_ambiguous":
      return { key: "taxIdAmbiguous", params: { reason } };
    default:
      return null;
  }
}
