/**
 * Starting ops data for the stand-in shipments (./fixtures): bookings with cut-offs and a roll-over, numbered
 * containers with seals and valid ISO 6346 check digits, cargo allocations, VGM declarations (method 1 and 2),
 * packing lists (draft and final), transport documents at every status, SI drafts and sent SIs. Times are
 * relative to now so countdowns stay live.
 */
import type { Booking } from "@/lib/api/bookings/types";
import type { ContainerContent } from "@/lib/api/containers/types";
import { withCheckDigit } from "@/lib/api/containers/iso6346";
import type { VgmDeclaration } from "@/lib/api/vgm/types";
import type { TransportDocument } from "@/lib/api/transport-documents/types";
import type { OutboundMessage } from "@/lib/api/shipping-instructions/types";
import { awbWithCheckDigit } from "@/lib/api/transport-documents/logic";
import { withImoCheckDigit } from "@/lib/api/bookings/logic";
import type { OpsShipment } from "./context";
import { MERIDIAN, PARTIES, SHIPMENT_IDS } from "./fixtures";
import { uid } from "./ids";
import type { ContainerRow, DocRecord, OpsData, PackingRecord } from "./state";

const MIN = 60_000;
const HOUR = 60 * MIN;
const DAY = 24 * HOUR;
const at = (ms: number) => new Date(Date.now() + ms).toISOString();
const day = (ms: number) => at(ms).slice(0, 10);
const ACTOR = uid("party", 900);

function booking(shipment: number, n: number, b: Partial<Booking>): Booking {
  return {
    id: uid("booking", shipment * 10 + n),
    shipment_id: uid("shipment", shipment),
    status: "requested",
    is_current: true,
    booking_number: null,
    booking_request_ref: null,
    carrier_id: null,
    forwarder_id: null,
    vessel_name: null,
    vessel_imo: null,
    voyage_no: null,
    service_code: null,
    service_contract_ref: null,
    etd: null,
    eta: null,
    si_cutoff: null,
    vgm_cutoff: null,
    dg_cutoff: null,
    cy_cutoff: null,
    doc_cutoff: null,
    empty_pickup_depot: null,
    free_days_origin: null,
    free_days_destination: null,
    confirmed_at: null,
    cancelled_at: null,
    cancel_reason: null,
    created_at: at(-10 * DAY),
    rollovers: [],
    ...b,
  };
}

function container(shipment: number, n: number, c: Partial<ContainerRow>): ContainerRow {
  return {
    id: uid("container", shipment * 10 + n),
    shipment_id: uid("shipment", shipment),
    booking_id: null,
    container_number: null,
    size_type: "22G1",
    seal_numbers: [],
    tare_weight: null,
    cargo_weight: null,
    weight_unit: "KGM",
    is_reefer: false,
    reefer_temp_c: null,
    vgm_method: null,
    vgm_weight: null,
    vgm_submitted_at: null,
    archived_at: null,
    ...c,
  };
}

function content(shipment: number, n: number, containerN: number, c: Omit<ContainerContent, "id" | "container_id" | "shipment_line_id"> & { line?: number }): ContainerContent {
  const { line = 1, ...rest } = c;
  return { id: uid("content", shipment * 10 + n), container_id: uid("container", shipment * 10 + containerN), shipment_line_id: uid("line", shipment * 10 + line), ...rest };
}

function vgm(shipment: number, containerN: number, number: string, v: Partial<VgmDeclaration>): VgmDeclaration {
  return {
    id: uid("vgm", shipment * 10 + containerN),
    shipment_id: uid("shipment", shipment),
    container_id: uid("container", shipment * 10 + containerN),
    container_number: number,
    is_current: true,
    method: "method_1",
    mass_unit: "KGM",
    verified_gross_mass: "0",
    tare_mass: null,
    cargo_mass: null,
    packing_mass: null,
    max_gross_mass: null,
    method_approval_reference: null,
    weighed_at: null,
    weighing_place: null,
    weighing_reference: null,
    signatory_name: MERIDIAN.contacts[0].name,
    signatory_position: "Logistics manager",
    signed_at: at(-6 * HOUR),
    submitted_at: null,
    superseded_at: null,
    doc_number: `VGM/EXP-0${shipment}/${String(containerN).padStart(2, "0")}`,
    document_id: uid("document", shipment * 100 + 30 + containerN),
    generated_document_id: uid("generated", shipment * 100 + 30 + containerN),
    created_at: at(-6 * HOUR),
    ...v,
  };
}

