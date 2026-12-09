import { callOp } from "@/lib/api/core/ops";
import type { LegalisationsApi } from "./api";

const p = (shipment_id: string, job_id: string) => ({ shipment_id, job_id });

export const legalisationsHttp: LegalisationsApi = {
  list: (shipmentId, opts = {}) => callOp("list_legalisations", { path: { shipment_id: shipmentId }, signal: opts.signal }),
  create: (shipmentId, body, opts = {}) => callOp("create_legalisation", { path: { shipment_id: shipmentId }, body, idempotencyKey: opts.idempotencyKey }),
  update: (shipmentId, jobId, body, ifMatch) => callOp("update_legalisation", { path: p(shipmentId, jobId), body, ifMatch }),
  updateStep: (shipmentId, jobId, stepId, body, ifMatch) => callOp("update_legalisation_step", { path: { ...p(shipmentId, jobId), step_id: stepId }, body, ifMatch }),
  archive: async (shipmentId, jobId, ifMatch) => {
    await callOp("archive_legalisation", { path: p(shipmentId, jobId), ifMatch });
  },
};
