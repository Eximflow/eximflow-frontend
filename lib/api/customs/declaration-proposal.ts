/**
 * CUS-02 / CUS-04 "Import the filed shipping bill" (backend #648): after the person uploads the filed bill (document
 * type `EXPORT_DECL`) and it has been read or typed, `POST /customs-declarations/proposals` maps the document's
 * fields to the origin pack's export declaration: a `create` body, or an `update` with only the differing fields for
 * the declaration already there. Each value names the document field it came from, `not_read` lists what is
 * missing, `issues` what the pack would refuse and `mismatches` the differences from the invoice.
 *
 * The call writes nothing (no audit, no event, no AI run): the person checks the proposal and records it through
 * the normal declaration form. The generated operation id is `propose_customs_declaration`, as the ticket expected.
 */
import { useMutation } from "@tanstack/react-query";
import { callOp, defineMockOp } from "@/lib/api/core/ops";
import type { Schema } from "@/lib/api/core/typed";
import { gstinCheckChar } from "./packs";
import type { DeclarationForm, FieldValue } from "./logic";
import { customsMock, onCustomsReset } from "./mock";
import { SHIPMENT_BY_REF, shipmentFacts } from "./directory";
import { getApiMode } from "@/lib/api/core/config";
import { shipmentSpec } from "@/lib/api/documents/mock/world";
import { conflict, notFound, requirePermission, run, todayIso, addDaysIso, unprocessable } from "./mock-support";

export type DeclarationProposal = Schema<"DeclarationProposalRead">;
export type DeclarationProposalSource = Schema<"DeclarationProposalSource">;
export type DeclarationProposalIssue = Schema<"DeclarationProposalIssue">;
export type DeclarationProposalMismatch = Schema<"DeclarationProposalMismatch">;

/** The document type code of the filed shipping bill / export declaration upload. */
export const EXPORT_DECLARATION_DOCUMENT_TYPE = "EXPORT_DECL";

/** Propose the export declaration from a read (or typed) shipping bill. Writes nothing. */
export function proposeDeclaration(documentId: string, signal?: AbortSignal): Promise<DeclarationProposal> {
  return callOp("propose_customs_declaration", { body: { document_id: documentId }, signal });
}

/** A POST that changes nothing, so no cache is touched. */
export function useProposeDeclaration() {
  return useMutation({ mutationFn: (documentId: string) => proposeDeclaration(documentId) });
}

/* ------------------------------------------------------------------ */
/* pure helpers                                                        */
/* ------------------------------------------------------------------ */

/** How many fields `update` changes (`data` counts per key; `lines` as one). */
export function proposalChangeCount(p: Pick<DeclarationProposal, "update">): number {
  const u = p.update;
  if (!u) return 0;
  return Object.entries(u).reduce((n, [k, v]) => {
    if (v === undefined) return n;
    return n + (k === "data" ? Object.keys((v as object) ?? {}).length : 1);
  }, 0);
}

/** The source of a header path ("number", "data.igst_amount"). */
export function sourceOf(sources: readonly DeclarationProposalSource[], path: string): DeclarationProposalSource | undefined {
  return sources.find((s) => s.path === path && s.row_index === null) ?? sources.find((s) => s.path === path);
}

/**
 * The source of an item value (`field` is "quantity" or "data.rodtep_amount"; `index` is 0-based). The backend names
 * item paths `lines.<n>.<field>`: whether `n` starts at 0 or 1 is read from the sources themselves.
 */
export function lineSourceOf(sources: readonly DeclarationProposalSource[], index: number, field: string): DeclarationProposalSource | undefined {
  const zeroBased = sources.some((s) => /^lines\.0\./.test(s.path)) || sources.some((s) => s.row_index === 0);
  const n = zeroBased ? index : index + 1;
  return sources.find((s) => s.path === `lines.${n}.${field}`) ?? sources.find((s) => s.row_index === n && (s.path === field || s.path.endsWith(`.${field}`)));
}

/** The item number a mismatch row refers to ("1", "line:2", "lines.3" → 1, 2, 3), or null. */
export function mismatchItemNo(rowRef: string | null): number | null {
  const m = rowRef ? /(\d+)\s*$/.exec(rowRef) : null;
  return m ? Number(m[1]) : null;
}

/** "Read by AI" applies to values nobody has checked yet; "Checked" to the ones a person confirmed or corrected. */
export function sourceChecked(status: string): boolean {
  return status === "confirmed" || status === "corrected";
}

/** What seeds the declaration form: a proposal's `create` body or `update` (only the fields it names change). */
type ProposedCreate = NonNullable<DeclarationProposal["create"]>;
export type DeclarationPrefill = Partial<Omit<ProposedCreate, "shipment_id" | "type_code" | "country" | "lines">> & { lines?: ProposedCreate["lines"] | null };

const text = (v: string | null | undefined) => (v === null || v === undefined ? "" : v);

/** The form with the proposal's values applied: a field the proposal names is replaced, the rest is kept. */
export function applyDeclarationPrefill(form: DeclarationForm, p: DeclarationPrefill): DeclarationForm {
  const out: DeclarationForm = { ...form, data: { ...form.data } };
  const scalar = ["number", "declaration_date", "customs_office", "value_basis", "currency", "value", "exchange_rate", "base_value", "notes"] as const;
  for (const k of scalar) if (p[k] !== undefined) out[k] = text(p[k]);
  for (const [k, v] of Object.entries(p.data ?? {})) {
    if (v === null) delete out.data[k];
    else out.data[k] = v as FieldValue;
  }
  if (p.lines) {
    out.lines = p.lines.map((l, i) => ({
      line_no: l.line_no ?? i + 1,
      description: l.description,
      tariff_code: text(l.tariff_code),
      quantity: text(l.quantity),
      quantity_unit: text(l.quantity_unit),
      value: text(l.value),
      product_id: l.product_id ?? null,
      data: { ...(l.data ?? {}) } as Record<string, FieldValue>,
    }));
  }
  return out;
}