const TD_NAMES: Record<string, string> = { BL: "Bill of lading", AWB: "Air waybill", CMR: "CMR consignment note", CIM: "CIM consignment note" };
const TD_STATUS: Record<string, string> = { draft: "Draft received", draft_approved: "Draft approved", issued: "Issued", released: "Released" };

function transport(shipment: number, n: number, t: Partial<TransportDocument>): TransportDocument {
  const row: TransportDocument = {
    id: uid("transportDocument", shipment * 10 + n),
    shipment_id: uid("shipment", shipment),
    booking_id: uid("booking", shipment * 10 + 1),
    document_type_code: "BL",
    level: "master",
    status: "draft",
    number: null,
    bl_form: "order",
    freight_terms: "prepaid",
    originals_count: 3,
    copies_count: 3,
    issuer_id: null,
    place_of_issue: null,
    issue_date: null,
    issued_at: null,
    on_board_date: null,
    draft_received_at: at(-5 * HOUR),
    draft_document_id: uid("document", shipment * 100 + 50 + n),
    draft_approved_at: null,
    draft_approved_by: null,
    document_id: null,
    amendment_notes: null,
    notes: null,
    release_method: null,
    release_reference: null,
    released_at: null,
    released_to_id: null,
    created_at: at(-5 * HOUR),
    updated_at: at(-5 * HOUR),
    document_type_name: "",
    status_label: "",
    ...t,
  };
  return { ...row, document_type_name: TD_NAMES[row.document_type_code], status_label: TD_STATUS[row.status] };
}

function doc(shipment: number, type: DocRecord["type"], n: number, ageMs: number, containerN: number | null = null): DocRecord {
  return {
    type,
    document_id: uid("document", shipment * 100 + n),
    generated_document_id: uid("generated", shipment * 100 + n),
    doc_number: `${type}/EXP-0${shipment}/01`,
    version: 1,
    container_id: containerN === null ? null : uid("container", shipment * 10 + containerN),
    approval_id: uid("approval", shipment * 100 + n),
    created_at: at(-ageMs),
  };
}

function message(shipment: number, forwarder: { id: string; name: string; contacts: { id: string; name: string }[] }, sentAgoMs: number, subject: string, documentId: string): OutboundMessage {
  return {
    id: uid("message", shipment),
    approval_id: uid("approval", shipment * 100 + 90),
    outbox_item_id: uid("outbox", shipment),
    channel: "email",
    party_id: forwarder.id,
    party_name: forwarder.name,
    contacts: forwarder.contacts.slice(0, 1).map((c) => ({ id: c.id, name: c.name })),
    subject,
    body: `Dear ${forwarder.name},\n\nPlease find attached the shipping instructions. Kindly confirm receipt.\n\nRegards,\nMeridian Exports`,
    attachments: [{ document_id: documentId, document_type_code: "SI", filename: "shipping-instructions.pdf", out_of_date: false }],
    template_id: null,
    whatsapp_template_name: null,
    send_at: null,
    sent_at: at(-sentAgoMs),
    sent_by: ACTOR,
    status: "sent",
    status_label: "Sent",
    error: null,
    subject_type: "shipment",
    subject_id: uid("shipment", shipment),
    thread_id: null,
    created_at: at(-sentAgoMs - MIN),
    undo_until: null,
  };
}

function packing(shipment: number, p: Partial<PackingRecord> & { rows: PackingRecord["rows"] }): PackingRecord {
  return {
    id: uid("packingList", shipment),
    status: "draft",
    revision: 0,
    revision_reason: null,
    shipping_marks: null,
    notes: null,
    total_net_weight_kg: null,
    total_gross_weight_kg: null,
    total_volume_m3: null,
    override_reason: null,
    finalized_at: null,
    finalized_by: null,
    document_id: null,
    generated_document_id: null,
    updated_at: at(-DAY),
    ...p,
  };
}

type RowSeed = Omit<PackingRecord["rows"][number], "id" | "shipment_line_id"> & { line?: number };

function pkgRow(shipment: number, n: number, r: RowSeed): PackingRecord["rows"][number] {
  const { line = 1, ...rest } = r;
  return { id: uid("packageRow", shipment * 100 + n), shipment_line_id: uid("line", shipment * 10 + line), ...rest };
}

