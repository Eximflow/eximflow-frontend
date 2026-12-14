/**
 * What a person may do to a document now, mirroring the backend's guards (document_guards.py,
 * document_record_service.py, document_editor_service.py, document_field_service.py, check_service.py). Screens
 * use them to hide or disable actions and to explain why (each reason is a key under `documents.guards.*`); the
 * mock adapter uses the same functions so the demo refuses exactly what the API refuses.
 */
import { etagFor } from "@/lib/api/core/etag";
import type { Permission } from "@/lib/permissions-map";
import type { Discrepancy, DocumentRead, DocumentUpdate, FieldStatus, FindingSummary, GeneratedDocument } from "../types";

export type GuardReason =
  | "archived"
  | "locked"
  | "not_current"
  | "not_generated"
  | "not_finalized"
  | "blocking_open"
  | "generated_field"
  | "reason_required"
  | "not_open"
  | "permission"
  | "rendering"
  | "superseded"
  | "ai_off";

export type Guard = { ok: true } | { ok: false; reason: GuardReason; detail?: string[] };

const OK: Guard = { ok: true };
const no = (reason: GuardReason, detail?: string[]): Guard => ({ ok: false, reason, ...(detail ? { detail } : {}) });

/** The If-Match value for a document's metadata writes: documents version by `row_version`, not `version`. */
export function documentEtag(doc: { row_version?: number | null }): string {
  return etagFor(doc.row_version ?? 1);
}

type DocumentSource = Pick<DocumentRead, "source"> & Partial<Pick<DocumentRead, "document_type_code">>;

/** Merged sets are generated files without a compose record or editable master data. */
export function hasGeneratedData(doc: DocumentSource) {
  return doc.source === "generated" && doc.document_type_code !== "DOCUMENT_SET";
}

type DocState = Pick<DocumentRead, "archived_at" | "locked_at" | "is_current">;
type PermissionList = readonly Permission[] | null | undefined;
const has = (perms: PermissionList, p: Permission) => !perms || perms.includes(p);

/** Archived and finalised documents are read-only (409 `subject_archived` / `document_locked`). */
export function writable(doc: DocState): Guard {
  if (doc.archived_at) return no("archived");
  if (doc.locked_at) return no("locked");
  return OK;
}

/** Fields `PATCH /documents/{id}` refuses on a generated document (its data and its record decide them). */
export const GENERATED_FIXED_FIELDS = ["document_type_code", "doc_number", "issued_on", "shipment_id", "sales_order_id", "purchase_order_id"] as const;

/** DOC-02 / DOC-05 metadata edit. Pass the change to also check fields a generated document can't change. */
export function canEditMetadata(doc: DocState & Pick<DocumentRead, "source">, change?: DocumentUpdate, perms?: PermissionList): Guard {
  if (!has(perms, "documents:write")) return no("permission");
  const w = writable(doc);
  if (!w.ok) return w;
  if (!doc.is_current) return no("not_current");
  if (change && doc.source === "generated") {
    const fixed = GENERATED_FIXED_FIELDS.filter((f) => f in change);
    if (fixed.length) return no("generated_field", [...fixed]);
  }
  return OK;
}

/**
 * DOC-05 archive. Refused when finalised (revise instead) or when a waiting message attaches it — the latter is
 * only known to the server (409 `has_dependents`), so the dialog handles that error.
 */
export function canArchive(doc: DocState, perms?: PermissionList): Guard {
  if (!has(perms, "documents:write")) return no("permission");
  return writable(doc);
}

/** Blocking findings of the document check on a generated document. */
export function blockingFindings(findings: readonly FindingSummary[]): FindingSummary[] {
  return findings.filter((f) => f.severity === "blocking");
}

/**
 * DOC-06 finalise. Needs `documents:finalize`. A generated document is refused while its check shows a blocking
 * finding; a received one while a blocking discrepancy on it is open. Finalising twice is a no-op (allowed).
 */
