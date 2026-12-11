/**
 * The load plan of a shipment's containers (SHP-03e): payload and volume against capacity, warnings, unassigned packages.
 *
 *   import { useLoadPlan } from "@/lib/api/load-plan";
 */
import { registerLoadPlanMocks } from "./mock";

registerLoadPlanMocks();

export type * from "./types";
export { loadPlanFixture } from "./mock";
export { loadPlanKey } from "./keys";
export { BLOCKING_WARNINGS, warningTone, pctToRatio } from "./logic";
export { useLoadPlan } from "./hooks";
