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
import { useMutation, useQuery } from "@tanstack/react-query";
import { getApiMode } from "@/lib/api/core/config";
import { callOp } from "@/lib/api/core/ops";
import type { Schema } from "@/lib/api/core/typed";
import type { DeclarationForm, FieldValue } from "./logic";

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

/** The pack's name for the declaration ("Shipping bill", "EEI"), lower-cased at the start when it is a plain word, for use inside a sentence. */
export function documentName(name: string): string {
  return /^[A-Z][a-z]/.test(name) ? `${name[0]!.toLowerCase()}${name.slice(1)}` : name;
}

/** The source of a header path ("number", "data.igst_amount"). */
export function sourceOf(sources: readonly DeclarationProposalSource[], path: string): DeclarationProposalSource | undefined {
  return sources.find((s) => s.path === path && s.row_index === null) ?? sources.find((s) => s.path === path);
}

/** The source of an item value. Item paths are 1-based: `lines.<line_no>.<field>` (`field` is "quantity" or "data.rodtep_amount"). */
export function lineSourceOf(sources: readonly DeclarationProposalSource[], lineNo: number, field: string): DeclarationProposalSource | undefined {
  return sources.find((s) => s.path === `lines.${lineNo}.${field}`);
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
  // Like `updateBody`: a changed value, rate or currency without a base value asks for the base value to be worked out again.
  if ((p.value !== undefined || p.exchange_rate !== undefined || p.currency !== undefined) && p.base_value === undefined) out.base_value = "";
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
/* shipping bills already uploaded                                     */
/* ------------------------------------------------------------------ */

export interface UploadedShippingBill {
  id: string;
  fileName: string;
  createdAt: string;
}

/** The shipment's uploaded export declaration documents, so the flow can start from one after leaving the page. */
export async function listUploadedDeclarations(shipmentId: string): Promise<UploadedShippingBill[]> {
  if (getApiMode() === "mock") return (await import("./declaration-proposal-mock")).mockUploadedDeclarations(shipmentId);
  const page = await callOp("list_documents", { query: { shipment_id: shipmentId, document_type_code: EXPORT_DECLARATION_DOCUMENT_TYPE, limit: 20 } });
  return page.items.map((d) => ({ id: d.id, fileName: d.original_filename, createdAt: d.created_at }));
}

export function useUploadedDeclarations(shipmentId: string, enabled = true) {
  return useQuery({ queryKey: ["documents", "shipping-bills", shipmentId], queryFn: () => listUploadedDeclarations(shipmentId), enabled, staleTime: 0 });
}

/**
 * Mock mode only: the documents demo has its own shipment ids (and no EXP-0412), so the id to send with an upload
 * comes from the mock module (null: the demo doesn't know the shipment, the file goes up unlinked and `rememberUpload`
 * keeps which shipment it belongs to). In http mode the id passes straight through.
 */
export async function uploadShipmentId(shipment: { id: string; ref: string }): Promise<string | null> {
  if (getApiMode() !== "mock") return shipment.id;
  return (await import("./declaration-proposal-mock")).mockUploadShipmentId(shipment);
}

export async function rememberUpload(documentId: string, shipmentId: string): Promise<void> {
  if (getApiMode() === "mock") (await import("./declaration-proposal-mock")).mockRememberUpload(documentId, shipmentId);
}
