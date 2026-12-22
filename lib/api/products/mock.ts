/**
 * Mock adapter for products: in-memory state with the backend's rules (product_service.py,
 * product_catalog_service.py): unique live SKUs (409), CAS check digit and HS shape (422), ETag versions
 * (412/428), archive with dependents (409), restore for owners/admins only, DG ⇄ is_dg, effective-dated
 * classifications with pack data and warnings, unit conversion checks, packing weight/volume derivation,
 * one default packing per product, packing archive blocked by live price lists.
 */
import { mockResponse } from "@/lib/api/core/mock";
import type { Dependent } from "@/lib/api/core/errors";
import { addDays } from "@/lib/dates";
import { masterListsTable } from "@/lib/api/master-lists/mock";
import { cmp, toPlain, tryDec } from "./decimal";
import {
  checkConversions,
  checkPacking,
  checkProductDraft,
  formatHs,
  hs6Differs,
  hsChapter,
  normalizeHs,
  PACKING_FIELDS,
  productGroupKey,
  rederiveWeights,
  UnitConverter,
  unitFacts,
  validateCas,
  type Issue,
} from "./logic";
import {
  checkVersion,
  conflict,
  fieldError,
  forbidden,
  hasDependents,
  matchesQuery,
  mockCan,
  newId,
  notFound,
  nowIso,
  pageOf,
  preconditionFailed,
  requirePermission,
  todayIso,
  unprocessable,
} from "./mock-kit";
import { classificationFixtures, dgFixtures, K, packingFixtures, priceHistoryFixtures, productFixtures, specRevisionFixtures, supplierFixtures, unitFixtures, type StoredClassification } from "./fixtures";
import { partyById, partyHasRole } from "./parties";
import { resetHsReviewMock } from "./hs-review-mock";
import { mockBomApi, resetBomMock } from "./mock-bom";
import { CONTAINER_TYPES, PACKAGE_TYPES, TARIFF_LINES, UNITS } from "./reference";
import type { PackingUsersProvider, ProductBoardParams, ProductDependentsProvider, ProductListParams, ProductsApi } from "./api";
import type {
  BuyerPriceSummary,
  ClassificationRead,
  DGInfoRead,
  ExportPolicyRead,
  IncentiveRateRead,
  PackingCreate,
  PackingRead,
  PriceHistoryEntry,
  ProductBoard,
  ProductDetail,
  ProductGroup,
  ProductGroupBy,
  ProductRead,
  ProductSupplier,
  SpecParameter,
  SpecParameterIn,
  SpecRevision,
  SupplierApproval,
  TariffCodeRead,
} from "./types";

/* ================================================================ state */

interface State {
  products: ProductDetail[];
  classifications: StoredClassification[];
  dg: DGInfoRead[];
  units: Record<string, Record<string, string>>;
  packings: PackingRead[];
  specs: SpecRevision[];
  suppliers: ProductSupplier[];
  history: (PriceHistoryEntry & { product_id: string })[];
}

function seed(): State {
  return {
    products: productFixtures(),
    classifications: classificationFixtures(),
    dg: dgFixtures(),
    units: unitFixtures(),
    packings: packingFixtures(),
    specs: specRevisionFixtures(),
    suppliers: supplierFixtures(),
    history: priceHistoryFixtures() as State["history"],
  };
}

let state: State = seed();
const dependentProviders = new Set<ProductDependentsProvider>();
const packingUserProviders = new Set<PackingUsersProvider>();
const listeners = new Set<() => void>();

/** Restore the fixtures (tests). */
export function resetProductsMock(): void {
  state = seed();
  resetBomMock();
  resetHsReviewMock();
  listeners.forEach((fn) => fn());
}

export function registerProductDependents(fn: ProductDependentsProvider): () => void {
  dependentProviders.add(fn);
  return () => dependentProviders.delete(fn);
}

export function registerPackingUsers(fn: PackingUsersProvider): () => void {
  packingUserProviders.add(fn);
  return () => packingUserProviders.delete(fn);
}