/* ------------------------------------------------------------------ per shipment */

function s0418(): OpsData {
  const S = 418;
  const c1 = withCheckDigit("HLXU234011");
  const c2 = withCheckDigit("HLXU234012");
  const b = booking(S, 1, {
    status: "confirmed",
    booking_number: "62184097",
    booking_request_ref: "MRD-BKG-0418",
    carrier_id: PARTIES.hapag.id,
    forwarder_id: PARTIES.bluewave.id,
    vessel_name: "Northern Star",
    vessel_imo: withImoCheckDigit("941277"),
    voyage_no: "0471W",
    service_code: "IOS",
    service_contract_ref: "HLAG-SC-26-1184",
    etd: at(2 * DAY),
    eta: at(28 * DAY),
    si_cutoff: at(18 * HOUR + 42 * MIN),
    vgm_cutoff: at(26 * HOUR),
    dg_cutoff: at(14 * HOUR + 10 * MIN),
    cy_cutoff: at(40 * HOUR),
    doc_cutoff: at(20 * HOUR),
    empty_pickup_depot: "Hind Terminals CFS, Nhava Sheva",
    free_days_origin: 7,
    free_days_destination: 14,
    confirmed_at: at(-3 * DAY),
    created_at: at(-6 * DAY),
  });
  const common = { booking_id: b.id, tare_weight: "2230.0000", weight_unit: "KGM" };
  return {
    bookings: [b],
    containers: [
      container(S, 1, { ...common, container_number: c1, seal_numbers: ["HL4471203"], vgm_method: "method_1", vgm_weight: "10050.0000" }),
      container(S, 2, { ...common, container_number: c2, seal_numbers: [] }),
    ],
    contents: [
      content(S, 1, 1, { packages_count: 40, net_weight: "7200.0000", gross_weight: "7800.0000", weight_unit: "KGM", volume: "8.8000", volume_unit: "MTQ" }),
      content(S, 2, 2, { packages_count: 40, net_weight: "7200.0000", gross_weight: "7800.0000", weight_unit: "KGM", volume: "8.8000", volume_unit: "MTQ" }),
    ],
    vgm: [vgm(S, 1, c1, { method: "method_1", verified_gross_mass: "10050.0000", tare_mass: "2230.0000", weighed_at: at(-5 * HOUR), weighing_place: "Hind Terminals CFS, Nhava Sheva", weighing_reference: "WB-118734", signed_at: at(-4 * HOUR), created_at: at(-4 * HOUR) })],
    packing: packing(S, {
      shipping_marks: "RCH/HAM/0418\nUN 1173\nDRUM 1-80",
      rows: [
        pkgRow(S, 1, { container_id: uid("container", S * 10 + 1), package_from: 1, package_to: 40, package_type: "DR", batch: "EA-2611", marks: "RCH/HAM/0418 UN 1173", quantity_per_package: "180", quantity_unit: "KGM", net_weight_per_package: "180", gross_weight_per_package: "195", weight_unit: "KGM", volume_per_package: "0.22", volume_unit: "MTQ" }),
        pkgRow(S, 2, { container_id: uid("container", S * 10 + 2), package_from: 41, package_to: 80, package_type: "DR", batch: "EA-2612", marks: "RCH/HAM/0418 UN 1173", quantity_per_package: "180", quantity_unit: "KGM", net_weight_per_package: "180", gross_weight_per_package: "195", weight_unit: "KGM", volume_per_package: "0.22", volume_unit: "MTQ" }),
      ],
    }),
    transport: [],
    si: null,
    dg: null,
    documents: [doc(S, "SI", 10, 3 * HOUR)],
    messages: [],
  };
}

function s0421(): OpsData {
  const S = 421;
  return {
    bookings: [booking(S, 1, { status: "requested", booking_request_ref: "MRD-BKG-0421", carrier_id: PARTIES.maersk.id, forwarder_id: PARTIES.atlas.id, etd: at(12 * DAY), eta: at(40 * DAY), created_at: at(-2 * DAY) })],
    containers: [],
    contents: [],
    vgm: [],
    packing: null,
    transport: [],
    si: null,
    dg: null,
    documents: [],
    messages: [],
  };
}

