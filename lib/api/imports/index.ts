"use client";

/**
 * Import from Excel (IMX-02): `GET /imports/templates/{kind}` (field list, XLSX/CSV template), `POST /imports`
 * (upload → headers + suggested mapping), `POST /imports/{id}/confirm-mapping` (rows are checked, nothing
 * created), `GET /imports/{id}/rows?status=invalid` + `PATCH /imports/{id}/rows/{n}` (fix rows, If-Match),
 * `POST /imports/{id}/confirm` (valid rows created; repeating it creates nothing).
 */
import { TEMPLATES as setupTemplates, proposeMapping, validateRow } from "@/lib/api/data-imports/logic";
import { apiUrl, defineMockOp, getApiMode, hasMockOp, mockError, mockPage, mockResponse } from "@/lib/api/core";
import { useOp, useOpMutation, useInfiniteOp } from "@/lib/api/core/hooks";
import type { Schema } from "@/lib/api/core/typed";
import { versionOf } from "@/lib/api/core/etag";
import { getAccessToken } from "@/lib/auth/token";

export type ImportJob = Schema<"ImportRead">;
/** The kinds the import wizard offers today; the backend also accepts price lists and open records, not wired here yet. */
export type ImportKind = Extract<Schema<"ImportKind">, "parties" | "products" | "contacts" | "open_shipments">;
export function isImportKind(kind: Schema<"ImportKind">): kind is ImportKind {
  return kind === "parties" || kind === "products" || kind === "contacts" || kind === "open_shipments";
}
export type ImportField = Schema<"ImportField">;
export type ImportRow = Schema<"ImportRowRead">;
export type ImportRowStatus = Schema<"ImportRowStatus">;
export type ImportTemplate = Schema<"ImportTemplate">;
export type ColumnProposal = Schema<"ColumnProposal">;

// ---------- mock adapter ----------

type F = Schema<"ImportTemplateField">;
const f = (field: ImportField, header: string, required: boolean, example: string, note = ""): F => ({ field, header, required, example, note });

export const TEMPLATES: Record<ImportKind, ImportTemplate> = {
  open_shipments: setupTemplates.open_shipments,
  parties: {
    kind: "parties",
    ai_mapping: true,
    mapping_required: ["legal_name", "country"],
    mapping_one_of: [],
    fields: [
      f("legal_name", "Legal name", true, "Rhein Chemie GmbH"),
      f("display_name", "Display name", false, "Rhein Chemie"),
      f("roles", "Roles", false, "buyer; consignee", "buyer, supplier, consignee, notify, forwarder, bank — separate with ;"),
      f("country", "Country", true, "DE", "ISO code, 2 letters"),
      f("tax_id", "Tax ID", false, "DE123456789"),
      f("email", "Email", false, "orders@rhein.example"),
      f("phone", "Phone", false, "+49 40 1234567", "with country code"),
      f("city", "City", false, "Hamburg"),
      f("default_currency", "Currency", false, "EUR", "ISO code, 3 letters"),
      f("payment_terms_days", "Payment terms (days)", false, "30"),
    ],
  },
  products: {
    kind: "products",
    ai_mapping: true,
    mapping_required: ["sku", "name"],
    mapping_one_of: [],
    fields: [f("sku", "SKU", true, "PVA-1788"), f("name", "Name", true, "Polyvinyl alcohol 17-88"), f("hs_code", "HS code", false, "390530", "6 to 10 digits"), f("unit", "Unit", false, "MT"), f("origin_country", "Origin", false, "IN"), f("is_dg", "Dangerous goods", false, "no")],
  },
  contacts: {
    kind: "contacts",
    ai_mapping: false,
    mapping_required: ["contact_name"],
    mapping_one_of: [["legal_name", "tax_id"]],
    fields: [f("contact_name", "Name", true, "Lena Vogel"), f("legal_name", "Company name", false, "Rhein Chemie GmbH"), f("tax_id", "Tax ID", false, ""), f("country", "Country", false, "DE"), f("email", "Email", false, "lena@rhein.example"), f("phone", "Phone", false, "+49 40 1234567"), f("title", "Title", false, "Purchasing manager"), f("is_primary", "Primary", false, "yes")],
  },
};

const SYNONYMS: Partial<Record<ImportField, string[]>> = {
  legal_name: ["legal name", "company", "company name", "customer", "firma", "razón social", "name of company"],
  display_name: ["display name", "short name", "trading name"],
  roles: ["roles", "type", "party type"],
  country: ["country", "land", "país", "country code"],
  tax_id: ["tax id", "vat", "vat number", "gstin", "ein", "trn"],
  email: ["email", "e-mail", "mail"],
  phone: ["phone", "telephone", "tel", "mobile", "whatsapp"],
  city: ["city", "town", "stadt", "ciudad"],
  default_currency: ["currency", "ccy", "moneda", "währung"],
  payment_terms_days: ["payment terms", "terms", "credit days", "days"],
  sku: ["sku", "item code", "code", "artikel"],
  name: ["name", "product", "description", "item"],
  hs_code: ["hs", "hs code", "hsn", "tariff"],
  unit: ["unit", "uom"],
  origin_country: ["origin", "country of origin"],
  contact_name: ["contact", "contact name", "person", "name"],
  title: ["title", "position", "role"],
};

