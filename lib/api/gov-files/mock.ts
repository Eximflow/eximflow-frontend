/**
 * Government files in mock mode, with the backend's rules (backend #339, #340): kinds come from the workspace's
 * country pack (India has three; every other demo workspace has none yet), a file is built only when every record
 * has what it needs (422 `gov_file_inputs_incomplete`, nothing built), and a response file is read row by row.
 * A response row is `{ "DocDtls": { "No": "<invoice number>" }, "Irn": "<64 hex>", "SignedQRCode": "…" }` (the demo's
 * shape; the real shape is the backend's `parse_einvoice_response`). Nothing here talks to a portal.
 */
import { defineMockOp } from "@/lib/api/core/ops";
import { mockHomePack } from "@/lib/api/me/packs-fixtures";
import { mockPutEInvoice, overlayTax } from "@/lib/api/invoices/tax";
import * as money from "@/lib/api/payments/mock";
import { mockUuid, nowIso, onMockReset, problem, requirePermission } from "@/lib/api/setup/mock-kit";
import { INCOMPLETE_CODE } from "./logic";
import { GOV_FILE_MAX_RECORDS, type GovFileKind, type GovFileRecordType, type GovFileRow, type GovFileRun, type IncompleteRecord } from "./types";

/** What the real India pack declares today (backend `app/packs/in_/gov_files.py`): the IRP response only. The demo shows no feature the backend lacks. */
const IN_KINDS: GovFileKind[] = [
  { code: "IN_EINVOICE_RESPONSE", name: "E-invoice response (IRP)", direction: "import_response", record_type: "invoice", format: "json", schema_version: "1.1", status: "to_verify", pack: "IN", member_state: null, required_fields: [] },
];

/** Test seam: extra kinds an India workspace offers (the export kinds the backend doesn't declare yet), so the download paths stay tested. */
let extraKinds: GovFileKind[] = [];
export function setMockGovFileKinds(kinds: GovFileKind[]): void {
  extraKinds = kinds;
}

const kindsForPack = (): GovFileKind[] => (mockHomePack() === "IN" ? [...IN_KINDS, ...extraKinds] : []);

let runs: GovFileRun[] = [];
export function resetGovFilesMock(): void {
  runs = [];
  extraKinds = [];
}
onMockReset(resetGovFilesMock);

const IRN = /^[0-9a-f]{64}$/i;

/** Blob → text in browsers, Node and jsdom (whose Blob may have no `text()`). */
async function readText(file: Blob): Promise<string> {
  if (typeof file.text === "function") return file.text();
  return new Promise((resolve, reject) => {
    const fr = new FileReader();
    fr.onload = () => resolve(String(fr.result ?? ""));
    fr.onerror = () => reject(fr.error);
    fr.readAsText(file);
  });
}

function findKind(code: string, direction: GovFileKind["direction"]): GovFileKind {
  const kind = kindsForPack().find((k) => k.code === code);
  if (!kind) throw problem(422, "That file isn't available for this workspace's country pack.", { code: "gov_file_kind_not_in_pack" });
  if (kind.direction !== direction) throw problem(422, "That kind of file goes the other way.", { code: "gov_file_wrong_direction" });
  return kind;
}

function newRun(kind: GovFileKind, patch: Partial<GovFileRun>): GovFileRun {
  const run: GovFileRun = { id: mockUuid(), kind_code: kind.code, pack: kind.pack, direction: kind.direction, record_type: kind.record_type, record_ids: [], document_id: null, row_count: 0, applied_count: 0, problem_count: 0, problems: [], created_by: null, created_at: nowIso(), ...patch };
  runs.unshift(run);
  return run;
}

/** What each invoice lacks for the e-invoice file (the demo checks the invoice number and its state). */
function invoiceProblems(ids: string[]): { found: IncompleteRecord[]; refs: string[] } {
  const found: IncompleteRecord[] = [];
  const refs: string[] = [];
  for (const id of ids) {
    const inv = money.getInvoice(id);
    if (inv.status === "draft") found.push({ record_id: id, record_ref: null, missing: ["ref"], message: null, code: null });
    else if (inv.status === "cancelled") found.push({ record_id: id, record_ref: inv.ref, missing: [], message: "Cancelled invoices can't be filed.", code: "record_not_fileable" });
    else refs.push(inv.ref ?? id);
  }
  return { found, refs };
}

