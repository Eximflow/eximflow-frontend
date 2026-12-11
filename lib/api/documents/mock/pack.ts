/**
 * What the demo refuses when a pack document is drafted (new document types): each refusal is read off the
 * shipment's own data, as the API reads it off the records, so the demo agrees with itself.
 */
import type { ComposeDocType } from "../types";
import type { ShipmentSpec } from "./world";

/** The code the API answers with, or null when the shipment has what the document needs. */
export function packRefusal(s: ShipmentSpec, type: ComposeDocType, purpose?: string | null): string | null {
  switch (type) {
    case "SLI":
      return !s.forwarder && !s.carrier ? "forwarder_required" : null;
    case "CUSTOMS_INV":
      // MOCK: the backend sends no `unvalued_lines` code yet (backend ask pending); the frontend maps it ahead of it.
      return s.lines.some((l) => !l.amount) ? "unvalued_lines" : null;
    case "NWPD": {
      const material = s.packing_material === undefined ? "no_wood" : s.packing_material;
      return material === null || material === "bulk" ? "packing_material_required" : null;
    }
    case "NON_HAZ":
      return s.lines.some((l) => l.dg) ? "dangerous_goods_present" : null;
    case "CB_AUTH":
      return s.customs_broker === null ? "customs_broker_required" : null;
    case "AD_LETTER":
      if (purpose === "irm_realisation") return s.remittance_allocated === false ? "no_remittance_allocated" : null;
      return s.shipping_bill === null ? "shipping_bill_required" : null;
    default:
      return null;
  }
}

export const PACK_REFUSAL_TEXT: Record<string, string> = {
  forwarder_required: "Name the forwarder or book a carrier before drafting the shipper's letter of instruction.",
  unvalued_lines: "A line has no amount. Price every line before drafting this document.",
  packing_material_required: "Set the shipment's packing material (wood treated to ISPM 15, or no wood) before drafting the wood packaging declaration.",
  dangerous_goods_present: "A line carries dangerous-goods data, so a non-hazardous cargo declaration can't be drafted. Draft the dangerous goods declaration instead.",
  customs_broker_required: "Name the customs broker on the shipment before drafting the letter of authority.",
  shipping_bill_required: "Enter the shipping bill number on the shipment before drafting this letter.",
  no_remittance_allocated: "No inward remittance is allocated to this shipment yet. Allocate one before drafting the realisation letter.",
};
