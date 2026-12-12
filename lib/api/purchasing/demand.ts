/**
 * PO-01 Open demand (FE #242, backend #674, ADR 0731): what confirmed sales orders still need of each component
 * (from their bills of materials), net of stock and purchase orders, and the draft purchase order that serves
 * several orders at once. The backend computes demand and suggestions; this module only reads them, plus the pure
 * helpers the PO dialog uses (`prefillDemandPo`, `validateShares`, `buildDemandPoBody`) and the mock adapter.
 *
 * One adapter for both modes: `callOp` runs the registered mock handler in mock mode and the API in http mode.
 */
import { callOp, defineMockOp, domainKey, opKey } from "@/lib/api/core/ops";
import { dayFromNow, mockResponse } from "@/lib/api/core/mock";
import { apiErrorFrom } from "@/lib/api/core/errors";
import { DEFAULT_PAGE_SIZE } from "@/lib/api/core/pagination";
import type { Schema } from "@/lib/api/core/typed";
import { add, cmp, dec, div, isZero, max, mul, sub, sum, toFixed, toPlain, tryDec } from "@/lib/api/products/decimal";
import { conflict, newId, notFound, nowIso, pageOf, requirePermission, unprocessable } from "@/lib/api/products/mock-kit";
import { mockProduct } from "@/lib/api/products/mock";
import { pid } from "@/lib/api/products/fixtures";
import { mockPurchasingApi } from "./mock";

export type DemandRow = Schema<"DemandRowRead">;
export type DemandComponent = Schema<"DemandComponentRead">;
export type DemandPage = Schema<"DemandPage">;
export type DemandReviewReason = Schema<"DemandReviewReason">;
export type DemandPurchaseOrderCreate = Schema<"DemandPurchaseOrderCreate">;
export type DemandPoLineIn = Schema<"DemandPOLineIn">;
export type DemandShareIn = Schema<"DemandShareIn">;
export type DemandShareRead = Schema<"DemandShareRead">;
export type DemandPurchaseOrderResult = Schema<"DemandPurchaseOrderResult">;
export type SalesOrderProcurement = Schema<"SalesOrderProcurement">;

export interface DemandQuery {
  component_product_id?: string | null;
  sales_order_id?: string | null;
  needs_review?: boolean | null;
  include_covered?: boolean | null;
  limit?: number | null;
}

/** The three reasons a row can need a person's review (ADR 0731 §9); the labels live in `purchasing.demand.reason.*`. */
export const REVIEW_REASONS: readonly DemandReviewReason[] = ["bom_revised", "bom_retired", "order_changed"];

/** The backend's stable codes for a failed raise (409/422); the copy lives in `purchasing.demand.errors.*`. */
export const RAISE_ERROR_CODES = ["demand_not_found", "demand_not_open", "share_exceeds_open", "share_product_mismatch", "shares_exceed_line", "demand_mixed_entities", "demand_repeated", "line_unit_not_component_unit"] as const;

/* ---------------- pure helpers (the PO dialog and its tests) ---------------- */

export interface DemandShareDraft {
  demandId: string;
  salesOrderId: string;
  salesOrderRef: string;
  /** What the order still needs of the component: a share can't exceed it. */
  openQty: string;
  /** Editable; blank or 0 means "no share" (it is left out of the request). */
  quantity: string;
}

export interface DemandLineDraft {
  productId: string;
  sku: string;
  name: string;
  /** The component's unit; not editable (the backend rejects any other, `line_unit_not_component_unit`). */
  unit: string;
  quantity: string;
  /** Optional; only roles that see costs are asked for it. */
  unitPrice: string;
  shares: DemandShareDraft[];
}

export interface DemandPoDraft {
  supplierId: string;
  lines: DemandLineDraft[];
}

const plain = (v: string | null | undefined): string => {
  const d = tryDec(v);
  return d ? toPlain(d) : "";
};

