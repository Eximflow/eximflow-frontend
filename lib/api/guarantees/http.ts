/** Bank guarantees over the typed operations (real paths and schema types from openapi.json). */
import { etagFor } from "@/lib/api/core/etag";
import { callOp } from "@/lib/api/core/ops";
import type { GuaranteesApi } from "./api";

const path = (guarantee_id: string) => ({ guarantee_id });

export const guaranteesHttp: GuaranteesApi = {
  list: (query) => callOp("list_bank_guarantees", { query }),
  get: (id) => callOp("get_bank_guarantee", { path: path(id) }),
  create: (body, opts) => callOp("create_bank_guarantee", { body, idempotencyKey: opts?.idempotencyKey }),
  update: (id, body, version) => callOp("update_bank_guarantee", { path: path(id), body, ifMatch: etagFor(version) }),
  addEvent: (id, body, version) => callOp("add_bank_guarantee_event", { path: path(id), body, ifMatch: etagFor(version) }),
  transition: (id, body, version) => callOp("transition_bank_guarantee", { path: path(id), body, ifMatch: etagFor(version) }),
};
