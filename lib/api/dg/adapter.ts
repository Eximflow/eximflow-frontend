/** The DG declaration adapter (http or mock per call). */
import { byMode } from "@/lib/api/shipment-ops/adapter";
import { registerShipmentOpsStream } from "@/lib/api/shipment-ops/stream";
import { httpDgApi, type DgApi } from "./api";
import { mockDgApi, registerDgMocks } from "./mock";

registerShipmentOpsStream();
registerDgMocks();

export const dgApi: DgApi = byMode(httpDgApi, mockDgApi);
