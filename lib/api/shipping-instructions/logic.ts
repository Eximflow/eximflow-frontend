/**
 * Shipping instructions (SHP-13): what master data pre-fills (shipper, consignee and notify, booking, cargo,
 * marks, containers, BL type and originals, LC wording), which fields a person changed, and what must be right
 * before the SI goes to the forwarder. Pure, no I/O.
 */
import { add, fixed, ZERO, type Dec } from "@/lib/api/shipment-ops/decimal";
import { convert } from "@/lib/api/shipment-ops/units";
import type { OpsParty, OpsShipment } from "@/lib/api/shipment-ops/context";
import type { Booking } from "@/lib/api/bookings/types";
import type { Container } from "@/lib/api/containers/types";
import { defaultTypeForMode, freightTermsForIncoterm } from "@/lib/api/transport-documents/logic";
import { SI_EDITABLE_FIELDS, type ShippingInstructions, type ShippingInstructionsWrite, type SiCargoRow, type SiContainerRow, type SiEditableField } from "./types";

export function partyBlock(p: OpsParty | null | undefined): string | null {
  if (!p) return null;
  return `${p.name}\n${p.address}`;
}

function port(p: { name: string; code: string }): string {
  return `${p.name} (${p.code})`;
}

export interface SiSources {
  shipment: OpsShipment;
  booking: Booking | null;
  containers: readonly Container[];
}

export type SiPrefill = Omit<ShippingInstructions, "version" | "status" | "edited_fields" | "document_id" | "drafted_version" | "generated_document_id" | "doc_number" | "sent_message_id" | "sent_at" | "updated_at">;

/** The SI as master data fills it in. Under an LC the consignee, notify and BL wording follow the credit. */
export function buildSiPrefill({ shipment: s, booking, containers }: SiSources): SiPrefill {
  const type = defaultTypeForMode(s.mode);
  const freight = s.freight_terms ?? freightTermsForIncoterm(s.incoterm);
  const isBl = type === "BL";
  const cargo: SiCargoRow[] = [...s.lines]
    .sort((a, b) => a.line_no - b.line_no)
    .map((l) => ({
      line_id: l.id,
      line_no: l.line_no,
      description: l.description,
      hs_code: l.hs_code,
      marks: l.marks_and_numbers,
      packages_count: l.packages_count,
      package_type: l.package_type,
      net_weight: l.net_weight,
      gross_weight: l.gross_weight,
      weight_unit: l.weight_unit,
      volume: l.volume,
      volume_unit: l.volume_unit,
    }));
  const rows: SiContainerRow[] = containers.map((c) => {
    const contents = c.contents ?? [];
    let gross: Dec | null = contents.length ? ZERO : null;
    for (const x of contents) {
      if (gross === null) break;
      gross = x.gross_weight && x.weight_unit ? add(gross, convert(x.gross_weight, x.weight_unit, c.weight_unit ?? "KGM")) : null;
    }
    return {
      container_id: c.id,
      container_number: c.container_number,
      size_type: c.size_type,
      seal_numbers: c.seal_numbers,
      packages: contents.reduce((n, x) => n + x.packages_count, 0),
      gross_weight: gross ? fixed(gross, 4) : null,
      vgm_weight: c.vgm_weight,
      weight_unit: c.weight_unit ?? (gross ? "KGM" : null),
    };
  });
  const marks = s.lines.map((l) => l.marks_and_numbers).filter(Boolean).join("\n\n") || null;
  return {
    shipment_id: s.id,
    shipper: partyBlock(s.shipper) ?? "",
    consignee: s.lc ? s.lc.consignee_wording : (partyBlock(s.consignee) ?? "To order"),
    notify: s.lc?.notify_wording ?? partyBlock(s.notify),
    also_notify: null,
    transport_document_type: type,
    bl_form: isBl ? (s.lc ? "order" : "straight") : null,
    originals_count: isBl ? (s.lc?.originals_required ?? 3) : null,
    copies_count: isBl ? 3 : null,
    freight_terms: freight,
    freight_payable_at: freight === "prepaid" ? s.pol.name : freight === "collect" ? s.pod.name : null,
    booking_number: booking?.booking_number ?? null,
    vessel_name: booking?.vessel_name ?? null,
    voyage_no: booking?.voyage_no ?? null,
    port_of_loading: port(s.pol),
    port_of_discharge: port(s.pod),
    place_of_receipt: s.place_of_receipt,
    place_of_delivery: s.place_of_delivery,
    cargo,
    containers: rows,
    shipping_marks: marks,
    lc_number: s.lc?.number ?? null,
    lc_clauses: s.lc?.bl_wording ?? null,
    special_instructions: null,
    master_values: {},
  };
}

