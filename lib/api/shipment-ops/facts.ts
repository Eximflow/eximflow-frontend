"use client";

/**
 * The shipment facts the shipment-ops screens need around their own sub-resources: the record's id (the route
 * carries the ref, `EXP-0418`), version, mode, FCL/LCL, ops state, ports with their time zones, parties, LC and
 * cargo lines. Screens use `useShipmentFacts(ref)` and pass `facts.id` to the domain hooks.
 *
 * mock: the stand-in context (SHIP-CORE-STANDIN, ./context.ts). http: `lookup_record` (ref → id), `get_shipment`,
 * then the ports, parties and LC it names. ship-core's `useShipment` reads the same record; both share the
 * `["shipments", …]` domain key, so live events and writes here refresh both.
 */
import { useQuery } from "@tanstack/react-query";
import { getApiMode } from "@/lib/api/core/config";
import { callOp } from "@/lib/api/core/ops";
import type { Schema } from "@/lib/api/core/typed";
import { findShipmentContext, shipmentVersion, type OpsLetterOfCredit, type OpsParty, type OpsPort, type OpsShipment } from "./context";
import { mockDelay } from "./adapter";
import { notFound } from "./errors";
import { PARTIES } from "./fixtures";
import "./ai-drafts";

export type ShipmentFacts = OpsShipment;

export const shipmentFactsKey = (idOrRef: string) => ["shipments", "ops-facts", idOrRef] as const;

const REF = /^[A-Z]{3}-\d{3,6}$/;

/** Single-zone countries' IANA zone (ports whose zone the API doesn't state). Wider countries fall back to null. */
const COUNTRY_ZONE: Record<string, string> = {
  IN: "Asia/Kolkata", DE: "Europe/Berlin", NL: "Europe/Amsterdam", BE: "Europe/Brussels", FR: "Europe/Paris", ES: "Europe/Madrid",
  IT: "Europe/Rome", GB: "Europe/London", AE: "Asia/Dubai", SA: "Asia/Riyadh", OM: "Asia/Muscat", QA: "Asia/Qatar", KR: "Asia/Seoul",
  JP: "Asia/Tokyo", CN: "Asia/Shanghai", SG: "Asia/Singapore", MY: "Asia/Kuala_Lumpur", VN: "Asia/Ho_Chi_Minh", TH: "Asia/Bangkok",
  LK: "Asia/Colombo", BD: "Asia/Dhaka", PK: "Asia/Karachi", KE: "Africa/Nairobi", TZ: "Africa/Dar_es_Salaam", ZA: "Africa/Johannesburg",
  EG: "Africa/Cairo", NG: "Africa/Lagos", MA: "Africa/Casablanca", TR: "Europe/Istanbul", PL: "Europe/Warsaw", GR: "Europe/Athens",
};

export function portZone(country: string | null | undefined): string {
  return (country && COUNTRY_ZONE[country]) || Intl.DateTimeFormat().resolvedOptions().timeZone;
}

/** mock: the stand-in context, with the version moved by sub-resource writes. */
function mockFacts(idOrRef: string): ShipmentFacts {
  const s = findShipmentContext(idOrRef);
  if (!s) throw notFound("Shipment");
  return { ...structuredClone(s), version: shipmentVersion(s.id) };
}

async function portFacts(code: string | null, signal?: AbortSignal): Promise<OpsPort> {
  if (!code) return { code: "", name: "", country: "", timezone: portZone(null) };
  try {
    const p = (await callOp("get_port", { path: { unlocode: code }, signal } as never)) as Schema<"PortRead">;
    return { code: p.unlocode, name: p.name, country: p.country_code, timezone: portZone(p.country_code) };
  } catch {
    return { code, name: code, country: code.slice(0, 2), timezone: portZone(code.slice(0, 2)) };
  }
}

async function partyFacts(id: string | null | undefined, withContacts: boolean, signal?: AbortSignal): Promise<OpsParty | null> {
  if (!id) return null;
  try {
    const p = (await callOp("get_party", { path: { party_id: id }, signal })) as Schema<"PartyRead">;
    let contacts: OpsParty["contacts"] = [];
    if (withContacts) {
      const list = (await callOp("list_contacts", { path: { party_id: id }, signal } as never)) as unknown;
      const items = (Array.isArray(list) ? list : ((list as { items?: unknown[] })?.items ?? [])) as Schema<"ContactRead">[];
      contacts = items.map((c) => ({ id: c.id, name: c.name, email: c.email, whatsapp: c.whatsapp }));
    }
    return { id: p.id, name: p.display_name || p.legal_name, country: p.country, address: "", tax_id: p.tax_ids?.[0]?.value ?? null, contacts };
  } catch {
    return { id, name: "", country: "", address: "", contacts: [] };
  }
}

