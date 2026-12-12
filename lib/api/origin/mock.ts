/**
 * Mock adapter for origin worksheets with the backend's rules (origin_worksheet_service): the hs code defaults to
 * the product's, an unknown agreement is 422 origin_agreement_unknown, an input in another currency than the
 * price is 422 origin_input_currency_mismatch, every save recomputes the result, confirm needs a passing result
 * (409 origin_worksheet_not_passing) and locks, and editing a confirmed worksheet archives it and answers with
 * the new revision. Writes need trade:write; reads trade:read.
 */
import { mockResponse } from "@/lib/api/core/mock";
import { minorUnits } from "@/components/ui";
import { mockActor, mockHome } from "@/lib/api/setup/mock-kit";
import { checkVersion, conflict, fieldError, newId, notFound, nowIso, pageOf, requirePermission, todayIso, unprocessable } from "@/lib/api/products/mock-kit";
import { mockProduct } from "@/lib/api/products/mock";
import { changedAfterEdition, evaluateOrigin, MOCK_AGREEMENTS } from "./evaluate";
import { editionLabel, inForceFrom, needsPair } from "./logic";
import type { OriginApi } from "./api";
import type { OriginInput, OriginInputRead, OriginWorksheet } from "./types";

const IPA = "00000011-0000-7000-8000-000000000001";
const SEED_ID = "00000071-0000-7000-8000-000000000001";

function seed(): OriginWorksheet[] {
  const inputs: OriginInput[] = [
    { description: "Crude propylene feed", hs_code: "27011900", origin: "IN", value: "400", currency: "USD" },
    { description: "Catalyst", hs_code: "38151200", origin: "DE", value: "150", currency: "USD" },
  ];
  const at = new Date(Date.now() - 3 * 86_400_000).toISOString();
  return [build({ id: SEED_ID, product_id: IPA, agreement_code: "SYN-FTA", hs_code: "29051220", price_basis: "FOB", price_amount: "1000.0000", price_currency: "USD", inputs, valid_from: todayIso(), valid_to: null, exporting_country: null, importing_country: null, created_at: at })];
}

let store: OriginWorksheet[] = seed();

export function resetOriginMock(): void {
  store = seed();
}

type Core = Pick<OriginWorksheet, "id" | "product_id" | "agreement_code" | "hs_code" | "price_basis" | "price_amount" | "price_currency" | "valid_from" | "valid_to" | "exporting_country" | "importing_country"> & { inputs: OriginInput[]; created_at: string };

function readInputs(inputs: OriginInput[], currency: string): OriginInputRead[] {
  return inputs.map((i) => ({
    description: i.description,
    hs_code: i.hs_code,
    origin: i.origin ?? null,
    value: String(i.value),
    currency: i.currency ?? currency,
    supplier_party_id: i.supplier_party_id ?? null,
    evidence_document_id: i.evidence_document_id ?? null,
  }));
}

function agreementOf(code: string) {
  const a = MOCK_AGREEMENTS.find((x) => x.code === code);
  if (!a) throw unprocessable("origin_agreement_unknown", `${code} isn't a trade agreement we know.`, { agreement_code: code });
  return a;
}

const upper = (c: string | null | undefined): string | null => (c ? c.toUpperCase() : null);

/** The workspace's country when the agreement has it as a party (an unknown agreement fails later). */
function defaultExporter(agreementCode: string): string | null {
  const a = MOCK_AGREEMENTS.find((x) => x.code === agreementCode);
  const home = mockHome().country.toUpperCase();
  return a && a.party_countries.includes(home) ? home : null;
}

function checkCurrencies(inputs: readonly OriginInput[], currency: string): void {
  const bad = inputs.findIndex((i) => i.currency && i.currency !== currency);
  if (bad >= 0) throw unprocessable("origin_input_currency_mismatch", `Input ${bad + 1} is in ${inputs[bad].currency}, the price is in ${currency}.`, { index: bad, currency });
}

