/**
 * Mock adapter for the packing list: the `PackageRowWrite` / `PackingListWrite` validators (422 per field), the
 * service's checks (rows name the shipment's lines and live containers), final lists need a revision reason
 * (409 packing_list_final), finalize refuses an empty (409 packing_list_empty) or inconsistent list (409
 * packing_list_inconsistent with the blocking checks), and drafts the PL document with its approval.
 */
import { etagFor } from "@/lib/api/core/etag";
import { defineMockOp } from "@/lib/api/core/ops";
import { mockDelay as delay, versioned } from "@/lib/api/shipment-ops/adapter";
import { actorId, conflict, invalid, notFound, requirePermission, unprocessable } from "@/lib/api/shipment-ops/errors";
import { shipmentContext, shipmentVersion, type OpsShipment } from "@/lib/api/shipment-ops/context";
import { dec, fixed } from "@/lib/api/shipment-ops/decimal";
import { newId, uid } from "@/lib/api/shipment-ops/ids";
import { applied, containerNumbers, draftDocument, liveContainers, opsOf, precondition, type OpsData, type PackingRecord } from "@/lib/api/shipment-ops/state";
import { assessPacking, perPackage, toReadRow, validatePackingList, validateRow, type RowIssue } from "./logic";
import type { PackingListsApi } from "./api";
import type { PackageRowWrite, PackingList, PackingListWrite, PackingSuggestion } from "./types";

const ROW_COPY: Record<RowIssue, string> = {
  range_reversed: "The last package number can't be below the first.",
  package_number_range: "Package numbers run from 1 to 10,000,000.",
  quantity_needs_unit: "Give the quantity per package with its unit.",
  weight_needs_unit: "Give the weight unit (for example KGM) with the weights.",
  weight_unit_not_mass: "The weight unit must be a mass (KGM, GRM, TNE or LBR).",
  gross_below_net: "Gross weight can't be less than net weight.",
  dimensions_incomplete: "Give length, width and height with their unit (for example CMT).",
  dimension_unit_not_length: "The dimension unit must be a length (MTR, CMT, MMT, INH or FOT).",
  dimensions_and_volume: "Give the dimensions or the volume per package, not both.",
  volume_needs_unit: "Give the volume per package with its unit (for example MTQ).",
  volume_unit_invalid: "The volume unit must be MTQ, LTR or FTQ.",
  not_a_number: "Input should be a valid decimal",
  line_required: "Field required",
};

/** Product-packing names as the products domain writes them (synthetic). */
const PACKAGE_NAMES: Record<string, string> = { DR: "Drum", CT: "Carton", BG: "Bag", CR: "Crate", BL: "Bale", PK: "Package", PL: "Pallet", BX: "Box" };
const UNIT_SHORT: Record<string, string> = { KGM: "kg", LTR: "L", PCE: "pcs", MTR: "m", MTQ: "m³", TNE: "t" };

/** Synthetic "default product packing" suggestions per cargo line (the products domain's plan_packing). */
export function suggestionsFor(s: OpsShipment): PackingSuggestion[] {
  return s.lines.flatMap((l, i): PackingSuggestion[] => {
    if (!l.packages_count || !l.product_id) return [];
    const per = perPackage(l.quantity, l.packages_count) ?? l.quantity;
    return [
      {
        shipment_line_id: l.id,
        line_no: l.line_no,
        product_packing_id: uid("9ac0", Number(l.line_no) + i * 10 + Number(s.ref.replace(/\D/g, "")) * 100),
        packing_name: `${PACKAGE_NAMES[l.package_type ?? ""] ?? "Package"} of ${per} ${UNIT_SHORT[l.quantity_unit ?? ""] ?? l.quantity_unit}`,
        package_type: l.package_type ?? "PK",
        packages: l.packages_count,
        full_packages: l.packages_count,
        last_package_quantity: null,
        pallets: null,
        quantity: l.quantity,
        quantity_unit: l.quantity_unit,
        net_weight: l.net_weight,
        gross_weight: l.gross_weight,
        weight_unit: l.weight_unit,
        volume_cbm: l.volume,
      },
    ];
  });
}

