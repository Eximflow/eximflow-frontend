"use client";

/**
 * Records other modules own that the customs, LC and bank screens pick from: shipments, parties by role, a
 * shipment's documents, sales orders and our bank accounts. In mock mode they come from the shared directory
 * (same ids the customs/LC/bank mocks validate against); in http mode from the owning module's endpoints.
 * Screens only read these; they never write them.
 */
import { useQueries, useQuery } from "@tanstack/react-query";
import { getApiMode } from "@/lib/api/core/config";
import { portTimeZone } from "@/lib/api/shipments/logic/zones";
import { getLocaleContext } from "@/lib/locale-context";
import { callOp } from "@/lib/api/core/ops";
import { mockResponse } from "@/lib/api/core/mock";
import { COMPANY_ACCOUNTS, PARTIES, SALES_ORDERS, SHIPMENTS, documentsFor, shipmentFacts, type DirectoryRole } from "./directory";
import type { TradeDirection } from "./types";

export interface ShipmentOption {
  id: string;
  ref: string;
  direction: TradeDirection;
  originCountry: string | null;
  destinationCountry: string | null;
  counterparty: string | null;
  currency: string | null;
  value: string | null;
  shippedOn: string | null;
  closed: boolean;
  salesOrderId: string | null;
  portOfLoading: string | null;
  cargo: string | null;
}

export interface PartyOption {
  id: string;
  name: string;
  country: string;
}

export interface DocumentOption {
  generated?: boolean;
  id: string;
  shipmentId: string | null;
  documentTypeCode: string;
  fileName: string;
}

export interface AccountOption {
  id: string;
  label: string;
  currency: string;
}

export interface OrderOption {
  id: string;
  ref: string;
  customer: string | null;
}

const isMock = () => getApiMode() !== "http";
const match = (q: string, ...hay: (string | null | undefined)[]) => !q || hay.some((h) => (h ?? "").toLowerCase().includes(q.toLowerCase()));

function fromDirectory(id: string): ShipmentOption | null {
  const s = shipmentFacts(id);
  if (!s) return null;
  return {
    id: s.id,
    ref: s.ref,
    direction: s.trade_direction,
    originCountry: s.origin_country,
    destinationCountry: s.destination_country,
    counterparty: s.counterparty,
    currency: s.currency,
    value: s.value,
    shippedOn: s.shipped_on,
    closed: s.status === "closed" || s.status === "cancelled",
    salesOrderId: s.sales_order_id,
    portOfLoading: s.port_of_loading,
    cargo: s.cargo,
  };
}

export async function searchShipments(q: string, direction?: TradeDirection | null): Promise<ShipmentOption[]> {
  if (isMock()) {
    await mockResponse(null);
    return SHIPMENTS.filter((s) => (!direction || s.trade_direction === direction) && match(q, s.ref, s.counterparty, s.cargo))
      .map((s) => fromDirectory(s.id)!)
      .slice(0, 30);
  }
  const page = await callOp("list_shipments", { query: { q: q || undefined, trade_direction: direction ?? undefined, limit: 30 } });
  return page.items.map((s) => ({
    id: s.id,
    ref: s.ref,
    direction: s.trade_direction,
    originCountry: null,
    destinationCountry: s.destination_country,
    counterparty: s.customer_name,
    currency: s.value_currency,
    value: s.value_amount,
    shippedOn: null,
    closed: s.status === "closed" || s.status === "cancelled",
    salesOrderId: null,
    portOfLoading: s.pol,
    cargo: null,
  }));
}

// Shipment ETDs are instants. LC inputs and drawing checks need a calendar date at the loading port.
function shipmentDay(etd: string | null, pol: string | null) {
  if (!etd || !Number.isFinite(Date.parse(etd))) return null;
  if (/^\d{4}-\d{2}-\d{2}$/.test(etd)) return etd;
  const timeZone = portTimeZone(pol) ?? getLocaleContext().timeZone;
  return new Intl.DateTimeFormat("en-CA", { year: "numeric", month: "2-digit", day: "2-digit", timeZone }).format(new Date(etd));
}

