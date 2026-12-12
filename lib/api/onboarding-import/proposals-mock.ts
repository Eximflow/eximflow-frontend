// Mock of the six review operations (backend #690) plus the batch's proposal counts, which follow the decisions.
// It copies the backend's check order (app/services/onboarding_review_service.py), not only its codes:
//   edit    404 import, 404 proposal, 409 closed, 409 decided, 412/428 version, 422 field_unknown / value_too_long
//   accept  404, 404, 409 closed, 409 decided, 403 kind_forbidden, 412/428 version, 422 proposal_invalid, then link or create
//   reject  404, 404, 409 closed, 409 decided, 412/428 version (no kind check)
//   decide  422 body (1..200 unique ids), 404 import, 409 closed, then each id on its own: not found / decided / kind /
//           invalid come back as that id's `error` and the others still go through.
import { defineMockOp } from "@/lib/api/core/ops";
import { mockPage } from "@/lib/api/core/mock";
import { actorCan, checkIfMatch, fixtureId, invalidField, mockActor, mockUuid, nowIso, onMockReset, problem, requirePermission, respond } from "@/lib/api/setup/mock-kit";
import { CLOSED_BATCH_ID, OPEN_BATCH_ID } from "./fixtures";
import { onboardingImportMock } from "./mock";
import { KIND_PERMISSION, MASKED_BANK_FIELDS, MAX_DECIDE, MAX_VALUE_CHARS, PROPOSAL_FIELDS, proposalName, type OnboardingProposal, type ProposalFieldIssue, type ProposalStatus } from "./proposals";
import { PROPOSAL_KINDS, type OnboardingImport, type ProposalCounts, type ProposalKind } from "./types";

const STATUSES: readonly ProposalStatus[] = ["proposed", "created", "linked", "rejected"];
const DECIDED: ReadonlySet<ProposalStatus> = new Set(["created", "linked", "rejected"]);

const KIND_WORD: Record<ProposalKind, string> = { party: "party", product: "product", company_registration: "registration", company_bank_account: "bank account", numbering_series: "numbering series" };
const FIELD_LABEL: Record<string, string> = {
  legal_name: "Legal name", country: "Country", name: "Name", type_code: "Registration type", number: "Number", label: "Account label", currency: "Currency", account_number: "Account number", key: "Series", template: "Number format",
};
const REQUIRED: Record<ProposalKind, readonly string[]> = {
  party: ["legal_name", "country"],
  product: ["name"],
  company_registration: ["type_code", "number"],
  company_bank_account: ["label", "currency", "account_number"],
  numbering_series: ["key", "template"],
};

interface Row {
  p: OnboardingProposal;
  /** Fields the person edited. */
  edits: Set<string>;
}

let store = new Map<string, Row[]>();
let seq = 0;

export function resetProposalsMock(): void {
  store = new Map();
  seq = 0;
}
onMockReset(resetProposalsMock);

/** The backend's `mask()`: four bullets and the last four letters or digits (the whole text is replaced). */
const mask = (v: string) => {
  const tail = v.replace(/[^\p{L}\p{N}]/gu, "").slice(-4);
  return "••••" + (tail.length === 4 ? ` ${tail}` : "");
};
const issue = (field: string, code: string, message: string): ProposalFieldIssue => ({ field, code, message });

/** The shared checks on the current values: required fields; a warning about a field the person edited is dropped. */
function revalidate(r: Row): void {
  const { p } = r;
  p.errors = REQUIRED[p.kind].filter((f) => !(p.values[f] ?? "").trim()).map((f) => issue(f, "required", `${FIELD_LABEL[f] ?? f} is missing.`));
  p.warnings = p.warnings.filter((w) => (w.code === "registration_type_unclear" ? !(p.values.type_code ?? "").trim() : !(w.field && r.edits.has(w.field))));
}