/** Called after any change (other mocks that copy product facts can refresh). */
export function onProductsChanged(fn: () => void): () => void {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

function changed() {
  listeners.forEach((fn) => fn());
}

const FACTS = unitFacts(UNITS);
const PACKAGE_CODES = new Set(PACKAGE_TYPES.map((p) => p.code));
const CONTAINER_CODES = new Set(CONTAINER_TYPES.map((c) => c.code));

/* ================================================================ read helpers other mocks use */

/** The live or archived product (a copy), or undefined. */
export function mockProduct(productId: string): ProductDetail | undefined {
  const p = state.products.find((x) => x.id === productId);
  return p ? structuredClone(p) : undefined;
}

export function mockProducts(): ProductDetail[] {
  return structuredClone(state.products);
}

export function mockPacking(packingId: string): PackingRead | undefined {
  const p = state.packings.find((x) => x.id === packingId);
  return p ? structuredClone(p) : undefined;
}

export function mockPackingsOf(productId: string): PackingRead[] {
  return structuredClone(state.packings.filter((p) => p.product_id === productId && !p.archived_at));
}

/** The product's unit converter (base unit, typed conversions, SI factors). */
export function mockConverter(productId: string): UnitConverter | null {
  const p = state.products.find((x) => x.id === productId);
  if (!p) return null;
  const typed = Object.entries(state.units[productId] ?? {}).map(([unit, factor]) => ({ unit, factor }));
  return UnitConverter.of(p.unit, typed, FACTS);
}

/* ================================================================ products */

function requireProduct(id: string): ProductDetail {
  const p = state.products.find((x) => x.id === id);
  if (!p) throw notFound("Product");
  return p;
}

function requireWritable(id: string): ProductDetail {
  requirePermission("master:write");
  const p = requireProduct(id);
  if (p.archived_at) throw conflict("subject_archived", "This record is archived. Restore it to change it.");
  return p;
}

function toRead(p: ProductDetail): ProductRead {
  const { images: _images, ...read } = p;
  void _images;
  return structuredClone(read);
}

function issueError(issue: Issue): never {
  if (issue.field) throw fieldError(issue.field, issue.code, issue.code);
  throw unprocessable(issue.code, issue.code, issue.params ?? {});
}

function ensureSkuFree(sku: string, except?: string) {
  if (state.products.some((p) => p.sku === sku && !p.archived_at && p.id !== except)) {
    throw conflict("sku_taken", `A product with SKU ${sku} already exists.`, { sku });
  }
}

function normalizeCasOrThrow(raw: string | null | undefined): string | null | undefined {
  if (raw === undefined || raw === null || raw === "") return raw === "" ? null : raw;
  const r = validateCas(raw);
  if (!r.ok) issueError(r.issue);
  return r.value;
}

function filtered(q: ProductListParams = {}): ProductDetail[] {
  if (q.include_archived) requirePermission("records:archived");
  return state.products
    .filter((p) => q.include_archived || !p.archived_at)
    .filter((p) => !q.category || p.category === q.category)
    .filter((p) => q.is_dg === undefined || q.is_dg === null || p.is_dg === q.is_dg)
    .filter((p) => !q.hs_chapter || (q.hs_chapter === "none" ? !p.hs_code : hsChapter(p.hs_code) === q.hs_chapter))
    .filter((p) => !q.origin_country || (q.origin_country === "none" ? !p.origin_country : p.origin_country === q.origin_country.toUpperCase()))
    .filter((p) => matchesQuery(q.q, p.sku, p.name, p.hs_code, p.cas_number, p.technical_name, p.customs_description))
    .sort((a, b) => a.name.localeCompare(b.name) || a.id.localeCompare(b.id));
}

const CATEGORY_LABEL: Record<string, string> = {
  chemicals: "Chemicals",
  pharma: "Pharma",
  textiles: "Textiles",
  agri: "Agriculture",
  food: "Food",
  engineering: "Engineering",
  ceramics: "Ceramics",
  electronics: "Electronics",
  other: "Other",
};

function countryName(code: string): string {
  try {
    return new Intl.DisplayNames(["en"], { type: "region" }).of(code) ?? code;
  } catch {
    return code;
  }
}

function groupLabel(by: ProductGroupBy, key: string): string {
  if (key === "none") return "Not stated";
  if (by === "category") return CATEGORY_LABEL[key] ?? key;
  if (by === "dg") return key === "dg" ? "Dangerous goods" : "Not dangerous goods";
  if (by === "hs_chapter") return `Chapter ${key}`;
  return countryName(key);
}

const BOARD_PER_GROUP = 20;

function board(q: ProductBoardParams): ProductBoard {
  const rows = filtered(q);
  const groups = new Map<string, ProductRead[]>();
  if (q.show_empty) {
    if (q.group_by === "category") Object.keys(CATEGORY_LABEL).forEach((k) => groups.set(k, []));
    if (q.group_by === "dg") ["dg", "not_dg"].forEach((k) => groups.set(k, []));
  }
  for (const p of rows) {
    const key = productGroupKey(p, q.group_by);
    groups.set(key, [...(groups.get(key) ?? []), toRead(p)]);
  }
  const out: ProductGroup[] = [...groups].map(([key, items]) => ({
    key,
    label: groupLabel(q.group_by, key),
    count: items.length,
    items: items.slice(0, BOARD_PER_GROUP),
    next_cursor: items.length > BOARD_PER_GROUP ? String(BOARD_PER_GROUP) : null,
  }));
  if (q.group_by !== "category") out.sort((a, b) => (a.key === "none" ? 1 : b.key === "none" ? -1 : a.label.localeCompare(b.label)));
  return { group_by: q.group_by, groups: out };
}

/** Open sales orders (from price history) using the product, plus what other mocks report. */
function productDependents(productId: string): Dependent[] {
  const OPEN = new Set(["draft", "pi_issued", "confirmed", "partially_shipped"]);
  const refs = [...new Set(state.history.filter((h) => h.product_id === productId && h.kind === "sales_order" && OPEN.has(h.status)).map((h) => h.ref))];
  const out: Dependent[] = refs.length ? [{ subject_type: "sales_order", label: "Open sales orders", count: refs.length, refs }] : [];
  dependentProviders.forEach((fn) => out.push(...fn(productId)));
  return out.filter((d) => d.count > 0);
}

/* ================================================================ classification */

interface PackData {
  pack: string;
  name: string;
  schedule: string;
  exportLength: number[];
  importLength: number[];
  /** Export policy and incentive data (India pack only in the demo). */
  data: boolean;
}

const PACKS: Record<string, PackData> = {
  IN: { pack: "in", name: "India", schedule: "ITC-HS", exportLength: [8], importLength: [8], data: true },
  US: { pack: "us", name: "United States", schedule: "HTS", exportLength: [10], importLength: [10], data: false },
  DE: { pack: "eu", name: "European Union", schedule: "CN", exportLength: [8], importLength: [8, 10], data: false },
  FR: { pack: "eu", name: "European Union", schedule: "CN", exportLength: [8], importLength: [8, 10], data: false },
  AE: { pack: "ae", name: "United Arab Emirates", schedule: "UAE Customs Tariff", exportLength: [8], importLength: [8, 12], data: false },
  BR: { pack: "br", name: "Brazil", schedule: "NCM", exportLength: [8], importLength: [8], data: false },
  VN: { pack: "vn", name: "Vietnam", schedule: "AHTN", exportLength: [8], importLength: [8], data: false },
  KE: { pack: "ke", name: "Kenya", schedule: "EAC CET", exportLength: [8], importLength: [8], data: false },
};

function packOf(country: string): PackData {
  return PACKS[country] ?? { pack: country.toLowerCase(), name: countryName(country), schedule: "HS", exportLength: [6, 8, 10, 12], importLength: [6, 8, 10, 12], data: false };
}

/** India pack: export policy by prefix (ITC(HS) Schedule 2) and RoDTEP rates; synthetic figures. */
const IN_POLICY: { prefix: string; policy: "free" | "restricted" | "prohibited" | "ste"; conditions: string }[] = [
  { prefix: "10063020", policy: "free", conditions: "Basmati rice: export contracts registered with the commodity board before shipment." },
  { prefix: "1006", policy: "restricted", conditions: "Non-basmati rice: export under licence or notified quota." },
  { prefix: "3004", policy: "free", conditions: "Subject to drug export registration where the destination requires it." },
];
const IN_RATES: { prefix: string; rate: string; cap: string | null; capUnit: string | null }[] = [
  { prefix: "290512", rate: "1.20", cap: "1.10", capUnit: "KGM" },
  { prefix: "291521", rate: "0.90", cap: null, capUnit: null },
  { prefix: "0904", rate: "1.00", cap: "6.50", capUnit: "KGM" },
  { prefix: "0908", rate: "1.00", cap: null, capUnit: null },
  { prefix: "5208", rate: "2.40", cap: null, capUnit: null },
  { prefix: "6302", rate: "4.30", cap: null, capUnit: null },
  { prefix: "6907", rate: "1.50", cap: null, capUnit: null },
  { prefix: "8413", rate: "0.70", cap: null, capUnit: null },
];

function tariffCodeRead(country: string, code: string): TariffCodeRead {
  const line = TARIFF_LINES.find((t) => t.country === country && t.code === code) ?? null;
  return { code, formatted: line?.formatted ?? formatHs(code), schedule: packOf(country).schedule, hs6: code.slice(0, 6), tariff_line: line };
}

function classificationRead(row: StoredClassification, product: ProductDetail, date?: string | null): ClassificationRead {
  const pack = packOf(row.country);
  const asOf = date ?? todayIso();
  const warnings: ClassificationRead["warnings"] = [];
  for (const [code, label] of [
    [row.export_code, "Export"],
    [row.import_code, "Import"],
  ] as const) {
    if (!code) continue;
    if (product.hs_code && hs6Differs(code, product.hs_code)) {
      warnings.push({ code: "hs6_differs", message: `${label} code ${formatHs(code)} doesn't start with the product's HS code ${product.hs_code.slice(0, 6)}.` });
    }
    if (TARIFF_LINES.some((t) => t.country === row.country) && !TARIFF_LINES.some((t) => t.country === row.country && t.code === code)) {
      warnings.push({ code: "not_in_schedule", message: `${label} code ${formatHs(code)} isn't in our copy of the ${pack.schedule} schedule. Check it in the official schedule.` });
    }
  }
  let policy: ExportPolicyRead | null = null;
  const rates: IncentiveRateRead[] = [];
  if (row.export_code && !pack.data) warnings.push({ code: "no_pack_data", message: `We have no export policy or incentive data for ${pack.name} yet.` });
  if (row.export_code && pack.data) {
    const hit = IN_POLICY.find((p) => row.export_code!.startsWith(p.prefix));
    policy = {
      policy: hit?.policy ?? "free",
      label: { free: "Free", restricted: "Restricted", prohibited: "Prohibited", ste: "State trading enterprise" }[hit?.policy ?? "free"],
      basis: hit ? "listed" : "default",
      conditions: hit?.conditions ?? "",
      matched_prefix: hit?.prefix ?? null,
      valid_from: hit ? "2026-04-01" : null,
      valid_to: null,
      rules_complete: !!hit,
      source: "ITC(HS) 2026, Schedule 2 (Export Policy)",
      note: hit ? null : `Not listed as regulated in our data for ${pack.name}. Confirm the export policy of ${formatHs(row.export_code)} in the official schedule.`,
    };
    for (const r of IN_RATES.filter((x) => row.export_code!.startsWith(x.prefix))) {
      rates.push({
        programme: "rodtep",
        programme_name: "RoDTEP (Remission of Duties and Taxes on Exported Products)",
        matched_prefix: r.prefix,
        rate_pct: r.rate,
        notified_rate_pct: r.rate,
        cap_amount: r.cap,
        notified_cap_amount: r.cap,
        cap_currency: r.cap ? "INR" : null,
        cap_unit: r.capUnit,
        valid_from: "2026-04-01",
        valid_to: "2027-03-31",
        verified: true,
        // Automatic costing uses verified rates only (backend ADR 0126).
        used_in_costing: true,
        sources: ["Synthetic schedule for the demo workspace"],
        notes: [],
      });
    }
  }
  return {
    product_id: row.product_id,
    country: row.country,
    pack: pack.pack,
    export_tariff: row.export_code ? tariffCodeRead(row.country, row.export_code) : null,
    import_tariff: row.import_code ? tariffCodeRead(row.country, row.import_code) : null,
    notes: row.notes,
    as_of: asOf,
    export_policy: policy,
    incentive_rates: rates,
    warnings,
    version: row.version,
    updated_at: row.updated_at,
  };
}

function checkTariff(country: string, raw: string | null | undefined, direction: "export" | "import"): string | null {
  if (raw === undefined || raw === null || raw === "") return null;
  const field = `${direction}_code`;
  if (!/^[0-9 .\-]{4,20}$/.test(raw)) throw fieldError(field, "tariff_format", "tariff_code_invalid");
  const code = normalizeHs(raw);
  const pack = packOf(country);
  const lengths = direction === "export" ? pack.exportLength : pack.importLength;
  if (!lengths.includes(code.length)) {
    throw unprocessable("tariff_code_invalid", `${direction === "export" ? "Export" : "Import"} code: ${pack.schedule} codes have ${lengths.join(" or ")} digits.`, {
      field,
      issues: [{ code: "tariff_length", message: `${pack.schedule} codes have ${lengths.join(" or ")} digits.` }],
    });
  }
  return code;
}

/* ================================================================ units and packings */

function unitsRead(p: ProductDetail) {
  const base = UNITS.find((u) => u.code === p.unit);
  return {
    product_id: p.id,
    base_unit: p.unit,
    base_unit_name: base?.name ?? null,
    conversions: Object.entries(state.units[p.id] ?? {}).map(([unit, factor]) => {
      const ref = UNITS.find((u) => u.code === unit);
      const fixed = !!ref?.factor_to_base && !!base?.factor_to_base && ref.kind === base.kind;
      return { unit, name: ref?.name ?? unit, kind: ref?.kind ?? "", factor, fixed };
    }),
    version: p.version,
  };
}

function packingName(code: string | null | undefined): string | null {
  return PACKAGE_TYPES.find((t) => t.code === code)?.name ?? masterListsTable.all().find((e) => e.kind === "package_type" && e.code === code)?.name ?? null;
}

// custom package types and places
/** A packing takes a standard code, a live custom package type of the workspace, or a code it already stores (BE #894). */
function packageCodesFor(stored: (string | null | undefined)[] = []): Set<string> {
  const codes = new Set(PACKAGE_CODES);
  for (const e of masterListsTable.all()) if (e.kind === "package_type" && !e.archived_at) codes.add(e.code);
  for (const c of stored) if (c) codes.add(c);
  return codes;
}

/** On create the backend fills what was left empty from a custom package type: the empty weight and the size. Updates never fill. */
function fillFromPackageType(body: PackingCreate): PackingCreate {
  const entry = masterListsTable.all().find((e) => e.kind === "package_type" && !e.archived_at && e.code === body.package_type && !PACKAGE_CODES.has(e.code));
  if (!entry) return body;
  const out: PackingCreate = { ...body };
  // The backend counts a key that is sent as given, even when its value is null.
  const given = (k: keyof PackingCreate) => k in body || body[k] != null;
  if (entry.tare_kg && !given("tare_weight") && !given("gross_weight") && body.net_weight != null && body.net_weight !== "" && (out.weight_unit || "KGM") === "KGM") out.tare_weight = entry.tare_kg;
  if (entry.length_cm && entry.width_cm && entry.height_cm && !given("length") && !given("width") && !given("height") && !given("dimension_unit")) {
    out.length = entry.length_cm;
    out.width = entry.width_cm;
    out.height = entry.height_cm;
    out.dimension_unit = "CMT";
  }
  return out;
}

type PackingValues = Pick<PackingRead, (typeof PACKING_FIELDS)[number]>;

function str(v: unknown): string | null {
  if (v === undefined || v === null || v === "") return null;
  const d = tryDec(v as string);
  return d ? toPlain(d) : String(v);
}

function checkedPacking(product: ProductDetail, values: Partial<PackingCreate> & { volume_cbm?: string | null }, stored: (string | null | undefined)[] = []): PackingValues {
  const converter = mockConverter(product.id)!;
  const r = checkPacking(
    {
      ...values,
      quantity_per_package: values.quantity_per_package as string | null,
      net_weight: values.net_weight as string | null,
      tare_weight: values.tare_weight as string | null,
      gross_weight: values.gross_weight as string | null,
      length: values.length as string | null,
      width: values.width as string | null,
      height: values.height as string | null,
    },
    { packageTypes: packageCodesFor(stored), containerTypes: CONTAINER_CODES, converter },
  );
  if (r.issues.length) issueError(r.issues[0]);
  const d = r.derived;
  return {
    name: String(values.name).trim(),
    package_type: values.package_type!,
    quantity_per_package: str(values.quantity_per_package)!,
    quantity_unit: d.quantity_unit,
    inner_package_type: values.inner_package_type ?? null,
    inner_count: values.inner_count ?? null,
    net_weight: d.net_weight,
    tare_weight: d.tare_weight,
    gross_weight: d.gross_weight,
    weight_unit: d.weight_unit,
    length: str(values.length),
    width: str(values.width),
    height: str(values.height),
    dimension_unit: d.dimension_unit,
    volume_cbm: d.volume_cbm,
    packages_per_pallet: values.packages_per_pallet ?? null,
    container_fill: (values.container_fill ?? []).map((c) => ({ container_type: c.container_type, packages: c.packages })),
    is_default: !!values.is_default,
    notes: values.notes ?? null,
  };
}

function requirePacking(productId: string, packingId: string): PackingRead {
  const p = state.packings.find((x) => x.id === packingId && x.product_id === productId);
  if (!p) throw notFound("Packing");
  return p;
}

function setDefault(productId: string, keep: string) {
  state.packings = state.packings.map((p) => (p.product_id === productId && p.id !== keep && p.is_default ? { ...p, is_default: false, version: p.version + 1 } : p));
}

function bumpProduct(id: string) {
  state.products = state.products.map((p) => (p.id === id ? { ...p, version: p.version + 1, updated_at: nowIso() } : p));
}

/* ================================================================ price history */

function priceHistory(productId: string, q: NonNullable<Parameters<ProductsApi["priceHistory"]>[1]> = {}) {
  requireProduct(productId);
  const rows = state.history
    .filter((h) => h.product_id === productId)
    .filter((h) => q.include_drafts || h.status !== "draft")
    .filter((h) => !q.buyer || h.buyer_id === q.buyer)
    .filter((h) => !q.currency || h.currency === q.currency)
    .filter((h) => !q.kind || h.kind === q.kind)
    .filter((h) => !q.priced_from || h.priced_at.slice(0, 10) >= q.priced_from)
    .filter((h) => !q.priced_to || h.priced_at.slice(0, 10) <= q.priced_to)
    .sort((a, b) => b.priced_at.localeCompare(a.priced_at));
  const buyers = new Map<string, BuyerPriceSummary>();
  for (const h of rows) {
    const key = `${h.buyer_id}|${h.currency}|${h.unit}`;
    const prev = buyers.get(key);
    const price = h.unit_price;
    if (!prev) {
      buyers.set(key, { buyer_id: h.buyer_id, buyer_name: h.buyer_name, currency: h.currency, unit: h.unit, count: 1, last_price: price, last_ref: h.ref, last_priced_at: h.priced_at, min_price: price, max_price: price });
      continue;
    }
    prev.count += 1;
    if (price) {
      prev.min_price = prev.min_price && cmp(prev.min_price, price) <= 0 ? prev.min_price : price;
      prev.max_price = prev.max_price && cmp(prev.max_price, price) >= 0 ? prev.max_price : price;
      prev.last_price ??= price;
    }
  }
  const page = pageOf(
    rows.map(({ product_id: _p, ...h }) => (void _p, h)),
    q.cursor,
    q.limit,
  );
  return { ...page, buyers: [...buyers.values()].sort((a, b) => b.last_priced_at.localeCompare(a.last_priced_at)) };
}

/* ================================================================ the adapter */

export const mockProductsApi: ProductsApi = {
  async list(q = {}) {
    requirePermission("master:read");
    return mockResponse(pageOf(filtered(q).map(toRead), q.cursor, q.limit));
  },

  async board(q) {
    requirePermission("master:read");
    return mockResponse(board(q));
  },

  async get(id) {
    requirePermission("master:read");
    return mockResponse(requireProduct(id));
  },

  async create(body) {
    requirePermission("master:write");
    const issues = checkProductDraft({ ...body, net_weight_per_unit: str(body.net_weight_per_unit) });
    if (issues.length) issueError(issues[0]);
    ensureSkuFree(body.sku);
    const now = nowIso();
    const p: ProductDetail = {
      id: newId(K.product),
      sku: body.sku,
      name: body.name.trim(),
      description: body.description ?? null,
      category: body.category ?? "other",
      hs_code: body.hs_code ? normalizeHs(body.hs_code) : null,
      hs_country: body.hs_country ?? null,
      unit: body.unit,
      default_packing: body.default_packing ?? null,
      net_weight_per_unit: str(body.net_weight_per_unit),
      weight_unit: body.weight_unit ?? null,
      origin_country: body.origin_country?.toUpperCase() ?? null,
      is_dg: !!body.is_dg,
      attributes: body.attributes ?? {},
      cas_number: normalizeCasOrThrow(body.cas_number) ?? null,
      customs_description: body.customs_description ?? null,
      technical_name: body.technical_name ?? null,
      grade: body.grade ?? null,
      variant_of_id: null,
      archived_at: null,
      images: [],
      version: 1,
      created_at: now,
      updated_at: now,
    };
    state.products = [p, ...state.products];
    changed();
    return mockResponse(toRead(p));
  },

  async update(id, body, version) {
    const p = requireWritable(id);
    checkVersion(p.version, version);
    if (body.sku !== undefined && body.sku !== null && body.sku !== p.sku) {
      const sku = checkProductDraft({ sku: body.sku, name: p.name, unit: p.unit }).find((i) => i.field === "sku");
      if (sku) issueError(sku);
      ensureSkuFree(body.sku, id);
    }
    if (body.name !== undefined && body.name !== null && !body.name.trim()) throw fieldError("name", "name_required", "name_required");
    if (body.hs_code) {
      const hs = checkProductDraft({ sku: p.sku, name: p.name, unit: p.unit, hs_code: body.hs_code }).find((i) => i.field === "hs_code");
      if (hs) issueError(hs);
    }
    const patch: Partial<ProductDetail> = {};
    for (const [k, v] of Object.entries(body)) {
      if (v === undefined) continue;
      (patch as Record<string, unknown>)[k] = v;
    }
    if ("cas_number" in body) patch.cas_number = normalizeCasOrThrow(body.cas_number) ?? null;
    if ("net_weight_per_unit" in body) patch.net_weight_per_unit = str(body.net_weight_per_unit);
    if (body.hs_code) patch.hs_code = normalizeHs(body.hs_code);
    if (body.origin_country) patch.origin_country = body.origin_country.toUpperCase();
    // Required fields can't be cleared.
    for (const k of ["sku", "name", "unit", "category", "is_dg"] as const) if (patch[k] === null) delete patch[k];
    if (patch.is_dg === false) state.dg = state.dg.filter((d) => d.product_id !== id);
    const next = { ...p, ...patch, version: p.version + 1, updated_at: nowIso() };
    state.products = state.products.map((x) => (x.id === id ? next : x));
    changed();
    return mockResponse(toRead(next));
  },

  async archive(id, version) {
    requirePermission("master:write");
    const p = requireProduct(id);
    if (p.archived_at) throw conflict("subject_archived", "This record is archived already.");
    checkVersion(p.version, version);
    const deps = productDependents(id);
    if (deps.length) throw hasDependents("This product is still used by open work.", deps);
    state.products = state.products.map((x) => (x.id === id ? { ...x, archived_at: nowIso(), version: x.version + 1, updated_at: nowIso() } : x));
    changed();
    await mockResponse(null);
  },

  async restore(id) {
    requirePermission("records:archived");
    const p = requireProduct(id);
    if (!p.archived_at) throw unprocessable("not_archived", "This record isn't archived.");
    if (state.products.some((x) => x.sku === p.sku && !x.archived_at && x.id !== id)) throw conflict("sku_taken", `Another live product uses SKU ${p.sku}. Change that one first.`, { sku: p.sku });
    const next = { ...p, archived_at: null, version: p.version + 1, updated_at: nowIso() };
    state.products = state.products.map((x) => (x.id === id ? next : x));
    changed();
    return mockResponse(toRead(next));
  },

  async duplicate(id, body) {
    requirePermission("master:write");
    const src = requireProduct(id);
    const sku = checkProductDraft({ sku: body.sku, name: src.name, unit: src.unit }).find((i) => i.field === "sku");
    if (sku) issueError(sku);
    ensureSkuFree(body.sku);
    const now = nowIso();
    const p: ProductDetail = { ...structuredClone(src), id: newId(K.product), sku: body.sku, name: body.name?.trim() || src.name, variant_of_id: src.id, archived_at: null, images: [], version: 1, created_at: now, updated_at: now };
    state.products = [p, ...state.products];
    const dg = state.dg.find((d) => d.product_id === id);
    if (dg) state.dg.push({ ...structuredClone(dg), product_id: p.id });
    state.classifications.push(...state.classifications.filter((c) => c.product_id === id).map((c) => ({ ...c, product_id: p.id, version: 1, updated_at: now })));
    if (state.units[id]) state.units[p.id] = { ...state.units[id] };
    state.packings.push(...state.packings.filter((x) => x.product_id === id && !x.archived_at).map((x) => ({ ...structuredClone(x), id: newId(K.packing), product_id: p.id, version: 1, created_at: now, updated_at: now })));
    changed();
    return mockResponse(toRead(p));
  },

  async classifications(id, date) {
    requirePermission("master:read");
    const p = requireProduct(id);
    return mockResponse(state.classifications.filter((c) => c.product_id === id).sort((a, b) => a.country.localeCompare(b.country)).map((c) => classificationRead(c, p, date)));
  },

  async classification(id, country, date) {
    requirePermission("master:read");
    const p = requireProduct(id);
    const row = state.classifications.find((c) => c.product_id === id && c.country === country.toUpperCase());
    if (!row) throw notFound(`Tariff codes for ${country.toUpperCase()}`);
    return mockResponse(classificationRead(row, p, date));
  },

  async saveClassification(id, country, body, version) {
    const p = requireWritable(id);
    const code = country.toUpperCase();
    if (!/^[A-Z]{2}$/.test(code)) throw unprocessable("country_invalid", "Use a two-letter ISO country code.");
    const exportCode = checkTariff(code, body.export_code, "export");
    const importCode = checkTariff(code, body.import_code, "import");
    if (body.notes && body.notes.length > 2000) throw fieldError("notes", "notes_too_long", "notes_too_long");
    const row = state.classifications.find((c) => c.product_id === id && c.country === code);
    let next: StoredClassification;
    if (!row) {
      if (version !== null) throw preconditionFailed("classification_missing", "There are no codes to update. Reload and try again.");
      next = { product_id: id, country: code, export_code: exportCode, import_code: importCode, notes: body.notes ?? null, version: 1, updated_at: nowIso() };
      state.classifications.push(next);
    } else {
      checkVersion(row.version, version);
      next = { ...row, export_code: exportCode, import_code: importCode, notes: body.notes ?? null, version: row.version + 1, updated_at: nowIso() };
      state.classifications = state.classifications.map((c) => (c === row ? next : c));
    }
    changed();
    return mockResponse(classificationRead(next, p));
  },

  async dangerousGoods(id) {
    requirePermission("master:read");
    requireProduct(id);
    return mockResponse(state.dg.find((d) => d.product_id === id) ?? null);
  },

  async saveDangerousGoods(id, body) {
    requireWritable(id);
    if (!/^\d{4}$/.test(body.un_number)) throw fieldError("un_number", "un_number_format", "un_number_format");
    if (!body.proper_shipping_name?.trim()) throw fieldError("proper_shipping_name", "psn_required", "psn_required");
    if (!/^[1-9](\.[1-6])?$/.test(body.imdg_class)) throw fieldError("imdg_class", "imdg_class_format", "imdg_class_format");
    const bad = (body.subsidiary_risks ?? []).findIndex((r) => !/^[1-9](\.[1-6])?$/.test(r));
    if (bad >= 0) throw fieldError(["subsidiary_risks", bad], "imdg_class_format", "imdg_class_format");
    const flash = body.flash_point_c === undefined || body.flash_point_c === null || body.flash_point_c === "" ? null : str(body.flash_point_c);
    const dg: DGInfoRead = {
      product_id: id,
      un_number: body.un_number,
      proper_shipping_name: body.proper_shipping_name.trim(),
      imdg_class: body.imdg_class,
      subsidiary_risks: body.subsidiary_risks ?? [],
      packing_group: body.packing_group ?? null,
      marine_pollutant: !!body.marine_pollutant,
      flash_point_c: flash,
      ems: body.ems ?? null,
    };
    state.dg = [...state.dg.filter((d) => d.product_id !== id), dg];
    state.products = state.products.map((p) => (p.id === id && !p.is_dg ? { ...p, is_dg: true, version: p.version + 1, updated_at: nowIso() } : p));
    changed();
    return mockResponse(dg);
  },

  async units(id) {
    requirePermission("master:read");
    return mockResponse(unitsRead(requireProduct(id)));
  },

  async saveUnits(id, body, version) {
    const p = requireWritable(id);
    checkVersion(p.version, version);
    const { conversions, issues } = checkConversions(p.unit, body.conversions.map((c) => ({ unit: c.unit, factor: c.factor ?? null })), FACTS);
    if (issues.length) {
      throw unprocessable("units_invalid", "Some unit conversions need fixing.", { errors: issues.map((i) => ({ unit: i.params?.unit ?? "", code: i.code, field: i.field })) });
    }
    const converter = new UnitConverter(p.unit, conversions, FACTS);
    const stranded = state.packings.filter((x) => x.product_id === id && !x.archived_at && !converter.convertible(x.quantity_unit));
    if (stranded.length) {
      throw conflict("unit_in_use", `Packings ${stranded.map((s) => s.name).join(", ")} are counted in ${[...new Set(stranded.map((s) => s.quantity_unit))].join(", ")}; keep that conversion or change them first.`, { packings: stranded.map((s) => s.id) });
    }
    state.units[id] = Object.fromEntries([...conversions].map(([u, f]) => [u, toPlain(f)]));
    bumpProduct(id);
    changed();
    return mockResponse(unitsRead(requireProduct(id)));
  },

  async packings(id, includeArchived = false) {
    requirePermission("master:read");
    requireProduct(id);
    const rows = state.packings.filter((p) => p.product_id === id && (includeArchived || !p.archived_at));
    return mockResponse(rows.sort((a, b) => Number(b.is_default) - Number(a.is_default) || a.name.localeCompare(b.name)));
  },

  async packing(id, packingId) {
    requirePermission("master:read");
    requireProduct(id);
    return mockResponse(requirePacking(id, packingId));
  },

  async createPacking(id, body) {
    const product = requireWritable(id);
    const values = checkedPacking(product, fillFromPackageType(body));
    const live = state.packings.filter((p) => p.product_id === id && !p.archived_at);
    if (!live.length) values.is_default = true;
    const now = nowIso();
    const packing: PackingRead = { ...values, id: newId(K.packing), product_id: id, package_type_name: packingName(values.package_type), archived_at: null, version: 1, created_at: now, updated_at: now };
    if (packing.is_default) setDefault(id, packing.id);
    state.packings.push(packing);
    changed();
    return mockResponse(packing);
  },

  async updatePacking(id, packingId, body, version) {
    const product = requireWritable(id);
    const current = requirePacking(id, packingId);
    if (current.archived_at) throw conflict("subject_archived", "This packing is archived.");
    checkVersion(current.version, version);
    const sent = Object.fromEntries(Object.entries(body).filter(([, v]) => v !== undefined));
    const merged = rederiveWeights({ ...pickPacking(current), ...sent }, current, sent);
    // A changed dimension re-derives the volume.
    const values = checkedPacking(product, { ...(merged as PackingCreate), volume_cbm: null }, [current.package_type, current.inner_package_type]);
    const next: PackingRead = { ...current, ...values, package_type_name: packingName(values.package_type), version: current.version + 1, updated_at: nowIso() };
    if (next.is_default) setDefault(id, packingId);
    state.packings = state.packings.map((p) => (p.id === packingId ? next : p));
    changed();
    return mockResponse(next);
  },

  async archivePacking(id, packingId, version) {
    requireWritable(id);
    const p = requirePacking(id, packingId);
    if (p.archived_at) throw conflict("subject_archived", "This packing is archived already.");
    checkVersion(p.version, version);
    const users = [...packingUserProviders].map((fn) => fn(packingId)).filter((d): d is Dependent => !!d && d.count > 0);
    if (users.length) throw hasDependents("Price lists still use this packing. Remove it from them first.", users);
    state.packings = state.packings.map((x) => (x.id === packingId ? { ...x, archived_at: nowIso(), is_default: false, version: x.version + 1, updated_at: nowIso() } : x));
    changed();
    await mockResponse(null);
  },

  async priceHistory(id, q) {
    requirePermission("trade:read");
    return mockResponse(priceHistory(id, q));
  },

  async specs(id, q = {}) {
    requireProduct(id);
    if (q.include_archived) requirePermission("records:archived");
    const rows = state.specs
      .filter((x) => x.product_id === id)
      .filter((x) => q.include_archived || !x.archived_at)
      .filter((x) => !q.grade || x.grade.toLowerCase() === q.grade.toLowerCase())
      .filter((x) => !q.status || x.status === q.status)
      .sort((a, b) => a.grade.localeCompare(b.grade) || b.revision - a.revision);
    return mockResponse(pageOf(rows, q.cursor, q.limit));
  },

  async spec(id, specId) {
    requireProduct(id);
    return mockResponse(structuredClone(requireSpec(id, specId)));
  },

  async createSpec(id, body) {
    const p = requireWritable(id);
    const based = body.based_on_spec_id ? requireSpec(id, body.based_on_spec_id) : null;
    const grade = (based?.grade ?? body.grade?.trim() ?? p.grade ?? "Standard") || "Standard";
    checkSpecDates(body.effective_from, body.effective_to);
    const specId = newId(K.spec);
    const parameters = body.parameters?.length || !based ? toParameters(specId, body.parameters ?? []) : toParameters(specId, based.parameters.map((x) => x));
    const spec: SpecRevision = {
      id: specId,
      product_id: id,
      grade,
      revision: Math.max(0, ...state.specs.filter((x) => x.product_id === id && x.grade.toLowerCase() === grade.toLowerCase()).map((x) => x.revision)) + 1,
      title: body.title?.trim() || based?.title || null,
      status: "draft",
      status_label: STATUS_LABELS.draft,
      effective_from: body.effective_from ?? null,
      effective_to: body.effective_to ?? null,
      based_on_id: based?.id ?? null,
      notes: body.notes ?? null,
      parameters,
      activated_at: null,
      activated_by: null,
      version: 1,
      archived_at: null,
      created_at: nowIso(),
      updated_at: nowIso(),
    };
    state.specs.push(spec);
    changed();
    return mockResponse(structuredClone(spec));
  },

  async updateSpec(id, specId, body, version) {
    requireWritable(id);
    const s = requireSpec(id, specId);
    if (s.archived_at) throw conflict("subject_archived", "This revision is archived.");
    checkVersion(s.version, version);
    const draft = s.status === "draft";
    const next: SpecRevision = { ...s };
    if (!draft && (body.parameters != null || "effective_from" in body || "effective_to" in body)) {
      throw conflict("spec_frozen", "A specification in force or superseded can't change. Create a new revision instead.");
    }
    if (body.title !== undefined) next.title = body.title?.trim() || null;
    if (body.notes !== undefined) next.notes = body.notes ?? null;
    if (draft) {
      if ("effective_from" in body) next.effective_from = body.effective_from ?? null;
      if ("effective_to" in body) next.effective_to = body.effective_to ?? null;
      checkSpecDates(next.effective_from, next.effective_to);
      if (body.parameters != null) next.parameters = toParameters(s.id, body.parameters);
    }
    let previous: SpecRevision | undefined;
    if (body.status === "active") {
      if (!draft) throw conflict("spec_frozen", "Only a draft can be put in force.");
      if (!next.effective_from) throw fieldError("effective_from", "effective_from_required", "effective_from_required");
      if (!next.parameters.length) throw conflict("spec_empty", "Add at least one parameter before putting it in force.");
      previous = state.specs.find((x) => x.product_id === id && x.grade.toLowerCase() === s.grade.toLowerCase() && x.status === "active" && !x.archived_at && x.id !== s.id);
      if (previous?.effective_from && previous.effective_from >= next.effective_from) throw conflict("spec_dates_overlap", "It has to start after the one in force.");
      next.status = "active";
      next.status_label = STATUS_LABELS.active;
      next.activated_at = nowIso();
    }
    next.version = s.version + 1;
    next.updated_at = nowIso();
    state.specs = state.specs.map((x) => {
      if (x.id === s.id) return next;
      if (previous && x.id === previous.id) return { ...x, status: "superseded", status_label: STATUS_LABELS.superseded, effective_to: addDays(next.effective_from!, -1), version: x.version + 1, updated_at: nowIso() };
      return x;
    });
    changed();
    return mockResponse(structuredClone(next));
  },

  async deleteSpec(id, specId, version) {
    requireWritable(id);
    const s = requireSpec(id, specId);
    if (s.archived_at) throw conflict("subject_archived", "This revision is archived already.");
    checkVersion(s.version, version);
    state.specs = state.specs.map((x) => (x.id === specId ? { ...x, archived_at: nowIso(), version: x.version + 1, updated_at: nowIso() } : x));
    changed();
    await mockResponse(null);
  },

  async suppliers(id, q = {}) {
    requirePermission("master:read");
    requireProduct(id);
    if (q.include_archived) requirePermission("records:archived");
    const costs = costsVisible();
    const rows = state.suppliers
      .filter((s) => s.product_id === id)
      .filter((s) => q.include_archived || !s.archived_at)
      .filter((s) => !q.approval_status || s.approval_status === q.approval_status)
      .map((s) => (costs ? s : hideCosts(s)))
      .sort((a, b) => Number(b.preferred) - Number(a.preferred) || a.supplier_name.localeCompare(b.supplier_name));
    return mockResponse(pageOf(rows, q.cursor, q.limit));
  },

  async addSupplier(id, body) {
    const p = requireWritable(id);
    const party = partyById(body.supplier_id);
    if (!party || !partyHasRole(party, "supplier")) throw fieldError("supplier_id", "supplier_unknown", "supplier_unknown");
    if (state.suppliers.some((s) => s.product_id === id && s.supplier_id === body.supplier_id && !s.archived_at)) throw conflict("supplier_duplicate", "This supplier is already approved for the product.");
    checkSupplier(body);
    const status: SupplierApproval = body.approval_status ?? "pending";
    if (body.preferred && !isApproved(status)) throw conflict("preferred_not_approved", "The preferred supplier has to be approved.");
    const price = str(body.last_price);
    const moq = str(body.moq);
    const link: ProductSupplier = {
      id: newId(K.supplier),
      product_id: id,
      supplier_id: party.id,
      supplier_name: party.name,
      supplier_archived: false,
      supplier_product_code: body.supplier_product_code ?? null,
      supplier_product_name: body.supplier_product_name ?? null,
      approval_status: status,
      approval_label: APPROVAL_LABELS[status],
      approved_on: isApproved(status) ? (body.approved_on ?? todayIso()) : (body.approved_on ?? null),
      approved_by: null,
      preferred: !!body.preferred,
      lead_time_days: body.lead_time_days ?? null,
      moq,
      moq_unit: moq ? (body.moq_unit ?? p.unit) : null,
      last_price: price,
      last_price_currency: price ? (body.last_price_currency ?? null) : null,
      last_price_unit: price ? (body.last_price_unit ?? p.unit) : null,
      last_price_on: price ? (body.last_price_on ?? todayIso()) : null,
      last_price_source: price ? "manual" : null,
      last_purchase_order_id: null,
      last_purchase_order_ref: null,
      costs_visible: true,
      notes: body.notes ?? null,
      version: 1,
      archived_at: null,
      created_at: nowIso(),
      updated_at: nowIso(),
    };
    if (link.preferred) state.suppliers = state.suppliers.map((s) => (s.product_id === id ? { ...s, preferred: false } : s));
    state.suppliers.push(link);
    changed();
    return mockResponse(structuredClone(link));
  },

  async updateSupplier(id, linkId, body, version) {
    const p = requireWritable(id);
    const s = requireSupplier(id, linkId);
    checkVersion(s.version, version);
    checkSupplier(body);
    const next: ProductSupplier = { ...s };
    if (body.supplier_product_code !== undefined) next.supplier_product_code = body.supplier_product_code;
    if (body.supplier_product_name !== undefined) next.supplier_product_name = body.supplier_product_name;
    if (body.lead_time_days !== undefined) next.lead_time_days = body.lead_time_days;
    if (body.notes !== undefined) next.notes = body.notes;
    if ("moq" in body) {
      next.moq = str(body.moq);
      next.moq_unit = next.moq ? (body.moq_unit ?? s.moq_unit ?? p.unit) : null;
    } else if (body.moq_unit !== undefined) next.moq_unit = body.moq_unit;
    if ("last_price" in body) {
      const price = str(body.last_price);
      next.last_price = price;
      next.last_price_currency = price ? (body.last_price_currency ?? s.last_price_currency) : null;
      next.last_price_unit = price ? (body.last_price_unit ?? s.last_price_unit ?? p.unit) : null;
      next.last_price_on = price ? (body.last_price_on ?? todayIso()) : null;
      next.last_price_source = price ? "manual" : null;
      if (price && !next.last_price_currency) throw fieldError("last_price_currency", "currency_required", "currency_required");
    }
    if (body.approval_status) {
      next.approval_status = body.approval_status;
      next.approval_label = APPROVAL_LABELS[body.approval_status];
      if (isApproved(body.approval_status) && !s.approved_on) next.approved_on = body.approved_on ?? todayIso();
      if (!isApproved(body.approval_status)) next.preferred = false;
    }
    if (body.approved_on !== undefined && body.approved_on !== null) next.approved_on = body.approved_on;
    if (body.preferred !== undefined && body.preferred !== null) {
      if (body.preferred && !isApproved(next.approval_status)) throw conflict("preferred_not_approved", "The preferred supplier has to be approved.");
      next.preferred = body.preferred;
    }
    next.version = s.version + 1;
    next.updated_at = nowIso();
    if (next.preferred) state.suppliers = state.suppliers.map((x) => (x.product_id === id && x.id !== linkId ? { ...x, preferred: false } : x));
    state.suppliers = state.suppliers.map((x) => (x.id === linkId ? next : x));
    changed();
    return mockResponse(structuredClone(costsVisible() ? next : hideCosts(next)));
  },

  async removeSupplier(id, linkId, version) {
    requireWritable(id);
    const s = requireSupplier(id, linkId);
    checkVersion(s.version, version);
    state.suppliers = state.suppliers.map((x) => (x.id === linkId ? { ...x, archived_at: nowIso(), preferred: false, version: x.version + 1, updated_at: nowIso() } : x));
    changed();
    await mockResponse(null);
  },

  // Bill of materials (mock-bom.ts); thin wrappers keep the import cycle with mock-bom call-time only.
  bom: (id, signal) => mockBomApi.bom(id, signal),
  saveBom: (id, body, revision) => mockBomApi.saveBom(id, body, revision),
  retireBom: (id, revision) => mockBomApi.retireBom(id, revision),
  bomRevisions: (id, signal) => mockBomApi.bomRevisions(id, signal),
};

function pickPacking(p: PackingRead): Record<string, unknown> {
  return Object.fromEntries(PACKING_FIELDS.map((k) => [k, p[k]]));
}

const STATUS_LABELS = { draft: "Draft", active: "Active", superseded: "Superseded" } as const;
const APPROVAL_LABELS: Record<SupplierApproval, string> = { pending: "Pending approval", approved: "Approved", conditional: "Approved with conditions", suspended: "Suspended", rejected: "Rejected" };
const isApproved = (s: SupplierApproval) => s === "approved" || s === "conditional";

function costsVisible(): boolean {
  return mockCan("finance:read") || mockCan("trade:write");
}

/** A role that can't see costs gets the price fields empty and `costs_visible: false`. */
function hideCosts(s: ProductSupplier): ProductSupplier {
  return { ...s, costs_visible: false, last_price: null, last_price_currency: null, last_price_unit: null, last_price_on: null, last_price_source: null, last_purchase_order_id: null, last_purchase_order_ref: null };
}

function requireSpec(productId: string, specId: string): SpecRevision {
  const s = state.specs.find((x) => x.id === specId && x.product_id === productId);
  if (!s) throw notFound("Specification");
  return s;
}

function requireSupplier(productId: string, linkId: string): ProductSupplier {
  const s = state.suppliers.find((x) => x.id === linkId && x.product_id === productId);
  if (!s) throw notFound("Approved supplier");
  if (s.archived_at) throw conflict("subject_archived", "This supplier link is archived.");
  return s;
}

function checkSpecDates(from?: string | null, to?: string | null) {
  if (from && to && to < from) throw fieldError("effective_to", "dates_order", "dates_order");
}

/** Parameters as the backend stores them: unique names, ordered, limits as decimal strings, max not below min. */
function toParameters(specId: string, input: readonly (SpecParameterIn | SpecParameter)[]): SpecParameter[] {
  const seen = new Set<string>();
  return input.map((x, i) => {
    const name = x.name.trim();
    if (!name) throw fieldError(["parameters", i, "name"], "parameter_required", "parameter_required");
    const key = name.toLowerCase().replace(/\s+/g, " ");
    if (seen.has(key)) throw conflict("parameter_duplicate", `${name} is listed twice.`);
    seen.add(key);
    const min = x.min_value === undefined || x.min_value === null || x.min_value === "" ? null : tryDec(String(x.min_value));
    const max = x.max_value === undefined || x.max_value === null || x.max_value === "" ? null : tryDec(String(x.max_value));
    if ((x.min_value && !min) || (x.max_value && !max)) throw fieldError(["parameters", i, x.min_value && !min ? "min_value" : "max_value"], "number_invalid", "number_invalid");
    if (min && max && cmp(min, max) > 0) throw fieldError(["parameters", i, "max_value"], "limits_order", "limits_order");
    return {
      id: newId(K.spec),
      position: i + 1,
      name,
      method: x.method?.trim() || null,
      kind: x.kind ?? "numeric",
      unit: x.unit?.trim() || null,
      min_value: min ? toPlain(min) : null,
      max_value: max ? toPlain(max) : null,
      min_inclusive: x.min_inclusive ?? true,
      max_inclusive: x.max_inclusive ?? true,
      target_value: str(x.target_value),
      typical_value: str(x.typical_value),
      round_to: x.round_to ?? null,
      accepted_values: [...(x.accepted_values ?? [])],
      required: x.required ?? true,
      notes: x.notes ?? null,
      specification: specId,
    };
  });
}

function checkSupplier(b: { last_price?: string | number | null; last_price_currency?: string | null; lead_time_days?: number | null; moq?: string | number | null }) {
  if (b.last_price !== undefined && b.last_price !== null && b.last_price !== "" && !costsVisible()) throw forbidden("Your role can't set prices.", "costs_hidden");
  const price = b.last_price === undefined || b.last_price === null ? null : String(b.last_price);
  if (price && (!tryDec(price) || price.trim().startsWith("-"))) throw fieldError("last_price", "price_invalid", "price_invalid");
  if (price && "last_price_currency" in b && !b.last_price_currency) throw fieldError("last_price_currency", "currency_required", "currency_required");
  if (b.lead_time_days !== undefined && b.lead_time_days !== null && (!Number.isInteger(b.lead_time_days) || b.lead_time_days < 0)) throw fieldError("lead_time_days", "count_positive", "count_positive");
  const moq = b.moq === undefined || b.moq === null ? null : String(b.moq);
  if (moq && (!tryDec(moq) || moq.trim().startsWith("-"))) throw fieldError("moq", "number_invalid", "number_invalid");
}
