/**
 * The mock behind `propose_customs_declaration` (backend #648), with the backend's shapes: item paths are 1-based
 * (`lines.<line_no>.<field>`), mismatch labels already name the item ("Item 1: Quantity"), the existing declaration
 * is the oldest one that isn't cancelled (any status). Loaded by the customs adapter in mock mode; the http client
 * never imports it.
 */
import { callOp, defineMockOp } from "@/lib/api/core/ops";
import { shipmentSpec } from "@/lib/api/documents/mock/world";
import { SHIPMENT_BY_REF, shipmentFacts } from "./directory";
import { EXPORT_DECLARATION_DOCUMENT_TYPE, type DeclarationProposal, type DeclarationProposalSource, type UploadedShippingBill } from "./declaration-proposal";
import { customsMock, onCustomsReset } from "./mock";
import { addDaysIso, conflict, notFound, requirePermission, run, todayIso, unprocessable } from "./mock-support";
import { gstinCheckChar } from "./packs";

const SB_NUMBER = "4821937";
const GSTIN = `24AAACS7421K1Z${gstinCheckChar("24AAACS7421K1Z")}`;
const GSTIN_0412 = `27AAACM4471K1Z${gstinCheckChar("27AAACM4471K1Z")}`;
const READING = new Set(["queued", "running"]);

const src = (path: string, field_key: string, value_text: string, quote: string, status = "needs_review", row_index: number | null = null): DeclarationProposalSource => ({
  path,
  field_key,
  row_index,
  document_field_id: crypto.randomUUID(),
  status,
  value_text,
  quote,
  page: 1,
});

function createProposal(documentId: string, shipmentId: string): DeclarationProposal {
  const date = addDaysIso(todayIso(), -3);
  return {
    document_id: documentId,
    shipment_id: shipmentId,
    country: "IN",
    type_code: "SHIPPING_BILL",
    action: "create",
    existing_declaration_id: null,
    existing_version: null,
    create: {
      shipment_id: shipmentId,
      type_code: "SHIPPING_BILL",
      number: SB_NUMBER,
      declaration_date: date,
      customs_office: "INNSA1",
      value_basis: "FOB",
      currency: "USD",
      value: "12400.00",
      exchange_rate: "83.45",
      base_value: "1034780.00",
      data: { igst_status: "igst_paid", igst_amount: "18450.00", iec: "AAACS7421K", gstin: GSTIN, ad_code: "05100051234560", sb_type: "drawback" },
      lines: [
        {
          line_no: 1,
          description: "Black pepper whole",
          tariff_code: "09041110",
          quantity: "950",
          quantity_unit: "KGM",
          value: "11875.00",
          data: { scheme_code: "60", rodtep: true, rodtep_amount: "1000.00", drawback: true, drawback_amount: "880.00", drawback_serial_no: "0904A" },
        },
      ],
    },
    update: null,
    sources: [
      src("number", "customs.declaration_number", SB_NUMBER, `SB No. ${SB_NUMBER}`),
      src("declaration_date", "customs.declaration_date", date, `SB Date ${date}`),
      src("customs_office", "customs.port_code", "INNSA1", "Port Code INNSA1", "confirmed"),
      src("value", "customs.fob_value", "12400.00", "FOB value USD 12,400.00"),
      src("exchange_rate", "customs.exchange_rate", "83.45", "Exchange rate 83.45"),
      src("data.igst_amount", "customs.igst_amount", "18450.00", "IGST paid INR 18,450.00"),
      src("data.iec", "customs.iec", "AAACS7421K", "IEC AAACS7421K", "corrected"),
      src("data.gstin", "customs.gstin", GSTIN, `GSTIN ${GSTIN}`),
      src("data.ad_code", "customs.ad_code", "05100051234560", "AD Code 05100051234560"),
      src("lines.1.description", "customs.item_description", "Black pepper whole", "Item 1 Black pepper whole", "needs_review", 0),
      src("lines.1.tariff_code", "customs.item_hs", "09041110", "ITC-HS 09041110", "needs_review", 0),
      src("lines.1.quantity", "customs.item_quantity", "950", "Qty 950 KGS", "needs_review", 0),
      src("lines.1.value", "customs.item_value", "11875.00", "FOB value 11,875.00", "needs_review", 0),
      src("lines.1.data.rodtep_amount", "customs.item_rodtep_amount", "1000.00", "RoDTEP INR 1,000.00", "needs_review", 0),
    ],
    not_read: ["data.lut_arn"],
    issues: [{ path: "lines.1.data.rodtep_amount", code: "rodtep_rate_check", message: "Check the RoDTEP amount against the scheme rate for this tariff code.", severity: "warning" }],
    mismatches: [
      { field_key: "invoice.quantity", label: "Item 1: Quantity", row_ref: "line:1", result: "blocking", rule: "quantity", declaration_value: "950 KGS", invoice_value: "1000 KGS", invoice_source: "CI", blocks_igst_refund: false },
      { field_key: "invoice.number", label: "Invoice number", row_ref: null, result: "blocking", rule: "code", declaration_value: "SYN-2026-0471", invoice_value: "SYN-2026-0417", invoice_source: "CI", blocks_igst_refund: true },
      { field_key: "invoice.item", label: "Declaration item 2 (not on the invoice)", row_ref: "row:1", result: "check", rule: "row", declaration_value: "Cumin seeds", invoice_value: null, invoice_source: "CI", blocks_igst_refund: false },
    ],
    notes: ["Compared with the commercial invoice on this shipment (CI/2026/0417)."],
  };
}

