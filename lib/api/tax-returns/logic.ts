/** INC-04 rules: the order of statuses, counts, the labels of the fields a mismatch can name, and upload error codes. */
import { problemCode, type ApiError } from "@/lib/api/core/errors";
import { formatDate } from "@/lib/format";
import type { TaxReturnCheckRow, TaxReturnField, TaxReturnMatchStatus } from "./api";

/** Worst first: what holds up the refund leads. */
/** The pack programme the GSTR-1 check (INC-04) belongs to. */
export const IGST_REFUND = "IGST_REFUND";

/** The backend's order (matcher `_ORDER`): worst first, then by shipping bill number. */
export const STATUS_ORDER: readonly TaxReturnMatchStatus[] = ["mismatch", "missing_from_return", "no_return_uploaded", "not_in_records", "matched"];

export const STATUS_TONE: Record<TaxReturnMatchStatus, "ok" | "warn" | "block" | "info" | "neutral"> = {
  matched: "ok",
  mismatch: "warn",
  missing_from_return: "block",
  not_in_records: "info",
  no_return_uploaded: "neutral",
};

/** Rows grouped worst-first, then by shipping bill number (the API's order); equal rows keep their place. */
export function sortRows<R extends Pick<TaxReturnCheckRow, "status"> & { declaration_number?: string | null }>(rows: readonly R[]): R[] {
  const rank = (s: TaxReturnMatchStatus) => STATUS_ORDER.indexOf(s);
  return rows
    .map((r, i) => ({ r, i }))
    .sort((a, b) => rank(a.r.status) - rank(b.r.status) || (a.r.declaration_number ?? "").localeCompare(b.r.declaration_number ?? "", undefined, { numeric: true }) || a.i - b.i)
    .map((x) => x.r);
}

export interface MatchCounts {
  matched: number;
  mismatch: number;
  missing_from_return: number;
  not_in_records: number;
  /** Not in the API's `counts` (it leaves it out on purpose): counted from the rows. */
  no_return_uploaded: number;
}

export function countRows(rows: readonly Pick<TaxReturnCheckRow, "status">[]): MatchCounts {
  const out: MatchCounts = { matched: 0, mismatch: 0, missing_from_return: 0, not_in_records: 0, no_return_uploaded: 0 };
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

/** IGST on our side: only when the amounts differ (the API gives no claim-side amount otherwise; a match is within a rupee, so the GSTR-1 figure is not ours). */
export function ourIgst(r: TaxReturnCheckRow): string | null {
  return r.diffs.find((x) => x.field === "tax_amount")?.our_value ?? null;
}

/** A key for a row that does not depend on its place in the list. */
export const rowKey = (r: TaxReturnCheckRow): string => r.claim_id ?? r.line?.id ?? r.declaration_id ?? `${r.status}-${r.gstin ?? ""}-${r.declaration_number ?? r.invoice_number ?? ""}`;

/** "November 2026" for a "2026-11" period. */
export const monthText = (period: string): string => formatDate(`${period}-01`, { month: "long", year: "numeric" }, "UTC");

/** The month asked for in the URL, unless it is missing, malformed or in the future of the workspace's day. */
export const periodFromUrl = (asked: string | null | undefined, today: string): string => (isPeriod(asked) && asked <= today.slice(0, 7) ? asked : previousMonth(today));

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

export type UploadErrorKey = "tooLarge" | "format" | "unreadable" | "unreadableReason" | "kindUnknown" | "taxIdUnknown" | "taxIdAmbiguous" | "conflict";

/** The message key (under `igstCheck.error.`) for an upload the API refused, with what fills it; unknown codes have none. */
export function uploadErrorKey(err: unknown): { key: UploadErrorKey; params: { reason: string; taxId: string } } | null {
  const p = (err as ApiError | undefined)?.problem;
  if (!p) return null;
  const code = problemCode(p);
  // `details.reason` is a machine code (not_gstr1, empty…): the readable, localised sentence is the problem's own detail.
  const reason = typeof p.detail === "string" ? p.detail : "";
  const taxId = typeof p.details?.tax_id === "string" ? p.details.tax_id : "";
  const params = { reason, taxId };
  switch (code) {
    case "tax_return_too_large":
      return { key: "tooLarge", params };
    case "tax_return_format":
      return { key: "format", params };
    case "tax_return_unreadable":
      return { key: reason ? "unreadableReason" : "unreadable", params };
    case "tax_return_kind_unknown":
      return { key: "kindUnknown", params };
    case "tax_return_tax_id_unknown":
      return { key: "taxIdUnknown", params };
    case "tax_return_tax_id_ambiguous":
      return { key: "taxIdAmbiguous", params };
    case "upload_conflict":
      return { key: "conflict", params };
    default:
      return null;
  }
}
