/**
 * Mock adapters for the three real draft operations (`list_ai_draft_kinds`, `create_ai_draft`,
 * `record_ai_draft_outcome`): synthetic, backend-shaped data and the backend's 403/404/409/422 rules.
 */
import { defineMockOp, type OpResult } from "@/lib/api/core/ops";
import type { Schema } from "@/lib/api/core/typed";
import { mockError, mockResponse } from "@/lib/api/core/mock";
import { mockActor, requireAi, requireCostAccess, requirePermission, validationError } from "@/lib/api/ai-admin/mock-gates";
import { newUuid } from "@/lib/api/ai-admin/ids";
import { addDays, dayKey } from "@/lib/dates";
import { isFilledValue } from "./paths";

type Kind = "quotation" | "party" | "contact" | "message" | "sales_order" | "purchase_order" | "product" | "company_profile" | "registration" | "credit_note" | "price_list" | "shipment_booking" | "packing_list" | "product_dg" | "party_document_requirements" | "cost_sheet" | "counter_offer";

/**
 * The permission that saves each kind's form, and so the one that drafts it (backend #879, `KindSpec.permission`).
 * Every backend kind is here, not only the ones this mock drafts. Mock mode and tests only: the screens never read it.
 */
export const DRAFT_KIND_PERMISSION: Record<Schema<"DraftKind">, string> = {
  quotation: "trade:write",
  message: "trade:write",
  sales_order: "trade:write",
  purchase_order: "trade:write",
  shipment_booking: "trade:write",
  packing_list: "trade:write",
  cost_sheet: "trade:write",
  counter_offer: "trade:write",
  party: "master:write",
  contact: "master:write",
  product: "master:write",
  product_dg: "master:write",
  party_document_requirements: "master:write",
  price_list: "master:write",
  credit_note: "finance:write",
  lc_application: "finance:write",
  registration: "settings:manage",
  company_profile: "settings:manage",
};
/** The routes' gate: any one of these may ask for the list and draft (some kind). Keep in step with `DRAFT_PERMISSIONS` in form-drafts.ts (not imported: form-drafts.ts imports this file). */
const ANY_DRAFT_PERMISSION = ["trade:write", "finance:write", "master:write", "settings:manage"];

type Field = OpResult<"create_ai_draft">["fields"][number];
type Missing = OpResult<"create_ai_draft">["missing"][number];
type Evidence = Field["evidence"][number];

// The price list fixture's catalogue ids, written out so this file does not import the products fixtures (they would load with every
// Draft with AI page). They equal pid(4) and pid(5) of lib/api/products/fixtures.ts: a test holds them to that. The backend sets a
// product line's `display` to the product name only.
export const PRICE_LIST_PRODUCT_1 = "00000011-0000-7000-8000-000000000004";
export const PRICE_LIST_PRODUCT_2 = "00000011-0000-7000-8000-000000000005";

