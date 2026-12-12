/** Synthetic learned facts: party preferences, product facts, lane procedures and workspace habits, worldwide. */
import { DAY, HOUR, fromNow } from "@/lib/api/core/mock";
import { DEMO_IDENTITIES } from "@/lib/auth/demo";
import { fixtureId } from "@/lib/api/autonomy/mock/actor";
import { AI_PARTIES as P } from "@/lib/api/autonomy/mock/parties";
import type { Memory, MemoryKind, MemoryScope, MemorySource, MemoryStatus, ProvenanceEntry } from "../types";

export const PRODUCT_CUMIN = fixtureId(0xc2, 1);
export const PRODUCT_PEPPER = fixtureId(0xc2, 2);
export const PRODUCT_CASHEW = fixtureId(0xc2, 3);

interface Seed {
  scope: MemoryScope;
  scopeId?: string | null;
  scopeKey?: string | null;
  label: string | null;
  kind: MemoryKind;
  text: string;
  structured: Record<string, unknown>;
  status: MemoryStatus;
  source: MemorySource;
  confidence: string;
  provenance: ProvenanceEntry[];
  ageHours: number;
  needsReview?: boolean;
  conflictsWith?: number[];
  validToDays?: number;
  decidedBy?: string;
  note?: string;
}

const prov = (kind: string, ref: string, summary: string, hoursAgo: number): ProvenanceEntry => ({ kind, ref, summary, at: fromNow(-hoursAgo * HOUR) });

