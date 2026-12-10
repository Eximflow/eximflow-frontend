import type { LegalisationCreate, LegalisationJob, LegalisationStepUpdate, LegalisationUpdate, WriteOpts } from "./types";

/** DOC-15 Legalisation of a shipment's documents. Writes carry the job's `version` as `If-Match` (`W/"<version>"`). */
export interface LegalisationsApi {
  /** GET /shipments/{id}/legalisations — newest first. */
  list(shipmentId: string, opts?: { signal?: AbortSignal }): Promise<LegalisationJob[]>;
  /** POST /shipments/{id}/legalisations — the server fills the default steps from the buyer's rules when `steps` is absent. */
  create(shipmentId: string, body: LegalisationCreate, opts?: WriteOpts): Promise<LegalisationJob>;
  /** PATCH …/{job_id} (If-Match) — note, needed-by, documents; steps only while all are pending (`steps_locked`). */
  update(shipmentId: string, jobId: string, body: LegalisationUpdate, ifMatch: string): Promise<LegalisationJob>;
  /** PATCH …/{job_id}/steps/{step_id} (If-Match of the JOB) — answers the whole job. */
  updateStep(shipmentId: string, jobId: string, stepId: string, body: LegalisationStepUpdate, ifMatch: string): Promise<LegalisationJob>;
  /** DELETE …/{job_id} (If-Match) — archives. */
  archive(shipmentId: string, jobId: string, ifMatch: string): Promise<void>;
}