const KINDS: OpResult<"list_ai_draft_kinds"> = [
  {
    kind: "quotation",
    label: "Quotation",
    fields: [
      { path: "customer_id", label: "Customer" },
      { path: "requirement_id", label: "Enquiry" },
      { path: "currency", label: "Currency" },
      { path: "incoterm", label: "Incoterm" },
      { path: "incoterm_place", label: "Named place" },
      { path: "valid_until", label: "Valid until" },
      { path: "payment_terms", label: "Payment terms" },
      { path: "lines.*.product_id", label: "Product" },
      { path: "lines.*.description", label: "Description" },
      { path: "lines.*.quantity", label: "Quantity" },
      { path: "lines.*.unit", label: "Unit" },
      { path: "lines.*.packing", label: "Packing" },
      { path: "lines.*.unit_price", label: "Unit price" },
      { path: "lines.*.price_source", label: "Price source" },
      { path: "lines.*.price_source_ref", label: "Price source reference" },
    ],
  },
  {
    kind: "party",
    label: "Party",
    fields: [
      { path: "legal_name", label: "Legal name" },
      { path: "display_name", label: "Display name" },
      { path: "country", label: "Country" },
      { path: "website", label: "Website" },
      { path: "tax_ids.*.type", label: "Registration type" },
      { path: "tax_ids.*.value", label: "Registration number" },
      { path: "email_domains.*", label: "Email domain" },
    ],
  },
  {
    kind: "contact",
    label: "Contact",
    fields: [
      { path: "name", label: "Name" },
      { path: "title", label: "Title" },
      { path: "email", label: "Email" },
      { path: "phone", label: "Phone" },
      { path: "whatsapp", label: "WhatsApp" },
    ],
  },
  {
    kind: "message",
    label: "Message",
    fields: [
      { path: "subject", label: "Subject" },
      { path: "body", label: "Message" },
    ],
  },
  // --- 259 sales_order, purchase_order
  {
    kind: "sales_order",
    label: "Sales order",
    fields: [
      { path: "customer_id", label: "Customer" },
      { path: "customer_po_number", label: "Buyer PO number" },
      { path: "customer_po_date", label: "Buyer PO date" },
      { path: "latest_ship_date", label: "Latest ship date" },
      { path: "currency", label: "Currency" },
      { path: "incoterm", label: "Incoterm" },
      { path: "incoterm_place", label: "Named place" },
      { path: "payment_terms", label: "Payment terms" },
      { path: "lines.*.product_id", label: "Product" },
      { path: "lines.*.description", label: "Description" },
      { path: "lines.*.quantity", label: "Quantity" },
      { path: "lines.*.unit", label: "Unit" },
      { path: "lines.*.packing", label: "Packing" },
      { path: "lines.*.unit_price", label: "Unit price" },
    ],
  },
  {
    kind: "purchase_order",
    label: "Purchase order",
    fields: [
      { path: "supplier_id", label: "Supplier" },
      { path: "sales_order_id", label: "Sales order" },
      { path: "order_date", label: "Order date" },
      { path: "cargo_ready_date", label: "Cargo ready" },
      { path: "currency", label: "Currency" },
      { path: "incoterm", label: "Incoterm" },
      { path: "incoterm_place", label: "Named place" },
      { path: "payment_terms", label: "Payment terms" },
      { path: "lines.*.product_id", label: "Product" },
      { path: "lines.*.description", label: "Description" },
      { path: "lines.*.quantity", label: "Quantity" },
      { path: "lines.*.unit", label: "Unit" },
      { path: "lines.*.packing", label: "Packing" },
      { path: "lines.*.unit_price", label: "Unit price" },
    ],
  },
  // --- end 259
  // --- 260 product, company_profile, registration
  {
    kind: "product",
    label: "Product",
    fields: [
      { path: "name", label: "Name" },
      { path: "sku", label: "SKU" },
      { path: "description", label: "Description" },
      { path: "unit", label: "Unit" },
      { path: "origin_country", label: "Country of origin" },
      { path: "default_packing", label: "Default packing" },
      { path: "technical_name", label: "Technical name" },
      { path: "cas_number", label: "CAS number" },
      { path: "grade", label: "Grade" },
      { path: "customs_description", label: "Customs description" },
      { path: "net_weight_per_unit", label: "Net weight per unit" },
      { path: "weight_unit", label: "Weight unit" },
      { path: "hs_code", label: "HS code" },
      { path: "hs_country", label: "HS code country" },
    ],
  },
  {
    kind: "company_profile",
    label: "Company profile",
    fields: [
      { path: "legal_name", label: "Legal name" },
      { path: "trade_name", label: "Trade name" },
      { path: "registered_address.line1", label: "Address line 1" },
      { path: "registered_address.line2", label: "Address line 2" },
      { path: "registered_address.city", label: "City" },
      { path: "registered_address.region", label: "State or region" },
      { path: "registered_address.postal_code", label: "Postal code" },
      { path: "registered_address.country", label: "Country" },
    ],
  },
  {
    kind: "registration",
    label: "Registration",
    fields: [
      { path: "type_code", label: "Registration type" },
      { path: "number", label: "Registration number" },
      { path: "country", label: "Country" },
      { path: "issuer", label: "Issuer" },
      { path: "valid_from", label: "Valid from" },
      { path: "valid_to", label: "Valid to" },
      { path: "document_id", label: "Certificate" },
    ],
  },
  // --- end 260
  // --- 365 credit_note (the invoice note dialog) and price_list (the editor's header and lines)
  {
    kind: "credit_note",
    label: "Credit or debit note",
    fields: [
      { path: "kind", label: "Kind" },
      { path: "amount", label: "Amount" },
      { path: "tax_amount", label: "Tax amount" },
      { path: "reason", label: "Reason" },
      { path: "note_date", label: "Note date" },
    ],
  },
  {
    kind: "price_list",
    label: "Price list",
    fields: [
      { path: "name", label: "Name" },
      { path: "currency", label: "Currency" },
      { path: "incoterm", label: "Incoterm" },
      { path: "incoterm_place", label: "Named place" },
      { path: "valid_from", label: "Valid from" },
      { path: "valid_to", label: "Valid to" },
      { path: "lines.*.product_id", label: "Product" },
      { path: "lines.*.description", label: "Description" },
      { path: "lines.*.unit", label: "Unit" },
      { path: "lines.*.moq", label: "Minimum order" },
      { path: "lines.*.unit_price", label: "Unit price" },
    ],
  },
  // --- end 365
  // --- 261 shipment_booking, packing_list, product_dg, party_document_requirements (the totals, marine pollutant, level, stage, provider and conditions are never offered)
  {
    kind: "shipment_booking",
    label: "Shipment booking",
    fields: [
      { path: "booking_number", label: "Booking number" },
      { path: "booking_request_ref", label: "Booking request reference" },
      { path: "vessel_name", label: "Vessel" },
      { path: "vessel_imo", label: "IMO number" },
      { path: "voyage_no", label: "Voyage" },
      { path: "service_code", label: "Service" },
      { path: "etd", label: "ETD" },
      { path: "eta", label: "ETA" },
      { path: "si_cutoff", label: "SI cut-off" },
      { path: "vgm_cutoff", label: "VGM cut-off" },
      { path: "doc_cutoff", label: "Document cut-off" },
      { path: "cy_cutoff", label: "CY cut-off" },
      { path: "dg_cutoff", label: "DG cut-off" },
      { path: "empty_pickup_depot", label: "Empty pick-up depot" },
      { path: "free_days_origin", label: "Free days at origin" },
      { path: "free_days_destination", label: "Free days at destination" },
      { path: "carrier_id", label: "Carrier" },
      { path: "forwarder_id", label: "Forwarder" },
    ],
  },
  {
    kind: "packing_list",
    label: "Packing list",
    fields: [
      { path: "packages.*.shipment_line_id", label: "Shipment line" },
      { path: "packages.*.package_from", label: "Packages from" },
      { path: "packages.*.package_to", label: "Packages to" },
      { path: "packages.*.package_type", label: "Package type" },
      { path: "packages.*.marks", label: "Marks" },
      { path: "packages.*.batch", label: "Batch" },
      { path: "packages.*.quantity_per_package", label: "Quantity per package" },
      { path: "packages.*.quantity_unit", label: "Quantity unit" },
      { path: "packages.*.net_weight_per_package", label: "Net weight per package" },
      { path: "packages.*.gross_weight_per_package", label: "Gross weight per package" },
      { path: "packages.*.weight_unit", label: "Weight unit" },
      { path: "packages.*.length", label: "Length" },
      { path: "packages.*.width", label: "Width" },
      { path: "packages.*.height", label: "Height" },
      { path: "packages.*.dimension_unit", label: "Dimension unit" },
      { path: "shipping_marks", label: "Shipping marks" },
    ],
  },
  {
    kind: "product_dg",
    label: "Dangerous goods",
    fields: [
      { path: "un_number", label: "UN number" },
      { path: "proper_shipping_name", label: "Proper shipping name" },
      { path: "imdg_class", label: "IMDG class" },
      { path: "subsidiary_risks.*", label: "Subsidiary risk" },
      { path: "packing_group", label: "Packing group" },
      { path: "flash_point_c", label: "Flash point (\u00b0C)" },
      { path: "ems", label: "EmS" },
    ],
  },
  {
    kind: "party_document_requirements",
    label: "Document requirement",
    fields: [
      { path: "document_type_code", label: "Document" },
      { path: "originals", label: "Originals" },
      { path: "copies", label: "Copies" },
      { path: "legalisation", label: "Legalisation" },
      { path: "wording", label: "Required wording" },
      { path: "labelling", label: "Labelling" },
      { path: "lead_time_days", label: "Lead time (days)" },
      { path: "notes", label: "Notes" },
    ],
  },
  // --- end 261
  // --- 485 cost_sheet (lines only: never margin, incoterm, elements, FX, incentives or target price) and counter_offer (never the received date or channel)
  {
    kind: "cost_sheet",
    label: "Cost sheet",
    fields: [
      { path: "lines.*.quotation_line_id", label: "Quotation line" },
      { path: "lines.*.description", label: "Description" },
      { path: "lines.*.unit_cost", label: "Unit cost" },
      { path: "lines.*.packing_cost", label: "Packing cost" },
      { path: "lines.*.cost_currency", label: "Cost currency" },
    ],
  },
  {
    kind: "counter_offer",
    label: "Buyer's response",
    fields: [
      { path: "note", label: "Note" },
      { path: "lines.*.line_id", label: "Quotation line" },
      { path: "lines.*.description", label: "Description" },
      { path: "lines.*.decision", label: "Decision" },
      { path: "lines.*.counter_unit_price", label: "Counter price" },
      { path: "lines.*.counter_quantity", label: "Counter quantity" },
      { path: "lines.*.note", label: "Line note" },
    ],
  },
  // --- end 485
];