/** The PackingListRead the API answers for the shipment now. */
export function packingRead(shipmentId: string): PackingList {
  const s = shipmentContext(shipmentId);
  const d = opsOf(s.id);
  const rec = d.packing;
  const rows = rec?.rows ?? [];
  const numbers = containerNumbers(d);
  const a = assessPacking(rows, s.lines, d.contents.filter((c) => liveContainers(d).some((x) => x.id === c.container_id)), { net_kg: rec?.total_net_weight_kg, gross_kg: rec?.total_gross_weight_kg, volume_m3: rec?.total_volume_m3 }, numbers);
  return structuredClone({
    shipment_id: s.id,
    exists: !!rec,
    status: rec?.status ?? "draft",
    revision: rec?.revision ?? 0,
    revision_reason: rec?.revision_reason ?? null,
    shipping_marks: rec?.shipping_marks ?? null,
    notes: rec?.notes ?? null,
    total_net_weight_kg: rec?.total_net_weight_kg ?? null,
    total_gross_weight_kg: rec?.total_gross_weight_kg ?? null,
    total_volume_m3: rec?.total_volume_m3 ?? null,
    override_reason: rec?.override_reason ?? null,
    finalized_at: rec?.finalized_at ?? null,
    finalized_by: rec?.finalized_by ?? null,
    document_id: rec?.document_id ?? null,
    generated_document_id: rec?.generated_document_id ?? null,
    updated_at: rec?.updated_at ?? null,
    packages: rows.map((r, i) => toReadRow(r, i, r.id, s.lines, numbers)),
    computed: a.computed,
    declared: a.declared,
    checks: a.checks,
    can_finalize: a.canFinalize,
    suggestions: suggestionsFor(s),
  });
}

function validate(body: PackingListWrite) {
  const issues: { field: string; msg: string }[] = [];
  body.packages.forEach((r, i) => {
    for (const [field, code] of Object.entries(validateRow(r))) issues.push({ field: `packages.${i}.${field === "_" ? "package_from" : field}`, msg: ROW_COPY[code as RowIssue] });
  });
  if (issues.length) throw invalid(issues);
  for (const issue of validatePackingList(body)) {
    if (issue.code === "override_reason_required") throw invalid([{ field: "override_reason", msg: "Give the reason for declaring totals other than the computed ones." }]);
    if (issue.code === "gross_total_below_net") throw invalid([{ field: "total_gross_weight_kg", msg: "The gross total can't be less than the net total." }]);
    if (issue.code === "ranges_overlap") throw invalid([{ field: "packages", msg: `Package numbers ${issue.a} and ${issue.b} overlap: each package number can be used once.` }]);
    if (issue.code === "too_many_rows") throw invalid([{ field: "packages", msg: "List should have at most 2000 items" }]);
  }
}

/** Fill per-package figures from the product packing the row names; figures given in the row win. */
function withPacking(s: OpsShipment, r: PackageRowWrite): PackageRowWrite {
  if (!r.product_packing_id) return r;
  const sug = suggestionsFor(s).find((x) => x.product_packing_id === r.product_packing_id);
  if (!sug) throw unprocessable("packing_not_of_product", "That packing isn't one of the cargo line's product's packings.");
  const per = (v: string | null) => (v ? perPackage(v, sug.packages) : null);
  return {
    ...r,
    package_type: r.package_type ?? sug.package_type,
    quantity_per_package: r.quantity_per_package ?? per(sug.quantity),
    quantity_unit: r.quantity_unit ?? (r.quantity_per_package ? r.quantity_unit : sug.quantity_unit),
    net_weight_per_package: r.net_weight_per_package ?? per(sug.net_weight),
    gross_weight_per_package: r.gross_weight_per_package ?? per(sug.gross_weight),
    weight_unit: r.weight_unit ?? sug.weight_unit,
  };
}

const s4 = (v: string | number | null | undefined) => (v === null || v === undefined || v === "" ? null : fixed(dec(v), 4));

