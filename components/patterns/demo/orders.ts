"use client";

/**
 * Synthetic sales orders for the pattern demos (app/(dev)/ui/patterns). Buyers across many countries; the demo
 * company is Demo Exports (base currency USD). Times are relative to now. Not used by product screens.
 */
import { useQuery, useQueryClient, useMutation } from "@tanstack/react-query";
import { createMockStore, mockResponse, DAY, fromNow, dayFromNow, mockError } from "@/lib/api/core";
import { useCursorList } from "@/lib/api/core/pagination";
import type { Money, Tone } from "@/lib/api/core/types";
import { demoPerson } from "@/lib/auth/demo-person";
import { mulDecimals } from "../decimal";
import { matchAll, type FilterField } from "../list/filters";
import { compareValues, type SortSpec } from "../list/url-state";

export type OrderStatus = "draft" | "confirmed" | "in_production" | "ready" | "shipped" | "invoiced" | "paid";

export interface DemoOrder {
  id: string;
  ref: string;
  buyer: { id: string; name: string; country: string };
  status: OrderStatus;
  value: Money;
  value_base: Money;
  owner: { id: string; name: string } | null;
  due: string;
  incoterm: string;
  pod: string;
  margin_pct: string | null;
  created_at: string;
  updated_at: string;
  archived_at: string | null;
  version: number;
  notes: string | null;
}

export const ORDER_STATUSES: { value: OrderStatus; label: string; tone: Tone }[] = [
  { value: "draft", label: "Draft", tone: "neutral" },
  { value: "confirmed", label: "Confirmed", tone: "info" },
  { value: "in_production", label: "In production", tone: "info" },
  { value: "ready", label: "Ready to ship", tone: "warn" },
  { value: "shipped", label: "Shipped", tone: "info" },
  { value: "invoiced", label: "Invoiced", tone: "warn" },
  { value: "paid", label: "Paid", tone: "ok" },
];

/** Allowed moves on the board (the backend's transitions). */
export const ORDER_TRANSITIONS: Record<OrderStatus, OrderStatus[]> = {
  draft: ["confirmed"],
  confirmed: ["in_production", "draft"],
  in_production: ["ready"],
  ready: ["shipped", "in_production"],
  shipped: ["invoiced"],
  invoiced: ["paid"],
  paid: [],
};

export const BUYERS = [
  { id: "pty_rhein", name: "Demo Chemie GmbH", country: "DE", currency: "EUR", rate: "1.0840" },
  { id: "pty_gulf", name: "Demo Gulf Polymers LLC", country: "AE", currency: "AED", rate: "0.2723" },
  { id: "pty_saopaulo", name: "Demo Química São Paulo Ltda", country: "BR", currency: "BRL", rate: "0.1652" },
  { id: "pty_nairobi", name: "Nairobi Agro Supplies", country: "KE", currency: "USD", rate: "1" },
  { id: "pty_hanoi", name: "Hanoi Textile Dyes JSC", country: "VN", currency: "USD", rate: "1" },
  { id: "pty_ohio", name: "Demo Lakeside Coatings Inc.", country: "US", currency: "USD", rate: "1" },
  { id: "pty_rotterdam", name: "Demo Maas Trading B.V.", country: "NL", currency: "EUR", rate: "1.0840" },
  { id: "pty_osaka", name: "Kansai Fine Chemicals KK", country: "JP", currency: "JPY", rate: "0.0067" },
  { id: "pty_lagos", name: "Demo Lekki Industrial Ltd", country: "NG", currency: "USD", rate: "1" },
  { id: "pty_izmir", name: "Ege Kimya A.Ş.", country: "TR", currency: "EUR", rate: "1.0840" },
] as const;

/** Lazy: the first owner is the signed-in demo person, which is only known after the demo session starts. */
export const owners = () => [
  { id: demoPerson().id, name: demoPerson().name },
  { id: "usr_demo_arjun", name: "Arjun Mehta" },
  { id: "usr_demo_sofia", name: "Sofia Lindqvist" },
  { id: "usr_demo_kwame", name: "Kwame Mensah" },
];

const PORTS = ["DEHAM", "AEJEA", "BRSSZ", "KEMBA", "VNHPH", "USNYC", "NLRTM", "JPOSA", "NGLOS", "TRIZM"];
const INCOTERMS = ["FOB", "CIF", "CFR", "EXW", "DAP", "FCA"];

