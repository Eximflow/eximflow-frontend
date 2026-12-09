"use client";

/**
 * RFQ-01 Supplier RFQs and comparison. The generated operations (list/get/create/update/send/add-quote/award/
 * transition_supplier_rfq) over `callOp`; the mock registers a handler per operation. The ranking and quote
 * checks are frontend logic: the backend returns quotes by `received_at`.
 */
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { etagFor } from "@/lib/api/core/etag";
import { callOp, defineMockOp, domainKey, opKey } from "@/lib/api/core/ops";
import { DAY, fromNow, mockResponse } from "@/lib/api/core/mock";
import { DEFAULT_PAGE_SIZE, useCursorList } from "@/lib/api/core/pagination";
import type { Schema } from "@/lib/api/core/typed";
import { cmp, tryDec } from "@/lib/api/products/decimal";
import { checkVersion, conflict, fieldError, fixtureId, newId, notFound, nowIso, pageOf, requirePermission, unprocessable } from "@/lib/api/products/mock-kit";
import { pid } from "@/lib/api/products/fixtures";
import { partyById, SUPPLIERS } from "@/lib/api/products/parties";
import { mockProduct } from "@/lib/api/products/mock";
import { mockPurchasingApi } from "./mock";

export type RfqStatus = Schema<"SupplierRfqStatus">;
export type Rfq = Schema<"SupplierRfqRead">;
export type RfqQuote = Schema<"SupplierRfqQuoteRead">;
export type RfqCreate = Omit<Schema<"SupplierRfqCreate">, "send"> & { send?: boolean };
export type RfqUpdate = Schema<"SupplierRfqUpdate">;
export type RfqQuoteIn = Schema<"SupplierRfqQuoteIn">;
export type RfqPage = Schema<"Page_SupplierRfqRead_">;
export interface RfqListQuery {
  status?: RfqStatus | null;
  q?: string | null;
  product_id?: string | null;
}

/** Quotes ranked for comparison: cheapest in each currency first, then shortest lead time. */
export function rankQuotes(quotes: readonly RfqQuote[]): RfqQuote[] {
  // A quote without a price (costs hidden from this person) sorts after every priced one.
  return [...quotes].sort(
    (a, b) => Number(a.unit_price == null) - Number(b.unit_price == null) || a.currency.localeCompare(b.currency) || (a.unit_price != null && b.unit_price != null ? cmp(a.unit_price, b.unit_price) : 0) || (a.lead_time_days ?? 999) - (b.lead_time_days ?? 999),
  );
}

/** The best quote per currency (lowest price), for the "Best price" tag. */
export function bestQuoteIds(quotes: readonly RfqQuote[]): Set<string> {
  const best = new Map<string, RfqQuote>();
  for (const q of quotes) {
    if (q.unit_price == null) continue;
    const cur = best.get(q.currency);
    if (!cur || cmp(q.unit_price, cur.unit_price ?? q.unit_price) < 0) best.set(q.currency, q);
  }
  return new Set([...best.values()].map((q) => q.id));
}

export function checkQuote(q: Partial<RfqQuoteIn>): { field: string; code: string } | null {
  if (!q.supplier_id) return { field: "supplier_id", code: "supplier_not_found" };
  const p = tryDec(q.unit_price == null ? "" : String(q.unit_price));
  if (!p || cmp(p, 0) <= 0) return { field: "unit_price", code: "amount_positive" };
  if (!q.currency) return { field: "currency", code: "unknown_currency" };
  return null;
}

/* ---------------- mock ---------------- */

const K = 0x4c;
function quote(n: number, supplierN: number, price: string, currency: string, lead: number, extra: Partial<RfqQuote> = {}): RfqQuote {
  const s = SUPPLIERS[supplierN];
  return { id: fixtureId(K + 1, n), supplier_id: s.id, supplier_name: s.name, supplier_country: s.country, unit_price: price, currency, lead_time_days: lead, valid_until: fromNow(20 * DAY).slice(0, 10), incoterm: "EXW", notes: null, received_at: fromNow(-n * DAY), ...extra };
}