async function lcFacts(id: string | null, signal?: AbortSignal): Promise<OpsLetterOfCredit | null> {
  if (!id) return null;
  try {
    const lc = (await callOp("get_letter_of_credit", { path: { lc_id: id }, signal } as never)) as Record<string, unknown>;
    const str = (k: string) => (typeof lc[k] === "string" ? (lc[k] as string) : "");
    return {
      id,
      number: str("lc_number") || str("number"),
      issuing_bank: str("issuing_bank_name"),
      consignee_wording: str("consignee_wording") || str("bl_consignee"),
      notify_wording: str("notify_wording") || null,
      bl_wording: str("bl_wording") || str("transport_document_wording"),
      originals_required: typeof lc.originals_required === "number" ? lc.originals_required : 3,
      latest_shipment_date: str("latest_shipment_date"),
      presentation_days: typeof lc.presentation_days === "number" ? lc.presentation_days : 21,
    };
  } catch {
    return null;
  }
}

async function httpFacts(idOrRef: string, signal?: AbortSignal): Promise<ShipmentFacts> {
  let id = idOrRef;
  if (REF.test(idOrRef)) {
    const hit = await callOp("lookup_record", { query: { ref: idOrRef }, signal });
    const match = hit.matches.find((m) => m.subject_type === "shipment");
    if (!match) throw notFound("Shipment");
    id = match.subject_id;
  }
  const d = (await callOp("get_shipment", { path: { shipment_id: id }, signal })) as Schema<"ShipmentDetail">;
  const [pol, pod, consignee, notify, forwarder, lc] = await Promise.all([
    portFacts(d.pol, signal),
    portFacts(d.pod, signal),
    partyFacts(d.consignee_id, false, signal),
    partyFacts(d.notify_party_id, false, signal),
    partyFacts(d.forwarder_id ?? d.current_booking?.forwarder_id, true, signal),
    lcFacts(d.lc_id, signal),
  ]);
  const shipper = (await partyFacts(d.shipper_id, false, signal)) ?? { id: "", name: "", country: d.origin_country ?? "", address: "", contacts: [] };
  const carrier = await partyFacts(d.current_booking?.carrier_id, false, signal);
  return {
    id: d.id,
    ref: d.ref,
    version: d.version,
    mode: d.mode,
    is_fcl: d.is_fcl,
    ops_state: d.tracks.ops.state as OpsShipment["ops_state"],
    status: d.status,
    incoterm: d.incoterm,
    incoterm_place: d.incoterm_place,
    freight_terms: d.freight_terms ?? null,
    pol,
    pod,
    place_of_receipt: d.place_of_receipt,
    place_of_delivery: d.place_of_delivery,
    customer_name: d.customer_name ?? "",
    shipper,
    consignee,
    notify,
    forwarder,
    carrier,
    lc,
    lines: d.lines,
    dg: {},
    gated_in_at: d.milestones.find((m) => m.code === "GATE_IN" && m.actual_at)?.actual_at ?? null,
  };
}

export function useShipmentFacts(idOrRef: string) {
  return useQuery({
    queryKey: shipmentFactsKey(idOrRef),
    queryFn: async ({ signal }) => {
      if (getApiMode() === "http") return httpFacts(idOrRef, signal);
      await mockDelay();
      return mockFacts(idOrRef);
    },
    enabled: !!idOrRef,
    retry: (n, err) => n < 2 && !(err as { status?: number })?.status,
  });
}

/* ---------------------------------------------------------------- party directory (mock pickers) */


const CARRIERS = ["hapag", "maersk", "msc", "one", "cma", "emirates"] as const;
const FORWARDERS = ["bluewave", "atlas", "coastline", "bayofbengal", "skyway"] as const;

/**
 * mock: the carriers and forwarders the stand-in master data knows (the mock checks parties against it). http
 * screens use the parties domain's PartyPicker instead.
 */
export function mockPartyDirectory(role: "carrier" | "forwarder"): OpsParty[] {
  return (role === "carrier" ? CARRIERS : FORWARDERS).map((k) => PARTIES[k]);
}

/** A party of the shipment (or the mock directory) by id, for names on chips. */
export function partyFromFacts(facts: Pick<ShipmentFacts, "shipper" | "consignee" | "notify" | "forwarder" | "carrier"> | null | undefined, id: string | null | undefined): OpsParty | null {
  if (!id) return null;
  const known = facts ? [facts.shipper, facts.consignee, facts.notify, facts.forwarder, facts.carrier].find((p) => p?.id === id) : null;
  return known ?? Object.values(PARTIES).find((p) => p.id === id) ?? null;
}