type Existing = { id: string; version: number; status: string };

function updateProposal(documentId: string, shipmentId: string, existing: Existing): DeclarationProposal {
  const date = addDaysIso(todayIso(), -1);
  // A cleared declaration keeps its number and date: the proposal leaves them out and says so.
  const locked = existing.status === "cleared" || existing.status === "completed";
  return {
    document_id: documentId,
    shipment_id: shipmentId,
    country: "IN",
    type_code: "SHIPPING_BILL",
    action: "update",
    existing_declaration_id: existing.id,
    existing_version: existing.version,
    create: null,
    // No base_value: the form works it out again from the new rate.
    update: { ...(locked ? {} : { number: SB_NUMBER, declaration_date: date }), exchange_rate: "83.45", data: { iec: "AAACM4471K", ad_code: "02700951000009", gstin: GSTIN_0412 } },
    sources: [
      src("number", "customs.declaration_number", SB_NUMBER, `SB No. ${SB_NUMBER}`),
      src("declaration_date", "customs.declaration_date", date, `SB Date ${date}`),
      src("exchange_rate", "customs.exchange_rate", "83.45", "Exchange rate 83.45", "confirmed"),
      src("data.iec", "customs.iec", "AAACM4471K", "IEC AAACM4471K"),
      src("data.ad_code", "customs.ad_code", "02700951000009", "AD Code 02700951000009"),
      src("data.gstin", "customs.gstin", GSTIN_0412, `GSTIN ${GSTIN_0412}`),
    ],
    not_read: ["data.lut_arn"],
    issues: [],
    mismatches: [],
    notes: locked ? ["The recorded declaration is cleared: its number and date stay as they are."] : [],
  };
}

/* mock-only id mapping: the documents demo has its own shipment ids and no EXP-0412 */
const uploadedFor = new Map<string, string>();

export function mockUploadShipmentId(shipment: { id: string; ref: string }): string | null {
  return shipmentSpec(shipment.ref)?.id ?? null;
}

export function mockRememberUpload(documentId: string, shipmentId: string): void {
  uploadedFor.set(documentId, shipmentId);
}

function customsShipmentOf(documentId: string, linked: string | null): string | null {
  const known = uploadedFor.get(documentId);
  if (known) return known;
  if (!linked) return null;
  if (shipmentFacts(linked)) return linked;
  const ref = shipmentSpec(linked)?.ref;
  return (ref && SHIPMENT_BY_REF[ref]) || null;
}

/** Uploaded export declaration documents of a customs shipment, newest first. */
export async function mockUploadedDeclarations(shipmentId: string): Promise<UploadedShippingBill[]> {
  const page = await callOp("list_documents", { query: { document_type_code: EXPORT_DECLARATION_DOCUMENT_TYPE, limit: 100 } });
  return page.items
    .filter((d) => customsShipmentOf(d.id, d.shipment_id) === shipmentId)
    .map((d) => ({ id: d.id, fileName: d.original_filename, createdAt: d.created_at }))
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
}

export async function mockPropose(documentId: string): Promise<DeclarationProposal> {
  requirePermission("trade:write");
  const doc = await callOp("get_document", { path: { document_id: documentId } }).catch(() => notFound("Document not found."));
  const reading = await callOp("get_extraction", { path: { document_id: documentId } }).catch(() => null);
  const shipmentId = await run(() => {
    if (doc.document_type_code !== EXPORT_DECLARATION_DOCUMENT_TYPE) unprocessable("This document isn't a shipping bill or export declaration.", "document_not_export_declaration");
    const id = customsShipmentOf(documentId, doc.shipment_id);
    if (!id) unprocessable("Link the document to a shipment first.", "document_without_shipment");
    if (reading && READING.has(reading.status)) conflict("The document is still being read.", "document_reading", { status: reading.status });
    const shipment = shipmentFacts(id);
    if (!shipment) notFound("Shipment not found.");
    if (shipment.origin_country !== "IN") unprocessable("The origin country has no export declaration type.", "no_export_declaration_type");
    return id;
  });
  // The oldest declaration of this type that isn't cancelled, in any status.
  const existing = (await customsMock.list({ shipment_id: shipmentId, type: "SHIPPING_BILL" })).items
    .filter((d) => d.status !== "cancelled")
    .sort((a, b) => a.created_at.localeCompare(b.created_at))[0];
  return existing ? updateProposal(documentId, shipmentId, existing) : createProposal(documentId, shipmentId);
}

/** Answer the proposal operation in mock mode (also restores the handler after a test overrides it). */
export function registerDeclarationProposalMockOps(): void {
  defineMockOp("propose_customs_declaration", ({ body }) => mockPropose(body!.document_id));
}

onCustomsReset(() => {
  uploadedFor.clear();
  registerDeclarationProposalMockOps();
});