function s0415(): OpsData {
  const S = 415;
  const num = withCheckDigit("MEDU718220");
  const cancelled = booking(S, 1, {
    status: "cancelled",
    is_current: false,
    booking_number: "CMA-NSA-0088120",
    carrier_id: PARTIES.cma.id,
    forwarder_id: PARTIES.coastline.id,
    vessel_name: "CMA CGM Tage",
    voyage_no: "0FL3W",
    etd: at(-1 * DAY),
    created_at: at(-20 * DAY),
    confirmed_at: at(-19 * DAY),
    cancelled_at: at(-15 * DAY),
    cancel_reason: "The rate wasn't competitive; booked with MSC instead.",
  });
  const current = booking(S, 2, {
    status: "confirmed",
    booking_number: "MEDUNH948120",
    carrier_id: PARTIES.msc.id,
    forwarder_id: PARTIES.coastline.id,
    vessel_name: "MSC Gülsün",
    vessel_imo: withImoCheckDigit("983988"),
    voyage_no: "2648W",
    service_code: "IPAK",
    etd: at(5 * DAY),
    eta: at(26 * DAY),
    si_cutoff: at(2 * DAY),
    vgm_cutoff: at(3 * DAY),
    cy_cutoff: at(3.5 * DAY),
    doc_cutoff: at(2.5 * DAY),
    empty_pickup_depot: "Speedy CFS, Jawaharlal Nehru Port",
    free_days_origin: 5,
    free_days_destination: 10,
    confirmed_at: at(-14 * DAY),
    created_at: at(-15 * DAY),
  });
  current.rollovers = [
    {
      id: uid("rollover", S * 10 + 1),
      booking_id: current.id,
      from_vessel_name: "MSC Aurora",
      from_voyage_no: "2644W",
      from_etd: at(2 * DAY),
      from_eta: at(23 * DAY),
      to_vessel_name: "MSC Gülsün",
      to_voyage_no: "2648W",
      to_etd: at(5 * DAY),
      to_eta: at(26 * DAY),
      cutoffs_before: { si: at(-1 * DAY), vgm: at(0), cy: at(0.5 * DAY), doc: at(-0.5 * DAY) },
      cutoffs_after: { si: at(2 * DAY), vgm: at(3 * DAY), cy: at(3.5 * DAY), doc: at(2.5 * DAY) },
      reason: "The vessel omitted Nhava Sheva; the carrier rolled the cargo to the next sailing.",
      rolled_at: at(-2 * DAY),
      created_by: ACTOR,
    },
  ];
  const plDoc = doc(S, "PL", 20, DAY);
  const siDoc = doc(S, "SI", 10, 2 * DAY);
  return {
    bookings: [cancelled, current],
    containers: [container(S, 1, { booking_id: current.id, container_number: num, seal_numbers: ["MSC1180442"], tare_weight: "2210.0000", cargo_weight: "13100.0000", vgm_method: "method_2", vgm_weight: "15310.0000", vgm_submitted_at: at(-3 * HOUR) })],
    contents: [content(S, 1, 1, { packages_count: 480, net_weight: "12000.0000", gross_weight: "12960.0000", weight_unit: "KGM", volume: "24.0000", volume_unit: "MTQ" })],
    vgm: [
      vgm(S, 1, num, {
        method: "method_2",
        verified_gross_mass: "15310.0000",
        tare_mass: "2210.0000",
        cargo_mass: "12960.0000",
        packing_mass: "140.0000",
        max_gross_mass: "30480.0000",
        method_approval_reference: "VGM-M2-CERT/NSA/0442",
        signatory_name: "Rohan Mehta",
        signatory_position: "Warehouse supervisor",
        signed_at: at(-4 * HOUR),
        submitted_at: at(-3 * HOUR),
      }),
    ],
    packing: packing(S, {
      status: "final",
      revision: 1,
      finalized_at: at(-DAY),
      finalized_by: ACTOR,
      document_id: plDoc.document_id,
      generated_document_id: plDoc.generated_document_id,
      shipping_marks: "HPT/RTM\nLC 0193\n1-480",
      rows: [
        pkgRow(S, 1, { container_id: uid("container", S * 10 + 1), package_from: 1, package_to: 240, package_type: "DR", batch: "PCM-2609A", quantity_per_package: "25", quantity_unit: "KGM", net_weight_per_package: "25", gross_weight_per_package: "27", weight_unit: "KGM", length: "40", width: "40", height: "60", dimension_unit: "CMT" }),
        pkgRow(S, 2, { container_id: uid("container", S * 10 + 1), package_from: 241, package_to: 480, package_type: "DR", batch: "PCM-2609B", quantity_per_package: "25", quantity_unit: "KGM", net_weight_per_package: "25", gross_weight_per_package: "27", weight_unit: "KGM", length: "40", width: "40", height: "60", dimension_unit: "CMT" }),
      ],
    }),
    transport: [transport(S, 1, { booking_id: current.id, number: "MEDUNH948120", bl_form: "order", issuer_id: PARTIES.msc.id })],
    si: null,
    dg: null,
    documents: [siDoc, plDoc, doc(S, "VGM", 31, 4 * HOUR, 1)],
    messages: [message(S, PARTIES.coastline, DAY, "Shipping instructions: EXP-0415 / booking MEDUNH948120", siDoc.document_id)],
  };
}

