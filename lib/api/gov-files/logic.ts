import { getApiMode } from "@/lib/api/core/config";
import { ApiError } from "@/lib/api/core/errors";
import { GOV_FILE_OUTCOMES, type GovFileKind, type GovFileOutcome, type GovFileRecordType, type GovFileRow, type IncompleteRecord } from "./types";

export const INCOMPLETE_CODE = "gov_file_inputs_incomplete";

/** Kinds that produce a file to take to the portal. */
export const exportKinds = (kinds: readonly GovFileKind[]) => kinds.filter((k) => k.direction === "export_file");
/** Kinds that read the portal's answer back. */
export const responseKinds = (kinds: readonly GovFileKind[]) => kinds.filter((k) => k.direction === "import_response");
/** The note shows for kinds a domain expert hasn't checked yet. */
export const isUnverified = (kind: Pick<GovFileKind, "status">) => kind.status === "to_verify";

/** The records a 422 `gov_file_inputs_incomplete` names, or null when the error is anything else. Read defensively: only strings and arrays are kept. */
export function incompleteRecords(err: unknown): IncompleteRecord[] | null {
  if (!(err instanceof ApiError) || err.status !== 422) return null;
  const d = err.problem.details;
  if (!d || d.code !== INCOMPLETE_CODE || !Array.isArray(d.records)) return null;
  const text = (v: unknown) => (typeof v === "string" && v ? v : null);
  return d.records
    .filter((r): r is Record<string, unknown> => !!r && typeof r === "object")
    .map((r) => ({
      record_id: text(r.record_id) ?? "",
      record_ref: text(r.record_ref),
      missing: Array.isArray(r.missing) ? r.missing.filter((m): m is string => typeof m === "string") : [],
      message: text(r.message),
      code: text(r.code),
    }))
    .filter((r) => r.record_id);
}

/** Where the person fixes a record. */
export function recordHref(recordType: GovFileRecordType, id: string): string {
  return recordType === "invoice" ? `/payments/invoices/${encodeURIComponent(id)}` : `/shipments/${encodeURIComponent(id)}`;
}

export function outcomeCounts(rows: readonly Pick<GovFileRow, "outcome">[]): Record<GovFileOutcome, number> {
  const out = Object.fromEntries(GOV_FILE_OUTCOMES.map((o) => [o, 0])) as Record<GovFileOutcome, number>;
  for (const r of rows) out[r.outcome] += 1;
  return out;
}

/**
 * A link the browser may open to save the file: the signed URL from the API (https, or http on localhost), and in
 * mock mode the demo's data URL. Anything else is refused, so a file's content can never become a script link.
 */
export function safeDownloadUrl(url: string | null | undefined): string | null {
  if (!url) return null;
  if (getApiMode() === "mock" && /^data:(application\/json|application\/xml|text\/xml|text\/csv|application\/octet-stream)[;,]/i.test(url)) return url;
  try {
    const u = new URL(url);
    if (u.protocol === "https:") return url;
    if (u.protocol === "http:" && (u.hostname === "localhost" || u.hostname === "127.0.0.1")) return url;
    return null;
  } catch {
    return null;
  }
}

/** Save the file at `url` (browser only). Returns false when the link isn't one we open. */
export function startDownload(url: string | null | undefined, filename?: string): boolean {
  const safe = safeDownloadUrl(url);
  if (!safe || typeof document === "undefined") return false;
  const a = document.createElement("a");
  a.href = safe;
  if (filename) a.download = filename;
  a.rel = "noopener";
  document.body.appendChild(a);
  a.click();
  a.remove();
  return true;
}
