import { beforeEach, describe, expect, it } from "vitest";
import { resetShipmentOps, containersRead, opsOf } from "@/lib/api/shipment-ops/state";
import { shipmentContext } from "@/lib/api/shipment-ops/context";
import { SHIPMENT_IDS } from "@/lib/api/shipment-ops/fixtures";
import { currentBooking } from "@/lib/api/bookings/logic";
import { applySiWrite, buildSiPrefill, canSendSi, defaultSubject, editedFields, siDocumentStale, siIssues } from "../logic";
import type { ShippingInstructions } from "../types";

beforeEach(() => resetShipmentOps());

function prefill(id: string) {
  const s = shipmentContext(id);
  const d = opsOf(id);
  return { s, p: buildSiPrefill({ shipment: s, booking: currentBooking(d.bookings), containers: containersRead(d) }) };
}

function asSi(p: ReturnType<typeof prefill>["p"], over: Partial<ShippingInstructions> = {}): ShippingInstructions {
  return { ...p, version: 1, status: "drafted", edited_fields: [], document_id: "d1", generated_document_id: "g1", doc_number: "SI/1", drafted_version: 1, sent_message_id: null, sent_at: null, updated_at: "", ...over };
}

describe("SI pre-fill (SHP-13)", () => {
  it("open account: consignee and notify are the buyer, straight BL, booking and containers filled", () => {
    const { p } = prefill(SHIPMENT_IDS.s0418);
    expect(p.consignee).toContain("Demo Chemie Handel GmbH");
    expect(p).toMatchObject({ transport_document_type: "BL", bl_form: "straight", originals_count: 3, freight_terms: "prepaid", freight_payable_at: "Nhava Sheva", booking_number: "62184097", vessel_name: "Northern Star", port_of_discharge: "Hamburg (DEHAM)" });
    expect(p.containers).toHaveLength(2);
    expect(p.containers[0]).toMatchObject({ packages: 40, gross_weight: "7800.0000" });
    expect(p.shipping_marks).toContain("UN 1173");
  });

  it("under an LC the consignee, BL form, originals and clauses follow the credit", () => {
    const { p } = prefill(SHIPMENT_IDS.s0415);
    expect(p.consignee).toBe("To the order of Demo Nordbank Hamburg AG");
    expect(p).toMatchObject({ bl_form: "order", originals_count: 3, lc_number: "LC/NBH/2026/0193" });
    expect(p.lc_clauses).toMatch(/Full set of 3\/3/);
  });

  it("air shipments take an AWB without BL form or originals", () => {
    const { p } = prefill(SHIPMENT_IDS.s0431);
    expect(p).toMatchObject({ transport_document_type: "AWB", bl_form: null, originals_count: null, containers: [] });
  });

  it("FOB freight is collect, payable at destination", () => {
    const { p } = prefill(SHIPMENT_IDS.s0421);
    expect(p).toMatchObject({ freight_terms: "collect", freight_payable_at: "Savannah" });
  });
});

describe("SI edits and readiness", () => {
  it("tracks edited fields and clears BL form for non-BL documents", () => {
    const { p } = prefill(SHIPMENT_IDS.s0418);
    const next = applySiWrite(asSi(p), { consignee: "To order", transport_document_type: "AWB" });
    expect(next.bl_form).toBeNull();
    expect(editedFields(next, p)).toEqual(["consignee", "transport_document_type", "bl_form"]);
  });

  it("blocks sending without a drafted current document; warns on seals and VGM", () => {
    const { s, p } = prefill(SHIPMENT_IDS.s0418);
    const issues = siIssues(asSi(p, { document_id: null }), s);
    expect(issues.filter((i) => i.blocking).map((i) => i.code)).toEqual(["not_drafted"]);
    expect(issues.map((i) => i.code)).toEqual(expect.arrayContaining(["seals_missing", "vgm_missing"]));
    expect(canSendSi(issues)).toBe(false);
    expect(siDocumentStale(asSi(p, { version: 2, drafted_version: 1 }))).toBe(true);
    expect(canSendSi(siIssues(asSi(p), s))).toBe(true);
  });

  it("to-order consignee needs a notify party; LC disagreements are warnings", () => {
    const { s, p } = prefill(SHIPMENT_IDS.s0415);
    const issues = siIssues(asSi(p, { notify: null, originals_count: 2, bl_form: "straight" }), s);
    expect(issues.find((i) => i.code === "notify_required")?.blocking).toBe(true);
    expect(issues.filter((i) => !i.blocking).map((i) => i.code)).toEqual(expect.arrayContaining(["lc_originals", "lc_bl_form"]));
  });

  it("writes the backend's default subject", () => {
    expect(defaultSubject("EXP-0418", "62184097")).toBe("Shipping instructions: EXP-0418 / booking 62184097");
    expect(defaultSubject("EXP-0418", null)).toBe("Shipping instructions: EXP-0418");
  });
});