/** The backend's checks on the header, in its order (422 codes). */
function checkHeader(c: Pick<Core, "agreement_code" | "hs_code" | "price_amount" | "price_currency" | "valid_from" | "valid_to">, inputs: readonly OriginInput[]): void {
  if (!/^[A-Za-z]{3}$/.test(c.price_currency)) throw unprocessable("origin_currency_invalid", `${c.price_currency} isn't a currency code.`);
  const places = (String(c.price_amount).split(".")[1] ?? "").replace(/0+$/, "").length;
  if (places > minorUnits(c.price_currency)) throw unprocessable("origin_amount_precision", `${c.price_currency} has ${minorUnits(c.price_currency)} decimals.`);
  if (!c.hs_code) throw unprocessable("origin_hs_code_required", "The worksheet needs an HS code.");
  agreementOf(c.agreement_code);
  checkCurrencies(inputs, c.price_currency);
  if (c.valid_to && c.valid_from && c.valid_to < c.valid_from) throw unprocessable("origin_validity_order", "Valid until is before valid from.");
}

const baseName = (b: string) => (b === "EXW" ? "ex-works" : b);

/** Price basis, countries are parties, trading parties required, party not in force, agreement not in force: the server's order. */
function checkTrade(c: Pick<Core, "agreement_code" | "price_basis" | "valid_from" | "exporting_country" | "importing_country">): void {
  const a = agreementOf(c.agreement_code);
  if (!a.price_bases.includes(c.price_basis)) throw unprocessable("origin_price_basis_not_accepted", `${a.name} measures value on the ${a.price_bases.map(baseName).join(" or ")} price. Enter the price on that basis.`, { agreement_code: a.code });
  const pair = [["exporting_country", c.exporting_country], ["importing_country", c.importing_country]] as const;
  for (const [field, country] of pair) {
    if (country && !a.party_countries.includes(country)) throw unprocessable("origin_country_not_party", `${country} isn't a party to ${a.name}.`, { field, agreement_code: a.code });
  }
  if (needsPair(a)) {
    for (const [field, country] of pair) {
      if (!country) throw unprocessable("origin_trading_parties_required", `${a.name} entered into force on different dates for different countries. Choose the exporting and importing countries.`, { field, agreement_code: a.code });
    }
  }
  let start = a.effective_from;
  for (const [, country] of pair) {
    if (!country) continue;
    const since = inForceFrom(a, country);
    if (since === null) throw unprocessable("origin_party_not_in_force", `${a.name} isn't in force for ${country}. A preference can't be claimed under it for this trade.`, { country, agreement_code: a.code });
    if (since > start) start = since;
  }
  if (c.valid_from && c.valid_from < start) throw unprocessable("origin_agreement_not_in_force", `${a.name} is in force from ${start}.`, { agreement_code: a.code });
}

/** The HS edition check: the product's code, then the first non-originating input's. */
function checkEdition(c: Pick<Core, "agreement_code" | "hs_code" | "inputs">): void {
  const a = agreementOf(c.agreement_code);
  const hit = changedAfterEdition(a, c.hs_code, c.inputs);
  if (!hit) return;
  throw unprocessable("origin_hs_edition_changed", `HS ${hit.hs} changed after ${editionLabel(a.hs_edition)}, the edition ${a.name}'s rules are written in, so it can't be checked automatically. Ask a customs broker to check this worksheet.`, { agreement_code: a.code, ...(hit.index === null ? {} : { index: hit.index }) });
}

function build(c: Core & Partial<Pick<OriginWorksheet, "supersedes_id" | "revision_no" | "version">>): OriginWorksheet {
  const agreement = agreementOf(c.agreement_code);
  const valid_from = c.valid_from ?? todayIso();
  checkHeader({ ...c, valid_from }, c.inputs);
  checkTrade({ ...c, valid_from });
  checkEdition(c);
  const result = evaluateOrigin(agreement, c.hs_code, String(c.price_amount), c.inputs);
  const now = nowIso();
  return {
    agreement_name: agreement.name,
    archived_at: null,
    confirmed_at: null,
    decided_by: null,
    locked: false,
    supersedes_id: null,
    revision_no: 1,
    version: 1,
    created_by: null,
    updated_by: null,
    updated_at: now,
    ...c,
    price_amount: String(c.price_amount),
    inputs: readInputs(c.inputs, c.price_currency),
    result,
    result_status: result.status,
    valid_from: c.valid_from ?? todayIso(),
    created_at: c.created_at ?? now,
  } as OriginWorksheet;
}

function find(id: string): OriginWorksheet {
  const w = store.find((x) => x.id === id);
  if (!w) throw notFound("Origin worksheet");
  return w;
}