function generate(kindCode: string, recordIds: string[]): GovFileRun {
  const kind = findKind(kindCode, "export_file");
  requirePermission(kind.record_type === "invoice" ? "finance:write" : "trade:write");
  if (recordIds.length < 1 || recordIds.length > GOV_FILE_MAX_RECORDS) throw problem(422, `Pick between 1 and ${GOV_FILE_MAX_RECORDS} records.`, { code: "validation" });
  const { found, refs } = kind.record_type === "invoice" ? invoiceProblems(recordIds) : { found: [], refs: recordIds };
  if (found.length) throw problem(422, "Some records are missing data this file needs.", { details: { code: INCOMPLETE_CODE, records: found } });
  const body = JSON.stringify({ Version: kind.schema_version, Documents: refs.map((ref) => ({ DocDtls: { No: ref } })) });
  const run = newRun(kind, { record_ids: recordIds, document_id: mockUuid(), row_count: recordIds.length });
  return { ...run, download_url: `data:application/json;charset=utf-8,${encodeURIComponent(body)}`, expires_at: new Date(Date.now() + 15 * 60_000).toISOString() };
}

async function importResponse(kindCode: string, file: Blob): Promise<GovFileRun> {
  const kind = findKind(kindCode, "import_response");
  requirePermission("finance:write");
  let parsed: unknown;
  try {
    parsed = JSON.parse((await readText(file)).replace(/^﻿/, ""));
  } catch {
    throw problem(422, "We couldn't read this file: it isn't JSON.", { code: "gov_file_unreadable" });
  }
  const items = Array.isArray(parsed) ? parsed : [parsed];
  if (!items.length || !items.every((r) => r && typeof r === "object" && "Irn" in r)) throw problem(422, "We couldn't read this file: it isn't the portal's signed JSON.", { code: "gov_file_unreadable" });
  const known = new Map(money.listInvoices({ limit: 200 }).items.map((i) => [i.ref, i.id]));
  const rows: GovFileRow[] = [];
  const applied: string[] = [];
  for (const [n, raw] of (items as Record<string, unknown>[]).entries()) {
    const identifier = String((raw.DocDtls as { No?: unknown } | undefined)?.No ?? raw.DocNo ?? "") || null;
    const reference = String(raw.Irn ?? "").trim().toLowerCase();
    const row = (outcome: GovFileRow["outcome"], message: string | null = null, record_id: string | null = null): GovFileRow => ({ line: n + 1, identifier, record_id, outcome, message });
    const id = identifier ? known.get(identifier) : undefined;
    if (!id) rows.push(row("not_found", "No invoice with this number."));
    else if (!IRN.test(reference)) rows.push(row("invalid", "The reference isn't a 64-character IRN.", id));
    else if (overlayTax(money.getInvoice(id)).e_invoice_reference === reference) rows.push(row("already_recorded", null, id));
    else if (overlayTax(money.getInvoice(id)).e_invoice_reference) rows.push(row("conflict", "This invoice already has a different reference.", id));
    else {
      try {
        mockPutEInvoice(money.getInvoice(id), { scheme: "IRN", reference, qr: typeof raw.SignedQRCode === "string" ? raw.SignedQRCode : null });
        applied.push(id);
        rows.push(row("applied", null, id));
      } catch (e) {
        rows.push(row("invalid", e instanceof Error ? e.message : "Couldn't record the reference.", id));
      }
    }
  }
  const bad = rows.filter((r) => r.outcome !== "applied" && r.outcome !== "already_recorded");
  const run = newRun(kind, { record_ids: applied, row_count: rows.length, applied_count: applied.length, problem_count: bad.length, problems: bad });
  return { ...run, rows };
}

let registered = false;
export function registerGovFilesMockOps(): void {
  if (registered) return;
  registered = true;
  defineMockOp("list_gov_file_kinds", ({ query }) => kindsForPack().filter((k) => !query?.record_type || k.record_type === (query.record_type as GovFileRecordType)));
  defineMockOp("generate_gov_file", ({ body }) => generate(body!.kind_code, body!.record_ids));
  defineMockOp("import_gov_file", ({ form }) => importResponse(String(form!.get("kind_code") ?? ""), form!.get("file") as Blob));
  defineMockOp("list_gov_file_runs", ({ query }) => ({ items: runs.filter((r) => !query?.kind_code || r.kind_code === query.kind_code).map((r) => ({ ...r, rows: undefined })), next_cursor: null }));
}
registerGovFilesMockOps();
