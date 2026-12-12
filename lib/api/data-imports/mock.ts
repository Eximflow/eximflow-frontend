import { defineMockOp } from "@/lib/api/core/ops";
import { apiUrl } from "@/lib/api/core/config";
import { act, audit, checkIfMatch, invalidField, mockTable, mockUuid, nowIso, onMockReset, pageOf, problem, requirePermission, respond } from "@/lib/api/setup/mock-kit";
import type { ImportsApi } from "./api";
import { EXISTING, importFixtures, SAMPLE_PARTIES_CSV, UNFINISHED_IMPORT_ID, unfinishedCells } from "./fixtures";
import { countryCode, isImportKind, mappingProblem, parseCsv, proposeMapping, summaryText, TEMPLATES, validateRow, type ImportKind, type ImportRecord, type ImportRecordOfKind, type ImportRow, type ImportSummary } from "./logic";

export const importsTable = mockTable(importFixtures, "Import");
/** Raw cells and rows per import (the server keeps them in its own tables). */
const seedRaw = () => new Map<string, { cells: string[][]; rows: ImportRow[] }>([[UNFINISHED_IMPORT_ID, { cells: unfinishedCells(), rows: [] }]]);
let raw = seedRaw();
onMockReset(() => {
  raw = seedRaw();
});

const MAX_BYTES = 10 * 1024 * 1024;

/** Blob → text in browsers, Node and jsdom (whose Blob has no `text()`). */
async function readText(file: Blob): Promise<string> {
  if (typeof file.text === "function") return file.text();
  if (typeof FileReader !== "undefined") {
    return new Promise((resolve, reject) => {
      const fr = new FileReader();
      fr.onload = () => resolve(String(fr.result ?? ""));
      fr.onerror = () => reject(fr.error);
      fr.readAsText(file);
    });
  }
  return new Response(file).text();
}

function identity(kind: ImportKind, v: Record<string, string>): string {
  if (kind === "parties") return `${(v.legal_name ?? "").trim().toLowerCase()}|${countryCode(v.country ?? "") ?? ""}`;
  if (kind === "products") return (v.sku ?? "").trim().toUpperCase();
  return (v.email ?? v.contact_name ?? "").trim().toLowerCase();
}

function classify(kind: ImportKind, rows: ImportRow[]): ImportRow[] {
  const seen = new Set<string>();
  const existing = new Set<string>(EXISTING[kind]);
  return rows.map((r) => {
    if (r.status === "created" || r.status === "skipped") return r;
    const errors = validateRow(kind, r.values);
    const id = identity(kind, r.values);
    let status: ImportRow["status"] = errors.length ? "invalid" : "valid";
    let duplicate_reason: string | null = null;
    if (!errors.length && existing.has(id)) {
      status = "duplicate";
      duplicate_reason = "Already in EximFlow";
    } else if (!errors.length && seen.has(id)) {
      status = "duplicate";
      duplicate_reason = "Same as an earlier row of this file";
    }
    if (!errors.length) seen.add(id);
    return { ...r, errors, status, duplicate_reason };
  });
}

function summarise(rows: ImportRow[]): ImportSummary {
  const count = (s: ImportRow["status"]) => rows.filter((r) => r.status === s).length;
  return { valid: count("valid"), invalid: count("invalid"), duplicate: count("duplicate"), created: count("created"), pending: count("pending"), skipped: count("skipped") };
}

function save(rec: ImportRecordOfKind, rows: ImportRow[]): ImportRecord {
  const summary = summarise(rows);
  const next = { ...rec, summary, message: summaryText(summary, rec.status) };
  raw.set(rec.id, { cells: raw.get(rec.id)?.cells ?? [], rows });
  importsTable.put(next);
  return next;
}

