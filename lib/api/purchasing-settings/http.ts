import { callOp } from "@/lib/api/core/ops";
import type { PurchasingSettingsApi } from "./api";

/** The typed calls by operationId; in mock mode `callOp` runs the handlers in `./mock`. */
export const purchasingSettingsHttp: PurchasingSettingsApi = {
  get: () => callOp("get_purchasing_settings"),
  set: (body, ifMatch) => callOp("set_purchasing_settings", { body, ifMatch }),
};