/** Headers that need the AI (no synonym match) get a plausible AI suggestion in the demo. */
const AI_GUESS: Record<string, ImportField> = { "buyer firm": "legal_name", "ust-idnr": "tax_id", "zahlungsziel": "payment_terms_days", "nation": "country", "kontakt e-mail": "email" };

function parseCSV(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = "";
  let q = false;
  const s = text.replace(/\r\n?/g, "\n");
  const sep = (s.split("\n")[0].match(/;/g)?.length ?? 0) > (s.split("\n")[0].match(/,/g)?.length ?? 0) ? ";" : s.includes("\t") ? "\t" : ",";
  for (let i = 0; i < s.length; i++) {
    const ch = s[i];
    if (q) {
      if (ch === '"' && s[i + 1] === '"') {
        cell += '"';
        i++;
      } else if (ch === '"') q = false;
      else cell += ch;
    } else if (ch === '"' && cell === "") q = true;
    else if (ch === sep) {
      row.push(cell.trim());
      cell = "";
    } else if (ch === "\n") {
      row.push(cell.trim());
      rows.push(row);
      row = [];
      cell = "";
    } else cell += ch;
  }
  if (cell || row.length) {
    row.push(cell.trim());
    rows.push(row);
  }
  return rows.filter((r) => r.some((c) => c));
}

const SAMPLE = `Company,Nation,UST-IdNr,Kontakt E-Mail,Phone,City,Currency,Zahlungsziel,Notes
Rhein Chemie GmbH,DE,DE123456789,orders@rhein.example,+49 40 1234567,Hamburg,EUR,30,
Gulf Polymers LLC,AE,100234567800003,buy@gulfpoly.example,+971 4 555 0101,Dubai,AED,45,
Química São Paulo Ltda,Brasil,12.345.678/0001-95,compras@qsp.example,+55 11 4004 1234,São Paulo,BRL,60,country as a word
Nairobi Agro Supplies,KE,P051234567X,procure@nas.example,0722 123 456,Nairobi,USD,thirty,phone without country code
,VN,0101234567,info@hanoidyes.example,+84 24 3936 1234,Hanoi,USD,30,missing name
Lakeside Coatings Inc.,US,12-3456789,ap@lakeside.example,+1 216 555 0142,Cleveland,USD,30,
Maas Trading B.V.,NL,NL123456789B01,inkoop@maas.example,+31 10 555 0199,Rotterdam,EURO,30,currency typo
Rhein Chemie GmbH,DE,DE123456789,orders@rhein.example,+49 40 1234567,Hamburg,EUR,30,already in EximFlow`;

interface MockImport {
  job: ImportJob & { kind: ImportKind };
  cells: string[][];
  rows: ImportRow[];
}
const imports = new Map<string, MockImport>();
let seq = 0;
const EXISTING = new Set(["rhein chemie gmbh"]);

function propose(headers: string[], cells: string[][], kind: ImportKind, ai: boolean): ColumnProposal[] {
  if (kind === "open_shipments") return proposeMapping(headers, kind, cells);
  const fields = TEMPLATES[kind].fields.map((x) => x.field);
  const used = new Set<ImportField>();
  return headers.map((h, column) => {
    const n = h.trim().toLowerCase();
    const examples = cells.slice(0, 3).map((r) => r[column] ?? "");
    const syn = fields.find((fld) => !used.has(fld) && (SYNONYMS[fld] ?? []).includes(n));
    if (syn) {
      used.add(syn);
      return { column, header: h, field: syn, source: "synonym", confidence: 1, ambiguous: false, examples, alternatives: [] };
    }
    const guess = AI_GUESS[n];
    if (ai && guess && fields.includes(guess) && !used.has(guess)) {
      used.add(guess);
      return { column, header: h, field: guess, source: "ai", confidence: n === "zahlungsziel" ? 0.81 : 0.94, ambiguous: n === "zahlungsziel", examples, alternatives: [], model: "mock", note: null };
    }
    return { column, header: h, field: null, source: "none", confidence: 0, ambiguous: false, examples, alternatives: [] };
  });
}