export const MEMORY_SEEDS: Seed[] = [
  {
    scope: "party", scopeId: P.alNoor.id, label: P.alNoor.name, kind: "preference",
    text: "Demo Noor Foodstuff Trading wants a Sortex cleaning report with every cumin shipment.",
    structured: { field: "required_document", value: "SORTEX_REPORT", product: "cumin" }, status: "proposed", source: "learning", confidence: "0.8800",
    provenance: [prov("approval_edit", "EXP-0418", "Added the Sortex report to three correction requests", 30), prov("message", "WA 14 Nov", "Buyer asked for it on WhatsApp", 400)],
    ageHours: 5, needsReview: true,
  },
  {
    scope: "party", scopeId: P.alNoor.id, label: P.alNoor.name, kind: "fact",
    text: "Demo Noor Foodstuff Trading pays by LC at sight through Emirates-based banks.",
    structured: { field: "payment_terms", value: "LC_AT_SIGHT" }, status: "confirmed", source: "learning", confidence: "0.9400",
    provenance: [prov("record", "SO-26-0112", "Five sales orders on LC at sight", 900)], ageHours: 900, decidedBy: DEMO_IDENTITIES.demo_owner.userId, note: "Checked with the team",
  },
  {
    scope: "party", scopeId: P.rhein.id, label: P.rhein.name, kind: "preference",
    text: "Demo Chemie Handel wants documents in German as well as English.",
    structured: { field: "document_language", value: ["de", "en"] }, status: "proposed", source: "learning", confidence: "0.7600",
    provenance: [prov("approval_edit", "EXP-0409", "You added a German copy to two invoices", 70)], ageHours: 20, needsReview: true,
  },
  {
    scope: "party", scopeId: P.rhein.id, label: P.rhein.name, kind: "preference",
    text: "Demo Chemie Handel wants English-only documents.",
    structured: { field: "document_language", value: ["en"] }, status: "confirmed", source: "manual", confidence: "1.0000",
    provenance: [prov("person", "party note", "Typed on the party page", 2000)], ageHours: 2000, decidedBy: DEMO_IDENTITIES.demo_sales.userId,
  },
  {
    scope: "party", scopeId: P.paulista.id, label: P.paulista.name, kind: "procedure",
    text: "Send Demo Paulista Importadora the draft BL for approval before the vessel sails; their broker files the import declaration from it.",
    structured: { field: "pre_departure_review", value: "draft_bl" }, status: "proposed", source: "purser", confidence: "0.8200",
    provenance: [prov("conversation", "Purser · 26 Nov", "You told Purser this while asking about EXP-0431", 140)], ageHours: 140, needsReview: true,
  },
  {
    scope: "party", scopeId: P.lakeshore.id, label: P.lakeshore.name, kind: "preference",
    text: "Demo Lakeshore Gourmet wants ETA updates only when the date moves by more than a day.",
    structured: { field: "buyer_update_threshold_hours", value: 24 }, status: "proposed", source: "learning", confidence: "0.7100",
    provenance: [prov("approval_reject", "EXP-0412", "You rejected four small ETA updates", 50)], ageHours: 46, needsReview: true,
  },
  {
    scope: "party", scopeId: P.nairobi.id, label: P.nairobi.name, kind: "fact",
    text: "Demo Nairobi Fresh Produce issues the phytosanitary certificate two days before loading, not on loading day.",
    structured: { field: "document_lead_days", document: "PHYTO", value: 2 }, status: "confirmed", source: "learning", confidence: "0.9000",
    provenance: [prov("record", "EXP-0419", "Seen on six shipments", 600)], ageHours: 600, decidedBy: DEMO_IDENTITIES.demo_ops.userId,
  },
  {
    scope: "party", scopeId: P.hcmSpice.id, label: P.hcmSpice.name, kind: "fact",
    text: "Ho Chi Minh Spice Co. closes for Tết; no cargo-ready dates from 26 Jan to 3 Feb.",
    structured: { field: "closure", from: "01-26", to: "02-03" }, status: "proposed", source: "learning", confidence: "0.6400",
    provenance: [prov("message", "Email 2 Dec", "Supplier's out-of-office reply", 3)], ageHours: 3, needsReview: true, validToDays: 70,
  },
  {
    scope: "party", scopeId: P.blueWave.id, label: P.blueWave.name, kind: "procedure",
    text: "Demo BlueWave Logistics needs VGM by email to the documentation inbox, not to the sales contact.",
    structured: { field: "route_documents_to", value: "documentation_inbox", document: "VGM" }, status: "confirmed", source: "learning", confidence: "0.9600",
    provenance: [prov("approval_edit", "EXP-0402", "You changed the recipient on three VGM reminders", 500)], ageHours: 500, decidedBy: DEMO_IDENTITIES.demo_ops.userId,
  },
  {
    scope: "party", scopeId: P.gulfLine.id, label: P.gulfLine.name, kind: "fact",
    text: "Gulf Line Agencies' SI cut-off is 48 hours before vessel cut-off at Jebel Ali.",
    structured: { field: "si_cutoff_hours", value: 48, port: "AEJEA" }, status: "rejected", source: "learning", confidence: "0.5800",
    provenance: [prov("message", "Email 18 Nov", "Read from one booking confirmation", 330)], ageHours: 330, decidedBy: DEMO_IDENTITIES.demo_ops2.userId, note: "Only for reefers; dry cargo is 24 hours",
  },
  {
    scope: "party", scopeId: P.osakaTrading.id, label: P.osakaTrading.name, kind: "preference",
    text: "Osaka Kitchen Trading wants weights in kilograms with three decimals on the packing list.",
    structured: { field: "packing_list_weight_precision", value: 3 }, status: "proposed", source: "learning", confidence: "0.8000",
    provenance: [prov("approval_edit", "EXP-0428", "You edited two packing lists the same way", 90)], ageHours: 88, needsReview: true,
  },
  {
    scope: "product", scopeId: PRODUCT_CUMIN, label: "Cumin seeds, Europe grade 99%", kind: "fact",
    text: "Cumin seeds 99% ship under HS 0909.31 (not crushed or ground).",
    structured: { field: "hs_code", value: "0909.31" }, status: "confirmed", source: "learning", confidence: "0.9800",
    provenance: [prov("record", "Product master", "Matches 22 finalized invoices", 1500)], ageHours: 1500, decidedBy: DEMO_IDENTITIES.demo_owner.userId,
  },
  {
    scope: "product", scopeId: PRODUCT_PEPPER, label: "Black pepper 550 g/l", kind: "fact",
    text: "Black pepper 550 g/l is packed 25 kg per bag, 1,040 bags in a 40' container.",
    structured: { field: "packing", per_package_kg: "25", packages_per_40ft: 1040 }, status: "proposed", source: "learning", confidence: "0.8600",
    provenance: [prov("document", "PL EXP-0415", "Read from four packing lists", 120)], ageHours: 110, needsReview: true,
  },
  {
    scope: "product", scopeId: PRODUCT_CASHEW, label: "Cashew kernels W320", kind: "fact",
    text: "Cashew kernels W320 to the EU need an aflatoxin test certificate.",
    structured: { field: "required_document", value: "AFLATOXIN_CERT", destination: "EU" }, status: "expired", source: "learning", confidence: "0.9100",
    provenance: [prov("rule_pack", "EU pack", "From the EU rule pack before its update", 3000)], ageHours: 3000, validToDays: -10,
  },
  {
    scope: "lane", scopeKey: "INNSA-DEHAM", label: "INNSA-DEHAM", kind: "fact",
    text: "Nhava Sheva to Hamburg usually takes 24–27 days with one transshipment in Colombo.",
    structured: { field: "transit_days", min: 24, max: 27, via: "LKCMB" }, status: "confirmed", source: "learning", confidence: "0.8700",
    provenance: [prov("tracking", "12 voyages", "From tracked shipments this year", 1100)], ageHours: 1100, decidedBy: DEMO_IDENTITIES.demo_ops.userId,
  },
  {
    scope: "lane", scopeKey: "INMUN-BRSSZ", label: "INMUN-BRSSZ", kind: "procedure",
    text: "Shipments Mundra to Santos need the importer's RADAR licence number on the commercial invoice.",
    structured: { field: "invoice_note", value: "radar_licence" }, status: "proposed", source: "learning", confidence: "0.6900",
    provenance: [prov("discrepancy", "EXP-0431", "Santos Customs Brokers asked for a corrected invoice", 60)], ageHours: 58, needsReview: true,
  },
  {
    scope: "tenant", label: null, kind: "procedure",
    text: "Send correction requests to forwarders before 16:00 local time so they are handled the same day.",
    structured: { field: "send_before_local", value: "16:00" }, status: "proposed", source: "learning", confidence: "0.7400",
    provenance: [prov("approval_edit", "Approvals", "You scheduled seven correction requests for the morning", 200)], ageHours: 190, needsReview: true,
  },
  {
    scope: "user", scopeId: DEMO_IDENTITIES.demo_owner.userId, label: DEMO_IDENTITIES.demo_owner.name, kind: "preference",
    text: "Asha prefers the daily brief at 08:30 with money first.",
    structured: { field: "brief", time: "08:30", order: ["money", "shipments"] }, status: "confirmed", source: "purser", confidence: "1.0000",
    provenance: [prov("conversation", "Purser · 20 Nov", "Asked Purser to change the brief", 300)], ageHours: 300, decidedBy: DEMO_IDENTITIES.demo_owner.userId,
  },
];