function seeded(n: number) {
  let s = n * 9301 + 49297;
  return () => {
    s = (s * 9301 + 49297) % 233280;
    return s / 233280;
  };
}

function makeOrders(count = 140): DemoOrder[] {
  const rnd = seeded(7);
  const seedOwners = owners();
  const out: DemoOrder[] = [];
  for (let i = 0; i < count; i++) {
    const b = BUYERS[Math.floor(rnd() * BUYERS.length)];
    const status = ORDER_STATUSES[Math.floor(rnd() * ORDER_STATUSES.length)].value;
    const base = Math.round((4_000 + rnd() * 96_000) * 100) / 100;
    const amount = b.currency === "JPY" ? String(Math.round(base / Number(b.rate))) : (base / Number(b.rate)).toFixed(2);
    const valueBase = mulDecimals(amount, b.rate, 2) ?? "0.00";
    const owner = rnd() < 0.08 ? null : seedOwners[Math.floor(rnd() * seedOwners.length)];
    out.push({
      id: `ord_demo_${String(i + 1).padStart(4, "0")}`,
      ref: `SO-26-${String(101 + i).padStart(4, "0")}`,
      buyer: { id: b.id, name: b.name, country: b.country },
      status,
      value: { amount, currency: b.currency },
      value_base: { amount: valueBase, currency: "USD" },
      owner,
      due: dayFromNow(Math.floor(rnd() * 60) - 12),
      incoterm: INCOTERMS[Math.floor(rnd() * INCOTERMS.length)],
      pod: PORTS[BUYERS.indexOf(b)],
      margin_pct: rnd() < 0.15 ? null : (8 + rnd() * 22).toFixed(1),
      created_at: fromNow(-Math.floor(rnd() * 90) * DAY),
      updated_at: fromNow(-Math.floor(rnd() * 5) * DAY),
      archived_at: i % 37 === 36 ? fromNow(-3 * DAY) : null,
      version: 1,
      notes: null,
    });
  }
  return out;
}

export const demoOrders = createMockStore<DemoOrder>(() => makeOrders(), { idPrefix: "ord", label: "Order" });

export const statusLabel = (s: string) => ORDER_STATUSES.find((x) => x.value === s)?.label ?? s;
export const statusTone = (s: string): Tone => ORDER_STATUSES.find((x) => x.value === s)?.tone ?? "neutral";

export const ORDER_FIELDS: FilterField<DemoOrder>[] = [
  { id: "status", label: "Status", type: "enum", options: ORDER_STATUSES.map((s) => ({ value: s.value, label: s.label, tone: s.tone })), value: (r) => r.status },
  {
    id: "buyer",
    label: "Buyer",
    type: "ref",
    value: (r) => r.buyer.id,
    param: "buyer_id",
    loadOptions: async (q) => BUYERS.filter((b) => b.name.toLowerCase().includes(q.toLowerCase())).map((b) => ({ value: b.id, label: b.name, hint: b.country })),
  },
  { id: "country", label: "Buyer country", type: "enum", options: [...new Set(BUYERS.map((b) => b.country))].map((c) => ({ value: c, label: c })), value: (r) => r.buyer.country },
  {
    id: "owner",
    label: "Owner",
    type: "user",
    get options() {
      return owners().map((o) => ({ value: o.id, label: o.name }));
    },
    value: (r) => r.owner?.id ?? null,
  },
  { id: "value", label: "Value (base)", type: "money", value: (r) => r.value_base.amount, group: "Money" },
  { id: "margin", label: "Margin %", type: "number", value: (r) => r.margin_pct, group: "Money" },
  { id: "due", label: "Due", type: "date", value: (r) => r.due, group: "Dates" },
  { id: "created", label: "Created", type: "date", value: (r) => r.created_at, group: "Dates" },
  { id: "incoterm", label: "Incoterm", type: "enum", options: INCOTERMS.map((i) => ({ value: i, label: i })), value: (r) => r.incoterm },
  { id: "declaration", label: "Export declaration", packTerm: "exportDeclaration", type: "text", value: () => null, group: "Customs" },
  { id: "drawback", label: "Export incentive claimed", packTerm: "proceedsCertificate", packs: ["IN"], type: "boolean", value: () => false, group: "Customs" },
];