function validate(kind: ImportKind, values: Record<string, string>): Schema<"RowError">[] {
  if (kind === "open_shipments") return validateRow(kind, values);
  const errs: Schema<"RowError">[] = [];
  const e = (field: ImportField, message: string, code = "invalid") => errs.push({ code, field, column: null, message });
  if (kind === "parties") {
    if (!values.legal_name?.trim()) e("legal_name", "Legal name is required", "required");
    if (!values.country?.trim()) e("country", "Country is required", "required");
    else if (!/^[A-Z]{2}$/.test(values.country.trim())) e("country", "Use the 2-letter ISO code, e.g. BR");
    if (values.default_currency && !/^[A-Z]{3}$/.test(values.default_currency)) e("default_currency", "Use a 3-letter ISO code, e.g. EUR");
    if (values.payment_terms_days && !/^\d+$/.test(values.payment_terms_days)) e("payment_terms_days", "Use a whole number of days");
    if (values.email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(values.email)) e("email", "Not an email address");
    if (values.phone && !/^\+\d[\d\s-]{6,}$/.test(values.phone)) e("phone", "Add the country code, e.g. +254 722 123 456");
  }
  if (kind === "products") {
    if (!values.sku?.trim()) e("sku", "SKU is required", "required");
    if (!values.name?.trim()) e("name", "Name is required", "required");
    if (values.hs_code && !/^\d{6,10}$/.test(values.hs_code)) e("hs_code", "Use 6 to 10 digits");
  }
  if (kind === "contacts" && !values.legal_name?.trim() && !values.tax_id?.trim()) e("legal_name", "Company name or tax ID is required", "required");
  if (kind === "contacts" && !values.contact_name?.trim()) e("contact_name", "Name is required", "required");
  return errs;
}

function rowStatus(kind: ImportKind, values: Record<string, string>): { status: ImportRowStatus; errors: Schema<"RowError">[]; duplicate_reason: string | null } {
  const errors = validate(kind, values);
  if (errors.length) return { status: "invalid", errors, duplicate_reason: null };
  if (kind === "parties" && EXISTING.has((values.legal_name ?? "").trim().toLowerCase())) return { status: "duplicate", errors: [], duplicate_reason: "A party with this legal name already exists" };
  return { status: "valid", errors: [], duplicate_reason: null };
}

function summary(rows: ImportRow[]): Schema<"ImportSummary"> {
  const c = (s: ImportRowStatus) => rows.filter((r) => r.status === s).length;
  return { valid: c("valid"), invalid: c("invalid"), duplicate: c("duplicate"), created: c("created"), skipped: c("skipped"), pending: c("pending") };
}

function get(id: string): MockImport {
  const m = imports.get(id);
  if (!m) throw mockError(404, "Import not found");
  return m;
}

/** Mock AI switch for the mapping step (tests and the demo's "AI off"). */
export const mockImportAi = { enabled: true };

if (!hasMockOp("get_import_template"))
  defineMockOp("get_import_template", ({ path }) => {
    if (!isImportKind(path!.kind)) throw mockError(404, "This kind of import isn't available yet.");
    return mockResponse(TEMPLATES[path!.kind] as never);
  });
if (!hasMockOp("upload"))
  defineMockOp("upload", async ({ form }) => {
    const file = form?.get("file");
    const kind = (String(form?.get("kind") ?? "parties") as ImportKind) || "parties";
    if (!(file instanceof Blob)) throw mockError(422, "Choose a file", undefined, "Validation failed");
    let text = "";
    try {
      text = /csv|text|tab/.test(file.type) || /\.(csv|tsv|txt)$/i.test((file as File).name ?? "") ? await file.text() : SAMPLE;
    } catch {
      text = SAMPLE;
    }
    const all = parseCSV(text);
    if (all.length < 2) throw mockError(422, "The file has no rows under its header row.", undefined, "Validation failed");
    const [headers, ...cells] = all;
    seq += 1;
    const id = `imp_mock_${seq}`;
    const job: MockImport["job"] = {
      id,
      kind,
      filename: (file as File).name ?? "import.csv",
      headers,
      mapping: null,
      proposal: propose(headers, cells, kind, mockImportAi.enabled),
      row_count: cells.length,
      status: "mapping_proposed",
      summary: { pending: cells.length, valid: 0, invalid: 0, duplicate: 0, created: 0, skipped: 0 },
      created_at: new Date().toISOString(),
      completed_at: null,
      message: "",
    };
    imports.set(id, { job, cells, rows: [] });
    return mockResponse(job);
  });