/**
 * The dialog's starting point for the selected rows: one line per component (quantity = Σ the selected rows'
 * suggested quantity, editable) with one share per row: the smaller of its suggested and open quantity, so a row
 * with nothing suggested starts at 0 (nothing already covered is bought again; the person can type a share). The
 * supplier is the components' preferred supplier when they all share one, else empty (the person picks).
 */
export function prefillDemandPo(components: readonly DemandComponent[], selected: ReadonlySet<string>): DemandPoDraft {
  const lines: DemandLineDraft[] = [];
  const suppliers = new Set<string | null>();
  for (const c of components) {
    const rows = c.rows.filter((r) => selected.has(r.id));
    if (!rows.length) continue;
    suppliers.add(c.preferred_supplier_id ?? null);
    const shares = rows.map<DemandShareDraft>((r) => ({
      demandId: r.id,
      salesOrderId: r.sales_order_id,
      salesOrderRef: r.sales_order_ref,
      openQty: r.open_qty,
      quantity: toPlain(cmp(r.suggested_qty, r.open_qty) < 0 ? r.suggested_qty : r.open_qty),
    }));
    lines.push({ productId: c.component_product_id, sku: c.component_sku, name: c.component_name, unit: c.unit, quantity: toPlain(sum(rows.map((r) => r.suggested_qty))), unitPrice: "", shares });
  }
  const only = suppliers.size === 1 ? [...suppliers][0] : null;
  return { supplierId: only ?? "", lines };
}

export type ShareIssueCode = "line_quantity_positive" | "share_invalid" | "share_exceeds_open" | "shares_exceed_line";
export interface ShareIssue {
  /** Index of the line; `share` is the index of the share, or null when the issue is on the line itself. */
  line: number;
  share: number | null;
  code: ShareIssueCode;
}

/** A share is in the request only when it is above zero; a blank or 0 share is "not shared" (remove it instead). */
export const shareCounts = (s: Pick<DemandShareDraft, "quantity">): boolean => {
  const q = tryDec(s.quantity);
  return !!q && cmp(q, 0) > 0;
};

/** Client check before sending: a positive line quantity, each share within its row's open quantity, Σ shares within the line. */
export function validateShares(lines: readonly DemandLineDraft[]): ShareIssue[] {
  const issues: ShareIssue[] = [];
  lines.forEach((l, li) => {
    const q = tryDec(l.quantity);
    if (!q || cmp(q, 0) <= 0) issues.push({ line: li, share: null, code: "line_quantity_positive" });
    let total = dec(0);
    l.shares.forEach((s, si) => {
      if (s.quantity.trim() === "") return;
      const v = tryDec(s.quantity);
      if (!v || cmp(v, 0) < 0) return void issues.push({ line: li, share: si, code: "share_invalid" });
      if (cmp(v, 0) === 0) return;
      total = add(total, v);
      if (cmp(v, s.openQty) > 0) issues.push({ line: li, share: si, code: "share_exceeds_open" });
    });
    if (q && cmp(total, q) > 0) issues.push({ line: li, share: null, code: "shares_exceed_line" });
  });
  return issues;
}

export interface DemandPoHeader {
  supplier_id: string;
  currency: string;
  order_date?: string | null;
  cargo_ready_date?: string | null;
  payment_terms?: string | null;
  notes?: string | null;
}

/** The `DemandPurchaseOrderCreate` body: decimal strings, zero shares left out, the unit price only when entered. */
export function buildDemandPoBody(header: DemandPoHeader, lines: readonly DemandLineDraft[]): DemandPurchaseOrderCreate {
  return {
    supplier_id: header.supplier_id,
    currency: header.currency,
    ...(header.order_date ? { order_date: header.order_date } : {}),
    ...(header.cargo_ready_date ? { cargo_ready_date: header.cargo_ready_date } : {}),
    ...(header.payment_terms ? { payment_terms: header.payment_terms } : {}),
    ...(header.notes ? { notes: header.notes } : {}),
    lines: lines.map((l) => ({
      product_id: l.productId,
      quantity: plain(l.quantity),
      unit: l.unit,
      unit_price: l.unitPrice.trim() && tryDec(l.unitPrice) ? plain(l.unitPrice) : null,
      shares: l.shares.filter(shareCounts).map((s) => ({ component_demand_id: s.demandId, quantity: plain(s.quantity) })),
    })),
  };
}

