/**
 * Export controls mock (PRD-14, ECL-01/02): classifications per product, the licence register with drawdowns and
 * end-user statements, and the regimes a mock workspace trades under. Synthetic data, dates relative to today.
 */
import { DAY, apiErrorFrom, dayFromNow, defineMockOp, mockError, mockPage, mockResponse } from "@/lib/api/core";
import { versionOf } from "@/lib/api/core/etag";
import * as D from "@/lib/api/payments/decimal";
import { resetDecisionsMock } from "./decisions-mock";
import { codeMatchesHint, type Classification, type EndUserStatement, type ExportLicence, type ExportRegime } from "./logic";

const CODE_PATTERN = "^[0-9][A-E][0-9]{3}[a-z]?$";

function regime(code: string, name: string, authority: string, list_name: string, list_version: string, not_listed_code: string | null, pattern = CODE_PATTERN): ExportRegime {
  return {
    status: "to_verify", // MOCK: stand-in data, not a verified list
    sources: [],
    verify: null,
    effective_from: null,
    effective_to: null,
    current: true,
    member_state: null,
    code,
    name,
    authority,
    list_name,
    list_version,
    code_pattern: pattern,
    not_listed_code,
    general_licences: [],
    legend_treatment: null,
    notes: [],
  };
}

// MOCK: the demo packs ship no export_control_regimes; these stand in for the enabled packs' regimes.
export const MOCK_REGIMES: Record<string, ExportRegime[]> = {
  US: [regime("ear", "US EAR", "Bureau of Industry and Security", "Commerce Control List", "2026", "EAR99", "^([0-9][A-E][0-9]{3}[a-z]?|EAR99)$")],
  EU: [regime("eu_dual_use", "EU Dual-Use", "European Commission", "Annex I", "2025/2003", null)],
  IN: [regime("scomet", "India SCOMET", "DGFT", "SCOMET list", "2025", null, "^[0-9][A-E][0-9]{3}[a-z]?$|^[0-9]{1}[A-E][0-9]{3}$")],
  GB: [regime("uk_strategic", "UK Strategic Export Controls", "Export Control Joint Unit", "Consolidated List", "2026", null)],
};

export function mockRegimesFor(packCodes: readonly string[]): ExportRegime[] {
  const found = packCodes.flatMap((c) => MOCK_REGIMES[c] ?? []);
  return found.length ? found : Object.values(MOCK_REGIMES).flat();
}

const ALL_REGIMES = Object.values(MOCK_REGIMES).flat();
const regimeOf = (code: string) => ALL_REGIMES.find((r) => r.code === code);

const classifications = new Map<string, Classification[]>();
let seq = 0;
const nextId = (p: string) => `${p}_${String(++seq).padStart(4, "0")}`;

function present(c: Omit<Classification, "regime_name" | "display_code" | "fact_status">): Classification {
  const r = regimeOf(c.regime);
  return { ...c, regime_name: r?.name ?? c.regime, display_code: c.not_listed ? (r?.not_listed_code ?? null) : c.code, fact_status: r?.status ?? null };
}

function seedClassification(productId: string, o: Partial<Classification> & Pick<Classification, "regime" | "method">): Classification {
  const now = new Date().toISOString();
  return present({
    id: nextId("xcl"),
    product_id: productId,
    code: null,
    not_listed: false,
    list_version: regimeOf(o.regime)?.list_version ?? "",
    classified_by: "usr_demo_amara",
    evidence_document_id: null,
    review_on: null,
    notes: null,
    archived_at: null,
    version: 1,
    created_at: now,
    updated_at: now,
    ...o,
  });
}

function classificationsOf(productId: string): Classification[] {
  if (!classifications.has(productId))
    classifications.set(productId, [
      seedClassification(productId, { regime: "ear", code: "5A002", method: "advisor", review_on: dayFromNow(380) }),
      seedClassification(productId, { regime: "eu_dual_use", not_listed: true, method: "self", review_on: dayFromNow(-12), notes: "Reviewed against the 2024 annex." }),
    ]);
  return classifications.get(productId)!;
}

