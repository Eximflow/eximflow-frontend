/** Incentives over the typed operations; scrips and licences call the API_PLAN §12 paths (not in openapi.json yet). */
import { callOp } from "@/lib/api/core/ops";
import { etagFor } from "@/lib/api/core/etag";
import { request } from "@/lib/api/core/http";
import type { IncentivesApi, Licence, Scrip } from "./api";

const id = (v: string) => encodeURIComponent(v);

export const incentivesHttp: IncentivesApi = {
  list: (query) => callOp("list_incentives", { query }),
  get: (iid) => callOp("get_incentive", { path: { incentive_id: iid } }),
  create: (body, opts) => callOp("create_incentive", { body, idempotencyKey: opts?.idempotencyKey }),
  update: (iid, body, version) => callOp("update_incentive", { path: { incentive_id: iid }, body, ifMatch: etagFor(version) }),
  // MOCK: GET /scrips not in openapi.json (API_PLAN §12 INC-03, status "new").
  scrips: () => request<{ items: Scrip[]; next_cursor: string | null }>("/scrips"),
  // MOCK: POST /scrips not in openapi.json.
  createScrip: (body, opts) => request<Scrip>("/scrips", { method: "POST", body, idempotencyKey: opts?.idempotencyKey }),
  // MOCK: POST /scrips/{id}/utilise not in openapi.json.
  utiliseScrip: (sid, body, version) => request<Scrip>(`/scrips/${id(sid)}/utilise`, { method: "POST", body, ifMatch: etagFor(version) }),
  // MOCK: POST /scrips/{id}/transfer not in openapi.json.
  transferScrip: (sid, body, version) => request<Scrip>(`/scrips/${id(sid)}/transfer`, { method: "POST", body, ifMatch: etagFor(version) }),
  // MOCK: GET /licences not in openapi.json (API_PLAN §12 LIC-01…03, status "new").
  licences: () => request<{ items: Licence[]; next_cursor: string | null }>("/licences"),
  // MOCK: GET /licences/{id} not in openapi.json.
  licence: (lid) => request<Licence>(`/licences/${id(lid)}`),
  // MOCK: POST /licences not in openapi.json.
  createLicence: (body, opts) => request<Licence>("/licences", { method: "POST", body, idempotencyKey: opts?.idempotencyKey }),
  // MOCK: POST /licences/{id}/links not in openapi.json.
  linkLicence: (lid, body, version) => request<Licence>(`/licences/${id(lid)}/links`, { method: "POST", body, ifMatch: etagFor(version) }),
  calendar: (query) => callOp("list_compliance_calendar", { query }),
};
