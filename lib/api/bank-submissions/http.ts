/** Bank submissions over the typed operations (real paths and schema types from openapi.json). */
import { etagFor } from "@/lib/api/core/etag";
import { callOp } from "@/lib/api/core/ops";
import type { BankSubmissionsApi } from "./api";

const path = (bank_submission_id: string) => ({ bank_submission_id });
const facilityPath = (facility_id: string) => ({ facility_id });

export const bankSubmissionsHttp: BankSubmissionsApi = {
  list: (query) => callOp("list_bank_submissions", { query }),
  get: (id) => callOp("get_bank_submission", { path: path(id) }),
  create: (body, opts) => callOp("create_bank_submission", { body: { ...body, tenor_days: body.tenor_days ?? 0 }, idempotencyKey: opts?.idempotencyKey }),
  update: (id, body, version) => callOp("update_bank_submission", { path: path(id), body, ifMatch: etagFor(version) }),
  transition: (id, body, version) => callOp("transition_bank_submission", { path: path(id), body, ifMatch: etagFor(version) }),
  accept: (id, body, version) => callOp("accept_bank_submission", { path: path(id), body, ifMatch: etagFor(version) }),
  addDiscrepancy: (id, body, opts) => callOp("add_bank_discrepancy", { path: path(id), body, idempotencyKey: opts?.idempotencyKey }),
  updateDiscrepancy: (id, discrepancy_id, body, version) =>
    callOp("update_bank_discrepancy", { path: { bank_submission_id: id, discrepancy_id }, body, ifMatch: etagFor(version) }),

  facilities: (query) => callOp("list_bank_facilities", { query }),
  facility: (id) => callOp("get_bank_facility", { path: facilityPath(id) }),
  createFacility: (body, opts) => callOp("create_bank_facility", { body, idempotencyKey: opts?.idempotencyKey }),
  updateFacility: (id, body, version) => callOp("update_bank_facility", { path: facilityPath(id), body, ifMatch: etagFor(version) }),
  archiveFacility: async (id, version) => {
    await callOp("archive_bank_facility", { path: facilityPath(id), ifMatch: etagFor(version) });
  },
  addDrawdown: (id, body, opts) => callOp("add_facility_drawdown", { path: facilityPath(id), body: { ...body, allow_excess: body.allow_excess ?? false }, idempotencyKey: opts?.idempotencyKey }),
  repayDrawdown: (id, drawdown_id, body) => callOp("repay_facility_drawdown", { path: { facility_id: id, drawdown_id }, body }),
};