function validate(regimeCode: string, body: { code?: string | null; not_listed?: boolean | null }) {
  const r = regimeOf(regimeCode);
  if (!r) throw mockError(422, "That regime is not available for this workspace.", undefined, "Validation failed");
  if (!body.not_listed && !body.code?.trim()) throw problem422("code", "Enter the control code, or tick Not listed.");
  if (!body.not_listed && body.code && !codeMatchesHint(r.code_pattern, body.code)) throw problem422("code", `${body.code.trim()} is not a ${r.list_name} code. Codes look like 5A002.`);
}

function problem422(field: string, msg: string) {
  return apiErrorFrom({ title: "Validation failed", status: 422, detail: msg, errors: [{ loc: ["body", field], msg, type: "value_error" }] });
}

function checkVersion(row: { version: number }, ifMatch?: string | number | null) {
  if (ifMatch == null) return;
  const v = typeof ifMatch === "number" ? ifMatch : versionOf(ifMatch);
  if (v !== row.version) throw mockError(412, "Someone changed this after you loaded it. Reload and try again.", { current_version: row.version }, "The record changed since you loaded it");
}

// ---------- licences ----------

type LicenceRow = Omit<ExportLicence, "value_balance" | "quantity_balance" | "status">;
const licences: LicenceRow[] = [];
const statements = new Map<string, EndUserStatement[]>();
let licenceSeeded = false;

function seedLicences() {
  if (licenceSeeded) return;
  licenceSeeded = true;
  const now = new Date().toISOString();
  const base = { currency: null as string | null, entity_id: "ent_mock_1", end_users: [], items: [], document_id: null, archived_at: null, version: 1, created_at: now, updated_at: now, general_name: null, quantity_unit: null, quantity_cap: null, quantity_used: "0", value_cap: null, value_used: "0" };
  const dd = (licence_id: string, value: string, note: string, ago: number, reversed = false) => ({
    id: nextId("xdd"),
    licence_id,
    shipment_id: nextId("shp"),
    shipment_line_id: null,
    quantity: null,
    value,
    currency: "USD",
    created_at: new Date(Date.now() - ago * DAY).toISOString(),
    created_by: "usr_demo_amara",
    reversed_at: reversed ? new Date(Date.now() - (ago - 1) * DAY).toISOString() : null,
    source: "shipment",
    reversed_by: reversed ? "usr_demo_amara" : null,
    reversal_reason: reversed ? "Shipment cancelled" : null,
    note,
  });
  const a = nextId("xel");
  const b = nextId("xel");
  const c = nextId("xel");
  const d = nextId("xel");
  licences.push(
    { ...base, id: a, regime: "ear", authority: "Bureau of Industry and Security", number: "D2026-014477", kind: "individual", items: [{ code: "5A002" }], valid_from: dayFromNow(-120), valid_to: dayFromNow(245), currency: "USD", value_cap: "250000", value_used: "182500", countries: ["AE", "SG", "KE"], end_users: [{ name: "Sahara Telecom FZ-LLC", country: "AE" }, { name: "Lion City Networks Pte", country: "SG" }], drawdowns: [dd(a, "120000", "SO-2026-0114 line 1", 60), dd(a, "62500", "SO-2026-0131 line 2", 21), dd(a, "40000", "SO-2026-0128 line 1", 30, true)] },
    { ...base, id: b, regime: "eu_dual_use", authority: "BAFA", number: "EU-GL-88213", kind: "global", valid_from: dayFromNow(-300), valid_to: dayFromNow(65), currency: "EUR", value_cap: "90000", value_used: "30000", quantity_cap: "400", quantity_used: "90", quantity_unit: "PCS", countries: ["TR", "MA", "EG"], drawdowns: [{ ...dd(b, "30000", "SO-2026-0090 line 1", 90), currency: "EUR", quantity: "90" }] },
    { ...base, id: c, regime: "scomet", authority: "DGFT", number: "0311009876", kind: "individual", valid_from: dayFromNow(-500), valid_to: dayFromNow(-40), currency: "USD", value_cap: "60000", value_used: "22000", countries: ["NP"], drawdowns: [dd(c, "22000", "SO-2025-0502 line 1", 200)] },
    { ...base, id: d, regime: "ear", authority: "Bureau of Industry and Security", number: "D2026-009120", kind: "individual", valid_from: dayFromNow(-200), valid_to: dayFromNow(160), currency: "USD", value_cap: "40000", value_used: "40000", countries: ["SG"], drawdowns: [dd(d, "40000", "SO-2026-0062 line 1", 110)] },
    { ...base, id: nextId("xel"), regime: "uk_strategic", authority: "Export Control Joint Unit", number: "SIEL/2027/00421", kind: "general", general_name: "OGEL (Dual-use items)", valid_from: dayFromNow(20), valid_to: dayFromNow(385), countries: ["GB"], drawdowns: [] },
  );
  statements.set(a, [{ id: nextId("xeu"), licence_id: a, party_id: "pty_mock_1", document_id: "doc_mock_eus_1", signed_on: dayFromNow(-130), valid_to: dayFromNow(235), archived_at: null, created_at: now, updated_at: now }]);
}