function blank(batchId: string, kind: ProposalKind, over: Partial<OnboardingProposal>): Row {
  seq += 1;
  const p: OnboardingProposal = {
    id: fixtureId(57, seq),
    onboarding_import_id: batchId,
    kind,
    status: "proposed",
    source: "tally",
    values: {},
    edited_fields: [],
    confidence: null,
    field_confidence: {},
    evidence: [],
    occurrences: 1,
    errors: [],
    warnings: [],
    duplicate_of: null,
    duplicate_reason: null,
    created_record: null,
    decided_by: null,
    decided_at: null,
    version: 1,
    updated_at: nowIso(),
    ...over,
  };
  const row: Row = { p, edits: new Set() };
  revalidate(row);
  return row;
}

const fileOf = (batchId: string) => (batchId === CLOSED_BATCH_ID ? { id: fixtureId(56, 11), name: "tally-export-2026.xml" } : { id: fixtureId(56, 1), name: "INV-2025-118.pdf" });

/** Synthetic proposals: the first of each kind is a showcase (AI reading, duplicate, invalid, suggested, masked bank). */
function generate(batchId: string, kind: ProposalKind, i: number): Row {
  const f = fileOf(batchId);
  const quote = (field: string, q: string) => [{ file_id: f.id, filename: f.name, page: 1, field, quote: q }];
  if (kind === "party") {
    if (i === 0)
      return blank(batchId, kind, {
        source: "ai",
        confidence: 0.9,
        occurrences: 14,
        values: { legal_name: "Demo Northwind GmbH", roles: "customer", country: "DE", city: "Hamburg", email: "orders@northwind.example", tax_id: "DE811234567", payment_terms_days: "60" },
        field_confidence: { legal_name: 0.96, country: 0.9, city: 0.5, payment_terms_days: 0.7 },
        evidence: [...quote("legal_name", "Demo Northwind GmbH"), ...quote("city", "20457 Hamburg")],
        warnings: [issue("payment_terms_days", "from_document_terms", "Taken from the payment terms printed on the invoices.")],
      });
    if (i === 1)
      return blank(batchId, kind, {
        occurrences: 9,
        values: { legal_name: "Demo Noor Trading LLC", roles: "customer", country: "AE", city: "Dubai" },
        duplicate_of: { type: "party", id: fixtureId(58, 1), label: "Demo Noor Trading L.L.C." },
        duplicate_reason: "Same legal name and country",
        evidence: quote("legal_name", "Demo Noor Trading LLC"),
      });
    if (i === 2) return blank(batchId, kind, { occurrences: 7, values: { legal_name: "Sunrise Foods", roles: "supplier" }, evidence: quote("legal_name", "Sunrise Foods") });
    if (i === 3) return blank(batchId, kind, { source: "rules", occurrences: 5, values: { legal_name: "Demo Pacific Rim Imports", roles: "customer", country: "SG" }, evidence: quote("legal_name", "Demo Pacific Rim Imports Pte Ltd") });
    return blank(batchId, kind, { occurrences: Math.max(1, 5 - i), values: { legal_name: `Buyer ${i} Trading Co`, roles: "customer", country: "AE" } });
  }
  if (kind === "product") {
    if (i === 0)
      return blank(batchId, kind, {
        source: "ai",
        confidence: 0.82,
        occurrences: 11,
        values: { sku: "COT-TSH-001", name: "Cotton T-shirts", hs_code: "61091000", unit: "PCS", origin_country: "IN" },
        field_confidence: { name: 0.9, hs_code: 0.55 },
        warnings: [issue("sku", "sku_generated", "No SKU was found, so one was made up.")],
        evidence: quote("name", "Cotton T-shirts, round neck"),
      });
    if (i === 1) return blank(batchId, kind, { occurrences: 6, values: { sku: "TEA-250", name: "Assam tea 250 g", hs_code: "09023010", unit: "PCS" }, warnings: [issue("hs_code", "hs_not_in_home_schedule", "This HS code isn't in your country's tariff.")] });
    return blank(batchId, kind, { occurrences: Math.max(1, 4 - i), values: { sku: `ITEM-${100 + i}`, name: `Item ${i}`, unit: "PCS" } });
  }
  if (kind === "company_registration")
    return blank(batchId, kind, {
      source: "ai",
      confidence: 0.75,
      occurrences: 3,
      values: { number: "27AAAPL1234C1Z5", country: "IN" },
      warnings: [issue("type_code", "registration_type_unclear", "We couldn't tell the type: it could be GSTIN or IEC.")],
      evidence: quote("number", "GSTIN 27AAAPL1234C1Z5"),
    });
  if (kind === "company_bank_account")
    return blank(batchId, kind, {
      source: "ai",
      confidence: 0.88,
      occurrences: 4,
      values: { label: "Main account", currency: "USD", country: "IN", account_holder: "Demo Exports Private Limited", bank_name: "HDFC Bank", account_number: "50100123453000", swift_bic: "HDFCINBB" },
      evidence: quote("account_number", "A/c No. 50100123453000"),
    });
  return blank(batchId, kind, { source: "rules", occurrences: 2, values: { key: "invoice", template: "INV/{fy}/{seq:4}", reset: "fiscal_year", next_value: "1" }, evidence: quote("template", "INV/25-26/0001") });
}