/** The worksheet's stored inputs as writes (so a PATCH without `inputs` re-checks the same ones). */
const asInputs = (w: OriginWorksheet): OriginInput[] => w.inputs.map((i) => ({ ...i }));

export const mockOriginApi: OriginApi = {
  async agreements() {
    requirePermission("trade:read");
    return mockResponse(MOCK_AGREEMENTS);
  },
  async list(productId, query = {}) {
    requirePermission("trade:read");
    const items = store.filter((w) => w.product_id === productId && (query.include_archived || !w.archived_at) && (!query.agreement_code || w.agreement_code === query.agreement_code)).sort((a, b) => b.created_at.localeCompare(a.created_at) || b.revision_no - a.revision_no);
    return mockResponse(pageOf(items, query.cursor, query.limit));
  },
  async get(id) {
    requirePermission("trade:read");
    return mockResponse(find(id));
  },
  async create(productId, body) {
    requirePermission("trade:write");
    const p = mockProduct(productId);
    if (!p) throw notFound("Product");
    if (!(Number(body.price_amount) > 0)) throw fieldError("price_amount", "price_amount_positive");
    const w = build({
      id: newId(0x71),
      product_id: productId,
      agreement_code: body.agreement_code,
      hs_code: body.hs_code ?? p.hs_code ?? "",
      price_basis: body.price_basis,
      price_amount: String(body.price_amount),
      price_currency: body.price_currency,
      inputs: body.inputs ?? [],
      valid_from: body.valid_from ?? todayIso(),
      valid_to: body.valid_to ?? null,
      // Left out: the workspace's own country when it is a party (the server's default); sent as null: none.
      exporting_country: upper("exporting_country" in body ? body.exporting_country : defaultExporter(body.agreement_code)),
      importing_country: upper(body.importing_country),
      created_at: nowIso(),
    });
    store = [w, ...store];
    return mockResponse(w);
  },
  async update(id, body, version) {
    requirePermission("trade:write");
    const w = find(id);
    checkVersion(w.version, version);
    if (w.archived_at) throw conflict("subject_archived", "This version was replaced by a newer one.");
    const core: Core = {
      id: w.id,
      product_id: w.product_id,
      agreement_code: body.agreement_code ?? w.agreement_code,
      hs_code: body.hs_code ?? w.hs_code,
      price_basis: body.price_basis ?? w.price_basis,
      price_amount: String(body.price_amount ?? w.price_amount),
      price_currency: body.price_currency ?? w.price_currency,
      inputs: body.inputs ?? asInputs(w),
      valid_from: body.valid_from ?? w.valid_from,
      valid_to: body.valid_to === undefined ? w.valid_to : body.valid_to,
      exporting_country: body.exporting_country === undefined ? w.exporting_country : upper(body.exporting_country),
      importing_country: body.importing_country === undefined ? w.importing_country : upper(body.importing_country),
      created_at: w.created_at,
    };
    if (w.locked) {
      // A confirmed worksheet is evidence: the edit archives it and the new revision starts unconfirmed.
      const next = build({ ...core, id: newId(0x71), supersedes_id: w.id, revision_no: w.revision_no + 1, created_at: nowIso() });
      store = [next, ...store.map((x) => (x.id === w.id ? { ...x, archived_at: nowIso(), version: x.version + 1 } : x))];
      return mockResponse(next);
    }
    const next = build({ ...core, supersedes_id: w.supersedes_id, revision_no: w.revision_no, version: w.version + 1 });
    store = store.map((x) => (x.id === id ? next : x));
    return mockResponse(next);
  },
  async confirm(id, version) {
    requirePermission("trade:write");
    const w = find(id);
    checkVersion(w.version, version);
    if (w.locked) throw conflict("origin_worksheet_confirmed", "This worksheet is already confirmed.");
    if (w.result.status !== "pass") throw conflict("origin_worksheet_not_passing", "Only a worksheet that qualifies can be confirmed.");
    const next: OriginWorksheet = { ...w, locked: true, confirmed_at: nowIso(), decided_by: mockActor().user_id, version: w.version + 1, updated_at: nowIso() };
    store = store.map((x) => (x.id === id ? next : x));
    return mockResponse(next);
  },
};
