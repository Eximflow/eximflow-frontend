/**
 * Mock adapter for the DG declaration: lines from the products' DG data and the containers holding them
 * (re-read on every GET, keeping what the person entered), saves with the declaration's own version (412),
 * a final declaration changes only with a reason (409 dg_declaration_final), and finalize refuses an incomplete
 * declaration (409 dg_declaration_incomplete with the issues) before drafting the DGD document.
 */
import { defineMockOp } from "@/lib/api/core/ops";
import { etagFor, versionOf } from "@/lib/api/core/etag";
import { mockError } from "@/lib/api/core/mock";
import { mockDelay as delay } from "@/lib/api/shipment-ops/adapter";
import { conflict, invalid, notFound, requirePermission } from "@/lib/api/shipment-ops/errors";
import { shipmentContext } from "@/lib/api/shipment-ops/context";
import { isDecimalString } from "@/lib/api/shipment-ops/decimal";
import { isMassUnit, isVolumeUnit } from "@/lib/api/shipment-ops/units";
import { containersRead, draftDocument, generatedDocumentRead, opsOf } from "@/lib/api/shipment-ops/state";
import { emitMockStreamEvent } from "@/lib/api/stream/mock";
import { applyDgWrite, buildDgLines, dgMissing, mergeDgLines, validateDgDeclaration } from "./logic";
import type { DgApi } from "./api";
import type { DgDeclaration } from "./types";

/** The declaration as GET answers it now. */
export function dgRead(shipmentId: string): DgDeclaration {
  const s = shipmentContext(shipmentId);
  const d = opsOf(s.id);
  const fresh = buildDgLines(s, containersRead(d));
  if (!d.dg) {
    const contact = s.shipper.contacts.find((c) => c.whatsapp) ?? s.shipper.contacts[0];
    d.dg = {
      shipment_id: s.id,
      version: 1,
      status: "draft",
      lines: fresh,
      emergency_contact_name: contact?.name ?? null,
      emergency_contact_phone: contact?.whatsapp ?? null,
      signatory_name: null,
      signatory_position: null,
      place_of_signing: s.pol.name,
      signed_at: null,
      packing_certificate_name: null,
      additional_information: null,
      document_id: null,
      generated_document_id: null,
      doc_number: null,
      approval_id: null,
      finalized_at: null,
      missing: [],
      updated_at: new Date().toISOString(),
    };
    d.dg.missing = dgMissing(d.dg);
  } else if (d.dg.status === "draft") {
    d.dg = { ...d.dg, lines: mergeDgLines(fresh, d.dg.lines) };
    d.dg.missing = dgMissing(d.dg);
  }
  return structuredClone(d.dg);
}

export const mockDgApi: DgApi & { finalize: NonNullable<DgApi["finalize"]> } = {
  async get(shipmentId) {
    await delay();
    requirePermission("trade:read");
    return dgRead(shipmentId);
  },

  async save(shipmentId, body, opts) {
    await delay();
    requirePermission("trade:write");
    const current = dgRead(shipmentId);
    if (opts?.ifMatch && versionOf(opts.ifMatch) !== current.version) {
      throw mockError(412, "Someone changed this declaration after you loaded it.", { current_version: current.version }, "The record changed since you loaded it");
    }
    if (current.status === "final" && !body.revision_reason?.trim()) throw conflict("dg_declaration_final", "The DG declaration is final. Give a reason to revise it.");
    const issues: { field: string; msg: string }[] = [];
    body.lines?.forEach((l, i) => {
      if (!current.lines.some((x) => x.line_id === l.line_id)) issues.push({ field: `lines.${i}.line_id`, msg: "This cargo line has no dangerous goods." });
      if (l.net_quantity != null && l.net_quantity !== "" && !isDecimalString(String(l.net_quantity))) issues.push({ field: `lines.${i}.net_quantity`, msg: "Input should be a valid decimal" });
      if (l.net_quantity_unit && !isMassUnit(l.net_quantity_unit) && !isVolumeUnit(l.net_quantity_unit)) issues.push({ field: `lines.${i}.net_quantity_unit`, msg: "Give a mass or volume unit (KGM, LTR…)." });
    });
    if (issues.length) throw invalid(issues);
    const d = opsOf(shipmentId);
    d.dg = { ...applyDgWrite(current, body), version: current.version + 1, status: "draft", updated_at: new Date().toISOString() };
    emitMockStreamEvent({ type: "shipment.dg_declaration_saved", subject_type: "shipment", subject_id: shipmentContext(shipmentId).id, payload: { version: d.dg.version } });
    return { data: structuredClone(d.dg), etag: etagFor(d.dg.version) };
  },

  async finalize(shipmentId) {
    await delay();
    requirePermission("documents:write");
    const s = shipmentContext(shipmentId);
    const current = dgRead(s.id);
    if (!current.lines.length) throw notFound("Dangerous goods on this shipment");
    if (current.status === "final") throw conflict("dg_declaration_final", "The DG declaration is final. Give a reason to revise it.");
    const problems = validateDgDeclaration(current, { fcl: s.mode === "sea" && s.is_fcl });
    if (problems.length) throw conflict("dg_declaration_incomplete", "The DG declaration isn't complete yet.", { issues: problems, missing: current.missing });
    const d = opsOf(s.id);
    const rec = draftDocument(s.id, "DGD");
    const now = new Date().toISOString();
    d.dg = { ...current, status: "final", finalized_at: now, signed_at: current.signed_at ?? now, document_id: rec.document_id, generated_document_id: rec.generated_document_id, doc_number: rec.doc_number, approval_id: rec.approval_id, updated_at: now };
    emitMockStreamEvent({ type: "document.generated", subject_type: "shipment", subject_id: s.id, payload: { document_id: rec.document_id, document_type_code: "DGD", approval_id: rec.approval_id } });
    return { declaration: structuredClone(d.dg), generated: generatedDocumentRead(s.id, rec) };
  },

  async productDg(productId) {
    await delay();
    requirePermission("master:read");
    const { listShipmentContexts } = await import("@/lib/api/shipment-ops/context");
    for (const s of listShipmentContexts()) if (s.dg[productId]) return structuredClone(s.dg[productId]);
    throw notFound("Dangerous goods data");
  },
};

let registered = false;

/** Registers the mock behind the typed `get_dg_declaration` / `put_dg_declaration` operations. */
export function registerDgMocks(): void {
  if (registered) return;
  registered = true;
  defineMockOp("get_dg_declaration", ({ path }) => mockDgApi.get(path!.shipment_id));
  defineMockOp("put_dg_declaration", async ({ path, body, ifMatch }) => (await mockDgApi.save(path!.shipment_id, body!, { ifMatch })).data);
}