/** Grow the batch's store to what its files yield (the file counts only grow while files are read). */
function ensure(base: OnboardingImport): Row[] {
  const rows = store.get(base.id) ?? [];
  store.set(base.id, rows);
  for (const kind of PROPOSAL_KINDS) {
    let want = base.proposals_by_kind?.[kind]?.proposed ?? 0;
    // The open batch also yields one registration, bank account and numbering series once reading has produced anything.
    if (base.id === OPEN_BATCH_ID && base.proposals.proposed > 0 && ["company_registration", "company_bank_account", "numbering_series"].includes(kind)) want = 1;
    let have = rows.filter((r) => r.p.kind === kind).length;
    while (have < want) rows.push(generate(base.id, kind, have++));
  }
  return rows;
}

// The batch mock derives its proposal counts from the files only. The batch and list operations call
// `onboardingImportMock.get` / `.list` when they run, so wrapping those two functions makes the counts follow the
// decisions (the six review operations below are the only ones this file registers).
const fromFiles = { get: onboardingImportMock.get, list: onboardingImportMock.list };

/** The batch with its proposal counts taken from the store. */
async function batchOf(id: string): Promise<{ base: OnboardingImport; rows: Row[] }> {
  const base = await fromFiles.get(id);
  return { base, rows: ensure(base) };
}

function overlay(base: OnboardingImport): OnboardingImport {
  const rows = ensure(base);
  const none = (): ProposalCounts => ({ proposed: 0, created: 0, linked: 0, rejected: 0 });
  const byKind: Partial<Record<ProposalKind, ProposalCounts>> = {};
  const total = none();
  for (const r of rows) {
    const c = (byKind[r.p.kind] ??= none());
    if (r.p.status in c) {
      c[r.p.status as keyof ProposalCounts] += 1;
      total[r.p.status as keyof ProposalCounts] += 1;
    }
  }
  return { ...base, proposals: total, proposals_by_kind: byKind as OnboardingImport["proposals_by_kind"] };
}

/** The proposal as this reader gets it: bank numbers masked without `bank:reveal`. */
function read(r: Row): OnboardingProposal {
  const p = structuredClone(r.p);
  p.edited_fields = DECIDED.has(p.status) ? p.edited_fields : [...r.edits].sort();
  if (p.kind === "company_bank_account" && !actorCan("bank:reveal")) {
    for (const k of Object.keys(p.values)) if (MASKED_BANK_FIELDS.has(k)) p.values[k] = mask(p.values[k]!);
    p.evidence = p.evidence.map((e) => ({ ...e, quote: mask(e.quote) }));
  }
  return p;
}

function find(rows: Row[], importId: string, id: string): Row {
  const row = rows.find((r) => r.p.id === id && r.p.onboarding_import_id === importId);
  if (!row) throw problem(404, "This proposed record isn't part of the import.", { code: "proposal_not_found" });
  return row;
}

const closed = () => problem(409, "This import is closed. Its proposals can't be changed any more.", { code: "onboarding_import_closed" });