type Src = { label: string; make: (quote: string) => Omit<Evidence, "verified"> };

const f = (path: string, label: string, value: string, confidence: number, quote: string, extra: Partial<Field> = {}): Omit<Field, "evidence"> & { quote: string } => ({ path, label, value, confidence, quote, display: null, reasoning: null, from_source: false, ...extra });

const FIXTURES: Record<Kind, { fields: ReturnType<typeof f>[]; missing: Missing[] }> = {
  quotation: {
    fields: [
      f("incoterm_place", "Named place", "Hamburg", 0.95, "please quote CIF Hamburg"),
      f("valid_until", "Valid until", new Date(Date.now() + 14 * 86_400_000).toISOString().slice(0, 10), 0.9, "valid for 14 days"),
      f("payment_terms", "Payment terms", "30% advance, balance against documents", 0.82, "30% advance, balance against documents"),
      f("lines.0.description", "Description", "Guar gum powder", 0.96, "Guar gum powder, 200 mesh"),
      f("lines.0.quantity", "Quantity", "18.400", 0.93, "approx. 18.4 MT net", { display: "18.400 MT" }),
      f("lines.0.unit", "Unit", "MT", 0.95, "approx. 18.4 MT net"),
    ],
    missing: [{ path: "lines.0.unit_price", label: "Unit price", reason: "no_list_price" }],
  },
  party: {
    fields: [
      f("legal_name", "Legal name", "Demo Harbor Imports Inc.", 0.97, "Demo Harbor Imports Inc. · Long Beach, CA"),
      f("country", "Country", "US", 0.95, "Long Beach, CA 90802", { display: "United States" }),
      f("website", "Website", "demo-harbor.example", 0.88, "www.demo-harbor.example"),
      f("tax_ids.0.type", "Registration type", "EIN", 0.86, "EIN 84-2219031"),
      f("tax_ids.0.value", "Registration number", "84-2219031", 0.86, "EIN 84-2219031"),
      f("email_domains.0", "Email domain", "demo-harbor.example", 0.98, "dana@demo-harbor.example"),
    ],
    missing: [{ path: "display_name", label: "Display name", reason: "not_stated" }],
  },
  contact: {
    fields: [
      f("name", "Name", "Dana Whitfield", 0.98, "Dana Whitfield"),
      f("title", "Title", "Purchasing manager", 0.9, "Purchasing manager"),
      f("email", "Email", "dana@demo-harbor.example", 0.99, "dana@demo-harbor.example"),
      f("phone", "Phone", "+1 562 555 0147", 0.87, "T +1 562 555 0147"),
    ],
    missing: [{ path: "whatsapp", label: "WhatsApp", reason: "not_stated" }],
  },
  message: {
    fields: [
      f("subject", "Subject", "Shipment SH-26-0412: documents attached", 0.9, "documents for shipment SH-26-0412"),
      f("body", "Message", "Dear Dana,\n\nPlease find the shipping documents for SH-26-0412 attached. The vessel departs on the date in the booking confirmation.\n\nKind regards", 0.92, "documents for shipment SH-26-0412"),
    ],
    missing: [],
  },
  // --- 259 sales_order, purchase_order (synthetic; a price is never read from the source text)
  sales_order: {
    fields: [
      f("customer_po_number", "Buyer PO number", "PO-4471-26", 0.97, "Purchase Order No. PO-4471-26"),
      f("customer_po_date", "Buyer PO date", new Date(Date.now() - 5 * 86_400_000).toISOString().slice(0, 10), 0.93, "dated 5 days ago"),
    ],
    missing: [],
  },
  purchase_order: {
    fields: [
      f("cargo_ready_date", "Cargo ready", new Date(Date.now() + 30 * 86_400_000).toISOString().slice(0, 10), 0.9, "ready in 30 days"),
      f("incoterm", "Incoterm", "FOB", 0.94, "FOB Kandla"),
      f("incoterm_place", "Named place", "Kandla", 0.94, "FOB Kandla"),
      f("payment_terms", "Payment terms", "30 days from invoice", 0.85, "30 days"),
      f("lines.0.description", "Description", "Sorbitol 70%, 250 kg drums", 0.95, "Sorbitol 70% 18,000 KGM in 250 kg drums"),
      f("lines.0.quantity", "Quantity", "18000", 0.96, "18,000 KGM", { display: "18,000 KGM" }),
      f("lines.0.unit", "Unit", "KGM", 0.95, "18,000 KGM"),
      f("lines.0.packing", "Packing", "250 kg drum", 0.92, "250 kg drums"),
    ],
    missing: [
      { path: "supplier_id", label: "Supplier", reason: "supplier_required" },
      { path: "lines.0.product_id", label: "Product", reason: "no_catalogue_match" },
      { path: "lines.0.unit_price", label: "Unit price", reason: "no_cost_price" },
    ],
  },
  // --- end 259
  // --- 260 synthetic. The HS code is a suggestion (confidence at most 0.7, other candidates in the reasoning) and is never
  // pre-ticked; is_dg is never offered; a registration's document_id is added by the handler from the source document.
  product: {
    fields: [
      f("name", "Name", "Sorbitol 70% Solution", 0.97, "Sorbitol 70% Solution"),
      f("technical_name", "Technical name", "D-glucitol", 0.92, "D-glucitol (sorbitol), 70% w/w"),
      f("grade", "Grade", "Technical", 0.9, "Grade: technical"),
      f("origin_country", "Country of origin", "IN", 0.93, "Made in India", { display: "India" }),
      f("hs_code", "HS code", "29054400", 0.7, "Sorbitol solution named in the sheet", { display: "2905.44.00 \u2014 D-glucitol (sorbitol)", reasoning: "Sorbitol solution named in the sheet. Also possible: 3824.60.00" }),
      f("hs_country", "HS code country", "IN", 0.7, "Made in India", { display: "India", reasoning: "The HS code follows the country of origin." }),
    ],
    missing: [
      { path: "sku", label: "SKU", reason: "not_stated" },
      { path: "cas_number", label: "CAS number", reason: "evidence_not_found" },
    ],
  },
  company_profile: {
    fields: [
      f("legal_name", "Legal name", "Demo Harbour Spice Exports Private Limited", 0.97, "Demo Harbour Spice Exports Private Limited"),
      f("trade_name", "Trade name", "Demo Harbour Spice", 0.9, "Demo Harbour Spice"),
      f("registered_address.line1", "Address line 1", "Plot 14, GIDC Estate", 0.94, "Plot 14, GIDC Estate"),
      f("registered_address.city", "City", "Vadodara", 0.96, "Vadodara 390010"),
      f("registered_address.region", "State or region", "Gujarat", 0.9, "Vadodara 390010, Gujarat"),
      f("registered_address.postal_code", "Postal code", "390010", 0.95, "Vadodara 390010"),
      f("registered_address.country", "Country", "IN", 0.92, "Gujarat, India", { display: "India" }),
    ],
    missing: [{ path: "registered_address.line2", label: "Address line 2", reason: "not_stated" }],
  },
  registration: {
    fields: [
      f("type_code", "Registration type", "IEC", 0.95, "IEC : 0512345678", { display: "Importer-Exporter Code (IEC)" }),
      f("number", "Registration number", "0512345678", 0.96, "IEC : 0512345678"),
      f("country", "Country", "IN", 0.93, "Directorate General of Foreign Trade, India", { display: "India" }),
      f("issuer", "Issuer", "Directorate General of Foreign Trade", 0.9, "Directorate General of Foreign Trade"),
      f("valid_from", "Valid from", "2019-04-12", 0.88, "Date of issue: 12-04-2019"),
    ],
    missing: [{ path: "valid_to", label: "Valid to", reason: "not_stated" }],
  },
  // --- end 260
  // --- 365 an amount read from the source is `from_source` and its confidence is capped at 0.7 (backend AMOUNT_CONFIDENCE_CAP):
  // it is never pre-ticked. The kind and the date are not amounts.
  credit_note: {
    fields: [
      f("kind", "Kind", "credit", 0.95, "CREDIT NOTE", { display: "Credit note" }),
      f("amount", "Amount", "1240.50", 0.7, "Credit amount: 1,240.50", { from_source: true }),
      f("tax_amount", "Tax amount", "198.00", 0.7, "of which tax 198.00", { from_source: true }),
      f("reason", "Reason", "Short shipment: 2 cartons not received", 0.9, "2 cartons not received"),
      f("note_date", "Note date", addDays(dayKey(Date.now()), -2), 0.88, "Date: two days ago"),
    ],
    missing: [],
  },
  price_list: {
    fields: [
      f("name", "Name", "Spice price list Q1", 0.95, "Spice price list Q1"),
      f("currency", "Currency", "USD", 0.93, "All prices in USD"),
      f("incoterm", "Incoterm", "FOB", 0.94, "FOB Mundra"),
      f("incoterm_place", "Named place", "Mundra", 0.94, "FOB Mundra"),
      f("valid_from", "Valid from", addDays(dayKey(Date.now()), 7), 0.85, "valid from next week"),
      f("lines.0.product_id", "Product", PRICE_LIST_PRODUCT_1, 0.92, "Black pepper 550 GL", { display: "Black pepper 550 GL" }),
      f("lines.0.description", "Description", "Black pepper 550 GL", 0.92, "Black pepper 550 GL"),
      f("lines.0.unit", "Unit", "KGM", 0.9, "per kg"),
      f("lines.0.moq", "Minimum order", "500", 0.88, "MOQ 500 kg"),
      f("lines.0.unit_price", "Unit price", "6.20", 0.7, "6.20 / kg", { from_source: true }),
      f("lines.1.product_id", "Product", PRICE_LIST_PRODUCT_2, 0.9, "Green cardamom 8 mm", { display: "Green cardamom 8 mm bold" }),
      f("lines.1.description", "Description", "Green cardamom 8 mm bold", 0.9, "Green cardamom 8 mm"),
      f("lines.1.unit", "Unit", "KGM", 0.9, "per kg"),
      f("lines.1.unit_price", "Unit price", "24.80", 0.7, "24.80 / kg", { from_source: true }),
    ],
    missing: [],
  },
  // --- end 365
  // --- 261 synthetic. Cut-offs are UTC (the server read them in the port's zone: Nhava Sheva is +05:30). The packing rows
  // disagree with the total the source states (600 kg); the editor computes its own totals. A packing row's shipment line is
  // filled from the subject shipment by the handler (row 0 only: row 1 has none). A flash point in \u00b0F arrives converted.
  shipment_booking: {
    fields: [
      f("booking_number", "Booking number", "4471209", 0.98, "Booking 4471209"),
      f("vessel_name", "Vessel", "NORTHERN JADE", 0.96, "MV NORTHERN JADE"),
      f("voyage_no", "Voyage", "612E", 0.95, "V. 612E"),
      // Relative to the workspace day, at fixed UTC times: 06:30Z is 12:00 and 04:30Z is 10:00 at Nhava Sheva (+05:30).
      f("etd", "ETD", `${addDays(dayKey(Date.now()), 5)}T12:30:00Z`, 0.9, "ETD 18:00"),
      f("si_cutoff", "SI cut-off", `${addDays(dayKey(Date.now()), 2)}T06:30:00Z`, 0.92, "SI cut-off 12:00"),
      f("vgm_cutoff", "VGM cut-off", `${addDays(dayKey(Date.now()), 3)}T04:30:00Z`, 0.92, "VGM 10:00"),
    ],
    missing: [
      { path: "doc_cutoff", label: "Document cut-off", reason: "ambiguous_date" },
      { path: "vessel_imo", label: "IMO number", reason: "not_stated" },
    ],
  },
  packing_list: {
    fields: [
      f("packages.0.package_from", "Packages from", "1", 0.95, "Cartons 1-20"),
      f("packages.0.package_to", "Packages to", "20", 0.95, "Cartons 1-20"),
      f("packages.0.package_type", "Package type", "BX", 0.93, "20 BX x 25 kg net / 26 kg gross, total 600 kg"),
      f("packages.0.net_weight_per_package", "Net weight per package", "25", 0.94, "20 BX x 25 kg net / 26 kg gross, total 600 kg"),
      f("packages.0.gross_weight_per_package", "Gross weight per package", "26", 0.94, "20 BX x 25 kg net / 26 kg gross, total 600 kg"),
      f("packages.0.weight_unit", "Weight unit", "KGM", 0.9, "25 kg net"),
      f("packages.1.package_from", "Packages from", "21", 0.9, "Cartons 21-30"),
      f("packages.1.package_to", "Packages to", "30", 0.9, "Cartons 21-30"),
      f("packages.1.package_type", "Package type", "BX", 0.9, "Cartons 21-30"),
      f("packages.1.net_weight_per_package", "Net weight per package", "12.5", 0.9, "10 BX x 12.5 kg net"),
      f("packages.1.gross_weight_per_package", "Gross weight per package", "13", 0.9, "10 BX x 12.5 kg net"),
      f("shipping_marks", "Shipping marks", "MERIDIAN / HAMBURG / 1-30", 0.9, "Marks: MERIDIAN / HAMBURG / 1-30"),
    ],
    missing: [{ path: "packages.1.shipment_line_id", label: "Shipment line", reason: "no_shipment_line" }],
  },
  product_dg: {
    fields: [
      f("un_number", "UN number", "1219", 0.98, "UN 1219"),
      f("proper_shipping_name", "Proper shipping name", "ISOPROPANOL", 0.96, "ISOPROPANOL (ISOPROPYL ALCOHOL)"),
      f("imdg_class", "IMDG class", "3", 0.97, "Class 3"),
      f("packing_group", "Packing group", "II", 0.95, "Packing group II"),
      f("flash_point_c", "Flash point (\u00b0C)", "22.8", 0.88, "Flash point: 73 \u00b0F (closed cup)", { reasoning: "Converted from 73 \u00b0F." }),
      f("ems", "EmS", "F-E, S-D", 0.84, "EmS F-E, S-D"),
    ],
    missing: [{ path: "subsidiary_risks.0", label: "Subsidiary risk", reason: "not_stated" }],
  },
  party_document_requirements: {
    fields: [
      f("document_type_code", "Document", "COO", 0.93, "Certificate of origin, 3 originals legalised by chamber", { display: "Certificate of origin (COO)" }),
      f("originals", "Originals", "3", 0.95, "3 originals"),
      f("copies", "Copies", "2", 0.9, "plus 2 copies"),
      f("legalisation", "Legalisation", "chamber_of_commerce", 0.9, "legalised by chamber"),
      f("wording", "Required wording", "Goods are of Indian origin", 0.86, "stating \u201cGoods are of Indian origin\u201d"),
      f("lead_time_days", "Lead time (days)", "5", 0.8, "allow 5 days"),
    ],
    missing: [{ path: "labelling", label: "Labelling", reason: "not_stated" }],
  },
  // --- end 261
  // --- 485 drafted from the subject quotation's own lines by the handler (the line ids are real records)
  cost_sheet: { fields: [], missing: [] },
  counter_offer: { fields: [], missing: [] },
  // --- end 485
};

