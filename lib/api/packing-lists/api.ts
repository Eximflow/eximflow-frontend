/**
 * The packing list (SHP-11, ADR 0092): package ranges per cargo line and container, totals with override, and
 * the checks against lines and container contents. PUT replaces the whole list; a final list changes only with
 * a revision reason (it goes back to draft). Finalize drafts the PL document through compose.
 */
import { extra, withEtag, type Versioned, type WriteOpts } from "@/lib/api/shipment-ops/adapter";
import type { PackingList, PackingListFinalized, PackingListWrite } from "./types";

export interface PackingListsApi {
  /** get_packing_list: GET /shipments/{shipment_id}/packing-list (`exists: false` before the first save). */
  get(shipmentId: string, signal?: AbortSignal): Promise<PackingList>;
  /** save_packing_list: PUT /shipments/{shipment_id}/packing-list. */
  save(shipmentId: string, body: PackingListWrite, opts?: WriteOpts): Promise<Versioned<PackingList>>;
  /** finalize_packing_list: POST /shipments/{shipment_id}/packing-list/finalize — 409 while blocking checks remain. */
  finalize(shipmentId: string, opts?: WriteOpts): Promise<Versioned<PackingListFinalized>>;
}

export const httpPackingListsApi: PackingListsApi = {
  async get(shipment_id, signal) {
    const { data, etag } = await withEtag("get_packing_list", { path: { shipment_id }, signal });
    return { ...data, shipmentEtag: etag };
  },
  save: (shipment_id, body, opts) => withEtag("save_packing_list", { path: { shipment_id }, body, ...extra(opts) }),
  finalize: (shipment_id, opts) => withEtag("finalize_packing_list", { path: { shipment_id }, ...extra(opts) }),
};