function s0409(): OpsData {
  const S = 409;
  const num = withCheckDigit("ONEU551903");
  const b = booking(S, 1, {
    status: "confirmed",
    booking_number: "MAAF08812300",
    carrier_id: PARTIES.one.id,
    forwarder_id: PARTIES.bayofbengal.id,
    vessel_name: "Kota Ratu",
    vessel_imo: withImoCheckDigit("963110"),
    voyage_no: "112E",
    etd: at(3 * DAY),
    eta: at(17 * DAY),
    si_cutoff: at(-1 * DAY),
    vgm_cutoff: at(-2 * HOUR),
    cy_cutoff: at(-4 * HOUR),
    doc_cutoff: at(1 * DAY),
    free_days_origin: 4,
    free_days_destination: 7,
    confirmed_at: at(-9 * DAY),
    created_at: at(-12 * DAY),
  });
  const siDoc = doc(S, "SI", 10, 2 * DAY);
  const plDoc = doc(S, "PL", 20, 3 * DAY);
  return {
    bookings: [b],
    containers: [container(S, 1, { booking_id: b.id, container_number: num, size_type: "45G1", seal_numbers: ["ONE7720931", "CUS-INMAA-55102"], tare_weight: "3900.0000", vgm_method: "method_1", vgm_weight: "23700.0000", vgm_submitted_at: at(-DAY) })],
    contents: [content(S, 1, 1, { packages_count: 760, net_weight: "19000.0000", gross_weight: "19760.0000", weight_unit: "KGM", volume: "62.0000", volume_unit: "MTQ" })],
    vgm: [vgm(S, 1, num, { method: "method_1", verified_gross_mass: "23700.0000", tare_mass: "3900.0000", weighed_at: at(-26 * HOUR), weighing_place: "Chennai Container Terminal weighbridge 2", weighing_reference: "CCT-WB-77120", signed_at: at(-25 * HOUR), submitted_at: at(-DAY) })],
    packing: packing(S, {
      status: "final",
      revision: 1,
      finalized_at: at(-3 * DAY),
      finalized_by: ACTOR,
      document_id: plDoc.document_id,
      generated_document_id: plDoc.generated_document_id,
      shipping_marks: "BTC/PUS\nC/NO 1-760",
      rows: [
        pkgRow(S, 1, { container_id: uid("container", S * 10 + 1), package_from: 1, package_to: 380, package_type: "CT", pallet_no: "P01-P19", quantity_per_package: "25", quantity_unit: "KGM", net_weight_per_package: "25", gross_weight_per_package: "26", weight_unit: "KGM", length: "60", width: "40", height: "34", dimension_unit: "CMT" }),
        pkgRow(S, 2, { container_id: uid("container", S * 10 + 1), package_from: 381, package_to: 760, package_type: "CT", pallet_no: "P20-P38", quantity_per_package: "25", quantity_unit: "KGM", net_weight_per_package: "25", gross_weight_per_package: "26", weight_unit: "KGM", length: "60", width: "40", height: "34", dimension_unit: "CMT" }),
      ],
    }),
    transport: [
      transport(S, 1, {
        booking_id: b.id,
        number: "ONEYMAAF08812300",
        issuer_id: PARTIES.one.id,
        amendment_notes: "Consignee address and net weight differ from the commercial invoice; asked the carrier to correct both.",
        draft_received_at: at(-20 * HOUR),
        created_at: at(-20 * HOUR),
        updated_at: at(-6 * HOUR),
      }),
    ],
    si: null,
    dg: null,
    documents: [siDoc, plDoc, doc(S, "VGM", 31, DAY, 1)],
    messages: [message(S, PARTIES.bayofbengal, 2 * DAY, "Shipping instructions: EXP-0409 / booking MAAF08812300", siDoc.document_id)],
  };
}