interface Offered {
  count: number;
  decided: boolean;
  kind: string;
}
const drafts = new Map<string, Offered>();
const outcomes: { draft_id: string; status: "saved" | "discarded"; kept: string[]; changed: string[] }[] = [];

/** Outcomes the mock has accepted (tests). */
export function mockDraftOutcomes() {
  return outcomes.map((o) => ({ ...o }));
}

/** Forget every draft and put the three handlers back (a test may have replaced one). */
export function resetDraftMock(): void {
  drafts.clear();
  outcomes.length = 0;
  if (registered) defineHandlers();
}

function filled(obj: unknown, path: string): boolean {
  let cur: unknown = obj;
  for (const part of path.split(".")) {
    if (cur === null || cur === undefined || typeof cur !== "object") return false;
    cur = (cur as Record<string, unknown>)[part];
  }
  return isFilledValue(cur);
}

const SUBJECTS = new Set(["requirement", "document", "party", "quotation"]);
// --- 259 per-kind subjects (the backend's _KIND_SUBJECTS): a sales_order draft starts from a quotation, a purchase_order draft from a sales order
const KIND_SUBJECTS: Partial<Record<Kind, Set<string>>> = { sales_order: new Set(["quotation", "party", "document"]), purchase_order: new Set(["sales_order", "party", "document"]) };
// --- end 259
// --- 260 product and registration start from a document or nothing; a company profile has no subject
KIND_SUBJECTS.product = new Set(["document"]);
KIND_SUBJECTS.registration = new Set(["document"]);
KIND_SUBJECTS.company_profile = new Set();
// --- end 260
// --- 365 credit_note starts from the invoice or a document; a price list from a document or nothing
KIND_SUBJECTS.credit_note = new Set(["invoice", "document", "payment"]);
KIND_SUBJECTS.price_list = new Set(["document"]);
// --- end 365
// --- 261 the subject type is fixed per kind (the backend does not require one)
KIND_SUBJECTS.shipment_booking = new Set(["shipment"]);
KIND_SUBJECTS.packing_list = new Set(["shipment"]);
KIND_SUBJECTS.product_dg = new Set(["product"]);
KIND_SUBJECTS.party_document_requirements = new Set(["party"]);
// --- end 261
// --- 485 a cost sheet or a buyer response starts from the quotation or a document (a credit note from a receipt, `payment`, is in its own list above)
KIND_SUBJECTS.cost_sheet = new Set(["quotation", "document"]);
KIND_SUBJECTS.counter_offer = new Set(["quotation", "document"]);
// --- end 485