/** The fields whose value differs from the pre-fill. */
export function editedFields(si: Pick<ShippingInstructions, SiEditableField>, prefill: Pick<SiPrefill, SiEditableField>): SiEditableField[] {
  return SI_EDITABLE_FIELDS.filter((k) => (si[k] ?? null) !== (prefill[k] ?? null));
}

/** Apply a PUT body; cargo and containers always follow the shipment. */
export function applySiWrite(si: ShippingInstructions, write: ShippingInstructionsWrite): ShippingInstructions {
  const next = { ...si };
  for (const k of SI_EDITABLE_FIELDS) if (k in write) (next as Record<string, unknown>)[k] = (write as Record<string, unknown>)[k] ?? null;
  if (next.transport_document_type !== "BL") next.bl_form = null;
  return next;
}

/** Re-fill the cargo, containers and booking facts from the shipment, keeping what the person typed. */
export function refreshSi(si: ShippingInstructions, prefill: SiPrefill): ShippingInstructions {
  return {
    ...si,
    cargo: prefill.cargo,
    containers: prefill.containers,
    booking_number: prefill.booking_number,
    vessel_name: prefill.vessel_name,
    voyage_no: prefill.voyage_no,
    port_of_loading: prefill.port_of_loading,
    port_of_discharge: prefill.port_of_discharge,
    lc_number: prefill.lc_number,
    edited_fields: editedFields(si, prefill),
  };
}

export type SiIssueCode =
  | "shipper_required"
  | "consignee_required"
  | "notify_required"
  | "no_forwarder"
  | "booking_missing"
  | "containers_missing"
  | "container_unnumbered"
  | "seals_missing"
  | "vgm_missing"
  | "lc_originals"
  | "lc_bl_form"
  | "cargo_weight_missing"
  | "not_drafted"
  | "bl_form_required";

export interface SiIssue {
  code: SiIssueCode;
  blocking: boolean;
  /** Container number or line no the issue is about. */
  ref?: string;
}

/**
 * What stands between the draft and sending it. Blocking: things the forwarder can't book or print without.
 * Warnings: things the carrier usually chases (seals, VGM) and LC disagreements.
 */
export function siIssues(si: ShippingInstructions, s: Pick<OpsShipment, "forwarder" | "lc" | "is_fcl" | "mode">): SiIssue[] {
  const out: SiIssue[] = [];
  if (!si.shipper.trim()) out.push({ code: "shipper_required", blocking: true });
  if (!si.consignee.trim()) out.push({ code: "consignee_required", blocking: true });
  if (/to (the )?order/i.test(si.consignee) && !si.notify?.trim()) out.push({ code: "notify_required", blocking: true });
  if (!s.forwarder) out.push({ code: "no_forwarder", blocking: true });
  if (!si.document_id || siDocumentStale(si)) out.push({ code: "not_drafted", blocking: true });
  if (si.transport_document_type === "BL" && !si.bl_form) out.push({ code: "bl_form_required", blocking: true });
  if (!si.booking_number) out.push({ code: "booking_missing", blocking: false });
  if (s.mode === "sea" && s.is_fcl) {
    if (!si.containers.length) out.push({ code: "containers_missing", blocking: false });
    for (const c of si.containers) {
      if (!c.container_number) out.push({ code: "container_unnumbered", blocking: false });
      else {
        if (!c.seal_numbers.length) out.push({ code: "seals_missing", blocking: false, ref: c.container_number });
        if (!c.vgm_weight) out.push({ code: "vgm_missing", blocking: false, ref: c.container_number });
      }
    }
  }
  for (const r of si.cargo) if (!r.gross_weight) out.push({ code: "cargo_weight_missing", blocking: false, ref: String(r.line_no) });
  if (s.lc) {
    if (si.originals_count !== null && si.originals_count !== s.lc.originals_required) out.push({ code: "lc_originals", blocking: false });
    if (si.bl_form && si.bl_form !== "order" && /to the order/i.test(s.lc.consignee_wording)) out.push({ code: "lc_bl_form", blocking: false });
  }
  return out;
}

export function canSendSi(issues: readonly SiIssue[]): boolean {
  return !issues.some((i) => i.blocking);
}

/** The default email subject the backend writes when no template is chosen. */
export function defaultSubject(ref: string, bookingNumber: string | null): string {
  return `Shipping instructions: ${ref}${bookingNumber ? ` / booking ${bookingNumber}` : ""}`;
}

/** The drafted document predates the latest edits (draft it again before sending). */
export function siDocumentStale(si: Pick<ShippingInstructions, "document_id" | "drafted_version" | "version">): boolean {
  return !!si.document_id && si.drafted_version !== si.version;
}
