/**
 * Mutable shipment records the share-link and portal mocks share: each shipment's documents and milestones. A
 * forwarder's milestone update in the portal shows up on a buyer's share link, as it would with the real API.
 */
import { DAY, fromNow } from "@/lib/api/core/mock";
import type { Schema } from "@/lib/api/core/typed";
import { SHIPMENTS, type WorldShipment } from "./world";

export type MilestoneCode = Schema<"MilestoneCode">;
export type DocumentStatus = Schema<"DocumentStatus">;
export type DocumentCategory = Schema<"DocumentCategory">;

export interface WorldDocument {
  id: string;
  shipment_id: string;
  type_code: string;
  type_label: string;
  number: string | null;
  category: DocumentCategory;
  status: DocumentStatus;
  /** Shows prices or values (invoice, proforma, priced packing list): hidden from outsiders unless allowed. */
  commercial: boolean;
  issued_on: string | null;
  pages: number;
  size_bytes: number;
  file_name: string;
}

export interface WorldMilestone {
  code: MilestoneCode;
  planned_at: string | null;
  actual_at: string | null;
  location: string | null;
  recorded_by: string | null;
  note: string | null;
}

/** Canonical order of milestones for an export. */
export const MILESTONE_ORDER: readonly MilestoneCode[] = [
  "CARGO_READY", "EMPTY_PICKUP", "STUFFED", "SI_SUBMITTED", "VGM_SUBMITTED", "DG_SUBMITTED", "DOCS_SUBMITTED", "GATE_IN", "CUSTOMS_CLEARED",
  "LOADED", "SAILED", "TRANSHIPMENT", "ARRIVED", "DISCHARGED", "IMPORT_CLEARED", "DELIVERED", "DOCS_TO_BANK", "PAYMENT_RECEIVED",
];

/** Milestones an outside party sees (money and internal filing steps stay inside). */
export const PUBLIC_MILESTONES: readonly MilestoneCode[] = ["CARGO_READY", "STUFFED", "GATE_IN", "CUSTOMS_CLEARED", "LOADED", "SAILED", "TRANSHIPMENT", "ARRIVED", "DISCHARGED", "IMPORT_CLEARED", "DELIVERED"];

/** Shareable document states: final versions only, never drafts. */
export const FINAL_STATUSES: ReadonlySet<DocumentStatus> = new Set(["approved", "issued", "submitted", "accepted"]);

const did = (s: number, n: number) => `0190f0d4-7${String(s).padStart(3, "0")}-7000-9000-${String(n).padStart(12, "0")}`;

const DOC_TYPES: { code: string; label: string; category: DocumentCategory; commercial: boolean; minPhase: number }[] = [
  { code: "proforma_invoice", label: "Proforma invoice", category: "commercial", commercial: true, minPhase: 0 },
  { code: "commercial_invoice", label: "Commercial invoice", category: "commercial", commercial: true, minPhase: 1 },
  { code: "packing_list", label: "Packing list", category: "commercial", commercial: false, minPhase: 1 },
  { code: "certificate_of_analysis", label: "Certificate of analysis", category: "inspection", commercial: false, minPhase: 1 },
  { code: "export_declaration", label: "Export declaration", category: "customs", commercial: false, minPhase: 2 },
  { code: "bill_of_lading", label: "Bill of lading", category: "transport", commercial: false, minPhase: 2 },
  { code: "certificate_of_origin", label: "Certificate of origin", category: "origin", commercial: false, minPhase: 2 },
  { code: "insurance_certificate", label: "Insurance certificate", category: "insurance", commercial: true, minPhase: 2 },
];

const PHASE_RANK: Record<WorldShipment["phase"], number> = { planning: 0, pre_shipment: 1, in_transit: 2, post_shipment: 3, closed: 4 };