/** The permissions the mock caller holds that open the kinds route; none: 403 `forbidden`. */
function requireDraftAccess(): readonly string[] {
  const have = mockActor().permissions;
  if (!ANY_DRAFT_PERMISSION.some((p) => have.includes(p))) requirePermission(...ANY_DRAFT_PERMISSION);
  return have;
}

/** The backend's per-kind check (#879): the kind needs the permission that saves its form; before any read of the source. */
function requireKind(kind: string): void {
  const need = DRAFT_KIND_PERMISSION[kind as Schema<"DraftKind">];
  if (!need || !requireDraftAccess().includes(need)) throw mockError(403, "Your role can't fill this form.", { code: "draft_kind_forbidden" }, "Forbidden");
}

const KIND_261 = new Set<Kind>(["shipment_booking", "packing_list", "product_dg", "party_document_requirements"]);

/**
 * Whether a shipment, product or party exists in the mocks. The record mocks load lazily: a static import would put
 * the products, parties and shipment mocks in every page that uses AI drafts (the /shipments budget, #261).
 */
async function subjectExists(type: string, id: string): Promise<boolean> {
  if (type === "shipment") return !!(await import("@/lib/api/shipment-ops/context")).findShipmentContext(id);
  if (type === "product") return !!(await import("@/lib/api/products/mock")).mockProduct(id);
  if (type === "party") {
    const { getParty } = await import("@/lib/api/parties/mock/state");
    try {
      getParty(id);
      return true;
    } catch {
      return false;
    }
  }
  return true;
}

