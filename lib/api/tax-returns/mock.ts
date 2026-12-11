/** Tax-return mock adapter (INC-04): synthetic GSTIN, one seeded month, uploads that add a version. */
import { defineMockOp } from "@/lib/api/core/ops";
import { mockError, mockPage } from "@/lib/api/core/mock";
import { onMockReset } from "@/lib/api/setup/mock-kit";
import { mocked, switchable } from "@/lib/api/payments/adapter";
import { dayKey } from "@/lib/dates";
import type { TaxReturnCheck, TaxReturnCheckRow, TaxReturnLine, TaxReturnsApi, TaxReturnUpload } from "./api";
import { GSTR1_KIND } from "./api";
import { taxReturnsHttp } from "./http";
import { countRows, previousMonth, sortRows } from "./logic";

/** A synthetic GSTIN (never a real one). */
export const MOCK_GSTIN = "24AAACE1234F1Z5";
/** A second registration of the same company, and a third that has shipping bills but no return uploaded. */
export const MOCK_GSTIN_2 = "29AAACE5555F1Z7";
export const MOCK_GSTIN_NO_RETURN = "27AAACE9999F1Z2";
const KNOWN_GSTINS = [MOCK_GSTIN, MOCK_GSTIN_2];
const ENTITY_ID = "0190f0d4-7c1a-7000-9000-0000000e0001";
const MAX_BYTES = 5 * 1024 * 1024;

const uuid = (n: number) => `0190f0d4-7c1a-7000-9000-${String(n).padStart(12, "0")}`;
let seq = 5000;

interface Store {
  uploads: TaxReturnUpload[];
}

const seed = (): Store => {
  const period = previousMonth(dayKey(Date.now()));
  return {
    uploads: [{ id: uuid(9001), entity_id: ENTITY_ID, pack_code: "IN", kind_code: GSTR1_KIND, tax_id: MOCK_GSTIN, period, version: 1, superseded_at: null, filename: `GSTR1_${MOCK_GSTIN}_${period.slice(5)}${period.slice(0, 4)}.json`, sha256: "seed", line_count: 4, created_at: new Date(Date.now() - 3 * 86_400_000).toISOString(), created_by: null }],
  };
};
let store = seed();
onMockReset(() => {
  store = seed();
});

const line = (n: number, day: string, o: Partial<TaxReturnLine>): TaxReturnLine => ({
  id: uuid(7000 + n),
  line_no: n,
  tax_paid: true,
  invoice_number: "",
  invoice_date: day,
  currency: "INR",
  invoice_value: "1500000.0000",
  taxable_value: "1000000.0000",
  tax_amount: "180000.0000",
  cess_amount: null,
  port_code: "INMUN1",
  declaration_number: null,
  declaration_date: day,
  ...o,
});

/** Two matched, one invoice-number mismatch (SB005), one missing from the return, one not in our records. */
function rowsFor(period: string): TaxReturnCheckRow[] {
  const day = (d: number) => `${period}-${String(d).padStart(2, "0")}`;
  const base = { claim_id: null, declaration_id: null, shipment_id: null, invoice_id: null, diffs: [], line: null };
  const ours = (n: number, d: number, inv: string) => ({ ...base, gstin: MOCK_GSTIN, claim_id: uuid(8100 + n), declaration_id: uuid(8200 + n), shipment_id: uuid(8300 + n), invoice_id: uuid(8400 + n), declaration_number: `78012${30 + n}`, declaration_date: day(d), invoice_number: inv });
  const rows: TaxReturnCheckRow[] = [
    { ...ours(0, 3, "EXP/26-27/039"), status: "matched", line: line(2, day(3), { invoice_number: "EXP/26-27/039", declaration_number: "7801230", tax_amount: "95000.0000" }) },
    { ...ours(1, 5, "EXP/26-27/040"), status: "matched", line: line(3, day(5), { invoice_number: "EXP/26-27/040", declaration_number: "7801231", tax_amount: "126000.0000" }) },
    {
      ...ours(4, 7, "EXP/26-27/041"),
      declaration_number: "7801234",
      status: "mismatch",
      line: line(1, day(7), { invoice_number: "EXP/26-27/14", declaration_number: "7801234" }),
      diffs: [{ field: "invoice_number", return_value: "EXP/26-27/14", our_value: "EXP/26-27/041", refund_error: "SB005", fix: "Amend the invoice number in GSTR-1 Table 9A in your next return, or correct the invoice here if ours is wrong." }],
    },
    { ...ours(10, 12, "EXP/26-27/052"), declaration_number: "7801240", status: "missing_from_return" },
    { ...ours(11, 16, "EXP/26-27/070"), declaration_number: "7801250", gstin: MOCK_GSTIN_NO_RETURN, status: "no_return_uploaded" },
    { ...base, status: "not_in_records", declaration_number: null, declaration_date: null, invoice_number: null, line: line(4, day(14), { invoice_number: "EXP/26-27/060", declaration_number: "7801299", tax_amount: "42000.0000" }) },
  ];
  return rows;
}

function checkFor(period: string): TaxReturnCheck {
  const currents = store.uploads.filter((u) => u.period === period && !u.superseded_at).sort((a, b) => a.tax_id.localeCompare(b.tax_id));
  const current = [...currents].sort((a, b) => b.created_at.localeCompare(a.created_at))[0] ?? null;
  const rows = current ? sortRows(rowsFor(period)) : [];
  // The API's counts leave out `no_return_uploaded` on purpose.
  const all = countRows(rows);
  const counts = { matched: all.matched, mismatch: all.mismatch, missing_from_return: all.missing_from_return, not_in_records: all.not_in_records };
  return {
    kind_code: GSTR1_KIND,
    period,
    entity_id: ENTITY_ID,
    tax_id: current?.tax_id ?? null,
    gstin: current?.tax_id ?? null,
    upload: current,
    uploads: currents,
    counts,
    rows,
  };
}

