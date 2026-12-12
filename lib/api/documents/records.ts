/**
 * Record lookups the documents screens need for labels and pickers: the shipment, order, purchase order or
 * quotation a document belongs to (its reference and party), the parties a set or a correction goes to, and their
 * contacts. Other modules own those records; this file only reads them, through the typed client in http mode and
 * the documents demo world in mock mode (so the demo's ids line up with the documents that point at them).
 */
import { getApiMode } from "@/lib/api/core/config";
import { mockResponse } from "@/lib/api/core/mock";
import { api } from "@/lib/api/core/typed";
import type { Schema } from "@/lib/api/core/typed";
import { uid } from "./mock/ids";
import { PARTIES, PURCHASE_ORDERS, QUOTATIONS, SALES_ORDERS, SHIPMENTS, partyIdOf, shipmentSpec, type PartySpec, type ShipmentSpec } from "./mock/world";

export type RecordKind = "shipment" | "sales_order" | "purchase_order" | "quotation";

export interface RecordBrief {
  kind: RecordKind;
  id: string;
  ref: string;
  party_id: string | null;
  party_name: string | null;
  party_country: string | null;
  /** The language the party's documents print in (BCP 47), when known. */
  party_language: string | null;
  direction: "export" | "import" | null;
  /** Documents the letter of credit asks for (46A), when the record has an LC. */
  lc_required: string[] | null;
  /** The shipment this record belongs to, when it is an order. */
  shipment_id: string | null;
}

/** Roles a party can hold (the contract's `PartyRole`). */
export type PartyRole = Schema<"PartyRole">;

export interface PartyBrief {
  id: string;
  name: string;
  country: string | null;
  language: string | null;
}

export interface ContactBrief {
  id: string;
  party_id: string;
  name: string;
  email: string | null;
  is_primary: boolean;
}

/* ---------------- mock (the documents demo world) ---------------- */

function lcCodes(s: ShipmentSpec): string[] | null {
  return s.lc ? [...s.lc.required] : null;
}

function shipmentBrief(s: ShipmentSpec): RecordBrief {
  const party = s.direction === "import" ? s.seller : s.buyer;
  return { kind: "shipment", id: s.id, ref: s.ref, party_id: partyIdOf(party), party_name: party.name, party_country: party.country, party_language: party.language, direction: s.direction, lc_required: lcCodes(s), shipment_id: s.id };
}

function mockRecords(kind: RecordKind): RecordBrief[] {
  if (kind === "shipment") return SHIPMENTS.map(shipmentBrief);
  if (kind === "sales_order")
    return SALES_ORDERS.map((o) => ({ ...shipmentBrief(o.shipment), kind, id: o.id, ref: o.ref }));
  if (kind === "quotation")
    return QUOTATIONS.map((q) => ({ ...shipmentBrief(q.shipment), kind, id: q.id, ref: `${q.ref}-R${q.revision}`, party_id: partyIdOf(q.buyer), party_name: q.buyer.name, party_country: q.buyer.country, party_language: q.buyer.language, lc_required: null }));
  return PURCHASE_ORDERS.map((p) => ({ ...shipmentBrief(p.shipment), kind, id: p.id, ref: p.ref, party_id: partyIdOf(p.supplier), party_name: p.supplier.name, party_country: p.supplier.country, party_language: p.supplier.language, lc_required: null }));
}

const partyBrief = (p: PartySpec): PartyBrief => ({ id: partyIdOf(p), name: p.name, country: p.country, language: p.language });

/** Banks the demo presents documents to: not parties of their own in the world, but recipients of sets. */
const MOCK_BANKS: PartyBrief[] = [...new Map(SHIPMENTS.filter((s) => s.lc).map((s) => [s.lc!.bank, { id: uid(`party:bank:${s.lc!.bank}`), name: s.lc!.bank, country: s.buyer.country, language: "en" }])).values()];

const FIRST = ["Anna", "Omar", "Beatriz", "Wanjiru", "Linh", "Megan", "Diego", "Haruto", "Priya", "Jonas", "Lucía"];
const LAST = ["Vogt", "Haddad", "Carvalho", "Mwangi", "Nguyen", "Brooks", "Quispe", "Tanaka", "Shah", "Keller", "Rojas"];

/** The demo's two contacts of a party (the second has never been written to). */
export function mockContacts(partyIdValue: string): ContactBrief[] {
  const all = [...Object.values(PARTIES).map(partyBrief), ...MOCK_BANKS];
  const i = all.findIndex((p) => p.id === partyIdValue);
  if (i < 0) return [];
  const p = all[i];
  const domain = p.name.toLowerCase().replace(/[^a-z]+/g, "").slice(0, 14) || "example";
  return [0, 1].map((n) => {
    const first = FIRST[(i + n * 3) % FIRST.length];
    const last = LAST[(i * 2 + n) % LAST.length];
    return { id: uid(`contact:${p.id}:${n}`), party_id: p.id, name: `${first} ${last}`, email: `${first.toLowerCase()}.${last.toLowerCase()}@${domain}.example`, is_primary: n === 0 };
  });
}

const matches = (q: string | undefined, ...texts: (string | null | undefined)[]) => !q || texts.some((t) => t?.toLowerCase().includes(q.toLowerCase()));