// --- 485 drafts built from the subject records (the ids must be real). The record mocks load lazily, as for 261.
type Drafted = ReturnType<typeof f> & { record?: Evidence };
type Built = { fields: Drafted[]; missing: Missing[] };

/** A quotation's lines, or none when the draft has no quotation subject (a document source). */
async function quotationLines(subject: { type: string; id: string } | null | undefined): Promise<{ ref: string; currency: string; lines: { id: string; line_no: number; description: string }[] } | null> {
  if (subject?.type !== "quotation") return null;
  const q = (await import("@/lib/api/sales/mock/records")).requireQuotation(subject.id);
  return { ref: q.ref, currency: q.currency, lines: q.lines.map((l) => ({ id: l.id, line_no: l.line_no, description: l.description })) };
}

const lineRecord = (quotationId: string, ref: string, no: number): Evidence => ({ kind: "record", record_type: "quotation", record_id: quotationId, source_label: `Quotation ${ref}, line ${no}`, verified: true });

/** Two synthetic supplier costs; a pasted text with "other item" in it names a line the quotation does not have. */
async function costSheetDraft(subject: { type: string; id: string } | null | undefined, text: string): Promise<Built> {
  const q = await quotationLines(subject);
  const costs = [
    { unit: "412.50", pack: "4.50", unitQuote: "unit cost 412.50", packQuote: "packing 4.50" },
    { unit: "96.00", pack: "1.20", unitQuote: "unit cost 96.00", packQuote: "packing 1.20" },
  ];
  const fields: Drafted[] = [];
  const missing: Missing[] = [];
  // "item 2 only": a source that covers only the quotation's second line, which the draft numbers 0 (its own order, not the sheet's).
  const second = /item 2 only/i.test(text);
  const count = second ? 1 : q ? Math.min(2, q.lines.length) : 2;
  for (let i = 0; i < count; i++) {
    const ql = q?.lines[second ? 1 : i];
    const unmatched = !ql || (i === count - 1 && /other item/i.test(text));
    if (ql && !unmatched) fields.push({ ...f(`lines.${i}.quotation_line_id`, "Quotation line", ql.id, 1, ql.description, { display: `Line ${ql.line_no}: ${ql.description}` }), record: lineRecord(subject!.id, q!.ref, ql.line_no) });
    else missing.push({ path: `lines.${i}.quotation_line_id`, label: "Quotation line", reason: "no_quotation_line" });
    fields.push(f(`lines.${i}.description`, "Description", ql && !unmatched ? ql.description : `Other item ${(second ? 1 : i) + 1}`, 0.9, ql && !unmatched ? ql.description : "other item"));
    fields.push(f(`lines.${i}.unit_cost`, "Unit cost", costs[second ? 1 : i]!.unit, 0.7, costs[second ? 1 : i]!.unitQuote, { from_source: true }));
    fields.push(f(`lines.${i}.packing_cost`, "Packing cost", costs[second ? 1 : i]!.pack, 0.7, costs[second ? 1 : i]!.packQuote, { from_source: true }));
    fields.push(f(`lines.${i}.cost_currency`, "Cost currency", "USD", 0.9, "prices in USD"));
  }
  return { fields, missing };
}

