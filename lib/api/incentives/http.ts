/** Incentives over the typed operations; licences and the calendar call the API_PLAN §12 paths (not in openapi.json yet). */
import { callOp } from "@/lib/api/core/ops";
import { etagFor } from "@/lib/api/core/etag";
import { request } from "@/lib/api/core/http";
import type { Query } from "@/lib/api/core/config";
import type { ComplianceItem, IncentivesApi, Licence, Scrip } from "./api";

const id = (v: string) => encodeURIComponent(v);

export const incentivesHttp: IncentivesApi = {
  list: (query) => callOp("list_incentives", { query }),
  get: (iid) => callOp("get_incentive", { path: { incentive_id: iid } }),
  create: (body, opts) => callOp("create_incentive", { body, idempotencyKey: opts?.idempotencyKey }),
  update: (iid, body, version) => callOp("update_incentive", { path: { incentive_id: iid }, body, ifMatch: etagFor(version) }),
  scrips: (query) => callOp("list_scrips", { query }),
  createScrip: (body, opts) => callOp("create_scrip", { body, idempotencyKey: opts?.idempotencyKey }),
  updateScrip: (sid, body, version) => callOp("update_scrip", { path: { scrip_id: sid }, body, ifMatch: etagFor(version) }),
  utiliseScrip: (sid, body, version) => callOp("utilise_scrip", { path: { scrip_id: sid }, body, ifMatch: etagFor(version) }),
  transferScrip: (sid, body, version) => callOp("transfer_scrip", { path: { scrip_id: sid }, body, ifMatch: etagFor(version) }),
  reverseScripMovement: (sid, mid, reason, version) => callOp("reverse_scrip_movement", { path: { scrip_id: sid, movement_id: mid }, query: { reason }, ifMatch: etagFor(version) }),
  // MOCK: GET /licences not in openapi.json (API_PLAN §12 LIC-01…03, status "new").
  licences: () => request<{ items: Licence[]; next_cursor: string | null }>("/licences"),
  // MOCK: GET /licences/{id} not in openapi.json.
  licence: (lid) => request<Licence>(`/licences/${id(lid)}`),
  // MOCK: POST /licences not in openapi.json.
  createLicence: (body, opts) => request<Licence>("/licences", { method: "POST", body, idempotencyKey: opts?.idempotencyKey }),
  // MOCK: POST /licences/{id}/links not in openapi.json.
  linkLicence: (lid, body, version) => request<Licence>(`/licences/${id(lid)}/links`, { method: "POST", body, ifMatch: etagFor(version) }),
  // MOCK: GET /compliance/calendar not in openapi.json (API_PLAN §12 CMP-01, status "new").
  calendar: (query) => request<{ items: ComplianceItem[] }>("/compliance/calendar", { query: query as Query | undefined }),
};
