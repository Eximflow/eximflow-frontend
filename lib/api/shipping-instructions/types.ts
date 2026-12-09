import type { Schema } from "@/lib/api/core/typed";

export type ShippingInstructionsSend = Schema<"ShippingInstructionsSend">;
/** ShippingInstructionsSend with `channel` (email) and `confirm_first_contact` (false) optional. */
export type ShippingInstructionsSendInput = Omit<ShippingInstructionsSend, "channel" | "confirm_first_contact"> & Partial<Pick<ShippingInstructionsSend, "channel" | "confirm_first_contact">>;
export type OutboundMessage = Schema<"OutboundMessageRead">;
export type MessageChannel = Schema<"MessageChannel">;
export type GeneratedDocument = Schema<"GeneratedDocumentRead">;
export type BlForm = Schema<"BlForm">;
export type FreightTerms = Schema<"FreightTerms">;
export type TransportDocumentType = Schema<"TransportDocumentType">;

/** The editable shipping-instructions draft (SHP-13): `get_shipping_instructions` / `put_shipping_instructions`. */
export type SiCargoRow = Schema<"SiCargoRow">;
export type SiContainerRow = Schema<"SiContainerRow">;

/** draft: edited since the last document; drafted: the document matches; sent: sent to the forwarder. */
export type ShippingInstructions = Schema<"ShippingInstructionsRead">;
export type SiStatus = ShippingInstructions["status"];

/** What a person may change (PUT body). Cargo and containers come from the shipment and aren't edited here. */
export type ShippingInstructionsWrite = Schema<"ShippingInstructionsWrite">;

/** The SI fields a person can edit (also the keys of `edited_fields`). */
export const SI_EDITABLE_FIELDS = [
  "shipper",
  "consignee",
  "notify",
  "also_notify",
  "transport_document_type",
  "bl_form",
  "originals_count",
  "copies_count",
  "freight_terms",
  "freight_payable_at",
  "place_of_receipt",
  "place_of_delivery",
  "shipping_marks",
  "lc_clauses",
  "special_instructions",
] as const satisfies readonly (keyof ShippingInstructionsWrite)[];

export type SiEditableField = (typeof SI_EDITABLE_FIELDS)[number];
