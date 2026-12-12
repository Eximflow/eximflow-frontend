/**
 * The shipment facts the shipment-ops mocks need (lines, parties, ports, version, ops state) and the
 * shipment's optimistic-concurrency version.
 *
 * Sub-resource writes (bookings, containers, packing list, VGM, transport documents) check the SHIPMENT's
 * version: the API sends the shipment's ETag on every response, and `If-Match` (optional on these routes) is the
 * shipment's `W/"<version>"`. Every applied write bumps it, exactly like the backend's coordinator.
 *
 * SHIP-CORE-STANDIN: the shipment record itself belongs to ship-core (`lib/api/shipments`). Until its typed mock
 * lands, these fixtures stand in. ship-core plugs its own store in with `setShipmentContextSource()` and reads the
 * version with `shipmentVersion()` / `onShipmentVersion()`, so both domains agree on one version.
 */
import type { Schema } from "@/lib/api/core/typed";
import { mockError } from "@/lib/api/core/mock";
import { versionOf } from "@/lib/api/core/etag";
import { MERIDIAN, PARTIES, SHIPMENT_FIXTURES } from "./fixtures";

export type ShipmentLine = Schema<"ShipmentLineRead">;
export type DGInfo = Schema<"DGInfoRead">;
export type TransportMode = Schema<"app__core__shipment_constants__TransportMode">;
export type OpsState = Schema<"OpsState">;
export type FreightTerms = Schema<"FreightTerms">;
export type Incoterm = Schema<"app__core__shipment_constants__IncotermCode">;

export interface OpsContact {
  id: string;
  name: string;
  email: string | null;
  whatsapp: string | null;
}

export interface OpsParty {
  id: string;
  name: string;
  /** ISO 3166-1 alpha-2. */
  country: string;
  /** Postal address, one line per row. */
  address: string;
  tax_id?: string | null;
  contacts: OpsContact[];
}

export interface OpsPort {
  /** UN/LOCODE (or IATA code for air). */
  code: string;
  name: string;
  country: string;
  /** IANA zone: cut-offs are shown in the port's time as well as the viewer's. */
  timezone: string;
}

/** What a letter of credit says about the transport document (SI and BL wording). */
export interface OpsLetterOfCredit {
  id: string;
  number: string;
  issuing_bank: string;
  consignee_wording: string;
  notify_wording: string | null;
  bl_wording: string;
  originals_required: number;
  latest_shipment_date: string;
  presentation_days: number;
}

export interface OpsShipment {
  id: string;
  ref: string;
  version: number;
  mode: TransportMode;
  is_fcl: boolean;
  ops_state: OpsState;
  incoterm: Incoterm;
  incoterm_place: string | null;
  freight_terms: FreightTerms | null;
  pol: OpsPort;
  pod: OpsPort;
  place_of_receipt: string | null;
  place_of_delivery: string | null;
  customer_name: string;
  shipper: OpsParty;
  consignee: OpsParty | null;
  notify: OpsParty | null;
  forwarder: OpsParty | null;
  carrier: OpsParty | null;
  lc: OpsLetterOfCredit | null;
  lines: ShipmentLine[];
  /** Product dangerous-goods data by product id (products' PRD-03d). */
  dg: Record<string, DGInfo>;
  /** Gate-in at the CY happened (the CY cut-off is done). */
  gated_in_at: string | null;
  /** The shipment as a whole (`ShipmentDetail.status`). Closed or cancelled shipments are read-only here. */
  status?: "open" | "on_hold" | "closed" | "cancelled";
}

export interface ShipmentContextSource {
  get(shipmentId: string): OpsShipment | null;
  list(): OpsShipment[];
}

let fixtures: OpsShipment[] = SHIPMENT_FIXTURES();
/** Shipments the stand-in fixtures don't know, e.g. one created from a sales order in this session. */
let fallback: ShipmentContextSource | null = null;
const fixtureSource: ShipmentContextSource = {
  get: (id) => fixtures.find((s) => s.id === id || s.ref === id) ?? fallback?.get(id) ?? null,
  list: () => (fallback ? [...fixtures, ...fallback.list().filter((s) => !fixtures.some((f) => f.ref === s.ref))] : fixtures),
};
let source: ShipmentContextSource = fixtureSource;

/** ship-core: serve shipments from your store instead of these stand-in fixtures. `null` restores them. */
export function setShipmentContextSource(next: ShipmentContextSource | null): void {
  source = next ?? fixtureSource;
}

/** ship-core: answer for shipments the stand-in fixtures don't have (the fixtures still win on id or reference). */
export function setShipmentContextFallback(next: ShipmentContextSource | null): void {
  fallback = next;
}

export function shipmentContext(shipmentId: string): OpsShipment {
  const s = source.get(shipmentId);
  if (!s) throw mockError(404, "Shipment was not found", undefined, "Not found");
  return s;
}

export function findShipmentContext(shipmentId: string): OpsShipment | null {
  return source.get(shipmentId);
}

export function listShipmentContexts(): OpsShipment[] {
  return source.list();
}

/* ---------------------------------------------------------------- versions */

const versions = new Map<string, number>();
const versionListeners = new Set<(shipmentId: string, version: number) => void>();

export function shipmentVersion(shipmentId: string): number {
  return versions.get(shipmentId) ?? shipmentContext(shipmentId).version;
}

/** ship-core: hear about version bumps from sub-resource writes so the shipment record's ETag stays right. */
export function onShipmentVersion(fn: (shipmentId: string, version: number) => void): () => void {
  versionListeners.add(fn);
  return () => versionListeners.delete(fn);
}

/** ship-core: a write to the shipment record itself moved its version. */
export function setShipmentVersion(shipmentId: string, version: number): void {
  versions.set(shipmentId, version);
}

/** A stale `If-Match` (the shipment's ETag or version) → the 412 the API returns. No header → no check. */
export function checkShipmentVersion(shipmentId: string, ifMatch: string | number | null | undefined): void {
  if (ifMatch === undefined || ifMatch === null || ifMatch === "") return;
  const expected = typeof ifMatch === "number" ? ifMatch : versionOf(ifMatch);
  const current = shipmentVersion(shipmentId);
  if (expected !== current) {
    throw mockError(
      412,
      "Someone changed this shipment after you loaded it. Reload and try again.",
      { current_version: current },
      "The record changed since you loaded it",
    );
  }
}

/** Apply a write: the shipment's version moves on. Returns the new version. */
export function bumpShipmentVersion(shipmentId: string): number {
  const next = shipmentVersion(shipmentId) + 1;
  versions.set(shipmentId, next);
  versionListeners.forEach((fn) => fn(shipmentId, next));
  return next;
}

/** Tests: fresh fixtures and versions. */
export function resetShipmentContext(): void {
  fixtures = SHIPMENT_FIXTURES();
  versions.clear();
}

export function partyById(s: OpsShipment, id: string | null | undefined): OpsParty | null {
  if (!id) return null;
  return [s.shipper, s.consignee, s.notify, s.forwarder, s.carrier].find((p) => p?.id === id) ?? null;
}

/** A party in master data (backend `_check_parties`): the shipments' parties, banks, carriers and forwarders. */
export function isKnownParty(id: string): boolean {
  if (id === MERIDIAN.id || Object.values(PARTIES).some((p) => p.id === id)) return true;
  return listShipmentContexts().some((s) => [s.shipper, s.consignee, s.notify, s.forwarder, s.carrier].some((p) => p?.id === id));
}