if (!hasMockOp("get_import")) defineMockOp("get_import", ({ path }) => mockResponse(get(path!.import_id).job));
if (!hasMockOp("confirm_mapping"))
  defineMockOp("confirm_mapping", ({ path, body }) => {
    const m = get(path!.import_id);
    const mapping: Record<string, ImportField> = {};
    for (const c of body?.columns ?? []) if (c.field !== "ignore") mapping[String(c.column)] = c.field;
    const missing = TEMPLATES[m.job.kind].mapping_required.filter((r) => !Object.values(mapping).includes(r));
    if (missing.length) throw mockError(422, `Map a column to ${missing.join(", ")}`, undefined, "Validation failed");
    m.rows = m.cells.map((cells, i) => {
      const values: Record<string, string> = {};
      for (const [col, field] of Object.entries(mapping)) {
        const v = cells[Number(col)] ?? "";
        values[field] = v;
      }
      const st = rowStatus(m.job.kind, values);
      return { row_number: i + 2, cells, values, edited: [], entity_id: null, parent_id: null, version: 1, ...st };
    });
    m.job = { ...m.job, mapping: mapping as ImportJob["mapping"], status: "validated", summary: summary(m.rows) };
    return mockResponse(m.job);
  });
if (!hasMockOp("list_import_rows"))
  defineMockOp("list_import_rows", ({ path, query }) => {
    const m = get(path!.import_id);
    const rows = query?.status?.length ? m.rows.filter((r) => query.status!.includes(r.status)) : m.rows;
    return mockResponse(mockPage(rows, { cursor: query?.cursor, limit: query?.limit ?? 200 }));
  });
if (!hasMockOp("update_import_row"))
  defineMockOp("update_import_row", ({ path, body, ifMatch }) => {
    const m = get(path!.import_id);
    const i = m.rows.findIndex((r) => r.row_number === path!.row_number);
    if (i < 0) throw mockError(404, "Row not found");
    const cur = m.rows[i];
    if (ifMatch && versionOf(ifMatch) !== cur.version) throw mockError(412, "This row changed. Reload it.", { current_version: cur.version });
    const values = { ...cur.values } as Record<string, string>;
    for (const [k, v] of Object.entries(body?.values ?? {})) values[k] = v ?? "";
    const st = rowStatus(m.job.kind, values);
    m.rows[i] = { ...cur, values, edited: [...new Set([...cur.edited, ...(Object.keys(body?.values ?? {}) as ImportField[])])], version: cur.version + 1, ...st };
    m.job = { ...m.job, summary: summary(m.rows) };
    return mockResponse(m.rows[i]);
  });
if (!hasMockOp("confirm_import"))
  defineMockOp("confirm_import", ({ path }) => {
    const m = get(path!.import_id);
    if (m.job.status !== "completed") {
      m.rows = m.rows.map((r) => (r.status === "valid" ? { ...r, status: "created", entity_id: `pty_import_${r.row_number}` } : r.status === "pending" ? r : { ...r, status: "skipped" }));
      m.job = { ...m.job, status: "completed", completed_at: new Date().toISOString(), summary: summary(m.rows) };
    }
    return mockResponse(m.job);
  });

export function resetImportsMock() {
  imports.clear();
  mockImportAi.enabled = true;
}

// ---------- hooks ----------

export function useImportTemplate(kind: ImportKind) {
  return useOp("get_import_template", { path: { kind }, query: { format: "json" } }, { staleTime: 30 * 60_000 });
}
export const useUploadImport = () => useOpMutation("upload", { invalidate: ["imports"] });
export const useConfirmMapping = () => useOpMutation("confirm_mapping", { invalidate: ["imports"] });
export const useUpdateImportRow = () => useOpMutation("update_import_row", { invalidate: [["imports", "get_import"]] });
export const useConfirmImport = () => useOpMutation("confirm_import", { invalidate: ["imports"] });
export function useImportRows(id: string | null, status?: ImportRowStatus[]) {
  return useInfiniteOp("list_import_rows", { path: { import_id: id ?? "" }, query: { status } }, { enabled: !!id, limit: 200 });
}
export function useImport(id: string | null) {
  return useOp("get_import", { path: { import_id: id ?? "" } }, { enabled: !!id });
}

/** Download the template (XLSX or CSV). Mock mode builds a CSV with the headers and one example row. */
export async function downloadImportTemplate(kind: ImportKind, format: "xlsx" | "csv") {
  let url: string;
  let name = `eximflow-${kind}-template.${format}`;
  if (getApiMode() === "mock") {
    const t = TEMPLATES[kind];
    const csv = [t.fields.map((x) => x.header).join(","), t.fields.map((x) => (x.example.includes(",") ? `"${x.example}"` : x.example)).join(",")].join("\n");
    url = `data:text/csv;charset=utf-8,${encodeURIComponent(csv)}`;
    name = `eximflow-${kind}-template.csv`;
  } else {
    const token = await getAccessToken();
    const res = await fetch(apiUrl(`/imports/templates/${kind}`, { format }), { headers: token ? { Authorization: `Bearer ${token}` } : {} });
    url = URL.createObjectURL(await res.blob());
  }
  const a = document.createElement("a");
  a.href = url;
  a.download = name;
  a.click();
}