/** How many different sales orders a request serves (the toast says "drafted for {n} sales orders"). */
export function orderCount(lines: readonly Pick<DemandLineDraft, "shares">[]): number {
  return new Set(lines.flatMap((l) => l.shares.filter(shareCounts).map((s) => s.salesOrderId))).size;
}

/* ---------------- the adapter (both modes) ---------------- */

export const demandApi = () => ({
  page: (query: DemandQuery & { cursor?: string | null } = {}, signal?: AbortSignal): Promise<DemandPage> =>
    callOp("list_demand", {
      query: {
        ...(query.component_product_id ? { component_product_id: query.component_product_id } : {}),
        ...(query.sales_order_id ? { sales_order_id: query.sales_order_id } : {}),
        ...(query.needs_review ? { needs_review: true } : {}),
        include_covered: !!query.include_covered,
        ...(query.cursor ? { cursor: query.cursor } : {}),
        limit: query.limit ?? DEFAULT_PAGE_SIZE,
      },
      signal,
    }),
  raisePo: (body: DemandPurchaseOrderCreate, opts?: { idempotencyKey?: string; signal?: AbortSignal }): Promise<DemandPurchaseOrderResult> =>
    callOp("create_demand_purchase_order", { body, idempotencyKey: opts?.idempotencyKey, signal: opts?.signal }),
  clearReview: (componentDemandId: string, note?: string | null): Promise<DemandRow> =>
    callOp("clear_demand_review", { path: { component_demand_id: componentDemandId }, body: note?.trim() ? { note: note.trim() } : {}, idempotencyKey: false }),
  procurement: (salesOrderId: string, signal?: AbortSignal): Promise<SalesOrderProcurement> => callOp("sales_order_procurement", { path: { sales_order_id: salesOrderId }, signal }),
});

export const demandKeys = {
  all: opKey("list_demand"),
  list: (q: DemandQuery = {}) => [...opKey("list_demand", { query: q }), "infinite"] as const,
  procurementAll: opKey("sales_order_procurement"),
  procurement: (salesOrderId: string) => opKey("sales_order_procurement", { path: { sales_order_id: salesOrderId } }),
  /** The sales order's own record (its Purchasing tab lists its POs). */
  salesOrders: ["orders", "get_sales_order"] as const,
  purchasing: domainKey("purchasing"),
};

/* ---------------- mock ---------------- */

