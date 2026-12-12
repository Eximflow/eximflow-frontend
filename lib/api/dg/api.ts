/**
 * Dangerous goods declaration (SHP-20). The DG data per product is `get_dangerous_goods`; the DGD document is
 * drafted through compose (`generate_document` with type DGD). The declaration's own fields are
 * `get_dg_declaration` / `put_dg_declaration`.
 */
import { callOp } from "@/lib/api/core/ops";
import { extra, withEtag, type Versioned, type WriteOpts } from "@/lib/api/shipment-ops/adapter";
import type { DGInfo, DgDeclaration, DgDeclarationFinalized, DgDeclarationWrite } from "./types";

export interface DgApi {
  /** The shipment's DG declaration, lines built from the products' DG data and the containers. */
  get(shipmentId: string, signal?: AbortSignal): Promise<DgDeclaration>;
  /** Save emergency contact, signatory and per-line details (`ifMatch` = the declaration's ETag). */
  save(shipmentId: string, body: DgDeclarationWrite, opts?: WriteOpts): Promise<Versioned<DgDeclaration>>;
  /** Finalize: generate_document {type: "DGD"} drafts the declaration document and its approval. */
  finalize(shipmentId: string, opts?: WriteOpts): Promise<DgDeclarationFinalized>;
  /** get_dangerous_goods: GET /products/{product_id}/dangerous-goods (products' PRD-03d data). */
  productDg(productId: string, signal?: AbortSignal): Promise<DGInfo>;
}

export const httpDgApi: DgApi = {
  get: (shipment_id, signal) => callOp("get_dg_declaration", { path: { shipment_id }, signal }),
  save: (shipment_id, body, opts) => withEtag("put_dg_declaration", { path: { shipment_id }, body, ...extra(opts) }),
  finalize: async (shipment_id, opts) => {
    const generated = await callOp("generate_document", { body: { type: "DGD", shipment_id, ai_assist: false }, ...extra(opts) });
    const declaration = await httpDgApi.get(shipment_id);
    return { declaration, generated };
  },
  productDg: (product_id, signal) => callOp("get_dangerous_goods", { path: { product_id }, signal }),
};