/* ------------------------------------------------------------------ */
/* mock                                                                */
/* ------------------------------------------------------------------ */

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
      src("lines.0.description", "customs.item_description", "Black pepper whole", "Item 1 Black pepper whole", "needs_review", 0),
      src("lines.0.tariff_code", "customs.item_hs", "09041110", "ITC-HS 09041110", "needs_review", 0),
      src("lines.0.quantity", "customs.item_quantity", "950", "Qty 950 KGS", "needs_review", 0),
      src("lines.0.value", "customs.item_value", "11875.00", "FOB value 11,875.00", "needs_review", 0),
      src("lines.0.data.rodtep_amount", "customs.item_rodtep_amount", "1000.00", "RoDTEP INR 1,000.00", "needs_review", 0),
    ],
    not_read: ["data.lut_arn"],
    issues: [{ path: "lines.0.data.rodtep_amount", code: "rodtep_rate_check", message: "Check the RoDTEP amount against the scheme rate for this tariff code.", severity: "warning" }],
    mismatches: [
      { field_key: "invoice.quantity", label: "Quantity", row_ref: "1", result: "blocking", rule: "quantity", declaration_value: "950 KGS", invoice_value: "1000 KGS", invoice_source: "CI", blocks_igst_refund: false },
      { field_key: "invoice.number", label: "Invoice number", row_ref: null, result: "blocking", rule: "code", declaration_value: "SYN-2026-0471", invoice_value: "SYN-2026-0417", invoice_source: "CI", blocks_igst_refund: true },
    ],
    notes: [],
  };
}

function updateProposal(documentId: string, shipmentId: string, existing: { id: string; version: number }): DeclarationProposal {
  const date = addDaysIso(todayIso(), -1);
  return {
    document_id: documentId,
    shipment_id: shipmentId,
    country: "IN",
    type_code: "SHIPPING_BILL",
    action: "update",
    existing_declaration_id: existing.id,
    existing_version: existing.version,
    create: null,
    update: { number: SB_NUMBER, declaration_date: date, exchange_rate: "83.45", base_value: "3771940.00", data: { iec: "AAACM4471K", ad_code: "02700951000009", gstin: GSTIN_0412 } },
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
    notes: [],
  };
}

/**
 * Mock mode only: the documents demo has its own shipment ids (and no EXP-0412). `uploadShipmentId` is the id to send
 * with the upload (null: the documents demo doesn't know the shipment, so the file goes up unlinked) and
 * `rememberUpload` keeps which customs shipment the uploaded file belongs to. In http mode both pass the id through.
 */
const uploadedFor = new Map<string, string>();

export function uploadShipmentId(shipment: { id: string; ref: string }): string | null {
  if (getApiMode() !== "mock") return shipment.id;
  return shipmentSpec(shipment.ref)?.id ?? null;
}

export function rememberUpload(documentId: string, shipmentId: string): void {
  if (getApiMode() === "mock") uploadedFor.set(documentId, shipmentId);
}

function customsShipmentOf(documentId: string, linked: string | null): string | null {
  const known = uploadedFor.get(documentId);
  if (known) return known;
  if (!linked) return null;
  if (shipmentFacts(linked)) return linked;
  const ref = shipmentSpec(linked)?.ref;
  return (ref && SHIPMENT_BY_REF[ref]) || null;
}

export async function mockPropose(documentId: string): Promise<DeclarationProposal> {
  requirePermission("trade:write");
  const doc = await callOp("get_document", { path: { document_id: documentId } }).catch(() => notFound("Document not found."));
  const reading = await callOp("get_extraction", { path: { document_id: documentId } }).catch(() => null);
  return run(() => {
    if (doc.document_type_code !== EXPORT_DECLARATION_DOCUMENT_TYPE) unprocessable("This document isn't a shipping bill or export declaration.", "document_not_export_declaration");
    const shipmentId = customsShipmentOf(documentId, doc.shipment_id);
    if (!shipmentId) unprocessable("Link the document to a shipment first.", "document_without_shipment");
    if (reading && READING.has(reading.status)) conflict("The document is still being read.", "document_reading", { status: reading.status });
    const shipment = shipmentFacts(shipmentId);
    if (!shipment) notFound("Shipment not found.");
    if (shipment.origin_country !== "IN") unprocessable("The origin country has no export declaration type.", "no_export_declaration_type");
    return shipmentId;
  }).then(async (shipmentId) => {
    const existing = (await customsMock.list({ shipment_id: shipmentId, type: "SHIPPING_BILL" })).items.find((d) => d.status === "draft");
    return existing ? updateProposal(documentId, shipmentId, { id: existing.id, version: existing.version }) : createProposal(documentId, shipmentId);
  });
}

/** Forget nothing (the proposal holds no state); here so tests can restore the handler after overriding it. */
export function registerDeclarationProposalMockOps(): void {
  defineMockOp("propose_customs_declaration", ({ body }) => mockPropose(body!.document_id));
}

onCustomsReset(() => {
  uploadedFor.clear();
  registerDeclarationProposalMockOps();
});
