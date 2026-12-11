import { opKey } from "@/lib/api/core/ops";

/** `["shipments", "get_load_plan", …]`: under the shipments domain, so every container and packing-list write refetches it. */
export const loadPlanKey = (shipmentId: string) => opKey("get_load_plan", { path: { shipment_id: shipmentId } });