/** A cheap content hash: the same file gives the same value. */
function hashText(s: string): string {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619) >>> 0;
  return h.toString(16).padStart(8, "0").repeat(8);
}

async function readText(file: Blob): Promise<string> {
  if (typeof file.text === "function") return file.text();
  return new Promise((resolve, reject) => {
    const r = new FileReader();
    r.onload = () => resolve(String(r.result ?? ""));
    r.onerror = () => reject(r.error);
    r.readAsText(file);
  });
}

const unprocessable = (code: string, detail: string, extra: Record<string, unknown> = {}) => mockError(422, detail, { code, ...extra }, "Unprocessable");
const SPREADSHEET_EXT = /\.(xlsx|xlsm|xls|ods)$/i;

/** The backend's order: kind, size, empty, spreadsheet, parse, then the tax id. */
async function uploadFile(file: Blob & { name?: string }, kind: string) {
  if (kind !== GSTR1_KIND) throw unprocessable("tax_return_kind_unknown", "This kind of return isn't supported.");
  if (file.size > MAX_BYTES) throw unprocessable("tax_return_too_large", "That file is too large.");
  if (file.size === 0) throw unprocessable("tax_return_unreadable", "The file is empty.", { reason: "empty" });
  const text = await readText(file);
  if (SPREADSHEET_EXT.test(file.name ?? "") || text.startsWith("PK\u0003\u0004")) throw unprocessable("tax_return_format", "Upload the GSTR-1 as a JSON file; spreadsheets aren't accepted.");
  let parsed: { fp?: unknown; gstin?: unknown } | null = null;
  try {
    parsed = JSON.parse(text) as { fp?: unknown; gstin?: unknown };
  } catch {
    throw unprocessable("tax_return_unreadable", "The file isn't valid JSON.", { reason: "unreadable" });
  }
  const fp = typeof parsed?.fp === "string" && /^(0[1-9]|1[0-2])\d{4}$/.test(parsed.fp) ? `${parsed.fp.slice(2)}-${parsed.fp.slice(0, 2)}` : null;
  const gstin = typeof parsed?.gstin === "string" ? parsed.gstin : null;
  if (!fp || !gstin) throw unprocessable("tax_return_unreadable", "This doesn't look like a GSTR-1: it has no filing period or GSTIN.", { reason: "not_gstr1" });
  if (!KNOWN_GSTINS.includes(gstin)) throw unprocessable("tax_return_tax_id_unknown", `The GSTIN ${gstin} isn't registered on any of your companies.`, { tax_id: gstin });
  const period = fp;
  const sha256 = hashText(text);
  const current = store.uploads.find((u) => u.period === period && u.tax_id === gstin && !u.superseded_at);
  if (current?.sha256 === sha256) return { upload: structuredClone(current), alreadyCurrent: true };
  const now = new Date().toISOString();
  if (current) current.superseded_at = now;
  const next: TaxReturnUpload = {
    id: uuid(++seq),
    entity_id: ENTITY_ID,
    pack_code: "IN",
    kind_code: GSTR1_KIND,
    tax_id: gstin,
    period,
    version: Math.max(0, ...store.uploads.filter((u) => u.period === period && u.tax_id === gstin).map((u) => u.version)) + 1,
    superseded_at: null,
    filename: file.name ?? "gstr1.json",
    sha256,
    line_count: 4,
    created_at: now,
    created_by: null,
  };
  store.uploads.push(next);
  return { upload: structuredClone(next), alreadyCurrent: false };
}

function listUploads(q: { period?: string | null; include_superseded?: boolean | null; cursor?: string | null; limit?: number | null } = {}) {
  const items = store.uploads.filter((u) => (!q.period || u.period === q.period) && (q.include_superseded || !u.superseded_at)).sort((a, b) => b.version - a.version);
  return mockPage(items, { cursor: q.cursor, limit: q.limit ?? 50 });
}

function linesOf(uploadId: string) {
  const up = store.uploads.find((u) => u.id === uploadId);
  if (!up) throw mockError(404, "That upload was not found.", { code: "tax_return_upload_not_found" }, "Not found");
  return mockPage(rowsFor(up.period).flatMap((r) => (r.line ? [r.line] : [])));
}

export const taxReturnsMock: TaxReturnsApi = {
  check: (q) => mocked(() => checkFor(q.period)),
  uploads: (q) => mocked(() => listUploads(q)),
  lines: (id) => mocked(() => linesOf(id)),
  upload: async (file, kind = GSTR1_KIND) => {
    await mocked(() => null);
    return uploadFile(file, kind);
  },
};

export const taxReturnsApi: TaxReturnsApi = switchable({ mock: taxReturnsMock, http: taxReturnsHttp });

let registered = false;

/** Typed-operation handlers for mock mode (the screens use the adapter above; these serve `callOp`). */
export function registerTaxReturnMockOps(): void {
  if (registered) return;
  registered = true;
  defineMockOp("get_tax_return_check", ({ query }) => mocked(() => checkFor(query!.period)));
  defineMockOp("list_tax_return_uploads", ({ query }) => mocked(() => listUploads(query)));
  defineMockOp("list_tax_return_lines", ({ path }) => mocked(() => linesOf(path!.upload_id)));
  defineMockOp("upload_tax_return", async ({ form }) => {
    const file = form?.get("file") as (Blob & { name?: string }) | null;
    if (!file) throw mockError(422, "Choose a file to upload.", { code: "tax_return_format" }, "Unprocessable");
    return (await uploadFile(file, String(form?.get("kind_code") ?? ""))).upload;
  });
}

registerTaxReturnMockOps();