export const importsMock: ImportsApi = {
  async list(query = {}) {
    const rows = [...importsTable.all()].sort((a, b) => b.created_at.localeCompare(a.created_at));
    return respond(pageOf(rows, query.cursor, query.limit));
  },
  get: async (id) => respond(importsTable.find(id)),
  template: async (kind) => respond(TEMPLATES[kind]),
  templateUrl: (kind, format) => apiUrl(`/imports/templates/${kind}`, { format }),
  async upload(file, kind) {
    requirePermission("master:write");
    const name = file.name ?? "import.csv";
    if (file.size > MAX_BYTES) throw problem(413, "This file is too large. Upload a file under 10 MB.", { code: "too_large" });
    const hasExt = /\.[a-z0-9]+$/i.test(name);
    const isCsv = /\.csv$/i.test(name) || (!hasExt && file.type === "text/csv");
    const isXlsx = /\.xlsx$/i.test(name);
    if (!isCsv && !isXlsx) throw problem(415, "Upload an Excel (.xlsx) or CSV file.", { code: "unsupported_type" });
    // The mock can't read Excel; it treats an .xlsx as the sample parties sheet.
    const table = parseCsv(isCsv ? await readText(file) : SAMPLE_PARTIES_CSV);
    if (table.length < 2) throw invalidField("file", "This file has no rows to import.", "empty");
    const [headers, ...body] = table;
    return act(() => {
      const rec: ImportRecordOfKind = { id: mockUuid(), kind, filename: name, status: "mapping_proposed", headers, mapping: null, proposal: proposeMapping(headers, kind, body.slice(0, 5)), row_count: body.length, summary: { pending: body.length, valid: 0, invalid: 0, duplicate: 0, created: 0, skipped: 0 }, message: "", created_at: nowIso(), completed_at: null };
      importsTable.insert(rec);
      raw.set(rec.id, { cells: body, rows: [] });
      audit({ subject_type: "import", subject_id: rec.id, action: "create", summary: `Uploaded ${name} (${body.length} rows)` });
      return rec;
    });
  },
  confirmMapping: (id, columns) =>
    act(() => {
      requirePermission("master:write");
      const rec = importsTable.find(id);
      if (rec.status === "completed") throw problem(409, "This import has already been completed.", { code: "already_done" });
      const p = mappingProblem(rec.kind, columns);
      if (p) throw invalidField("columns", p, "missing_required");
      const bad = columns.find((c) => c.column >= rec.headers.length);
      if (bad) throw invalidField("columns", `Column ${bad.column + 1} isn't in this file.`, "unknown_column");
      const cells = raw.get(id)?.cells ?? [];
      const rows: ImportRow[] = cells.map((r, i) => {
        const values: Record<string, string> = {};
        for (const c of columns) if (c.field !== "ignore" && (r[c.column] ?? "").trim()) values[c.field] = r[c.column].trim();
        return { row_number: i + 2, cells: r, values, edited: [], errors: [], status: "pending", duplicate_reason: null, entity_id: null, parent_id: null, version: 1 };
      });
      const mapping = Object.fromEntries(columns.map((c) => [String(c.column), c.field]));
      return save({ ...rec, status: "validated", mapping }, classify(rec.kind, rows));
    }),
  async rows(id, query = {}) {
    importsTable.find(id);
    const rows = (raw.get(id)?.rows ?? []).filter((r) => !query.status?.length || (query.status as readonly string[]).includes(r.status));
    return respond(pageOf(rows, query.cursor, query.limit));
  },
  updateRow: (id, n, values, ifMatch) =>
    act(() => {
      requirePermission("master:write");
      const rec = importsTable.find(id);
      if (rec.status === "mapping_proposed") throw problem(409, "Confirm the column mapping first.", { code: "mapping_not_confirmed" });
      const rows = raw.get(id)?.rows ?? [];
      const row = rows.find((r) => r.row_number === n);
      if (!row) throw problem(404, `Row ${n} isn't in this import.`, { code: "row_not_found" });
      checkIfMatch(row.version, ifMatch);
      if (row.status === "created") throw problem(409, `Row ${n} has already been imported. Change the record itself.`, { code: "row_already_imported" });
      const allowed = new Set(TEMPLATES[rec.kind].fields.map((f) => f.field as string));
      const notAllowed = Object.keys(values).find((k) => !allowed.has(k));
      if (notAllowed) throw invalidField("values", `${notAllowed} isn't part of a ${rec.kind} import.`, "edit_field_not_allowed");
      const nextValues = { ...row.values };
      for (const [k, v] of Object.entries(values)) {
        if (v === null || v.trim() === "") delete nextValues[k];
        else nextValues[k] = v.trim();
      }
      const edited = [...new Set([...row.edited, ...(Object.keys(values) as ImportRow["edited"])])];
      const updated = { ...row, values: nextValues, edited, version: row.version + 1, status: "pending" as const };
      const next = classify(rec.kind, rows.map((r) => (r.row_number === n ? updated : r.status === "duplicate" || r.status === "valid" ? { ...r, status: "pending" as const } : r)));
      save(rec, next);
      return next.find((r) => r.row_number === n)!;
    }),
  confirm: (id) =>
    act(() => {
      requirePermission("master:write");
      const rec = importsTable.find(id);
      if (rec.status === "mapping_proposed") throw problem(409, "Confirm the column mapping first.", { code: "mapping_not_confirmed" });
      if (rec.status === "completed") throw problem(409, "This import has already been completed.", { code: "already_done" });
      const rows = (raw.get(id)?.rows ?? []).map((r) => (r.status === "valid" ? { ...r, status: "created" as const, entity_id: mockUuid() } : r));
      const done = save({ ...rec, status: "completed", completed_at: nowIso() }, rows);
      audit({ subject_type: "import", subject_id: id, action: "update", summary: `Imported ${done.summary.created} ${rec.kind} from ${rec.filename}` });
      return done;
    }),
};

export function registerImportsMockOps(): void {
  defineMockOp("list_imports", ({ query }) => importsMock.list(query));
  defineMockOp("get_import", ({ path }) => importsMock.get(path!.import_id));
  defineMockOp("get_import_template", ({ path }) => {
    if (!isImportKind(path!.kind)) throw problem(404, "This kind of import isn't available yet.", { code: "unknown_kind" });
    return importsMock.template(path!.kind);
  });
  defineMockOp("upload", ({ form }) => importsMock.upload(form!.get("file") as Blob & { name?: string }, ((form!.get("kind") as string) || "parties") as ImportKind));
  defineMockOp("confirm_mapping", ({ path, body }) => importsMock.confirmMapping(path!.import_id, body!.columns));
  defineMockOp("list_import_rows", ({ path, query }) => importsMock.rows(path!.import_id, query));
  defineMockOp("update_import_row", ({ path, body, ifMatch }) => importsMock.updateRow(path!.import_id, path!.row_number, body!.values, ifMatch ?? ""));
  defineMockOp("confirm_import", ({ path }) => importsMock.confirm(path!.import_id));
}
registerImportsMockOps();