const K = 0x4d;
const SO = (n: number) => `so000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
/** The sales fixtures' confirmed and partly shipped orders; the demand of any other status isn't purchasable. */
const ORDERS: Record<string, { ref: string; entity: string; status: "confirmed" | "partially_shipped" }> = {
  [SO(1)]: { ref: "SO-26-0042", entity: "a", status: "confirmed" },
  [SO(2)]: { ref: "SO-26-0038", entity: "a", status: "partially_shipped" },
  [SO(8)]: { ref: "SO-26-0040", entity: "b", status: "confirmed" },
};
/** Orders that stopped being purchasable (shipped, closed, cancelled) since the list was read. */
const closed = new Set<string>();
const purchasable = (soId: string): boolean => !!ORDERS[soId] && !closed.has(soId);
/** Test hook: the order is no longer confirmed or partly shipped, so its demand can't be bought against. */
export function closeMockDemandOrder(soId: string): void {
  closed.add(soId);
}

interface StoredRow extends Omit<DemandRow, "open_qty" | "suggested_qty"> {
  component_id: string;
}
interface StoredComponent {
  product_id: string;
  available: string;
  on_order: string;
  preferred_supplier_id: string | null;
}

/**
 * Two components of the terry kitchen towel (50 x 70): cotton poplin for orders SO-26-0042 and SO-26-0038 (one of
 * them flagged after a bill of materials revision), and reactive red dye for SO-26-0042 (one line already covered, one open) and
 * SO-26-0040 (another legal entity, no need-by date, flagged after an order change).
 */
function fixtures(): { components: StoredComponent[]; rows: StoredRow[] } {
  const towel = mockProduct(pid(8));
  const row = (n: number, so: number, line: number, component: number, required: string, covered: string, needBy: number | null, extra: Partial<StoredRow> = {}): StoredRow => ({
    id: `${K.toString(16).padStart(8, "0")}-0000-7000-8000-${n.toString(16).padStart(12, "0")}`,
    component_id: pid(component),
    component_product_id: pid(component),
    component_sku: mockProduct(pid(component))?.sku ?? "",
    component_name: mockProduct(pid(component))?.name ?? "",
    sales_order_id: SO(so),
    sales_order_ref: ORDERS[SO(so)].ref,
    sales_order_line_id: `${(K + 1).toString(16).padStart(8, "0")}-0000-7000-8000-${(so * 10 + line).toString(16).padStart(12, "0")}`,
    line_no: line,
    product_id: pid(8),
    product_sku: towel?.sku ?? "TEX-TWL-500",
    bom_id: `${(K + 2).toString(16).padStart(8, "0")}-0000-7000-8000-${(1).toString(16).padStart(12, "0")}`,
    bom_revision: 1,
    required_qty: required,
    covered_qty: covered,
    unit: mockProduct(pid(component))?.unit ?? "C62",
    need_by: needBy === null ? null : dayFromNow(needBy),
    needs_review: false,
    review_reason: null,
    reviewed_at: null,
    ...extra,
  });
  return {
    components: [
      { product_id: pid(7), available: "150.0000", on_order: "100.0000", preferred_supplier_id: "pty_mekong" },
      { product_id: pid(3), available: "0.0000", on_order: "0.0000", preferred_supplier_id: "pty_andes" },
    ],
    rows: [
      row(1, 1, 1, 7, "200.0000", "0.0000", 30),
      row(2, 2, 1, 7, "300.0000", "0.0000", 60, { needs_review: true, review_reason: "bom_revised", bom_revision: 2 }),
      row(3, 1, 1, 3, "40.0000", "40.0000", 30),
      row(4, 8, 1, 3, "25.0000", "0.0000", null, { needs_review: true, review_reason: "order_changed" }),
      row(5, 1, 2, 3, "15.0000", "0.0000", 45),
    ],
  };
}

let store: ReturnType<typeof fixtures> | null = null;
const db = () => (store ??= fixtures());

export function resetDemandMock(): void {
  store = null;
  closed.clear();
  registerDemandMockOps(); // tests may have replaced a handler
}

const open = (r: Pick<StoredRow, "required_qty" | "covered_qty">) => max(sub(r.required_qty, r.covered_qty), 0);
const q4 = (v: Parameters<typeof toFixed>[0]) => toFixed(v, 4);

/** Rows of one component in need-by order (no date last), with the supply (stock + on order) allocated to the earliest first. */
function component(c: StoredComponent): DemandComponent & { all: DemandRow[] } {
  const p = mockProduct(c.product_id);
  const rows = db()
    .rows.filter((r) => r.component_id === c.product_id)
    .sort((a, b) => (a.need_by ?? "9999-12-31").localeCompare(b.need_by ?? "9999-12-31") || a.id.localeCompare(b.id));
  let supply = add(c.available, c.on_order);
  const all = rows.map<DemandRow>(({ component_id: _c, ...r }) => {
    void _c;
    const o = open(r);
    const take = cmp(o, supply) < 0 ? o : supply;
    supply = sub(supply, take);
    return { ...r, open_qty: q4(o), suggested_qty: q4(sub(o, take)) };
  });
  const totalOpen = sum(all.map((r) => r.open_qty));
  return {
    component_product_id: c.product_id,
    component_sku: p?.sku ?? "",
    component_name: p?.name ?? "",
    unit: p?.unit ?? "C62",
    available: q4(c.available),
    on_order: q4(c.on_order),
    open_qty: q4(totalOpen),
    suggested_qty: q4(max(sub(totalOpen, add(c.available, c.on_order)), 0)),
    preferred_supplier_id: c.preferred_supplier_id,
    rows: all,
    all,
  };
}

const rowOf = (id: string): StoredRow | undefined => db().rows.find((r) => r.id === id);

const mock = {
  list: async (q: DemandQuery & { cursor?: string | null; limit?: number | null } = {}): Promise<DemandPage> => {
    requirePermission("trade:read");
    const items = db()
      .components.filter((c) => !q.component_product_id || c.product_id === q.component_product_id)
      .map(({ ...c }) => component(c))
      .map(({ all, ...c }) => ({
        ...c,
        rows: all.filter((r) => purchasable(r.sales_order_id) && (q.include_covered || !isZero(r.open_qty)) && (!q.needs_review || r.needs_review) && (!q.sales_order_id || r.sales_order_id === q.sales_order_id)),
      }))
      .filter((c) => c.rows.length)
      .sort((a, b) => a.component_sku.localeCompare(b.component_sku));
    return mockResponse(pageOf(items, q.cursor, q.limit));
  },

  review: async (id: string): Promise<DemandRow> => {
    requirePermission("trade:write");
    const r = rowOf(id);
    if (!r) throw notFound("Demand row");
    if (!r.needs_review) throw conflict("demand_not_flagged", "This row isn't waiting for a review.");
    r.needs_review = false;
    r.review_reason = null;
    r.reviewed_at = nowIso();
    const c = db().components.find((x) => x.product_id === r.component_id)!;
    return mockResponse(structuredClone(component(c).all.find((x) => x.id === id)!));
  },

  procurement: async (soId: string): Promise<SalesOrderProcurement> => {
    requirePermission("trade:read");
    // An order the demo created has no components yet: nothing to buy, not an error.
    const rows = db()
      .components.flatMap((c) => component(c).all)
      .filter((r) => r.sales_order_id === soId);
    const ratios = rows.map((r) => (isZero(r.required_qty) ? dec(1) : div(sub(r.required_qty, r.open_qty), r.required_qty, 8)));
    const pct = rows.length ? toFixed(mul(div(sum(ratios), rows.length, 8), 100), 1) : null;
    return mockResponse({ sales_order_id: soId, coverage_pct: pct, rows });
  },

  raise: async (body: DemandPurchaseOrderCreate): Promise<DemandPurchaseOrderResult> => {
    requirePermission("trade:write");
    const notFoundWith = (ids: string[]) => apiErrorFrom({ title: "Not found", status: 404, detail: "A selected demand row no longer exists.", details: { code: "demand_not_found", component_demand_ids: ids } });
    // The backend's order of checks: repeated, not found, product, unit, line total, one entity, still open, within open.
    const ids = body.lines.flatMap((l) => (l.shares ?? []).map((s) => s.component_demand_id));
    const repeated = [...new Set(ids.filter((id, i) => ids.indexOf(id) !== i))];
    if (repeated.length) throw unprocessable("demand_repeated", "A demand row can be shared once.", { component_demand_ids: repeated });
    const missing = ids.filter((id) => !rowOf(id));
    if (missing.length) throw notFoundWith(missing);
    body.lines.forEach((l, li) => {
      const lineNo = li + 1;
      const cmpUnit = mockProduct(l.product_id)?.unit;
      for (const s of l.shares ?? []) {
        const r = rowOf(s.component_demand_id)!;
        if (r.component_id !== l.product_id) throw unprocessable("share_product_mismatch", `${r.sales_order_ref} needs a different component than line ${lineNo}.`, { component_demand_id: r.id, line_no: lineNo });
      }
      if (cmpUnit && l.unit !== cmpUnit) throw unprocessable("line_unit_not_component_unit", `Line ${lineNo}: the unit must be ${cmpUnit}.`, { line_no: lineNo });
      const q = tryDec(String(l.quantity));
      const total = sum((l.shares ?? []).map((s) => String(s.quantity)));
      if (q && cmp(total, q) > 0) throw unprocessable("shares_exceed_line", `Line ${lineNo}: the shares add up to more than the line.`, { line_no: lineNo });
    });
    const plan = body.lines.flatMap((l) => (l.shares ?? []).map((s) => ({ row: rowOf(s.component_demand_id)!, qty: toPlain(dec(String(s.quantity))) })));
    const entities = new Set(plan.map((p) => ORDERS[p.row.sales_order_id]?.entity ?? p.row.sales_order_id));
    if (entities.size > 1) {
      const refs = [...new Set(plan.map((p) => p.row.sales_order_ref))].join(", ");
      throw unprocessable("demand_mixed_entities", `${refs} belong to different legal entities.`, { orders: refs });
    }
    const gone = plan.filter((p) => !purchasable(p.row.sales_order_id)).map((p) => p.row.id);
    if (gone.length) throw conflict("demand_not_open", "A sales order is no longer open for buying.", { component_demand_ids: gone });
    for (const { row, qty } of plan) {
      if (cmp(qty, open(row)) > 0) throw conflict("share_exceeds_open", `${row.sales_order_ref} needs only ${q4(open(row))} more.`, { component_demand_id: row.id, open_qty: q4(open(row)) });
    }
    const po = await mockPurchasingApi.create({
      supplier_id: body.supplier_id,
      currency: body.currency,
      order_date: body.order_date ?? undefined,
      cargo_ready_date: body.cargo_ready_date ?? undefined,
      payment_terms: body.payment_terms ?? undefined,
      notes: body.notes ?? undefined,
      lines: body.lines.map((l) => ({ product_id: l.product_id, description: mockProduct(l.product_id)?.name ?? "", quantity: String(l.quantity), unit: l.unit, unit_price: l.unit_price ?? undefined, discount_pct: "0" })),
    } as never);
    // The shared part is now covered for its orders; whatever the line holds beyond the shares counts as stock on order.
    const shares = plan.map<DemandShareRead>(({ row, qty }) => {
      row.covered_qty = q4(add(row.covered_qty, qty));
      const line = po.lines.find((l) => l.product_id === row.component_id);
      return { id: newId(K + 3), purchase_order_line_id: line?.id ?? "", component_demand_id: row.id, sales_order_id: row.sales_order_id, quantity: q4(qty) };
    });
    for (const l of body.lines) {
      const c = db().components.find((x) => x.product_id === l.product_id);
      if (!c) continue;
      const shared = sum((l.shares ?? []).map((s) => String(s.quantity)));
      const extra = max(sub(String(l.quantity), shared), 0);
      c.on_order = q4(add(c.on_order, extra));
    }
    return mockResponse({ purchase_order: po, shares });
  },
};

export function registerDemandMockOps(): void {
  defineMockOp("list_demand", ({ query }) => mock.list({ ...query, cursor: query?.cursor ?? null }));
  defineMockOp("create_demand_purchase_order", ({ body }) => mock.raise(body!));
  defineMockOp("clear_demand_review", ({ path }) => mock.review(path!.component_demand_id));
  defineMockOp("sales_order_procurement", ({ path }) => mock.procurement(path!.sales_order_id));
}
registerDemandMockOps();