function sailed(S: number, o: { carrier: string; forwarder: { id: string; name: string; contacts: { id: string; name: string }[] }; vessel: string; imo: string; voyage: string; bookingNo: string; etdDays: number; etaDays: number; prefix: string; size: string; tare: string; seal: string; packages: number; net: string; gross: string; volume: string; vgmWeight: string; pkgType: string; perNet: string; perGross: string; bl: Partial<TransportDocument> }): OpsData {
  const num = withCheckDigit(o.prefix);
  const b = booking(S, 1, {
    status: "confirmed",
    booking_number: o.bookingNo,
    carrier_id: o.carrier,
    forwarder_id: o.forwarder.id,
    vessel_name: o.vessel,
    vessel_imo: withImoCheckDigit(o.imo),
    voyage_no: o.voyage,
    etd: at(o.etdDays * DAY),
    eta: at(o.etaDays * DAY),
    si_cutoff: at((o.etdDays - 3) * DAY),
    vgm_cutoff: at((o.etdDays - 2) * DAY),
    cy_cutoff: at((o.etdDays - 1.5) * DAY),
    doc_cutoff: at((o.etdDays - 2.5) * DAY),
    confirmed_at: at((o.etdDays - 14) * DAY),
    created_at: at((o.etdDays - 16) * DAY),
  });
  const siDoc = doc(S, "SI", 10, (-o.etdDays + 4) * DAY);
  const plDoc = doc(S, "PL", 20, (-o.etdDays + 4) * DAY);
  return {
    bookings: [b],
    containers: [container(S, 1, { booking_id: b.id, container_number: num, size_type: o.size, seal_numbers: [o.seal], tare_weight: o.tare, vgm_method: "method_1", vgm_weight: o.vgmWeight, vgm_submitted_at: at((o.etdDays - 2.2) * DAY) })],
    contents: [content(S, 1, 1, { packages_count: o.packages, net_weight: o.net, gross_weight: o.gross, weight_unit: "KGM", volume: o.volume, volume_unit: "MTQ" })],
    vgm: [vgm(S, 1, num, { method: "method_1", verified_gross_mass: o.vgmWeight, tare_mass: o.tare, weighed_at: at((o.etdDays - 2.4) * DAY), weighing_place: "Terminal weighbridge", signed_at: at((o.etdDays - 2.3) * DAY), submitted_at: at((o.etdDays - 2.2) * DAY), created_at: at((o.etdDays - 2.3) * DAY) })],
    packing: packing(S, {
      status: "final",
      revision: 1,
      finalized_at: at((o.etdDays - 3) * DAY),
      finalized_by: ACTOR,
      document_id: plDoc.document_id,
      generated_document_id: plDoc.generated_document_id,
      rows: [pkgRow(S, 1, { container_id: uid("container", S * 10 + 1), package_from: 1, package_to: o.packages, package_type: o.pkgType, net_weight_per_package: o.perNet, gross_weight_per_package: o.perGross, weight_unit: "KGM" })],
    }),
    transport: [transport(S, 1, { booking_id: b.id, issuer_id: o.carrier, draft_received_at: at((o.etdDays - 2) * DAY), draft_approved_at: at((o.etdDays - 1.5) * DAY), draft_approved_by: ACTOR, created_at: at((o.etdDays - 2) * DAY), updated_at: at((o.etdDays + 1) * DAY), ...o.bl })],
    si: null,
    dg: null,
    documents: [siDoc, plDoc, doc(S, "VGM", 31, (-o.etdDays + 2) * DAY, 1)],
    messages: [message(S, o.forwarder, (-o.etdDays + 3.5) * DAY, `Shipping instructions: EXP-0${S}`, siDoc.document_id)],
  };
}