function docsFor(s: WorldShipment, idx: number): WorldDocument[] {
  const rank = PHASE_RANK[s.phase];
  return DOC_TYPES.map((t, n) => {
    const ready = rank >= t.minPhase;
    const status: DocumentStatus = !ready ? (t.minPhase - rank === 1 ? "draft" : "not_started") : t.code === "proforma_invoice" ? "accepted" : "issued";
    const number = ready ? `${t.code === "bill_of_lading" ? (s.mode === "air" ? "AWB" : "OCL") : t.code.slice(0, 3).toUpperCase()}-${s.ref.slice(-4)}-${n + 1}` : null;
    return {
      id: did(idx + 1, n + 1),
      shipment_id: s.id,
      type_code: t.code === "bill_of_lading" && s.mode === "air" ? "air_waybill" : t.code,
      type_label: t.code === "bill_of_lading" && s.mode === "air" ? "Air waybill" : t.label,
      number,
      category: t.category,
      status,
      commercial: t.commercial,
      issued_on: ready ? s.etd : null,
      pages: t.code === "commercial_invoice" ? 2 : 1,
      size_bytes: 120_000 + n * 37_000,
      file_name: `${s.ref} ${t.label}.pdf`,
    };
  }).filter((d) => d.status !== "not_started");
}

function milestonesFor(s: WorldShipment): WorldMilestone[] {
  const etd = new Date(`${s.etd}T08:00:00Z`).getTime();
  const eta = new Date(`${s.eta}T08:00:00Z`).getTime();
  const plan: Partial<Record<MilestoneCode, number>> =
    s.mode === "air"
      ? { CARGO_READY: etd - 2 * DAY, GATE_IN: etd - DAY, CUSTOMS_CLEARED: etd - 0.5 * DAY, LOADED: etd - 0.1 * DAY, SAILED: etd, ARRIVED: eta, IMPORT_CLEARED: eta + 0.5 * DAY, DELIVERED: eta + DAY }
      : { CARGO_READY: etd - 8 * DAY, EMPTY_PICKUP: etd - 7 * DAY, STUFFED: etd - 6 * DAY, SI_SUBMITTED: etd - 5 * DAY, VGM_SUBMITTED: etd - 4 * DAY, GATE_IN: etd - 3 * DAY, CUSTOMS_CLEARED: etd - 2 * DAY, LOADED: etd - 0.5 * DAY, SAILED: etd, ARRIVED: eta, DISCHARGED: eta + 0.5 * DAY, IMPORT_CLEARED: eta + 2 * DAY, DELIVERED: eta + 4 * DAY };
  const now = Date.now();
  return MILESTONE_ORDER.filter((c) => plan[c] !== undefined).map((code) => {
    const at = plan[code]!;
    const happened = at < now && !(code === "SAILED" && !s.atd) && !(["ARRIVED", "DISCHARGED", "IMPORT_CLEARED", "DELIVERED"].includes(code) && !s.ata);
    const place = ["ARRIVED", "DISCHARGED", "IMPORT_CLEARED", "DELIVERED"].includes(code) ? s.destination.name : s.origin.name;
    // Recorded two hours after the plan, but never later than a few minutes ago: an actual time is never in the future.
    const actual = Math.max(at, Math.min(at + 2 * 3_600_000, now - 5 * 60_000));
    return { code, planned_at: new Date(at).toISOString(), actual_at: happened ? new Date(actual).toISOString() : null, location: place, recorded_by: happened ? "Demo Exports" : null, note: null };
  });
}

function build() {
  return {
    documents: SHIPMENTS.flatMap(docsFor),
    milestones: new Map(SHIPMENTS.map((s) => [s.id, milestonesFor(s)])),
  };
}

let records = build();

export function resetRecords(): void {
  records = build();
}

export function shipmentDocuments(shipmentId: string): WorldDocument[] {
  return records.documents.filter((d) => d.shipment_id === shipmentId);
}

export function documentById(id: string): WorldDocument | undefined {
  return records.documents.find((d) => d.id === id);
}

export function addShipmentDocument(doc: WorldDocument): void {
  records.documents = [...records.documents, doc];
}

export function shipmentMilestones(shipmentId: string): WorldMilestone[] {
  return records.milestones.get(shipmentId) ?? [];
}

export function setShipmentMilestones(shipmentId: string, list: WorldMilestone[]): void {
  records.milestones.set(shipmentId, list);
}

export { fromNow };