function fixtures(): Rfq[] {
  const p = (n: number) => mockProduct(pid(n));
  const mk = (n: number, productN: number, qty: string, unit: string, status: RfqStatus, suppliers: number[], quotes: RfqQuote[], awarded: string | null = null): Rfq => ({
    id: fixtureId(K, n),
    ref: `RFQ-26-${String(n).padStart(4, "0")}`,
    status,
    product_id: pid(productN),
    sku: p(productN)?.sku ?? "",
    product_name: p(productN)?.name ?? "",
    quantity: qty,
    unit,
    needed_by: fromNow((10 + n * 4) * DAY).slice(0, 10),
    supplier_ids: suppliers.map((i) => SUPPLIERS[i].id),
    quotes,
    awarded_quote_id: awarded,
    created_at: fromNow(-(n + 3) * DAY),
    version: 1,
    purchase_order_id: null,
    status_reason: null,
    costs_visible: true,
    suppliers_visible: true,
  });
  return [
    mk(1, 1, "16000", "KGM", "quoted", [0, 5], [quote(1, 0, "1.08", "USD", 12), quote(2, 5, "0.99", "USD", 35, { incoterm: "FOB", notes: "Ningbo port, 2 weeks transit extra" })]),
    mk(2, 9, "4800", "MTK", "sent", [3], []),
    mk(3, 10, "120", "C62", "awarded", [4, 6], [quote(3, 4, "182.00", "EUR", 28), quote(4, 6, "14950.00", "INR", 18)], fixtureId(K + 1, 3)),
    mk(4, 5, "2000", "KGM", "draft", [1], []),
  ];
}

let rfqs: Rfq[] | null = null;
const store = () => (rfqs ??= fixtures());
export function resetRfqMock(): void {
  rfqs = null;
  registerRfqMockOps(); // tests may have replaced a handler
}
const find = (id: string): Rfq => store().find((x) => x.id === id) ?? (() => { throw notFound("RFQ"); })();
const save = (next: Rfq): Rfq => {
  rfqs = store().map((x) => (x.id === next.id ? next : x));
  return structuredClone(next);
};
/** The backend's SUPPLIER_RFQ_TRANSITIONS: `closed` only from awarded; `cancelled` from every non-terminal status. */
export const RFQ_TRANSITIONS: Record<RfqStatus, readonly RfqStatus[]> = {
  draft: ["sent", "cancelled"],
  sent: ["quoted", "cancelled"],
  quoted: ["awarded", "cancelled"],
  awarded: ["closed", "cancelled"],
  closed: [],
  cancelled: [],
};
export const rfqCanMoveTo = (from: RfqStatus, to: RfqStatus): boolean => RFQ_TRANSITIONS[from].includes(to);

const requireDraft = (r: Rfq) => {
  if (r.status !== "draft") throw conflict("rfq_not_draft", "Only a draft RFQ can be edited or sent.");
};
const nextRef = () => `RFQ-26-${String(store().length + 1).padStart(4, "0")}`;