function saveRecord(d: OpsData, s: OpsShipment, body: PackingListWrite): PackingRecord {
  const now = new Date().toISOString();
  const prev = d.packing;
  const rec: PackingRecord = {
    id: prev?.id ?? newId("packingList"),
    status: "draft",
    revision: prev?.revision ?? 0,
    revision_reason: prev?.status === "final" ? (body.revision_reason ?? null) : (prev?.revision_reason ?? null),
    shipping_marks: body.shipping_marks ?? null,
    notes: body.notes ?? null,
    total_net_weight_kg: s4(body.total_net_weight_kg),
    total_gross_weight_kg: s4(body.total_gross_weight_kg),
    total_volume_m3: s4(body.total_volume_m3),
    override_reason: body.override_reason ?? null,
    finalized_at: prev?.finalized_at ?? null,
    finalized_by: prev?.finalized_by ?? null,
    document_id: prev?.document_id ?? null,
    generated_document_id: prev?.generated_document_id ?? null,
    updated_at: now,
    rows: body.packages.map((r) => {
      const row = withPacking(s, r);
      const n = (v: string | number | null | undefined) => (v === null || v === undefined || v === "" ? null : String(v));
      return {
        ...row,
        id: newId("packageRow"),
        quantity_per_package: n(row.quantity_per_package),
        net_weight_per_package: n(row.net_weight_per_package),
        gross_weight_per_package: n(row.gross_weight_per_package),
        length: n(row.length),
        width: n(row.width),
        height: n(row.height),
        volume_per_package: n(row.volume_per_package),
      };
    }),
  };
  d.packing = rec;
  return rec;
}

export const mockPackingListsApi: PackingListsApi = {
  async get(shipmentId) {
    await delay();
    requirePermission("trade:read");
    return { ...packingRead(shipmentId), shipmentEtag: etagFor(shipmentVersion(shipmentId)) };
  },

  async save(shipmentId, body, opts) {
    await delay();
    requirePermission("trade:write");
    const s = precondition(shipmentId, opts?.ifMatch);
    validate(body);
    const d = opsOf(s.id);
    const wasFinal = d.packing?.status === "final";
    if (wasFinal && !body.revision_reason?.trim()) throw conflict("packing_list_final", "The packing list is final. Give a reason to revise it.");
    const lines = new Set(s.lines.map((l) => l.id));
    const containers = new Set(liveContainers(d).map((c) => c.id));
    body.packages.forEach((r, i) => {
      if (!lines.has(r.shipment_line_id)) throw unprocessable("line_not_found", "A package row names a cargo line that isn't on this shipment.", { row: i });
      if (r.container_id && !containers.has(r.container_id)) throw unprocessable("container_not_found", "A package row names a container that isn't on this shipment.", { row: i });
    });
    const before = d.packing?.rows.length ?? 0;
    const rec = saveRecord(d, s, body);
    const version = applied(s.id, "shipment.packing_list_saved", {
      rows: rec.rows.length,
      packages: rec.rows.reduce((n, r) => n + r.package_to - r.package_from + 1, 0),
      status: rec.status,
      from_rows: before,
      ...(wasFinal ? { revision_reason: body.revision_reason } : {}),
    }, rec.id);
    return versioned(packingRead(s.id), version);
  },

  async finalize(shipmentId, opts) {
    await delay();
    requirePermission("trade:write");
    const s = precondition(shipmentId, opts?.ifMatch);
    const d = opsOf(s.id);
    const rec = d.packing;
    if (!rec) throw notFound("Packing list");
    if (rec.status === "final") throw conflict("packing_list_final", "The packing list is final. Give a reason to revise it.");
    if (!rec.rows.length) throw conflict("packing_list_empty", "Add the packages before finalizing the packing list.");
    const read = packingRead(s.id);
    if (!read.can_finalize) {
      throw conflict("packing_list_inconsistent", "The packing list doesn't agree with the cargo lines or the containers yet.", {
        checks: read.checks.filter((c) => c.blocking).map((c) => ({ code: c.code, message: c.message, data: c.data })),
      });
    }
    const doc = draftDocument(s.id, "PL");
    Object.assign(rec, { status: "final", finalized_at: new Date().toISOString(), finalized_by: actorId(), revision: rec.revision + 1, document_id: doc.document_id, generated_document_id: doc.generated_document_id, updated_at: new Date().toISOString() });
    const version = applied(s.id, "shipment.packing_list_finalized", { revision: rec.revision, document_id: doc.document_id }, rec.id);
    return versioned({ packing_list: packingRead(s.id), document_id: doc.document_id, generated_document_id: doc.generated_document_id, approval_id: doc.approval_id }, version);
  },
};

let registered = false;

export function registerPackingListMocks(): void {
  if (registered) return;
  registered = true;
  const m = mockPackingListsApi;
  defineMockOp("get_packing_list", ({ path }) => m.get(path!.shipment_id));
  defineMockOp("save_packing_list", async ({ path, body, ifMatch }) => (await m.save(path!.shipment_id, body!, { ifMatch })).data);
  defineMockOp("finalize_packing_list", async ({ path, ifMatch }) => (await m.finalize(path!.shipment_id, { ifMatch })).data);
}