export const mockRecordsApi = {
  async records(kind: RecordKind, opts: { q?: string } = {}): Promise<RecordBrief[]> {
    return mockResponse(mockRecords(kind).filter((r) => matches(opts.q, r.ref, r.party_name)));
  },
  async record(kind: RecordKind, id: string): Promise<RecordBrief | null> {
    if (kind === "shipment") {
      const s = shipmentSpec(id);
      return mockResponse(s ? shipmentBrief(s) : null);
    }
    return mockResponse(mockRecords(kind).find((r) => r.id === id || r.ref === id) ?? null);
  },
  async parties(opts: { q?: string; roles?: PartyRole[] } = {}): Promise<PartyBrief[]> {
    // The demo's world parties are all customers or consignees; the banks are not.
    return mockResponse([...Object.values(PARTIES).map(partyBrief), ...(opts.roles ? [] : MOCK_BANKS)].filter((p) => matches(opts.q, p.name, p.country)));
  },
  async contacts(partyIdValue: string): Promise<ContactBrief[]> {
    return mockResponse(mockContacts(partyIdValue));
  },
};

/* ---------------- http (the owning modules' endpoints) ---------------- */

type Loose = Record<string, unknown>;
const str = (v: unknown): string | null => (typeof v === "string" && v ? v : null);

function shipmentFrom(row: Loose): RecordBrief {
  const consignee = str(row.consignee_text)?.split("\n")[0] ?? null;
  return {
    kind: "shipment",
    id: String(row.id),
    ref: str(row.ref) ?? String(row.id),
    party_id: str(row.customer_id),
    party_name: str(row.customer_name) ?? consignee,
    party_country: str(row.destination_country),
    party_language: null,
    direction: (str(row.trade_direction) as RecordBrief["direction"]) ?? null,
    lc_required: null,
    shipment_id: String(row.id),
  };
}

function orderFrom(kind: Exclude<RecordKind, "shipment">, row: Loose): RecordBrief {
  const partyKey = kind === "purchase_order" ? "supplier" : "customer";
  return {
    kind,
    id: String(row.id),
    ref: str(row.ref) ?? String(row.id),
    party_id: str(row[`${partyKey}_id`]),
    party_name: str(row[`${partyKey}_name`]),
    party_country: null,
    party_language: null,
    direction: (str(row.trade_direction) as RecordBrief["direction"]) ?? null,
    lc_required: null,
    shipment_id: null,
  };
}

const itemsOf = (page: unknown): Loose[] => ((page as { items?: Loose[] })?.items ?? []) as Loose[];

export const httpRecordsApi = {
  async records(kind: RecordKind, opts: { q?: string; signal?: AbortSignal } = {}): Promise<RecordBrief[]> {
    const q = opts.q || undefined;
    if (kind === "shipment") return itemsOf(await api.get("/shipments", { query: { q, limit: 50 }, signal: opts.signal })).map(shipmentFrom);
    if (kind === "sales_order") return itemsOf(await api.get("/orders/sales-orders", { query: { q, limit: 50 }, signal: opts.signal })).map((r) => orderFrom(kind, r));
    if (kind === "quotation") return itemsOf(await api.get("/orders/quotations", { query: { q, limit: 50 }, signal: opts.signal })).map((r) => orderFrom(kind, r));
    return itemsOf(await api.get("/orders/purchase-orders", { query: { q, limit: 50 }, signal: opts.signal })).map((r) => orderFrom(kind, r));
  },
  async record(kind: RecordKind, id: string, opts: { signal?: AbortSignal } = {}): Promise<RecordBrief | null> {
    if (kind === "shipment") return shipmentFrom((await api.get("/shipments/{shipment_id}", { path: { shipment_id: id }, signal: opts.signal })) as unknown as Loose);
    if (kind === "sales_order") return orderFrom(kind, (await api.get("/orders/sales-orders/{sales_order_id}", { path: { sales_order_id: id }, signal: opts.signal })) as unknown as Loose);
    if (kind === "quotation") return orderFrom(kind, (await api.get("/orders/quotations/{quotation_id}", { path: { quotation_id: id }, signal: opts.signal })) as unknown as Loose);
    return orderFrom(kind, (await api.get("/orders/purchase-orders/{purchase_order_id}", { path: { purchase_order_id: id }, signal: opts.signal })) as unknown as Loose);
  },
  async parties(opts: { q?: string; roles?: PartyRole[]; signal?: AbortSignal } = {}): Promise<PartyBrief[]> {
    // /parties filters by one role: ask once per role and merge (a party holding both appears once).
    const pages = await Promise.all((opts.roles ?? [undefined]).map((role) => api.get("/parties", { query: { q: opts.q || undefined, role, limit: 50 }, signal: opts.signal })));
    const seen = new Map<string, PartyBrief>();
    for (const page of pages)
      for (const p of itemsOf(page)) {
        const party = p as unknown as Schema<"PartyRead">;
        if (!seen.has(party.id)) seen.set(party.id, { id: party.id, name: party.display_name ?? party.legal_name, country: party.country ?? null, language: party.language ?? null });
      }
    return [...seen.values()].sort((a, b) => a.name.localeCompare(b.name));
  },
  async contacts(partyIdValue: string, opts: { signal?: AbortSignal } = {}): Promise<ContactBrief[]> {
    const rows = await api.get("/parties/{party_id}/contacts", { path: { party_id: partyIdValue }, signal: opts.signal });
    return rows.filter((c) => !c.archived_at).map((c) => ({ id: c.id, party_id: c.party_id, name: c.name, email: c.email ?? null, is_primary: !!c.is_primary }));
  },
};

/** The adapter for the mode at call time. */
export function recordsApi(): typeof httpRecordsApi {
  return getApiMode() === "http" ? httpRecordsApi : mockRecordsApi;
}
