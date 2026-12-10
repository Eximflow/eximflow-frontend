import { opKey } from "@/lib/api/core/ops";

/** `["shipments", "list_legalisations", {path}]`: under the shipments domain, so shipment stream events refresh it. */
export const legalisationKeys = {
  list: (shipmentId: string) => opKey("list_legalisations", { path: { shipment_id: shipmentId } }),
};
