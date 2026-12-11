"use client";

import { useOp } from "@/lib/api/core/hooks";
import { registerLoadPlanMocks } from "./mock";

registerLoadPlanMocks();

/** The shipment's load plan, computed by the backend on read. Refetches with the shipment's containers and packing list. */
export function useLoadPlan(shipmentId: string, options: { enabled?: boolean } = {}) {
  return useOp("get_load_plan", { path: { shipment_id: shipmentId } }, { enabled: options.enabled ?? !!shipmentId });
}