export async function getShipment(id: string): Promise<ShipmentOption | null> {
  if (isMock()) {
    await mockResponse(null);
    return fromDirectory(id);
  }
  const s = await callOp("get_shipment", { path: { shipment_id: id } });
  return {
    id: s.id,
    ref: s.ref,
    direction: s.trade_direction,
    originCountry: s.origin_country,
    destinationCountry: s.destination_country,
    counterparty: null,
    currency: s.value_currency,
    value: s.value_amount,
    shippedOn: shipmentDay(s.etd, s.pol),
    closed: s.status === "closed" || s.status === "cancelled",
    salesOrderId: s.sales_order_id,
    portOfLoading: s.pol,
    cargo: null,
  };
}

export async function searchParties(role: DirectoryRole, q: string): Promise<PartyOption[]> {
  if (isMock()) {
    await mockResponse(null);
    return PARTIES.filter((p) => !p.archived && p.roles.includes(role) && match(q, p.name)).map((p) => ({ id: p.id, name: p.name, country: p.country }));
  }
  const page = await callOp("list_parties", { query: { role, q: q || undefined, limit: 30 } });
  return ("items" in page ? page.items : []).map((p) => ({ id: p.id, name: p.display_name || p.legal_name, country: p.country }));
}

export async function shipmentDocuments(shipmentIds: readonly string[]): Promise<DocumentOption[]> {
  if (isMock()) {
    await mockResponse(null);
    return shipmentIds.flatMap((id) => documentsFor(id)).map((d) => ({ id: d.id, shipmentId: d.shipment_id, documentTypeCode: d.document_type_code, fileName: d.file_name }));
  }
  const pages = await Promise.all(shipmentIds.map((shipment_id) => callOp("list_documents", { query: { shipment_id, limit: 100 } })));
  return pages.flatMap((p) => p.items.map((d) => ({ id: d.id, shipmentId: d.shipment_id, documentTypeCode: d.document_type_code, fileName: d.original_filename, generated: d.source === "generated" && d.is_current && !d.archived_at })));
}

export async function bankAccounts(): Promise<AccountOption[]> {
  if (isMock()) {
    await mockResponse(null);
    return COMPANY_ACCOUNTS.filter((a) => !a.archived).map((a) => ({ id: a.id, label: a.label, currency: a.currency }));
  }
  const page = await callOp("list_bank_accounts", { query: {} });
  return page.items.filter((a) => !a.archived_at).map((a) => ({ id: a.id, label: a.label, currency: a.currency }));
}

export async function searchSalesOrders(q: string): Promise<OrderOption[]> {
  if (isMock()) {
    await mockResponse(null);
    return SALES_ORDERS.filter((o) => match(q, o.ref, o.customer)).map((o) => ({ id: o.id, ref: o.ref, customer: o.customer }));
  }
  const page = await callOp("list_sales_orders", { query: { q: q || undefined, limit: 30 } });
  return ("items" in page ? page.items : []).map((o) => ({ id: o.id, ref: o.ref, customer: o.customer_name ?? null }));
}

const LOOKUP = ["customs-lookup"] as const;

export function useShipmentSearch(q: string, direction?: TradeDirection | null, enabled = true) {
  return useQuery({ queryKey: [...LOOKUP, "shipments", q, direction ?? null], queryFn: () => searchShipments(q, direction), staleTime: 60_000, enabled });
}

function shipmentInfoOptions(id: string | null | undefined) {
  return { queryKey: [...LOOKUP, "shipment", id], queryFn: () => getShipment(id as string), enabled: !!id, staleTime: 60_000 };
}

export function useShipmentInfo(id: string | null | undefined) {
  return useQuery(shipmentInfoOptions(id));
}

export function useLinkedShipments(ids: readonly string[]) {
  return useQueries({ queries: [...new Set(ids)].map(shipmentInfoOptions) });
}

export function usePartySearch(role: DirectoryRole, q: string, enabled = true) {
  return useQuery({ queryKey: [...LOOKUP, "parties", role, q], queryFn: () => searchParties(role, q), staleTime: 60_000, enabled });
}

export function useShipmentDocuments(shipmentIds: readonly string[]) {
  return useQuery({ queryKey: [...LOOKUP, "documents", [...shipmentIds].sort()], queryFn: () => shipmentDocuments(shipmentIds), enabled: shipmentIds.length > 0, staleTime: 30_000 });
}

export function useBankAccounts() {
  return useQuery({ queryKey: [...LOOKUP, "accounts"], queryFn: bankAccounts, staleTime: 5 * 60_000 });
}

export function useSalesOrderSearch(q: string, enabled = true) {
  return useQuery({ queryKey: [...LOOKUP, "orders", q], queryFn: () => searchSalesOrders(q), staleTime: 60_000, enabled });
}