export function memoryFixtures(): Memory[] {
  const ids = MEMORY_SEEDS.map((_, i) => fixtureId(0xa7, i + 1));
  // The two Rhein language facts conflict with each other.
  const conflicts: Record<number, number[]> = { 2: [3], 3: [2] };
  return MEMORY_SEEDS.map((s, i) => {
    const created = fromNow(-s.ageHours * HOUR);
    const decided = s.status === "confirmed" || s.status === "rejected";
    return {
      id: ids[i],
      scope: s.scope,
      scope_id: s.scopeId ?? null,
      scope_key: s.scopeKey ?? null,
      scope_label: s.label,
      kind: s.kind,
      text: s.text,
      structured: s.structured,
      status: s.status,
      source: s.source,
      provenance: s.provenance as unknown as Record<string, unknown>[],
      confidence: s.confidence,
      valid_from: created,
      valid_to: s.validToDays !== undefined ? fromNow(s.validToDays * DAY) : null,
      approval_id: null,
      confirmed_at: s.status === "confirmed" ? fromNow(-(s.ageHours - 2) * HOUR) : null,
      decided_at: decided ? fromNow(-(s.ageHours - 2) * HOUR) : null,
      decision_note: s.note ?? null,
      needs_review: !!s.needsReview,
      conflicts_with_ids: (conflicts[i] ?? []).map((j) => ids[j]),
      merged_into_id: null,
      version: decided ? 2 : 1,
      created_at: created,
      updated_at: created,
    };
  });
}

/** Ids of particular fixtures, for other mocks and tests. */
export const MEMORY_IDS = {
  alNoorSortex: fixtureId(0xa7, 1),
  rheinGerman: fixtureId(0xa7, 3),
  rheinEnglish: fixtureId(0xa7, 4),
  paulistaDraftBl: fixtureId(0xa7, 5),
  gulfLineRejected: fixtureId(0xa7, 10),
  cashewExpired: fixtureId(0xa7, 14),
} as const;