/** Line 1 accepted, line 2 countered; the counter reads "<qty> MT at USD <price>" from the text when it says so. A EUR price on a USD quotation is left out. */
async function counterOfferDraft(subject: { type: string; id: string } | null | undefined, text: string): Promise<Built> {
  const q = await quotationLines(subject);
  const m = /(\d+(?:\.\d+)?)\s*MT\s+at\s+(?:USD\s*)?(\d+(?:\.\d+)?)/i.exec(text);
  const qty = m?.[1] ?? "15";
  const price = m?.[2] ?? "720";
  const quote = m?.[0] ?? "15 MT at USD 720";
  const wrongCurrency = /\bEUR\b|€/i.test(text);
  const fields: Drafted[] = [f("note", "Note", "Accepted line 1; countered line 2", 0.8, text.trim().slice(0, 60) || "Line 1 OK")];
  const missing: Missing[] = [];
  // "line 2 only": the email answers only the quotation's second line, which the draft numbers 0.
  const second = /line 2 only/i.test(text);
  const count = second ? 1 : q ? Math.min(2, q.lines.length) : 2;
  for (let i = 0; i < count; i++) {
    const ql = q?.lines[second ? 1 : i];
    if (ql) fields.push({ ...f(`lines.${i}.line_id`, "Quotation line", ql.id, 1, ql.description, { display: `Line ${ql.line_no}: ${ql.description}` }), record: lineRecord(subject!.id, q!.ref, ql.line_no) });
    else missing.push({ path: `lines.${i}.line_id`, label: "Quotation line", reason: "no_quotation_line" });
    fields.push(f(`lines.${i}.description`, "Description", ql?.description ?? `Item ${(second ? 1 : i) + 1}`, 0.9, ql?.description ?? `Line ${i + 1}`));
    if (i === 0 && !second) fields.push(f("lines.0.decision", "Decision", "accepted", 0.9, "Line 1 OK", { display: "Accepted" }));
    else {
      fields.push(f(`lines.${i}.decision`, "Decision", "counter", 0.85, quote, { display: "Counter" }));
      if (wrongCurrency) missing.push({ path: `lines.${i}.counter_unit_price`, label: "Counter price", reason: "currency_mismatch" });
      else fields.push(f(`lines.${i}.counter_unit_price`, "Counter price", price, 0.7, quote, { from_source: true }));
      fields.push(f(`lines.${i}.counter_quantity`, "Counter quantity", qty, 0.8, quote));
    }
  }
  return { fields, missing };
}

/**
 * A credit note from a receipt (`subject: { type: "payment" }`, backend #878): the amount is what is still outstanding on the one
 * invoice the receipt is matched to, from the record and never from the text; `tax_amount` is never drafted on this path.
 */
async function receiptCreditNoteDraft(paymentId: string, text: string): Promise<Built> {
  const { db } = await import("@/lib/api/payments/mock/db");
  const { outstandingOf } = await import("@/lib/api/invoices/logic");
  const d = db();
  if (!d.payments.some((p) => p.id === paymentId)) throw mockError(404, "That record was not found.", { code: "not_found" }, "Not found");
  const invoiceIds = [...new Set(d.allocations.filter((a) => a.payment_id === paymentId && !a.reversed_at).map((a) => a.invoice_id))];
  if (invoiceIds.length !== 1) throw mockError(422, "Draft the credit note from a receipt matched to exactly one invoice, or from the invoice.", { code: "receipt_needs_one_invoice" }, "Unprocessable");
  const inv = d.invoices.find((i) => i.id === invoiceIds[0])!;
  const outstanding = outstandingOf({ total: inv.total, debited: inv.debited, credited: inv.credited, settled: inv.settled });
  const said = text.trim().slice(0, 80) || "short payment";
  const fields: Drafted[] = [{ ...f("kind", "Kind", "credit", 0.95, said, { display: "Credit note" }), record: { kind: "record", record_type: "invoice", record_id: inv.id, source_label: `Outstanding on invoice ${inv.ref}`, verified: true } }];
  const missing: Missing[] = [];
  if (Number(outstanding) > 0) fields.push({ ...f("amount", "Amount", outstanding, 1, "", { display: `${inv.currency} ${outstanding}` }), record: { kind: "record", record_type: "invoice", record_id: inv.id, source_label: `Outstanding on invoice ${inv.ref}`, verified: true } });
  else missing.push({ path: "amount", label: "Amount", reason: "no_short_payment" });
  fields.push(f("reason", "Reason", "Short payment: deduction stated by the buyer", 0.85, said));
  fields.push(f("note_date", "Note date", dayKey(Date.now()), 0.8, said));
  return { fields, missing };
}
// --- end 485

let registered = false;
export function registerDraftMocks(): void {
  if (registered) return;
  registered = true;
  defineHandlers();
}