function licenceView(row: LicenceRow): ExportLicence {
  const today = dayFromNow(0);
  const left = (cap: string | null, used: string) => (cap == null ? null : D.sub(cap, used));
  const value_balance = left(row.value_cap, row.value_used);
  const quantity_balance = left(row.quantity_cap, row.quantity_used);
  const drained = (value_balance !== null && !D.isPositive(value_balance)) || (quantity_balance !== null && !D.isPositive(quantity_balance));
  const status = row.valid_from && row.valid_from > today ? "not_yet_valid" : row.valid_to && row.valid_to < today ? "expired" : drained ? "exhausted" : "valid";
  return { ...row, value_balance, quantity_balance, status };
}

function findLicence(id: string): LicenceRow {
  seedLicences();
  const row = licences.find((l) => l.id === id && !l.archived_at);
  if (!row) throw mockError(404, "Licence was not found", undefined, "Not found");
  return row;
}

/** A licence as the register shows it (for the order decisions mock), or undefined. */
export function mockLicenceById(id: string | null | undefined): ExportLicence | undefined {
  seedLicences();
  const row = licences.find((l) => l.id === id && !l.archived_at);
  return row ? licenceView(row) : undefined;
}

let registered = false;

export function registerExportControlMocks(): void {
  if (registered) return;
  registered = true;

  defineMockOp("list_product_export_controls", ({ path, query }) => {
    const items = classificationsOf(path!.product_id).filter((c) => !c.archived_at && (!query?.review_due || (c.review_on !== null && c.review_on <= dayFromNow(30))));
    return mockResponse({ items });
  });
  defineMockOp("create_product_export_control", ({ path, body }) => {
    const b = body!;
    validate(b.regime, b);
    const list = classificationsOf(path!.product_id);
    if (list.some((c) => c.regime === b.regime && !c.archived_at)) throw mockError(409, "This product is already classified under that regime.", undefined, "Conflict");
    const row = seedClassification(path!.product_id, { regime: b.regime, method: b.method, code: b.not_listed ? null : (b.code?.trim() ?? null), not_listed: !!b.not_listed, review_on: b.review_on ?? null, notes: b.notes ?? null, evidence_document_id: b.evidence_document_id ?? null, list_version: b.list_version || regimeOf(b.regime)?.list_version || "" });
    list.push(row);
    return mockResponse(row);
  });
  defineMockOp("update_product_export_control", ({ path, body, ifMatch }) => {
    const list = classificationsOf(path!.product_id);
    const i = list.findIndex((c) => c.id === path!.classification_id);
    if (i < 0) throw mockError(404, "Classification was not found", undefined, "Not found");
    checkVersion(list[i], ifMatch);
    const patch = Object.fromEntries(Object.entries(body ?? {}).filter(([, v]) => v !== undefined)) as Partial<Classification>;
    const merged = { ...list[i], ...patch };
    validate(merged.regime, merged);
    list[i] = present({ ...merged, code: merged.not_listed ? null : merged.code, version: list[i].version + 1, updated_at: new Date().toISOString() });
    return mockResponse(list[i]);
  });
  defineMockOp("delete_product_export_control", ({ path }) => {
    const list = classificationsOf(path!.product_id);
    classifications.set(path!.product_id, list.filter((c) => c.id !== path!.classification_id));
    return mockResponse(undefined);
  });

  defineMockOp("list_export_licences", ({ query }) => {
    seedLicences();
    const q = query?.q?.toLowerCase();
    const rows = licences
      .filter((l) => !l.archived_at && (!query?.regime || l.regime === query.regime) && (!q || `${l.number} ${l.authority}`.toLowerCase().includes(q)))
      .map(licenceView);
    return mockResponse(mockPage(rows, { cursor: query?.cursor, limit: query?.limit ?? 50 }));
  });
  defineMockOp("get_export_licence", ({ path }) => mockResponse(licenceView(findLicence(path!.licence_id))));
  defineMockOp("create_export_licence", ({ body }) => {
    seedLicences();
    const b = body!;
    const now = new Date().toISOString();
    const row: LicenceRow = {
      id: nextId("xel"),
      entity_id: "ent_mock_1",
      regime: b.regime,
      authority: b.authority,
      number: b.number,
      kind: b.kind ?? "individual",
      general_name: b.general_name ?? null,
      valid_from: b.valid_from ?? null,
      valid_to: b.valid_to ?? null,
      currency: b.currency ?? null,
      value_cap: b.value_cap == null ? null : String(b.value_cap),
      value_used: "0",
      quantity_cap: b.quantity_cap == null ? null : String(b.quantity_cap),
      quantity_used: "0",
      quantity_unit: b.quantity_unit ?? null,
      countries: b.countries ?? [],
      end_users: (b.end_users ?? []) as never,
      items: (b.items ?? []) as never,
      document_id: b.document_id ?? null,
      archived_at: null,
      version: 1,
      created_at: now,
      updated_at: now,
      drawdowns: [],
    };
    licences.unshift(row);
    return mockResponse(licenceView(row));
  });
  defineMockOp("list_export_licence_end_user_statements", ({ path }) => {
    findLicence(path!.licence_id);
    return mockResponse({ items: (statements.get(path!.licence_id) ?? []).filter((s) => !s.archived_at) });
  });
  defineMockOp("create_export_licence_end_user_statement", ({ path, body }) => {
    findLicence(path!.licence_id);
    const now = new Date().toISOString();
    const row: EndUserStatement = { id: nextId("xeu"), licence_id: path!.licence_id, party_id: body!.party_id, document_id: body!.document_id, signed_on: body!.signed_on ?? null, valid_to: body!.valid_to ?? null, archived_at: null, created_at: now, updated_at: now };
    statements.set(path!.licence_id, [row, ...(statements.get(path!.licence_id) ?? [])]);
    return mockResponse(row);
  });
  defineMockOp("delete_export_licence_end_user_statement", ({ path }) => {
    statements.set(path!.licence_id, (statements.get(path!.licence_id) ?? []).filter((s) => s.id !== path!.statement_id));
    return mockResponse(undefined);
  });
}

export function resetExportControlsMock(): void {
  classifications.clear();
  licences.length = 0;
  statements.clear();
  licenceSeeded = false;
  seq = 0;
  resetDecisionsMock();
}