function ensureUndecided(r: Row): void {
  if (DECIDED.has(r.p.status)) {
    const said = r.p.status === "created" ? "accepted" : r.p.status === "linked" ? "linked to an existing record" : "rejected";
    throw problem(409, `This proposed record was already ${said}. It can't be changed.`, { code: "proposal_decided", details: { status: r.p.status } });
  }
}

function ensureKind(r: Row): void {
  const needed = KIND_PERMISSION[r.p.kind];
  if (!actorCan(needed)) throw problem(403, `You don't have permission to add ${KIND_WORD[r.p.kind]}.`, { code: "kind_forbidden", details: { kind: r.p.kind, permission: needed } });
}

function invalid(errors: ProposalFieldIssue[]) {
  const messages = errors.map((e) => e.message).join(" ");
  const detail = errors.length === 1 ? `Fix 1 field before accepting: ${messages}` : `Fix ${errors.length} fields before accepting: ${messages}`;
  return problem(422, detail, { code: "proposal_invalid", details: { errors } });
}

function decide(r: Row, status: Exclude<ProposalStatus, "proposed">, record: OnboardingProposal["created_record"]): void {
  r.p.status = status;
  r.p.edited_fields = [...r.edits].sort();
  r.p.decided_by = mockActor().user_id;
  r.p.decided_at = nowIso();
  r.p.created_record = record;
  r.p.version += 1;
  r.p.updated_at = nowIso();
}

/** Revalidate, then link a duplicate (as_new false) or create the record. Throws `proposal_invalid`. */
function accept(r: Row, asNew: boolean): void {
  revalidate(r);
  if (r.p.errors.length) throw invalid(r.p.errors);
  if (r.p.duplicate_of && !asNew) return decide(r, "linked", { ...r.p.duplicate_of });
  decide(r, "created", { type: r.p.kind, id: mockUuid(), label: proposalName(r.p) || null });
}

function reject(r: Row): void {
  decide(r, "rejected", null);
}