const mock = {
  list: async (q: RfqListQuery & { cursor?: string | null; limit?: number | null } = {}): Promise<RfqPage> => {
    requirePermission("trade:read");
    const needle = q.q?.trim().toLowerCase();
    const rows = store().filter((r) => (!q.status || r.status === q.status) && (!q.product_id || r.product_id === q.product_id) && (!needle || `${r.ref} ${r.sku} ${r.product_name}`.toLowerCase().includes(needle)));
    return mockResponse(structuredClone(pageOf(rows, q.cursor, q.limit)));
  },
  get: async (id: string): Promise<Rfq> => {
    requirePermission("trade:read");
    return mockResponse(structuredClone(find(id)));
  },
  create: async (b: RfqCreate): Promise<Rfq> => {
    requirePermission("trade:write");
    const p = mockProduct(b.product_id);
    if (!p) throw fieldError("product_id", "product_not_found", "product_not_found");
    if (!b.supplier_ids.length) throw fieldError("supplier_ids", "supplier_not_found", "supplier_not_found");
    const r: Rfq = { id: newId(K), ref: nextRef(), status: b.send ? "sent" : "draft", product_id: p.id, sku: p.sku, product_name: p.name, quantity: String(b.quantity), unit: b.unit, needed_by: b.needed_by ?? null, supplier_ids: b.supplier_ids, quotes: [], awarded_quote_id: null, purchase_order_id: null, status_reason: null, costs_visible: true, suppliers_visible: true, created_at: nowIso(), version: 1 };
    rfqs = [r, ...store()];
    return mockResponse(structuredClone(r));
  },
  update: async (id: string, b: RfqUpdate, ifMatch: string | undefined): Promise<Rfq> => {
    requirePermission("trade:write");
    const r = find(id);
    requireDraft(r);
    checkVersion(r.version, ifMatch, false);
    const p = b.product_id ? mockProduct(b.product_id) : null;
    return mockResponse(save({ ...r, ...(p ? { product_id: p.id, sku: p.sku, product_name: p.name } : {}), ...(b.quantity != null ? { quantity: String(b.quantity) } : {}), ...(b.unit ? { unit: b.unit } : {}), ...(b.needed_by !== undefined ? { needed_by: b.needed_by } : {}), ...(b.supplier_ids ? { supplier_ids: b.supplier_ids } : {}), version: r.version + 1 }));
  },
  send: async (id: string, ifMatch: string | undefined): Promise<Rfq> => {
    requirePermission("trade:write");
    const r = find(id);
    requireDraft(r);
    checkVersion(r.version, ifMatch, false);
    return mockResponse(save({ ...r, status: "sent", version: r.version + 1 }));
  },
  addQuote: async (id: string, q: RfqQuoteIn): Promise<Rfq> => {
    requirePermission("trade:write");
    const r = find(id);
    if (r.status === "draft") throw conflict("rfq_not_sent", "Send the request before recording quotes.");
    if (r.status === "awarded" || r.status === "closed" || r.status === "cancelled") throw conflict("not_editable", "This RFQ can't take quotes.");
    if (!r.supplier_ids.includes(q.supplier_id)) throw fieldError("supplier_id", "supplier_not_invited", "supplier_not_invited");
    if (!q.currency || q.currency.length < 3) throw fieldError("currency", "unknown_currency", "unknown_currency");
    const price = tryDec(String(q.unit_price));
    if (!price || cmp(price, 0) <= 0) throw fieldError("unit_price", "amount_positive", "amount_positive");
    const s = partyById(q.supplier_id);
    const quoteRow: RfqQuote = { id: newId(K + 1), supplier_id: q.supplier_id, supplier_name: s?.name ?? "", supplier_country: s?.country ?? null, unit_price: String(q.unit_price), currency: q.currency, lead_time_days: q.lead_time_days ?? null, valid_until: q.valid_until ?? null, incoterm: q.incoterm ?? null, notes: q.notes ?? null, received_at: nowIso() };
    return mockResponse(save({ ...r, status: "quoted", quotes: [...r.quotes.filter((x) => x.supplier_id !== q.supplier_id), quoteRow], version: r.version + 1 }));
  },
  award: async (id: string, b: Schema<"SupplierRfqAward">, ifMatch: string | undefined): Promise<Rfq> => {
    requirePermission("trade:write");
    const r = find(id);
    if (r.status !== "quoted") throw conflict("not_editable", "Only an RFQ with quotes can be awarded.");
    checkVersion(r.version, ifMatch, false);
    const quote = r.quotes.find((q) => q.id === b.quote_id);
    if (!quote) throw notFound("Quote");
    let purchase_order_id: string | null = null;
    if (b.create_purchase_order) {
      const po = await mockPurchasingApi.create({ supplier_id: quote.supplier_id, currency: quote.currency, incoterm: (quote.incoterm ?? undefined) as never, insurance_cover_pct: "110", trade_direction: "import", trade_flow: "direct", lines: [{ product_id: r.product_id, description: r.product_name, quantity: r.quantity, unit: r.unit, unit_price: quote.unit_price ?? undefined, discount_pct: "0" }] });
      purchase_order_id = po.id;
    }
    return mockResponse(save({ ...r, status: "awarded", awarded_quote_id: quote.id, purchase_order_id, version: r.version + 1 }));
  },
  transition: async (id: string, b: Schema<"SupplierRfqTransition">, ifMatch: string | undefined): Promise<Rfq> => {
    requirePermission("trade:write");
    const r = find(id);
    if (!rfqCanMoveTo(r.status, b.to)) throw conflict("invalid_transition", `A request that is ${r.status} can't be moved to ${b.to}.`, { status: r.status, to: b.to });
    if (b.to === "cancelled" && !(b.reason ?? "").trim()) throw unprocessable("reason_required", "Give a reason.");
    checkVersion(r.version, ifMatch, false);
    return mockResponse(save({ ...r, status: b.to, status_reason: b.reason ?? null, version: r.version + 1 }));
  },
};

export function registerRfqMockOps(): void {
  defineMockOp("list_supplier_rfqs", ({ query }) => mock.list(query ?? {}));
  defineMockOp("get_supplier_rfq", ({ path }) => mock.get(path!.rfq_id));
  defineMockOp("create_supplier_rfq", ({ body }) => mock.create(body!));
  defineMockOp("update_supplier_rfq", ({ path, body, ifMatch }) => mock.update(path!.rfq_id, body!, ifMatch));
  defineMockOp("send_supplier_rfq", ({ path, ifMatch }) => mock.send(path!.rfq_id, ifMatch));
  defineMockOp("add_supplier_rfq_quote", ({ path, body }) => mock.addQuote(path!.rfq_id, body!));
  defineMockOp("award_supplier_rfq", ({ path, body, ifMatch }) => mock.award(path!.rfq_id, body!, ifMatch));
  defineMockOp("transition_supplier_rfq", ({ path, body, ifMatch }) => mock.transition(path!.rfq_id, body!, ifMatch));
}
registerRfqMockOps();