export interface DemoListQuery {
  q?: string;
  clauses: import("../list/filters").FilterClause[];
  sort: SortSpec[];
  archived: boolean;
}

function filtered(query: DemoListQuery): DemoOrder[] {
  const q = query.q?.trim().toLowerCase();
  let rows = demoOrders.list({ includeArchived: query.archived }).filter((r) => matchAll(r, query.clauses, ORDER_FIELDS, { me: demoPerson().id }));
  if (q) rows = rows.filter((r) => `${r.ref} ${r.buyer.name} ${r.pod} ${r.incoterm}`.toLowerCase().includes(q));
  const get = (r: DemoOrder, id: string): unknown =>
    id === "value" ? r.value_base.amount : id === "buyer" ? r.buyer.name : id === "owner" ? r.owner?.name : (r as unknown as Record<string, unknown>)[id];
  if (query.sort.length)
    rows.sort((a, b) => {
      for (const s of query.sort) {
        const c = compareValues(get(a, s.id), get(b, s.id));
        if (c) return s.desc ? -c : c;
      }
      return 0;
    });
  return rows;
}

/** Cursor list over the store, filtered like the API would (mock only). */
export function useDemoOrders(query: DemoListQuery, opts: { failWith?: number | null; empty?: boolean } = {}) {
  const key = ["patterns-demo", "orders", query, opts];
  return useCursorList<DemoOrder>({
    queryKey: key,
    fetchPage: async (cursor) => {
      if (opts.failWith) throw mockError(opts.failWith, opts.failWith === 403 ? "Your role can't see sales orders." : undefined, opts.failWith === 403 ? { permission: "sales_orders:read" } : undefined);
      const rows = opts.empty ? [] : filtered(query);
      const start = cursor ? Number(cursor) : 0;
      return mockResponse({ items: rows.slice(start, start + 50), next_cursor: start + 50 < rows.length ? String(start + 50) : null, total: rows.length });
    },
  });
}

export function useDemoOrderCount(query: DemoListQuery) {
  return useQuery({ queryKey: ["patterns-demo", "orders", "count", query], queryFn: () => mockResponse(filtered(query).length, 0) });
}

export function useDemoOrder(id: string) {
  return useQuery({ queryKey: ["patterns-demo", "orders", "detail", id], queryFn: () => mockResponse(demoOrders.get(id)) });
}

export function useUpdateDemoOrder() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: ({ id, patch, ifMatch }: { id: string; patch: Partial<DemoOrder>; ifMatch?: string | number | null }) => mockResponse(demoOrders.update(id, patch, ifMatch)),
    onSuccess: () => client.invalidateQueries({ queryKey: ["patterns-demo"] }),
  });
}

export function useArchiveDemoOrder() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: ({ id, ifMatch, reason }: { id: string; ifMatch?: string | number | null; reason?: string }) => {
      const o = demoOrders.get(id);
      // Orders that already shipped still have open work: the API answers 409 has_dependents.
      if (["shipped", "invoiced"].includes(o.status))
        throw mockError(409, "This order is still used by open work.", {
          code: "has_dependents",
          dependents: [
            { subject_type: "shipment", label: "Shipments", count: 1, refs: [`EXP-${o.ref.slice(-4)}`] },
            { subject_type: "invoice", label: "Invoices", count: 2, refs: [`INV-26-${o.ref.slice(-4)}`, `INV-26-${o.ref.slice(-4)}A`] },
          ],
        });
      void reason;
      return mockResponse(demoOrders.archive(id, ifMatch));
    },
    onSuccess: () => client.invalidateQueries({ queryKey: ["patterns-demo"] }),
  });
}

export function useRestoreDemoOrder() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: ({ id }: { id: string }) => mockResponse(demoOrders.restore(id)),
    onSuccess: () => client.invalidateQueries({ queryKey: ["patterns-demo"] }),
  });
}

/** Simulate a colleague saving the order (to show the W-05 conflict dialog). */
export function simulateColleagueEdit(id: string) {
  const o = demoOrders.get(id);
  return demoOrders.update(id, { incoterm: o.incoterm === "CIF" ? "FOB" : "CIF", notes: "Buyer asked to switch terms (by Arjun Mehta)", due: dayFromNow(21) });
}