function s0431(): OpsData {
  const S = 431;
  const b = booking(S, 1, {
    status: "confirmed",
    booking_number: "EK-BOM-77812",
    carrier_id: PARTIES.emirates.id,
    forwarder_id: PARTIES.skyway.id,
    voyage_no: "EK 509",
    etd: at(1 * DAY),
    eta: at(1.3 * DAY),
    doc_cutoff: at(10 * HOUR),
    cy_cutoff: at(14 * HOUR),
    confirmed_at: at(-DAY),
    created_at: at(-2 * DAY),
  });
  return {
    bookings: [b],
    containers: [],
    contents: [],
    vgm: [],
    packing: null,
    transport: [transport(S, 1, { booking_id: b.id, document_type_code: "AWB", bl_form: null, originals_count: null, copies_count: null, number: awbWithCheckDigit("176", "4471203"), issuer_id: PARTIES.emirates.id, draft_received_at: at(-2 * HOUR), created_at: at(-2 * HOUR), updated_at: at(-2 * HOUR) })],
    si: null,
    dg: null,
    documents: [],
    messages: [],
  };
}

export function seedFor(s: OpsShipment): OpsData | null {
  switch (s.id) {
    case SHIPMENT_IDS.s0418:
      return s0418();
    case SHIPMENT_IDS.s0421:
      return s0421();
    case SHIPMENT_IDS.s0415:
      return s0415();
    case SHIPMENT_IDS.s0409:
      return s0409();
    case SHIPMENT_IDS.s0402:
      return sailed(402, {
        carrier: PARTIES.maersk.id, forwarder: PARTIES.bluewave, vessel: "Seago Pune", imo: "973442", voyage: "247W", bookingNo: "264118833", etdDays: -6.5, etaDays: 4,
        prefix: "MRKU660214", size: "22G1", tare: "2200.0000", seal: "ML-IN-8841207", packages: 720, net: "18000.0000", gross: "18144.0000", volume: "30.0000", vgmWeight: "20370.0000", pkgType: "BG", perNet: "25", perGross: "25.2",
        bl: { status: "released", number: "MAEU264118833", issue_date: day(-6 * DAY), issued_at: at(-6 * DAY), on_board_date: day(-6.5 * DAY), place_of_issue: "Mundra", document_id: uid("document", 402 * 100 + 60), release_method: "telex_release", release_reference: "TLX-55182", released_at: at(-2 * DAY), released_to_id: PARTIES.alsafa.id },
      });
    case SHIPMENT_IDS.s0397:
      return sailed(397, {
        carrier: PARTIES.msc.id, forwarder: PARTIES.coastline, vessel: "MSC Aurora", imo: "953377", voyage: "0447W", bookingNo: "MEDUNH771204", etdDays: -11, etaDays: 21,
        prefix: "MSMU802217", size: "45G1", tare: "3900.0000", seal: "MSC2260871", packages: 24, net: "21600.0000", gross: "23400.0000", volume: "52.0000", vgmWeight: "27350.0000", pkgType: "CR", perNet: "900", perGross: "975",
        bl: { status: "issued", number: "MEDUNH771204", issue_date: day(-11 * DAY), issued_at: at(-11 * DAY), on_board_date: day(-11 * DAY), place_of_issue: "Nhava Sheva", document_id: uid("document", 397 * 100 + 60) },
      });
    case SHIPMENT_IDS.s0379:
      return sailed(379, {
        carrier: PARTIES.one.id, forwarder: PARTIES.atlas, vessel: "ONE Harmony", imo: "937710", voyage: "0218E", bookingNo: "ONEYBOMF05521", etdDays: -38, etaDays: -24,
        prefix: "ONEU417702", size: "22G1", tare: "2190.0000", seal: "ONE7730216", packages: 960, net: "24000.0000", gross: "24192.0000", volume: "36.0000", vgmWeight: "26420.0000", pkgType: "BL", perNet: "25", perGross: "25.2",
        bl: { status: "released", number: "ONEYBOMF05521", issue_date: day(-38 * DAY), issued_at: at(-38 * DAY), on_board_date: day(-38 * DAY), place_of_issue: "Nhava Sheva", document_id: uid("document", 379 * 100 + 60), release_method: "telex_release", release_reference: "TLX-40917", released_at: at(-26 * DAY), released_to_id: PARTIES.busan.id },
      });
    case SHIPMENT_IDS.s0431:
      return s0431();
    default:
      return null;
  }
}