/* ---------------- api and hooks ---------------- */

const tag = (version: number | undefined) => (version === undefined ? undefined : etagFor(version));

/** One adapter for both modes: `callOp` runs the registered mock handler in mock mode and the API in http mode. */
export const rfqApi = () => ({
  page: (query: RfqListQuery & { cursor?: string | null; limit?: number } = {}, signal?: AbortSignal): Promise<RfqPage> =>
    callOp("list_supplier_rfqs", { query: { ...query, cursor: query.cursor ?? undefined, limit: query.limit ?? DEFAULT_PAGE_SIZE }, signal }),
  list: (query: RfqListQuery = {}): Promise<Rfq[]> => rfqApi().page(query).then((p) => p.items),
  get: (id: string, signal?: AbortSignal): Promise<Rfq> => callOp("get_supplier_rfq", { path: { rfq_id: id }, signal }),
  create: (body: RfqCreate, opts?: { idempotencyKey?: string }): Promise<Rfq> => callOp("create_supplier_rfq", { body: { ...body, send: body.send ?? false }, idempotencyKey: opts?.idempotencyKey }),
  update: (id: string, body: RfqUpdate, version: number): Promise<Rfq> => callOp("update_supplier_rfq", { path: { rfq_id: id }, body, ifMatch: etagFor(version) }),
  send: (id: string, version?: number): Promise<Rfq> => callOp("send_supplier_rfq", { path: { rfq_id: id }, ifMatch: tag(version), idempotencyKey: false }),
  addQuote: (id: string, body: RfqQuoteIn, opts?: { idempotencyKey?: string }): Promise<Rfq> => callOp("add_supplier_rfq_quote", { path: { rfq_id: id }, body, idempotencyKey: opts?.idempotencyKey }),
  award: (id: string, quoteId: string, opts: { createPurchaseOrder?: boolean; version?: number } = {}): Promise<Rfq> =>
    callOp("award_supplier_rfq", { path: { rfq_id: id }, body: { quote_id: quoteId, create_purchase_order: opts.createPurchaseOrder ?? false }, ifMatch: tag(opts.version), idempotencyKey: false }),
  transition: (id: string, to: "cancelled" | "closed", reason: string | null, version?: number): Promise<Rfq> =>
    callOp("transition_supplier_rfq", { path: { rfq_id: id }, body: { to, reason }, ifMatch: tag(version), idempotencyKey: false }),
});

export const rfqKeys = {
  all: domainKey("purchasing"),
  list: (q: RfqListQuery = {}) => [...opKey("list_supplier_rfqs", { query: q }), "infinite"] as const,
  detail: (id: string) => opKey("get_supplier_rfq", { path: { rfq_id: id } }),
};

export function useRfqs(query: RfqListQuery = {}) {
  return useCursorList<Rfq, RfqPage>({ queryKey: rfqKeys.list(query), fetchPage: (cursor, signal) => rfqApi().page({ ...query, cursor }, signal) });
}

/** One RFQ read fresh (its version feeds If-Match); `initial` shows the list row while it loads. */
export function useRfq(id: string | null | undefined, initial?: Rfq) {
  return useQuery({ queryKey: rfqKeys.detail(id ?? ""), queryFn: ({ signal }) => rfqApi().get(id!, signal), enabled: !!id, placeholderData: initial });
}

function useRfqMutation<V>(fn: (v: V) => Promise<Rfq>, also: readonly (readonly unknown[])[] = []) {
  const client = useQueryClient();
  return useMutation({ mutationFn: fn, onSettled: () => Promise.all([rfqKeys.all, ...also].map((queryKey) => client.invalidateQueries({ queryKey }))) });
}
export const useCreateRfq = () => useRfqMutation((b: RfqCreate) => rfqApi().create(b));
export const useSendRfq = (id: string) => useRfqMutation((version?: number) => rfqApi().send(id, version));
export const useAddRfqQuote = (id: string) => useRfqMutation((q: RfqQuoteIn) => rfqApi().addQuote(id, q));
/** Awarding with a PO creates a purchase order, so the orders lists refresh too. */
export const useAwardRfq = (id: string) => useRfqMutation((v: { quoteId: string; createPurchaseOrder?: boolean; version?: number }) => rfqApi().award(id, v.quoteId, v), [domainKey("orders")]);
export const useTransitionRfq = (id: string) => useRfqMutation((v: { to: "cancelled" | "closed"; reason: string | null; version?: number }) => rfqApi().transition(id, v.to, v.reason, v.version));