export const proposalsMock = {
  async list(importId: string, q: { kind?: ProposalKind | null; status?: ProposalStatus | null; has_errors?: boolean | null; duplicates?: boolean | null; cursor?: string | null; limit?: number | null } = {}) {
    requirePermission("master:write");
    const { rows } = await batchOf(importId);
    const wanted = q.status ? [q.status] : STATUSES;
    const items = rows
      .filter((r) => wanted.includes(r.p.status) && (!q.kind || r.p.kind === q.kind))
      .filter((r) => q.has_errors == null || !!r.p.errors.length === q.has_errors)
      .filter((r) => q.duplicates == null || !!r.p.duplicate_of === q.duplicates)
      .sort((a, b) => (a.p.kind < b.p.kind ? -1 : a.p.kind > b.p.kind ? 1 : b.p.occurrences - a.p.occurrences || (a.p.id < b.p.id ? -1 : 1)))
      .map(read);
    return respond(mockPage(items, { cursor: q.cursor, limit: q.limit ?? undefined }));
  },
  async get(importId: string, id: string) {
    requirePermission("master:write");
    const { rows } = await batchOf(importId);
    return respond(read(find(rows, importId, id)));
  },
  async edit(importId: string, id: string, values: Record<string, string | null> | undefined, ifMatch: string | undefined) {
    requirePermission("master:write");
    // Body validation comes before every 404, 409 and 412 (the backend's request model).
    const entries = Object.entries(values ?? {});
    if (entries.length < 1 || entries.length > 40) throw invalidField("values", "Send between 1 and 40 fields.");
    const { base, rows } = await batchOf(importId);
    const r = find(rows, importId, id);
    if (base.status === "closed") throw closed();
    ensureUndecided(r);
    checkIfMatch(r.p.version, ifMatch);
    const allowed = PROPOSAL_FIELDS[r.p.kind];
    for (const [name, value] of entries) {
      if (!allowed.includes(name)) throw problem(422, `${name} isn't a field of a proposed ${KIND_WORD[r.p.kind]}.`, { code: "field_unknown", details: { field: name } });
      if (value != null && value.length > MAX_VALUE_CHARS) throw problem(422, `${FIELD_LABEL[name] ?? name} can be at most ${MAX_VALUE_CHARS} characters.`, { code: "value_too_long", details: { field: name } });
    }
    for (const [name, value] of entries) {
      const text = (value ?? "").trim();
      if (text) r.p.values[name] = text;
      else delete r.p.values[name];
      r.edits.add(name);
    }
    revalidate(r);
    r.p.version += 1;
    r.p.updated_at = nowIso();
    return respond(read(r));
  },
  async accept(importId: string, id: string, asNew: boolean | undefined, ifMatch: string | undefined) {
    requirePermission("master:write");
    const { base, rows } = await batchOf(importId);
    const r = find(rows, importId, id);
    if (base.status === "closed") throw closed();
    ensureUndecided(r);
    ensureKind(r);
    checkIfMatch(r.p.version, ifMatch);
    accept(r, !!asNew);
    return respond(read(r));
  },
  async reject(importId: string, id: string, ifMatch: string | undefined) {
    requirePermission("master:write");
    const { base, rows } = await batchOf(importId);
    const r = find(rows, importId, id);
    if (base.status === "closed") throw closed();
    ensureUndecided(r);
    checkIfMatch(r.p.version, ifMatch);
    reject(r);
    return respond(read(r));
  },
  async decide(importId: string, body: { decision: "accept" | "reject"; ids: string[]; as_new?: boolean } | undefined) {
    requirePermission("master:write");
    const ids = body?.ids ?? [];
    if (ids.length < 1 || ids.length > MAX_DECIDE) throw invalidField("ids", `Send between 1 and ${MAX_DECIDE} proposals.`);
    if (new Set(ids).size !== ids.length) throw invalidField("ids", "Each proposal can be listed only once.");
    const { base, rows } = await batchOf(importId);
    if (base.status === "closed") throw closed();
    const results = ids.map((id) => {
      const r = rows.find((x) => x.p.id === id);
      if (!r) return { id, status: null, error: { code: "proposal_not_found", message: "This proposed record isn't part of the import." } };
      const before = r.p.status;
      try {
        ensureUndecided(r);
        if (body!.decision === "accept") {
          ensureKind(r);
          accept(r, !!body!.as_new);
        } else reject(r);
        return { id, status: r.p.status, error: null };
      } catch (err) {
        const e = err as { code?: string; message: string };
        return { id, status: before, error: { code: e.code ?? "error", message: e.message } };
      }
    });
    return respond({ results });
  },
  /** Tests: put proposals into a batch's store (after anything its files yielded). */
  seed(importId: string, rows: (Partial<OnboardingProposal> & { kind: ProposalKind })[]): OnboardingProposal[] {
    const list = store.get(importId) ?? [];
    store.set(importId, list);
    return rows.map((over) => {
      const row = blank(importId, over.kind, over);
      list.push(row);
      return structuredClone(row.p);
    });
  },
};

onboardingImportMock.get = async (id) => overlay(await fromFiles.get(id));
onboardingImportMock.list = async (query) => {
  const page = await fromFiles.list(query);
  return { ...page, items: page.items.map(overlay) };
};

/** The six review operations. */
export function registerProposalsMockOps(): void {
  defineMockOp("list_onboarding_proposals", ({ path, query }) => proposalsMock.list(path!.onboarding_import_id, query));
  defineMockOp("get_onboarding_proposal", ({ path }) => proposalsMock.get(path!.onboarding_import_id, path!.proposal_id));
  defineMockOp("edit_onboarding_proposal", ({ path, body, ifMatch }) => proposalsMock.edit(path!.onboarding_import_id, path!.proposal_id, body?.values, ifMatch));
  defineMockOp("accept_onboarding_proposal", ({ path, body, ifMatch }) => proposalsMock.accept(path!.onboarding_import_id, path!.proposal_id, body?.as_new, ifMatch));
  defineMockOp("reject_onboarding_proposal", ({ path, ifMatch }) => proposalsMock.reject(path!.onboarding_import_id, path!.proposal_id, ifMatch));
  defineMockOp("decide_onboarding_proposals", ({ path, body }) => proposalsMock.decide(path!.onboarding_import_id, body));
}
registerProposalsMockOps();