function defineHandlers(): void {
  defineMockOp("list_ai_draft_kinds", () => {
    const have = requireDraftAccess();
    return mockResponse(KINDS.filter((k) => have.includes(DRAFT_KIND_PERMISSION[k.kind])));
  });

  defineMockOp("create_ai_draft", async ({ body }) => {
    requireDraftAccess();
    requireAi("form_drafts");
    const b = body!;
    requireKind(b.kind);
    if (b.kind === "cost_sheet") requireCostAccess();
    if (b.subject && b.kind !== "message" && !(KIND_SUBJECTS[b.kind as Kind] ?? SUBJECTS).has(b.subject.type)) throw mockError(422, "This kind of record can't be a draft source.", { code: "draft_subject_unsupported" }, "Unprocessable");
    // --- 261 an unknown record is a 404, as in the backend (only the 261 kinds look their subject up)
    if (b.subject && KIND_261.has(b.kind as Kind) && !(await subjectExists(b.subject.type, b.subject.id))) throw mockError(404, "That record was not found.", { code: "not_found" }, "Not found");
    // --- end 261
    const s = b.source;
    const given = s ? [s.message_id, s.document_id, s.text].filter((x) => x !== undefined && x !== null).length : 0;
    if (s && given !== 1) throw validationError({ source: "Give exactly one of message_id, document_id or text." });
    if (s?.text !== undefined && s.text !== null && (s.text.length < 1 || s.text.length > 20000)) throw validationError({ "source.text": "Text must be 1 to 20000 characters." });
    if (!s && b.subject?.type !== "requirement") throw mockError(422, "Choose what to draft from: an enquiry, a document or pasted text.", { code: "draft_source_required" }, "Unprocessable");
    const current = b.current ?? {};
    if (Object.keys(current).length > 200) throw validationError({ current: "At most 200 keys." });
    const src: Src = s?.document_id
      ? { label: "Uploaded document", make: (quote) => ({ kind: "document", document_id: s.document_id, page: 1, quote, source_label: "Uploaded document" }) }
      : s?.message_id
        ? { label: "Email", make: (quote) => ({ kind: "message", message_id: s.message_id, quote, source_label: "Email" }) }
        : s
          ? { label: "Pasted text", make: (quote) => ({ kind: "text", quote, source_label: "Pasted text" }) }
          : { label: "Enquiry", make: (quote) => ({ kind: "record", record_type: "requirement", record_id: b.subject!.id, quote, source_label: "Enquiry" }) };
    // The mock drafts the kinds it lists.
    if (!(b.kind in FIXTURES)) throw mockError(422, "This kind of record can't be drafted yet.", { code: "draft_kind_unsupported" }, "Unprocessable");
    const fx = FIXTURES[b.kind as Kind];
    // --- 485 drafts built from the subject records
    const built: Built | null =
      b.kind === "cost_sheet"
        ? await costSheetDraft(b.subject, s?.text ?? "")
        : b.kind === "counter_offer"
          ? await counterOfferDraft(b.subject, s?.text ?? "")
          : b.kind === "credit_note" && b.subject?.type === "payment"
            ? await receiptCreditNoteDraft(b.subject.id, s?.text ?? "")
            : null;
    const offered: Drafted[] = built ? built.fields : fx.fields;
    // --- end 485
    // A message is email only (no subject on WhatsApp). When the source asks for a price the backend drops the whole
    // text (`unsupported_fact`): the mock does the same when the pasted text says "price".
    const whatsapp = b.kind === "message" && current.channel === "whatsapp";
    const unsupported = b.kind === "message" && /price/i.test(s?.text ?? "");
    const fields: Field[] = offered
      .filter((x) => !filled(current, x.path) && !(whatsapp && x.path === "subject") && !(unsupported && x.path === "body"))
      .map(({ quote, record, ...rest }) => ({ ...rest, evidence: [record ?? { ...src.make(quote), verified: true }] }));
    // --- 260 a registration keeps its source certificate; a pasted text has none
    if (b.kind === "registration" && s?.document_id && !filled(current, "document_id")) fields.push({ path: "document_id", label: "Certificate", value: s.document_id, confidence: 0.99, display: "Uploaded document", reasoning: null, from_source: false, evidence: [{ ...src.make("Certificate of registration"), verified: true }] });
    // --- end 260
    // --- 261 the first packing row belongs to the shipment's first line
    const line = b.kind === "packing_list" && b.subject ? (await import("@/lib/api/shipment-ops/context")).findShipmentContext(b.subject.id)?.lines[0] : undefined;
    if (line && !filled(current, "packages.0.shipment_line_id")) fields.unshift({ path: "packages.0.shipment_line_id", label: "Shipment line", value: line.id, confidence: 0.9, display: line.description, reasoning: null, from_source: false, evidence: [{ ...src.make(line.description), verified: true }] });
    // --- end 261
    // --- 365 the backend's amount checks (#697 checks.py): a credit note amount whose number the pasted text doesn't write is left out
    // (`amount_not_in_quote`); a price list price is left out when the person's currency differs from the sheet's (`currency_mismatch`).
    const dropped: Missing[] = [];
    const leaveOut = (reason: Missing["reason"], when: (x: Field) => boolean) => {
      for (let i = fields.length - 1; i >= 0; i--) {
        if (!when(fields[i]!)) continue;
        const [x] = fields.splice(i, 1);
        dropped.unshift({ path: x!.path, label: x!.label, reason });
      }
    };
    if (b.kind === "credit_note" && s?.text && !built) {
      const written = new Set((s.text.match(/\d[\d,]*(?:\.\d+)?/g) ?? []).map((n) => Number(n.replace(/,/g, ""))));
      leaveOut("amount_not_in_quote", (x) => (x.path === "amount" || x.path === "tax_amount") && !written.has(Number(x.value)));
    }
    if (b.kind === "price_list" && typeof current.currency === "string" && current.currency.trim() && current.currency.trim().toUpperCase() !== "USD") leaveOut("currency_mismatch", (x) => /^lines\.\d+\.unit_price$/.test(x.path));
    // --- end 365
    const missing = [...(built ? built.missing : fx.missing).filter((m) => !filled(current, m.path)), ...dropped, ...(unsupported && !filled(current, "body") ? [{ path: "body", label: "Message", reason: "unsupported_fact" as const }] : [])];
    const id = newUuid();
    drafts.set(id, { count: fields.length, decided: false, kind: b.kind });
    return mockResponse({ draft_id: id, kind: b.kind, fields, missing, run: { id: newUuid(), model: "eximflow-drafts", prompt_version: `${b.kind}@1` } });
  });

  defineMockOp("record_ai_draft_outcome", ({ path, body }) => {
    requireDraftAccess();
    const id = path!.draft_id;
    const d = drafts.get(id);
    if (!d) throw mockError(404, "That draft was not found.", { code: "ai_draft_not_found" }, "Not found");
    requireKind(d.kind);
    if (d.decided) throw mockError(409, "This draft already has an outcome.", { code: "draft_already_decided" }, "Conflict");
    const kept = body?.kept ?? [];
    const changed = body?.changed ?? [];
    const all = [...kept, ...changed];
    const bad = body?.status === "discarded" ? all.length > 0 : new Set(all).size !== all.length || all.length > d.count;
    if (bad) throw mockError(422, "That outcome doesn't match the draft.", { code: "draft_outcome_invalid" }, "Unprocessable");
    d.decided = true;
    outcomes.push({ draft_id: id, status: body!.status, kept: [...kept], changed: [...changed] });
    return undefined as OpResult<"record_ai_draft_outcome">;
  });
}