export function canFinalize(
  doc: DocState,
  opts: { generated?: Pick<GeneratedDocument, "findings" | "status"> | null; openBlocking?: readonly Pick<Discrepancy, "rule_name">[]; permissions?: PermissionList } = {},
): Guard {
  if (!has(opts.permissions, "documents:finalize")) return no("permission");
  if (doc.archived_at) return no("archived");
  if (doc.locked_at) return OK;
  if (!doc.is_current) return no("not_current");
  if (opts.generated?.status === "superseded") return no("superseded");
  const rules = opts.generated ? blockingFindings(opts.generated.findings).map((f) => f.rule_name) : (opts.openBlocking ?? []).map((d) => d.rule_name);
  if (rules.length) return no("blocking_open", [...new Set(rules)].sort());
  return OK;
}

/** DOC-07 revise: only the current, finalised version of a generated document. */
export function canRevise(doc: DocState & DocumentSource, perms?: PermissionList): Guard {
  if (!has(perms, "documents:write")) return no("permission");
  if (doc.archived_at) return no("archived");
  if (!doc.is_current) return no("not_current");
  if (!hasGeneratedData(doc)) return no("not_generated");
  if (!doc.locked_at) return no("not_finalized");
  return OK;
}

export function validateRevisionReason(reason: string | null | undefined): GuardReason | null {
  return (reason ?? "").trim().length < 3 ? "reason_required" : null;
}

/** DOC-04 data editor writes: a current, unlocked generated document. */
export function canEditData(doc: DocState & DocumentSource, perms?: PermissionList): Guard {
  if (!has(perms, "documents:write")) return no("permission");
  if (!hasGeneratedData(doc)) return no("not_generated");
  const w = writable(doc);
  if (!w.ok) return w;
  if (!doc.is_current) return no("not_current");
  return OK;
}

/** DOC-05 approve / send back. Sending back needs a reason (400 otherwise). */
export function canReview(doc: DocState, decision: "approve" | "reject", reason?: string | null, perms?: PermissionList): Guard {
  if (!has(perms, "documents:write")) return no("permission");
  const w = writable(doc);
  if (!w.ok) return w;
  if (!doc.is_current) return no("not_current");
  if (decision === "reject" && !(reason ?? "").trim()) return no("reason_required");
  return OK;
}

/** DOC-05 / DOC-13 correct or confirm a field: the document must be writable. */
export function canReviewFields(doc: DocState, perms?: PermissionList): Guard {
  if (!has(perms, "documents:write")) return no("permission");
  return writable(doc);
}

/** DOC-13 "Read again": received documents only, AI reading on, and the pages rendered. */
export function canExtract(doc: DocState & Pick<DocumentRead, "source" | "render_status">, aiOn: boolean, perms?: PermissionList): Guard {
  if (!has(perms, "documents:write")) return no("permission");
  if (!aiOn) return no("ai_off");
  const w = writable(doc);
  if (!w.ok) return w;
  if (doc.source === "generated") return no("not_generated");
  if (doc.render_status !== "ready") return no("rendering");
  return OK;
}

/** DOC-09 accept / dismiss: only an open discrepancy. */
export function canDecideDiscrepancy(d: Pick<Discrepancy, "status">, perms?: PermissionList): Guard {
  if (!has(perms, "trade:write")) return no("permission");
  return d.status === "open" ? OK : no("not_open");
}

/* ---------------- field status (backend app/core/field_status.py) ---------------- */

export const HUMAN_FIELD_STATUSES: ReadonlySet<FieldStatus> = new Set(["confirmed", "corrected"]);

export function statusAfterConfirm(current: FieldStatus): FieldStatus {
  return current === "corrected" ? "corrected" : "confirmed";
}

export function statusAfterCorrect(current: FieldStatus, valueChanged: boolean): FieldStatus {
  return valueChanged ? "corrected" : statusAfterConfirm(current);
}

/** AI reading again never overwrites what a person confirmed or corrected. */
export function aiMayOverwrite(current: FieldStatus): boolean {
  return !HUMAN_FIELD_STATUSES.has(current);
}
